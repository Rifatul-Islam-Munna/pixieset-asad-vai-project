import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveCollectionSetSelection as resolve } from "../lib/collection-set-selection.ts";

const sets = [{id:"ceremony"}, {id:"party"}, {id:"highlights"}];

test("opens the first saved set rather than Featured", () => {
  assert.equal(resolve("a", sets, null), "ceremony");
  assert.equal(resolve("a", [sets[1], sets[0], sets[2]], null), "party");
  assert.equal(resolve("a", [sets[2], sets[0]], null), "highlights");
});
test("late data replaces the temporary fallback", () => {
  assert.equal(resolve("a", undefined, null), "highlights");
  assert.equal(resolve("a", sets, null), "ceremony");
});
test("manual selections stay selected through data refresh and reordering", () => {
  const selected = {collectionId:"a", setId:"party"};
  assert.equal(resolve("a", sets, selected), "party");
  assert.equal(resolve("a", [...sets].reverse(), selected), "party");
  assert.equal(resolve("b", sets, selected), "ceremony");
});
test("default selection is derived, not persisted as Featured", () => {
  const source = readFileSync(new URL("../components/dashboard/client-dashboard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /setActiveSetId\("highlights"\)/);
  assert.match(source, /resolveCollectionSetSelection\(collectionId, collection\?\.sets, setSelection\)/);
  assert.match(source, /const targetSetId = activeSetId/);
});
