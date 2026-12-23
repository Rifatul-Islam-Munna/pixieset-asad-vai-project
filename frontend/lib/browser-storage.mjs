const FALLBACK_PREFIX = "gallerista:fallback:local:";
export const BROWSER_STORAGE_EVENT = "gallerista:browser-state";

export function privateStorageKey(key) {
  return key === "dashboard-notification-read-ids" || key === "gallerista-mail-preview" || key === "gallerista-favorite-download" || key.startsWith("gallerista:studio-document-preview");
}

function knownKey(key) {
  return typeof key === "string" && key.length <= 240 && !/[\x00-\x1f]/.test(key) && (
    ["gallerista-cookie-preferences", "home_selected_language", "pixieset-download-email", "pixieset-favorite-email", "gallery-marketing-email", "dashboard-notification-read-ids", "gallerista-mail-preview", "gallerista-favorite-download", "gallerista:studio-document-preview-updated"].includes(key)
    || /^(pixieset-store-cart|pixieset-store-pending|pixieset-public-favorites|pixieset-print-shop-submission|mobile-gallery-favorites|collection-access-pin|collection-access-email|collection-private-photos|gallery-logo-reveal):[^\s]+$/.test(key)
    || /^gallerista:studio-document-preview:[a-f0-9]{32}$/.test(key)
  );
}

function fitsServerValue(key, value) {
  return value === null || new TextEncoder().encode(value).length <= (privateStorageKey(key) ? 4_000_000 : 600_000);
}

export function readBrowserCookie() {
  try { return typeof document === "undefined" ? "" : document.cookie; } catch { return ""; }
}

export function writeBrowserCookie(value) {
  try { if (typeof document !== "undefined") document.cookie = value; } catch { /* Browser policy may deny cookies too. */ }
}

/** Browser storage is a cache. The same-origin API owns durable session state. */
export function createBrowserStorageClient(getWindow = () => typeof window === "undefined" ? null : window) {
  const sessions = new WeakMap();
  const slot = (area, key) => area + ":" + key;
  function state() {
    const win = getWindow();
    if (!win) return null;
    let current = sessions.get(win);
    if (!current) {
      current = { win, values: new Map(), dirty: new Map(), changedAt: new Map(), version: 0, ready: null, refreshing: null, sending: null, timer: null, authenticated: false, account: undefined, remote: false, hydrated: false };
      sessions.set(win, current);
    }
    return current;
  }
  function emit(current, area, key) {
    if (typeof current.win.dispatchEvent === "function" && typeof CustomEvent !== "undefined") current.win.dispatchEvent(new CustomEvent(BROWSER_STORAGE_EVENT, { detail: { area, key } }));
  }
  function diskRead(win, area, key) {
    // Account-bound drafts are recovered only after server authentication.
    if (privateStorageKey(key)) return null;
    if (area === "local") {
      try {
        const fallback = win.sessionStorage.getItem(FALLBACK_PREFIX + key);
        if (fallback !== null) return fallback;
      } catch { /* Storage getters may throw before getItem runs. */ }
    }
    try { return win[area + "Storage"].getItem(key); } catch { return null; }
  }
  function diskWrite(win, area, key, value) {
    if (privateStorageKey(key)) {
      try { win[area + "Storage"].removeItem(key); } catch { /* Remove legacy account data where possible. */ }
      return;
    }
    try {
      if (value === null) win[area + "Storage"].removeItem(key);
      else win[area + "Storage"].setItem(key, value);
      if (area === "local") try { win.sessionStorage.removeItem(FALLBACK_PREFIX + key); } catch { /* Optional cache. */ }
      return;
    } catch { /* Try a tab-scoped cache before relying on memory and the API. */ }
    if (area === "local") {
      try {
        if (value === null) win.sessionStorage.removeItem(FALLBACK_PREFIX + key);
        else win.sessionStorage.setItem(FALLBACK_PREFIX + key, value);
      } catch { /* Memory and server state remain available. */ }
    }
  }
  function keys(current, area) {
    const result = new Set();
    for (const id of current.values.keys()) if (id.startsWith(area + ":")) result.add(id.slice(area.length + 1));
    try {
      const storage = current.win[area + "Storage"];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && !key.startsWith(FALLBACK_PREFIX)) result.add(key);
      }
    } catch { /* Enumeration is unavailable in some browser modes. */ }
    if (area === "local") try {
      const storage = current.win.sessionStorage;
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(FALLBACK_PREFIX)) result.add(key.slice(FALLBACK_PREFIX.length));
      }
    } catch { /* Optional fallback cache. */ }
    return [...result];
  }
  async function request(current, url, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      return await current.win.fetch(url, { ...init, credentials: "same-origin", cache: "no-store", signal: controller.signal });
    } finally { clearTimeout(timer); }
  }
  function schedule(current) {
    if (current.timer !== null || typeof current.win.fetch !== "function") return;
    current.timer = setTimeout(() => { current.timer = null; void flush(); }, 150);
  }
  function applyRemote(current, payload, startedAt) {
    if (!Array.isArray(payload?.entries)) return;
    if (current.account !== undefined && current.account !== payload.account) {
      for (const id of current.values.keys()) {
        const key = id.slice(id.indexOf(":") + 1);
        if (privateStorageKey(key)) {
          // A draft created after signing in from an anonymous page has no old
          // account owner. Keep that pending write when the server confirms login.
          if (current.account === null && payload.authenticated && current.dirty.has(id)) continue;
          current.values.delete(id);
          current.dirty.delete(id);
          diskWrite(current.win, id.startsWith("local:") ? "local" : "session", key, null);
        }
      }
    }
    current.account = payload.account;
    current.authenticated = Boolean(payload.authenticated);
    for (const entry of payload.entries) {
      if (!entry || !["local", "session"].includes(entry.area) || !knownKey(entry.key) || (entry.value !== null && typeof entry.value !== "string") || !Number.isFinite(Date.parse(entry.expiresAt)) || Date.parse(entry.expiresAt) <= Date.now()) continue;
      const id = slot(entry.area, entry.key);
      if (current.dirty.has(id) || (current.changedAt.get(id) ?? 0) > startedAt) continue;
      if (current.values.has(id) && current.values.get(id) === entry.value) continue;
      current.values.set(id, entry.value);
      diskWrite(current.win, entry.area, entry.key, entry.value);
      emit(current, entry.area, entry.key);
    }
  }
  async function ready(options = {}) {
    const current = state();
    if (!current || typeof current.win.fetch !== "function") return;
    if (current.refreshing) return current.refreshing;
    if (current.ready && !options.refresh) return current.ready;
    const previous = current.ready;
    const pending = (async () => {
      if (previous) await previous;
      const startedAt = current.version;
      try {
        const response = await request(current, "/api/browser-state");
        if (!response.ok) return;
        const payload = (await response.json()).data;
        applyRemote(current, payload, startedAt);
        current.remote = true;
        // Migrate existing browser values only when no server value/tombstone exists.
        const remoteKeys = new Set((payload?.entries ?? []).map((entry) => slot(entry.area, entry.key)));
        for (const area of ["local", "session"]) for (const key of keys(current, area)) {
          const id = slot(area, key);
          if (!knownKey(key) || remoteKeys.has(id) || current.dirty.has(id) || (privateStorageKey(key) && !current.authenticated)) continue;
          const value = current.values.has(id) ? current.values.get(id) : diskRead(current.win, area, key);
          if (value !== null && fitsServerValue(key, value)) current.dirty.set(id, { area, key, value });
        }
      } catch { /* Offline pages keep using the guarded cache and memory. */ }
      finally { current.hydrated = true; }
    })();
    current.ready = pending;
    if (options.refresh) current.refreshing = pending;
    try { await pending; } finally { if (current.refreshing === pending) current.refreshing = null; }
    if (current.dirty.size && !current.sending) schedule(current);
  }
  async function flush() {
    const current = state();
    if (!current || typeof current.win.fetch !== "function") return false;
    if (current.timer !== null) { clearTimeout(current.timer); current.timer = null; }
    if (current.sending) {
      const saved = await current.sending;
      return saved && current.dirty.size ? flush() : saved;
    }
    current.sending = (async () => {
      await ready();
      if (!current.remote) await ready({ refresh: true });
      if (!current.remote) return false;
      // Auth cookies can change in another tab or after an in-app login. Never
      // decide whether owner drafts may be saved using cached startup metadata.
      if ([...current.dirty.values()].some((change) => privateStorageKey(change.key))) await ready({ refresh: true });
      while (current.dirty.size) {
        const eligible = [...current.dirty.values()].filter((change) => (!privateStorageKey(change.key) || current.authenticated) && fitsServerValue(change.key, change.value));
        // A failed/expired owner login must never block the anonymous cart batch.
        const publicChanges = eligible.filter((change) => !privateStorageKey(change.key));
        const changes = (publicChanges.length ? publicChanges : eligible).slice(0, 40);
        if (!changes.length) return false;
        // Keep every HTTP body bounded, including temporary document previews.
        while (changes.length > 1 && JSON.stringify({ changes }).length > 700_000) changes.pop();
        const body = JSON.stringify({ changes });
        let response;
        try {
          response = await request(current, "/api/browser-state", { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: new TextEncoder().encode(body).length < 60_000 });
        } catch { return false; }
        if (!response.ok) return false;
        for (const change of changes) if (current.dirty.get(slot(change.area, change.key)) === change) current.dirty.delete(slot(change.area, change.key));
      }
      return true;
    })();
    try { return await current.sending; } finally { current.sending = null; }
  }
  function storage(area) {
    return {
      get length() { const current = state(); return current ? keys(current, area).filter((key) => this.getItem(key) !== null).length : 0; },
      key(index) { const current = state(); return current ? keys(current, area).filter((key) => this.getItem(key) !== null)[index] ?? null : null; },
      getItem(key) {
        const current = state();
        if (!current) return null;
        const id = slot(area, key);
        if (current.values.has(id)) return current.values.get(id);
        const value = diskRead(current.win, area, key);
        if (value !== null) current.values.set(id, value);
        return value;
      },
      setItem(key, input) {
        const current = state();
        if (!current) return;
        const value = String(input);
        const id = slot(area, key);
        const changed = !current.values.has(id) || current.values.get(id) !== value;
        current.changedAt.set(id, ++current.version);
        current.values.set(id, value);
        diskWrite(current.win, area, key, value);
        if (knownKey(key)) { current.dirty.set(id, { area, key, value }); schedule(current); }
        if (changed) emit(current, area, key);
      },
      removeItem(key) {
        const current = state();
        if (!current) return;
        const id = slot(area, key);
        const changed = !current.values.has(id) || current.values.get(id) !== null;
        current.changedAt.set(id, ++current.version);
        current.values.set(id, null);
        diskWrite(current.win, area, key, null);
        if (knownKey(key)) { current.dirty.set(id, { area, key, value: null }); schedule(current); }
        if (changed) emit(current, area, key);
      },
      clear() { const current = state(); if (current) for (const key of keys(current, area)) this.removeItem(key); },
    };
  }
  async function refreshValue(area, key) {
    const current = state();
    if (!current) return null;
    await ready();
    const startedAt = current.version;
    if (typeof current.win.fetch === "function") try {
      const response = await request(current, "/api/browser-state?" + new URLSearchParams({ area, key }));
      if (response.ok) applyRemote(current, (await response.json()).data, startedAt);
    } catch { /* Keep the last known value offline. */ }
    return (area === "local" ? local : session).getItem(key);
  }
  function externalChange(event) {
    const current = state();
    if (!current || !event.key) return;
    let area = "local";
    try { if (event.storageArea === current.win.sessionStorage) area = "session"; } catch { /* The getter may be denied even for storage events. */ }
    const id = slot(area, event.key);
    if (!current.dirty.has(id)) current.values.delete(id);
    emit(current, area, event.key);
  }
  const local = storage("local");
  const session = storage("session");
  return { local, session, ready, flush, refreshValue, externalChange };
}

const client = createBrowserStorageClient();
export const localStore = client.local;
export const sessionStore = client.session;
export const browserStorageReady = client.ready;
export const flushBrowserStorage = client.flush;
export const refreshBrowserValue = client.refreshValue;
export const handleBrowserStorageEvent = client.externalChange;
