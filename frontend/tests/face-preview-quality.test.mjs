import test from "node:test";
import assert from "node:assert/strict";
import { facePreviewGeometry, hasFacePreviewDetail } from "../lib/face-preview-geometry.ts";

test("actual decoded pixels matter more than CSS zoom", () => {
  const tiny = {x: 10, y: 10, width: 1, height: 1};
  assert.equal(hasFacePreviewDetail(tiny, 1800, 1200), false);
  assert.equal(hasFacePreviewDetail({x: 10, y: 10, width: 5, height: 5}, 1800, 1200), true);
});

test("clear corner faces remain selectable while malformed boxes are refused", () => {
  assert.equal(hasFacePreviewDetail({x: 0, y: 0, width: 5, height: 5}, 1800, 1200), true);
  assert.equal(hasFacePreviewDetail({x: 99, y: 99, width: 5, height: 5}, 1800, 1200), false);
  assert.equal(hasFacePreviewDetail(undefined, 1800, 1200), false);
  assert.equal(facePreviewGeometry({x: 10, y: 10, width: 5, height: 5}, 0, 0), null);
});
