import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrowserStorageClient, readBrowserCookie, writeBrowserCookie } from "../lib/browser-storage.mjs";

function storage() {
  const data = new Map();
  return {
    data, get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key),
  };
}
const denied = () => { throw new DOMException("Access denied", "SecurityError"); };
function restricted(fetch) {
  return Object.defineProperties({ fetch }, { localStorage: { get: denied }, sessionStorage: { get: denied } });
}
function server() {
  const entries = new Map();
  const requests = [];
  const api = {
    entries, requests, account: null, offline: false, rejectWrites: false,
    async fetch(url, options) {
      requests.push({ url, ...options });
      if (api.offline) throw new TypeError("Network unavailable");
      if (options.method === "PUT") {
        if (api.rejectWrites) return Response.json({}, { status: 409 });
        const changes = JSON.parse(options.body).changes;
        if (!api.account && changes.some((change) => change.key === "dashboard-notification-read-ids" || change.key.startsWith("gallerista:studio-document-preview"))) return Response.json({}, { status: 401 });
        for (const change of changes) entries.set(change.area + ":" + change.key, { ...change, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
        return Response.json({ data: { saved: true } });
      }
      const query = new URL(url, "https://gallery.test").searchParams;
      return Response.json({ data: { authenticated: Boolean(api.account), account: api.account, entries: [...entries.values()].filter((entry) => !query.get("key") || entry.key === query.get("key")) } });
    },
  };
  return api;
}

test("denied localStorage and sessionStorage still save to server and recover after a full reload", async () => {
  const api = server();
  let win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  const key = "pixieset-store-cart:gallery";
  await client.ready();
  client.local.setItem(key, '[{"id":"print","quantity":2}]');
  assert.equal(await client.flush(), true);
  win = restricted(api.fetch);
  const reloaded = createBrowserStorageClient(() => win);
  await reloaded.ready();
  assert.equal(reloaded.local.getItem(key), '[{"id":"print","quantity":2}]');
  assert.ok(api.requests.every((request) => request.credentials === "same-origin" && request.cache === "no-store"));
  assert.equal(api.requests[0].method, undefined, "session handshake must precede writes");
});

test("browser cache migrates once; server values and deletion tombstones win on reload", async () => {
  const api = server();
  const win = { fetch: api.fetch, localStorage: storage(), sessionStorage: storage() };
  win.localStorage.setItem("home_selected_language", "gr");
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:home_selected_language").value, "gr");
  client.local.removeItem("home_selected_language");
  await client.flush();
  win.localStorage.setItem("home_selected_language", "stale");
  const reloaded = createBrowserStorageClient(() => win);
  await reloaded.ready();
  assert.equal(reloaded.local.getItem("home_selected_language"), null);
  assert.equal(win.localStorage.getItem("home_selected_language"), null);
});

test("startup hydration never overwrites an edit made while the server read is pending", async () => {
  const api = server();
  api.entries.set("local:home_selected_language", { area: "local", key: "home_selected_language", value: "en", expiresAt: new Date(Date.now() + 10_000).toISOString() });
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  const win = restricted(async (url, options) => { if (!options.method) await waiting; return api.fetch(url, options); });
  const client = createBrowserStorageClient(() => win);
  const ready = client.ready();
  client.local.setItem("home_selected_language", "gr");
  release();
  await ready;
  assert.equal(client.local.getItem("home_selected_language"), "gr");
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:home_selected_language").value, "gr");
});

test("queued saves serialize and retain edits made during an in-flight write", async () => {
  const api = server();
  let release;
  let writing;
  const started = new Promise((resolve) => { writing = resolve; });
  const waiting = new Promise((resolve) => { release = resolve; });
  let writes = 0;
  const win = restricted(async (url, options) => {
    if (options.method === "PUT" && ++writes === 1) { writing(); await waiting; }
    return api.fetch(url, options);
  });
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  client.local.setItem("home_selected_language", "en");
  const first = client.flush();
  await started;
  client.local.setItem("home_selected_language", "gr");
  const second = client.flush();
  release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(api.entries.get("local:home_selected_language").value, "gr");
  assert.equal(writes, 2);
});

test("network failures preserve in-memory changes and reconnect persists them", async () => {
  const api = server();
  api.offline = true;
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  client.local.setItem("pixieset-favorite-email", "client@example.test");
  assert.equal(await client.flush(), false);
  assert.equal(client.local.getItem("pixieset-favorite-email"), "client@example.test");
  api.offline = false;
  await client.ready({ refresh: true });
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:pixieset-favorite-email").value, "client@example.test");
});

test("blocked cookies do not loop or throw when the server rejects a missing session", async () => {
  const api = server();
  api.rejectWrites = true;
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  client.local.setItem("pixieset-store-cart:blocked-cookie", "[]");
  assert.equal(await client.flush(), false);
  assert.equal(client.local.getItem("pixieset-store-cart:blocked-cookie"), "[]");
  assert.equal(api.requests.length, 2);
});

test("private previews use authenticated server state and never expose legacy disk drafts", async () => {
  const api = server();
  api.account = "owner-one";
  const win = { fetch: api.fetch, localStorage: storage(), sessionStorage: storage() };
  const key = "gallerista:studio-document-preview:" + "a".repeat(32);
  win.localStorage.setItem(key, "old account's private draft");
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  assert.equal(client.local.getItem(key), null);
  client.local.setItem(key, '{"title":"Private draft"}');
  assert.equal(win.localStorage.getItem(key), null);
  assert.equal(await client.flush(), true);
  const reloaded = createBrowserStorageClient(() => win);
  await reloaded.ready();
  assert.equal(reloaded.local.getItem(key), '{"title":"Private draft"}');
  api.account = "owner-two";
  api.entries.clear();
  await reloaded.ready({ refresh: true });
  assert.equal(reloaded.local.getItem(key), null);
});

test("server refresh rejects expired or malformed values and isolates local versus session keys", async () => {
  const api = server();
  api.entries.set("local:expired", { area: "local", key: "home_selected_language", value: "gr", expiresAt: "invalid" });
  api.entries.set("local:other", { area: "local", key: "unexpected-key", value: "bad", expiresAt: new Date(Date.now() + 10_000).toISOString() });
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  assert.equal(client.local.getItem("home_selected_language"), null);
  assert.equal(client.local.getItem("unexpected-key"), null);
  client.session.setItem("collection-access-pin:gallery", "1234");
  assert.equal(client.local.getItem("collection-access-pin:gallery"), null);
  assert.equal(await client.flush(), true);
  const reloaded = createBrowserStorageClient(() => win);
  await reloaded.ready();
  assert.equal(reloaded.session.getItem("collection-access-pin:gallery"), "1234");
});

test("server rendering has no shared user state or browser API access", async () => {
  const client = createBrowserStorageClient(() => null);
  client.local.setItem("home_selected_language", "gr");
  assert.equal(client.local.getItem("home_selected_language"), null);
  assert.equal(client.local.length, 0);
  await client.ready();
  assert.equal(await client.flush(), false);
});

test("a large legacy cache cannot block unrelated server saves", async () => {
  const api = server();
  const win = { fetch: api.fetch, localStorage: storage(), sessionStorage: storage() };
  win.localStorage.setItem("pixieset-store-cart:legacy", "x".repeat(700_000));
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  client.local.setItem("home_selected_language", "gr");
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:home_selected_language").value, "gr");
  assert.equal(api.entries.has("local:pixieset-store-cart:legacy"), false);
});

test("oversized edits stay in memory while valid keys still reach the server", async () => {
  const api = server();
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  client.local.setItem("pixieset-store-cart:oversized", "x".repeat(700_000));
  client.local.setItem("home_selected_language", "gr");
  assert.equal(await client.flush(), false);
  assert.equal(api.entries.get("local:home_selected_language").value, "gr");
  assert.equal(client.local.getItem("pixieset-store-cart:oversized").length, 700_000);
});

test("denied document.cookie getters and setters cannot break preferences", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: Object.defineProperty({}, "cookie", { get: denied, set: denied }) });
  t.after(() => { if (previous) Object.defineProperty(globalThis, "document", previous); else delete globalThis.document; });
  assert.equal(readBrowserCookie(), "");
  assert.doesNotThrow(() => writeBrowserCookie("home_language=gr"));
});

test("signing in without a full reload refreshes anonymous metadata and saves the new owner's draft", async () => {
  const api = server();
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  api.account = "owner";
  const key = "gallerista:studio-document-preview:" + "b".repeat(32);
  client.local.setItem(key, "new owner draft");
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:" + key).value, "new owner draft");
});

test("expired owner credentials cannot prevent public cart persistence", async () => {
  const api = server();
  api.account = "owner";
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  api.account = null;
  client.local.setItem("dashboard-notification-read-ids", '["one"]');
  client.local.setItem("pixieset-store-cart:gallery", '[{"quantity":2}]');
  assert.equal(await client.flush(), true);
  assert.equal(api.entries.get("local:pixieset-store-cart:gallery").value, '[{"quantity":2}]');
  assert.equal(api.entries.has("local:dashboard-notification-read-ids"), false);
});

test("an account switch discards the old owner's pending private state", async () => {
  const api = server();
  api.account = "old-owner";
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  const key = "gallerista:studio-document-preview:" + "c".repeat(32);
  client.local.setItem(key, "old owner's private draft");
  api.account = "new-owner";
  assert.equal(await client.flush(), true);
  assert.equal(client.local.getItem(key), null);
  assert.equal(api.entries.has("local:" + key), false);
});

test("overlapping focus and pageshow refreshes share one server request", async () => {
  const api = server();
  const win = restricted(api.fetch);
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  const before = api.requests.length;
  await Promise.all([client.ready({ refresh: true }), client.ready({ refresh: true }), client.ready({ refresh: true })]);
  assert.equal(api.requests.length - before, 1);
});

test("a late restore response cannot revert an edit already acknowledged by the server", async () => {
  const api = server();
  let release;
  let captured;
  const waiting = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { captured = resolve; });
  let pause = false;
  const win = restricted(async (url, options) => {
    const response = await api.fetch(url, options);
    if (pause && !options.method && url.includes("?")) { captured(); await waiting; }
    return response;
  });
  const client = createBrowserStorageClient(() => win);
  await client.ready();
  client.local.setItem("home_selected_language", "en");
  await client.flush();
  pause = true;
  const refresh = client.refreshValue("local", "home_selected_language");
  await started;
  client.local.setItem("home_selected_language", "gr");
  await client.flush();
  release();
  await refresh;
  assert.equal(client.local.getItem("home_selected_language"), "gr");
});
