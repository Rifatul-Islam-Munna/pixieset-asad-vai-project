import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { galleryFaceView, faceMatchesBySet } from "../lib/gallery-face-filter.ts";

const matches = Object.freeze([
  { _id: "a", setId: "party" },
  { _id: "b", setId: "ceremony" },
  { _id: "c", setId: "party" },
  { _id: "d" },
  { _id: "e", setId: "legacy-set" },
]);
const normal = [{ _id: "not-a-match", setId: "party" }];
const starred = new Set(["b", "c", "not-a-match"]);
const view = (result, scope, favorites = false) =>
  galleryFaceView(result, normal, normal, scope, favorites, starred).map(item => item._id);

test("switching sets does not clear or mutate the full search result", () => {
  assert.deepEqual(view(matches, null), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(view(matches, "party"), ["a", "c"]);
  assert.deepEqual(view(matches, "ceremony"), ["b"]);
  assert.deepEqual(view(matches, "highlights"), ["d"]);
  assert.deepEqual(view(matches, null), ["a", "b", "c", "d", "e"]);
  assert.equal(matches.length, 5);
});

test("unloaded and legacy-set matches are counted without normal gallery pagination", () => {
  assert.deepEqual([...faceMatchesBySet(matches)], [["party", 2], ["ceremony", 1], ["highlights", 1], ["legacy-set", 1]]);
  assert.deepEqual(view(matches, "legacy-set"), ["e"]);
});

test("an empty filtered set never falls back to unrelated photos", () => {
  assert.deepEqual(view(matches, "empty"), []);
  assert.deepEqual(view([], null), []);
  assert.deepEqual(view(null, null), ["not-a-match"]);
});

test("favorites intersects with the active face filter, without destroying it", () => {
  assert.deepEqual(view(matches, null, true), ["b", "c"]);
  assert.deepEqual(view(matches, "party", true), ["c"]);
  assert.deepEqual(view(matches, null), ["a", "b", "c", "d", "e"]);
});

test("set changes and drawer closing never invoke the filter reset", () => {
  const source = readFileSync(new URL("../components/dashboard/public-gallery.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /clearFaceSearch\(\)/);
  assert.match(source, /onClick=\{clearFaceSearch\}/);
  assert.match(source, /if \(faceFilterActive\) setFaceScope\(set.id\)/);
  assert.match(source, /setSelectedFace\(options.selected \?\? null\)/);
  assert.match(source, /onClick=\{\(\) => setFaceSheetOpen\(false\)\}/);
});
