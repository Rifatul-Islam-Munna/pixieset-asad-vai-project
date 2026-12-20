import { test } from "node:test";
import assert from "node:assert/strict";
import { storeProductImages } from "../lib/public-store.ts";

test("both downloads show their own edited covers instead of the shared starter image", () => {
  const sharedOldPreview = ["/starter-wedding.jpg"];
  assert.deepEqual(storeProductImages({ images: ["/uploaded-logo.png"], previewImages: sharedOldPreview }), ["/uploaded-logo.png"]);
  assert.deepEqual(storeProductImages({ images: ["/uploaded-leaderboard.png"], previewImages: sharedOldPreview }), ["/uploaded-leaderboard.png"]);
});

test("a removed cover is not replaced, but a truly legacy preview-only product still works", () => {
  assert.deepEqual(storeProductImages({ images: [], previewImages: ["/starter-wedding.jpg"] }), []);
  assert.deepEqual(storeProductImages({ previewImages: ["/legacy-only.jpg"] }), ["/legacy-only.jpg"]);
});
