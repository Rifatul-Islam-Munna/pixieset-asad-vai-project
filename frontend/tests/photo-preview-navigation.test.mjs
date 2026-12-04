import test from "node:test";
import assert from "node:assert/strict";
import { photoPreviewNeighbors } from "../lib/photo-preview-navigation.ts";

const images = [{ _id: "a" }, { _id: "b" }, { _id: "c" }];

test("previous and next follow the displayed image order", () => {
  assert.deepEqual(photoPreviewNeighbors(images, "b"), {
    index: 1, previous: images[0], next: images[2],
  });
  assert.equal(photoPreviewNeighbors([...images].reverse(), "b").next._id, "a");
});

test("first and last photos do not wrap around", () => {
  assert.equal(photoPreviewNeighbors(images, "a").previous, undefined);
  assert.equal(photoPreviewNeighbors(images, "c").next, undefined);
});

test("a missing or filtered-out active photo cannot navigate into unrelated results", () => {
  assert.deepEqual(photoPreviewNeighbors(images, "outside"), {
    index: -1, previous: undefined, next: undefined,
  });
});

test("next photo becomes available when a new page is loaded", () => {
  assert.equal(photoPreviewNeighbors(images.slice(0, 2), "b").next, undefined);
  assert.equal(photoPreviewNeighbors(images, "b").next._id, "c");
});
