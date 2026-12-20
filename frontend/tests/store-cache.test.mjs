import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { isDashboardReadPath } from "../lib/dashboard-read-path.ts";
import { invalidateRelated, matchesCacheTarget, storePriceSheetAssignmentTargets } from "../lib/cache-invalidation.ts";

test("reassignments invalidate both old and new price sheets as well as the assigned gallery", () => {
  const targets = storePriceSheetAssignmentTargets(["gallery-a"]);
  for (const key of [
    ["store-price-sheets", "all"], ["store-price-sheets", "gallery-a"],
    ["store-price-sheet", "old"], ["store-price-sheet", "new"],
    ["price-sheet-galleries", "old", 2, ""],
    ["collection-store-catalog", "gallery-a", "old"],
    ["collection-store-catalog", "gallery-a", "new"], ["collections", "gallery-a"],
  ]) assert.equal(matchesCacheTarget(key, targets), true, JSON.stringify(key));
  assert.equal(matchesCacheTarget(["collection-store-catalog", "gallery-b", "other"], targets), false);
  assert.equal(matchesCacheTarget(["collections", "gallery-b"], targets), false);
});

test("an in-flight stale response cannot overwrite the post-assignment response", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ["collection-store-catalog", "gallery-a", "new"];
  client.setQueryData(key, "cached");
  const pending = [];
  const observer = new QueryObserver(client, {
    queryKey: key, refetchOnMount: "always",
    queryFn: () => new Promise((resolve) => pending.push(resolve)),
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    assert.equal(pending.length, 1);
    const done = invalidateRelated(client, storePriceSheetAssignmentTargets(["gallery-a"]));
    while (pending.length === 1) await new Promise(resolve => setImmediate(resolve));
    pending[1]("new assigned sheet");
    await done;
    pending[0]("old request result");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(client.getQueryData(key), "new assigned sheet");
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("only exact authenticated dashboard catalog routes use the no-store read path", () => {
  const id = "64f000000000000000000001";
  assert.equal(isDashboardReadPath("/store/collection/" + id + "/catalog"), true);
  assert.equal(isDashboardReadPath("/store/catalog/price-sheets/" + id + "/galleries?page=2"), true);
  assert.equal(isDashboardReadPath("/store/collection/" + id + "/catalog/ensure"), false);
  assert.equal(isDashboardReadPath("/store/catalog/price-sheets/" + id + "/galleries/other"), false);
});
