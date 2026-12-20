import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProductVariants, groupedProductOptions, matchProductOption, parseProductOptionValues, productOptionError } from "../lib/store-product-options.ts";

const frame = { name: "Frame", values: ["Black", "Oak"], displayLayout: "dropdown" };
const mat = { name: "Mat", values: ["Cream", "White"], displayLayout: "radio" };

test("supports empty product-specific options and validates new values", () => {
  assert.deepEqual(buildProductVariants([], [], 25), []);
  assert.deepEqual(parseProductOptionValues(" Black,  Oak\n Walnut, "), ["Black", "Oak", "Walnut"]);
  assert.match(productOptionError({ ...frame, values: ["Oak", "oak"] }, []), /different/);
  assert.match(productOptionError({ ...frame, name: "mat" }, [mat]), /already exists/);
});

test("keeps an existing variant's id, hidden state, shipping and price on layout edits and inherits pricing when expanding", () => {
  const existing = [{ id: "stable-id", label: "Oak", options: { Frame: "Oak" }, price: 42, extraShipping: 4, hidden: true }];
  assert.deepEqual(buildProductVariants([frame], existing, 30)[1], existing[0]);
  const expanded = buildProductVariants([frame, mat], existing, 30);
  assert.equal(expanded.length, 4);
  assert.equal(expanded[3].price, 42);
  assert.equal(expanded[3].extraShipping, 4);
  assert.equal(expanded[3].hidden, true);
  assert.equal(expanded[1].price, 30);
});

test("uses separate dropdown/radio only for a mapped product; respects available combinations and keeps legacy fallback", () => {
  const variants = buildProductVariants([frame, mat], [], 20).filter((variant) => !(variant.options.Frame === "Oak" && variant.options.Mat === "White"));
  assert.deepEqual(groupedProductOptions({ options: [frame, mat] }, variants), [frame, mat]);
  assert.deepEqual(groupedProductOptions({ options: [frame, mat] }, [{ ...variants[0], options: { Size: "8 x 10" } }]), []);
  assert.deepEqual(groupedProductOptions({ options: [{ name: "Frame", values: frame.values }] }, variants), []);
  assert.equal(matchProductOption(variants, variants[1], [frame, mat], 0, "Oak")?.options.Mat, "Cream");
  assert.equal(matchProductOption(variants, variants[2], [frame, mat], 1, "White"), undefined);
});
