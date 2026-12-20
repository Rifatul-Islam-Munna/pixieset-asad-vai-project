import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileStoreCart } from "../lib/public-store.ts";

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
