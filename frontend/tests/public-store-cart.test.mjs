import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileStoreCart, readyDigitalCartItem, mergeStoreCart, loadStoreCart, saveStoreCart, savePendingStoreCheckout, completeStoreCheckout, storeCartKey } from "../lib/public-store.ts";

test("reassigned catalogs remove old products and refresh current prices", () => {
  const old = { _id: "old", name: "Old", type: "self-fulfilled", price: 10 };
  const fresh = { _id: "fresh", name: "Fresh", type: "self-fulfilled", price: 15 };
  const items = [{ id: "old", product: old, quantity: 1 }, { id: "fresh", product: { ...fresh, price: 12 }, quantity: 2 }];
  assert.deepEqual(reconcileStoreCart(items, [fresh]), [{ id: "fresh", product: fresh, variant: undefined, quantity: 2 }]);
});

test("hidden variants are removed and current variant prices are used", () => {
  const variant = { id: "a", price: 20 };
  const product = { _id: "example", variants: [variant] };
  const item = { id: "example:a", product, variant, quantity: 1 };
  assert.deepEqual(reconcileStoreCart([item], [{ ...product, variants: [{ ...variant, hidden: true }] }]), []);
  assert.equal(reconcileStoreCart([item], [{ ...product, variants: [{ ...variant, price: 30 }] }])[0].variant.price, 30);
});


const fullGallery = { _id: "full", slug: "full-gallery", name: "Full Gallery Download", type: "digital-download", downloadType: "all-photos", requiresPhoto: false, noImageRequired: true, limitOnePerCheckout: true, price: 99, variants: [] };
const single = { _id: "single", slug: "single-photo", name: "Single Photo Download", type: "digital-download", downloadType: "single-photo", requiresPhoto: true, price: 12, variants: [] };
const image = { _id: "selected-photo", url: "https://example.test/selected.jpg", thumbnailUrl: "https://example.test/thumb.jpg", originalName: "selected.jpg" };

test("full gallery download needs no photo or configuration and does not attach the viewer photo", () => {
  const item = readyDigitalCartItem(fullGallery, image);
  assert.equal(item.id, "full:base:gallery");
  assert.equal(item.image, undefined);
  assert.equal(item.quantity, 1);
  assert.equal(item.product.downloadType, "all-photos");
});

test("single photo quick checkout retains the exact photo; no implicit photo selection", () => {
  assert.equal(readyDigitalCartItem(single), undefined);
  const item = readyDigitalCartItem(single, image);
  assert.equal(item.id, "single:base:selected-photo");
  assert.deepEqual(item.image, image);
});

test("quick checkout requires an explicit available option when several variants exist", () => {
  const small = { id: "small", label: "Small", price: 5 };
  const large = { id: "large", label: "Original", price: 15 };
  const product = { ...single, variants: [small, large, { id: "hidden", hidden: true, price: 1 }] };
  assert.equal(readyDigitalCartItem(product, image), undefined);
  assert.equal(readyDigitalCartItem(product, image, "hidden"), undefined);
  assert.equal(readyDigitalCartItem(product, image, "large").variant.id, "large");
  assert.equal(readyDigitalCartItem({ ...single, variants: [small] }, image).variant.id, "small");
});

test("repeated clicks do not charge another license, different photos remain separate, existing prints stay in cart", () => {
  const print = { id: "print:base:selected-photo", product: { ...single, _id: "print", type: "self-fulfilled" }, image, quantity: 2 };
  const item = readyDigitalCartItem(single, image);
  const another = readyDigitalCartItem(single, { ...image, _id: "other-photo" });
  const cart = mergeStoreCart([print, item], [item, another]);
  assert.equal(cart.length, 3);
  assert.equal(cart[0].quantity, 2);
  assert.equal(cart[1].quantity, 1);
  assert.equal(cart[2].image._id, "other-photo");
  assert.equal(mergeStoreCart([print], [{ ...print, quantity: 99 }])[0].quantity, 99);
});

function browserStorage(values = new Map()) {
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function useBrowser(t, browser = { localStorage: browserStorage(), sessionStorage: browserStorage() }) {
  const previous = globalThis.window;
  globalThis.window = browser;
  t.after(() => { globalThis.window = previous; });
  return browser;
}

const print = { id: "print:large:selected-photo", product: { _id: "print", slug: "print", name: "Print", type: "self-fulfilled", price: 20 }, variant: { id: "large", label: "Large", options: { Size: "Large" }, price: 25 }, image, quantity: 2 };
const denied = () => { throw new DOMException("Storage denied", "SecurityError"); };

test("checkout saves the exact selection synchronously under its collection key", (t) => {
  const browser = useBrowser(t);
  const key = storeCartKey("gallery-id");
  const item = readyDigitalCartItem(single, image);
  assert.equal(saveStoreCart(key, [item]), true);
  assert.ok(browser.localStorage.getItem(key));
  assert.equal(loadStoreCart(key)[0].id, item.id);
  assert.deepEqual(loadStoreCart(key)[0].image, image);
  assert.equal(loadStoreCart(key)[0].product._id, single._id);
  assert.deepEqual(loadStoreCart(storeCartKey("another-gallery")), []);
});

test("large catalogs and photo metadata do not exhaust cart storage; chosen variant and crop survive", (t) => {
  const browser = useBrowser(t);
  const set = browser.localStorage.setItem;
  browser.localStorage.setItem = (key, value) => {
    assert.ok(value.length < 4000, "persisted cart must exclude catalog and inline media payloads");
    return set(key, value);
  };
  const crop = { x: 5, y: -4, width: 100, height: 100, zoom: 1.4, rotation: 90, aspectRatio: "4:3", fit: "cover" };
  const inlineImage = "data:image/jpeg;base64," + "A".repeat(500_000);
  const item = {
    ...print, crop,
    product: { ...print.product, description: inlineImage, images: [inlineImage, "/print-cover.jpg"], variants: Array(100).fill(print.variant) },
    image: { ...image, blurDataUrl: inlineImage, metadata: { fileTitle: "Wedding photo", exif: inlineImage } },
  };
  const key = storeCartKey("large");
  assert.equal(saveStoreCart(key, [item]), true);
  assert.ok(browser.localStorage.getItem(key));
  const [saved] = loadStoreCart(key);
  assert.deepEqual(saved.crop, crop);
  assert.deepEqual(saved.variant, print.variant);
  assert.equal(saved.image._id, image._id);
  assert.equal(saved.image.metadata.fileTitle, "Wedding photo");
  assert.deepEqual(saved.product.images, ["/print-cover.jpg"]);
  assert.equal(saved.product.variants, undefined);
  assert.equal(saved.image.blurDataUrl, undefined);
  assert.equal(item.product.description, inlineImage, "saving must not mutate the live catalog");
});

test("full local storage falls back to session storage and survives page reload", (t) => {
  const browser = useBrowser(t);
  const key = storeCartKey("quota");
  browser.localStorage.setItem(key, JSON.stringify([{ ...print, quantity: 9 }]));
  browser.localStorage.setItem = () => { throw new DOMException("Quota exceeded", "QuotaExceededError"); };
  assert.equal(saveStoreCart(key, [print]), true);
  assert.ok(browser.sessionStorage.values.size);
  globalThis.window = { ...browser };
  assert.equal(loadStoreCart(key)[0].quantity, 2);
  assert.equal(saveStoreCart(key, []), true);
  assert.deepEqual(loadStoreCart(key), []);
});

test("blocked storage getters preserve add, edit, remove and clear during client navigation", (t) => {
  useBrowser(t, Object.defineProperties({}, {
    localStorage: { get: denied },
    sessionStorage: { get: denied },
  }));
  const key = storeCartKey("blocked");
  assert.deepEqual(loadStoreCart(key), []);
  assert.equal(saveStoreCart(key, [print]), true);
  assert.equal(loadStoreCart(key)[0].quantity, 2);
  const edited = loadStoreCart(key).map((item) => ({ ...item, quantity: 4 }));
  assert.equal(saveStoreCart(key, edited), true);
  assert.equal(loadStoreCart(key)[0].quantity, 4);
  assert.equal(saveStoreCart(key, []), true);
  assert.deepEqual(loadStoreCart(key), []);
});

test("storage recovery replaces stale fallback copies with the latest cart", (t) => {
  const browser = useBrowser(t);
  const key = storeCartKey("recover");
  const set = browser.localStorage.setItem;
  browser.localStorage.setItem = denied;
  saveStoreCart(key, [print]);
  browser.localStorage.setItem = set;
  saveStoreCart(key, [{ ...print, quantity: 5 }]);
  assert.equal(browser.sessionStorage.getItem(key), null);
  globalThis.window = { ...browser };
  assert.equal(loadStoreCart(key)[0].quantity, 5);
});

test("malformed JSON, non-array carts and corrupt entries cannot crash hydration", (t) => {
  const browser = useBrowser(t);
  const key = storeCartKey("corrupt");
  for (const raw of ["{", "null", "{}", "42", '[null,{}, {"product":null}]']) {
    browser.localStorage.setItem(key, raw);
    globalThis.window = { ...browser };
    assert.deepEqual(loadStoreCart(key), []);
  }
  browser.localStorage.setItem(key, JSON.stringify([null, {}, { ...print, quantity: -1 }, { ...print, variant: { ...print.variant, label: {} } }, { ...print, image: { ...image, mimetype: {} } }, { ...print, quantity: 1000 }, readyDigitalCartItem(single, image)]));
  globalThis.window = { ...browser };
  assert.deepEqual(loadStoreCart(key).map((item) => item.quantity), [99, 1]);
  browser.sessionStorage.setItem(key, "{");
  assert.equal(loadStoreCart(key).length, 2, "a corrupt fallback must not hide a valid cart");
});

test("session fallback preserves canceled carts and removes only verified purchases once", (t) => {
  const browser = useBrowser(t);
  browser.localStorage.setItem = denied;
  const key = storeCartKey("payment");
  const otherKey = storeCartKey("other-payment");
  const download = readyDigitalCartItem(single, image);
  saveStoreCart(key, [{ ...print, quantity: 5 }, download]);
  saveStoreCart(otherKey, [print]);
  assert.equal(savePendingStoreCheckout("order-1", key, [print]), true);
  // Leaving for payment or returning from cancellation does not clear any items.
  globalThis.window = { ...browser };
  assert.equal(loadStoreCart(key)[0].quantity, 5);
  completeStoreCheckout("unknown-order");
  assert.equal(loadStoreCart(key)[0].quantity, 5);
  completeStoreCheckout("order-1");
  assert.deepEqual(loadStoreCart(key).map((item) => [item.id, item.quantity]), [[print.id, 3], [download.id, 1]]);
  completeStoreCheckout("order-1");
  assert.equal(loadStoreCart(key)[0].quantity, 3);
  assert.equal(loadStoreCart(otherKey)[0].quantity, 2);
});

test("malformed pending checkouts cannot change a cart", (t) => {
  const browser = useBrowser(t);
  const key = storeCartKey("invalid-pending");
  saveStoreCart(key, [print]);
  for (const raw of ["{", "{}", JSON.stringify({ cartKey: key, items: [null] }), JSON.stringify({ cartKey: key, items: [{ id: print.id, quantity: -5 }] })]) {
    browser.localStorage.setItem("pixieset-store-pending:bad", raw);
    assert.doesNotThrow(() => completeStoreCheckout("bad"));
    assert.equal(loadStoreCart(key)[0].quantity, 2);
  }
});

test("server rendering never touches browser storage", (t) => {
  useBrowser(t, undefined);
  delete globalThis.window;
  assert.deepEqual(loadStoreCart(storeCartKey("server")), []);
  assert.equal(saveStoreCart(storeCartKey("server"), [print]), false);
  assert.equal(savePendingStoreCheckout("server-order", storeCartKey("server"), [print]), false);
  assert.doesNotThrow(() => completeStoreCheckout("server-order"));
});
