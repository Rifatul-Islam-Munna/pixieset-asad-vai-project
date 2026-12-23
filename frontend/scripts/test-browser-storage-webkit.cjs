// Run: npm exec --yes --package=playwright -- node scripts/test-browser-storage-webkit.cjs
// Isolated browser regression harness: no Next.js/NestJS app build or live customer data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { NextRequest } = require("next/server");

function playwright() {
  try { return require("playwright"); } catch { /* npm exec keeps the test dependency outside the project. */ }
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    const candidate = path.resolve(directory, "..", "playwright");
    if (fs.existsSync(path.join(candidate, "package.json"))) return require(candidate);
  }
  throw new Error("Run this script with npm exec --yes --package=playwright -- node scripts/test-browser-storage-webkit.cjs");
}
const root = path.resolve(__dirname, "..");
const compile = (file, commonjs = false) => ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2017, module: commonjs ? ts.ModuleKind.CommonJS : ts.ModuleKind.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const storageSource = fs.readFileSync(path.join(root, "lib/browser-storage.mjs"), "utf8");
const syncSource = compile("components/browser-storage-sync.tsx").replaceAll('"react"', '"/react-stub.mjs"').replaceAll('"@/lib/browser-storage.mjs"', '"/lib/browser-storage.mjs"');
const cartSource = compile("lib/public-store.ts");
const cartSyncSource = compile("hooks/use-store-cart-sync.ts").replaceAll('"react"', '"/react-stub.mjs"').replaceAll('"@/lib/browser-storage.mjs"', '"/lib/browser-storage.mjs"').replaceAll('"@/lib/public-store"', '"/lib/public-store.js"');
const routeModule = { exports: {} };
let origin;
vm.runInNewContext(compile("app/api/browser-state/route.ts", true), {
  module: routeModule, exports: routeModule.exports,
  require: (name) => name === "@/lib/api-base-url" ? { apiBaseUrl: () => origin + "/backend" } : require(name),
  fetch, URLSearchParams, Buffer, AbortSignal,
});

const records = new Map();
const privateKey = (key) => key === "dashboard-notification-read-ids" || key.startsWith("gallerista:studio-document-preview");
const html = `<!doctype html><meta charset="utf-8"><title>Owner storage regression</title><a href="/other">Other page</a><script type="module">
import * as storage from '/lib/browser-storage.mjs';
import * as cart from '/lib/public-store.js';
import {BrowserStorageSync} from '/components/browser-storage-sync.js';
import {useStoreCartSync} from '/hooks/use-store-cart-sync.js';
window.storage=storage;window.cart=cart;BrowserStorageSync();
await storage.browserStorageReady();
window.renderedCart=cart.loadStoreCart(cart.storeCartKey('gallery'));
useStoreCartSync(cart.storeCartKey('gallery'),true,(next)=>{window.renderedCart=typeof next==='function'?next(window.renderedCart):next;});
window.ready=true;
</script>`;
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, origin);
    if (url.pathname === "/login" || url.pathname === "/logout") {
      response.setHeader("Set-Cookie", url.pathname === "/login" ? "access_token=owner; Path=/; HttpOnly; SameSite=Lax" : "access_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
      response.end("ok"); return;
    }
    if (url.pathname === "/api/browser-state" || url.pathname === "/backend/browser-state") {
      let body = "";
      for await (const chunk of request) body += chunk;
      if (url.pathname.startsWith("/backend")) {
        const id = request.headers["x-browser-session"];
        const account = request.headers.access_token === "owner" ? "owner" : null;
        const entries = records.get(id) ?? new Map();
        if (request.method === "PUT") {
          const changes = JSON.parse(body).changes;
          if (!account && changes.some((change) => privateKey(change.key))) {
            response.writeHead(401, { "Content-Type": "application/json" }); response.end(JSON.stringify({ message: "Please log in." })); return;
          }
          for (const change of changes) entries.set(change.area + ":" + change.key, { ...change, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
          records.set(id, entries);
          response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify({ data: { saved: true } })); return;
        }
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ data: { account, authenticated: Boolean(account), entries: [...entries.values()].filter((entry) => (!privateKey(entry.key) || account) && (!url.searchParams.get("key") || entry.key === url.searchParams.get("key"))) } })); return;
      }
      const wrapped = new NextRequest(url.href, { method: request.method, headers: request.headers, ...(request.method === "PUT" ? { body } : {}) });
      const result = await routeModule.exports[request.method](wrapped);
      response.statusCode = result.status;
      result.headers.forEach((value, key) => response.setHeader(key, value));
      response.end(Buffer.from(await result.arrayBuffer())); return;
    }
    const sources = {
      "/lib/browser-storage.mjs": storageSource,
      "/lib/public-store.js": cartSource,
      "/components/browser-storage-sync.js": syncSource,
      "/hooks/use-store-cart-sync.js": cartSyncSource,
      "/react-stub.mjs": "export function useEffect(effect){window.disposeStorageSync=effect();}",
    };
    response.setHeader("Content-Type", sources[url.pathname] ? "text/javascript" : "text/html");
    response.setHeader("Cache-Control", "no-store");
    response.end(sources[url.pathname] ?? html);
  } catch (error) { response.statusCode = 500; response.end(String(error)); }
});
const item = { id: "print:base:photo", product: { _id: "print", slug: "print", name: "Print", type: "self-fulfilled", price: 8 }, image: { _id: "photo", url: "/photo.jpg" }, quantity: 2 };

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  const { webkit, devices } = playwright();
  const browser = await webkit.launch({ headless: true });
  let failed = 0;
  const run = async (name, options, test) => {
    const context = await browser.newContext(options);
    const errors = [];
    context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
    try { await test(context); assert.deepEqual(errors, []); process.stdout.write("PASS " + name + "\n"); }
    catch (error) { failed++; process.stdout.write("FAIL " + name + ": " + error.message.split("\n")[0] + "\n"); }
    finally { await context.close(); }
  };
  const load = async (context, pathname = "/gallery") => {
    const page = await context.newPage(); await page.goto(origin + pathname); await page.waitForFunction(() => window.ready === true); return page;
  };
  const blockStorage = (context) => context.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"]) Object.defineProperty(window, key, { configurable: true, get() { throw new DOMException("Storage denied", "SecurityError"); } });
  });
  for (const [label, options] of [["Desktop WebKit", devices["Desktop Safari"]], ["iOS WebKit", devices["iPhone 13"]]]) {
    await run(label + " owner cart, denied storage, full reload", options, async (context) => {
      await blockStorage(context);
      await context.request.post(origin + "/login");
      const page = await load(context);
      const saved = await page.evaluate(async (item) => {
        const key = window.cart.storeCartKey("gallery");
        return window.cart.saveStoreCart(key, [item]) && await window.storage.flushBrowserStorage();
      }, item);
      assert.equal(saved, true);
      await page.reload(); await page.waitForFunction(() => window.ready === true);
      assert.equal(await page.evaluate(() => window.cart.loadStoreCart(window.cart.storeCartKey("gallery"))[0]?.quantity), 2);
    });
    await run(label + " login in existing session then owner preview save", options, async (context) => {
      await blockStorage(context);
      const page = await load(context);
      const saved = await page.evaluate(async () => {
        await fetch("/login", { method: "POST" });
        window.storage.localStore.setItem("gallerista:studio-document-preview:" + "a".repeat(32), '{"title":"Owner draft"}');
        return window.storage.flushBrowserStorage();
      });
      assert.equal(saved, true);
    });
    await run(label + " expired owner login cannot block public cart save", options, async (context) => {
      await blockStorage(context);
      await context.request.post(origin + "/login");
      const page = await load(context);
      await page.evaluate(async (item) => {
        await fetch("/logout", { method: "POST" });
        window.storage.localStore.setItem("dashboard-notification-read-ids", '["one"]');
        window.cart.saveStoreCart(window.cart.storeCartKey("gallery"), [item]);
        await window.storage.flushBrowserStorage();
      }, item);
      const next = await load(context, "/checkout");
      assert.equal(await next.evaluate(() => window.cart.loadStoreCart(window.cart.storeCartKey("gallery"))[0]?.quantity), 2);
    });
    await run(label + " same-session tab restore recovers the other tab's cart", options, async (context) => {
      await blockStorage(context);
      await context.request.post(origin + "/login");
      const first = await load(context);
      await first.evaluate(() => window.storage.localStore.getItem(window.cart.storeCartKey("gallery")));
      const second = await load(context);
      await second.evaluate(async (item) => {
        window.cart.saveStoreCart(window.cart.storeCartKey("gallery"), [item]);
        await window.storage.flushBrowserStorage();
      }, item);
      await first.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await first.waitForFunction(() => window.cart.loadStoreCart(window.cart.storeCartKey("gallery"))[0]?.quantity === 2, undefined, { timeout: 3000 });
      assert.equal(await first.evaluate(() => window.renderedCart[0]?.quantity), 2);
    });
  }
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  if (failed) process.exitCode = 1;
})().catch((error) => { process.stderr.write(String(error) + "\n"); server.close(); process.exitCode = 1; });
