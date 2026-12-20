import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileStoreCart, readyDigitalCartItem, mergeStoreCart, saveStoreCart, storeCartKey } from "../lib/public-store.ts";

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

test("checkout saves the selected items synchronously under the scoped collection key", () => {
  const storage = new Map();
  const previous = globalThis.window;
  globalThis.window = { localStorage: { setItem: (key, value) => storage.set(key, value) } };
  try {
    const key = storeCartKey("gallery-id");
    const item = readyDigitalCartItem(single, image);
    assert.equal(saveStoreCart(key, [item]), true);
    assert.deepEqual(JSON.parse(storage.get(key)), JSON.parse(JSON.stringify([item])));
    globalThis.window.localStorage.setItem = () => { throw new Error("storage denied"); };
    assert.equal(saveStoreCart(key, [item]), false);
  } finally {
    globalThis.window = previous;
  }
});
