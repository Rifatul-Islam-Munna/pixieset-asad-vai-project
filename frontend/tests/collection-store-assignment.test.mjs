import { test } from "node:test";
import assert from "node:assert/strict";
import { collectionStoreSheetId, editedCollectionStoreSettings } from "../lib/collection-store-assignment.ts";

const selected = "64f000000000000000000001";
const other = "64f000000000000000000099";
const form = { enabled: true, priceSheetId: selected, printRequestsEnabled: true, printLabEmail: " print@example.test " };

test("the saved sheet wins over catalog metadata and old preset labels", () => {
  assert.equal(collectionStoreSheetId({ priceSheetId: selected, priceSheet: other }, other), selected);
  assert.equal(collectionStoreSheetId({ priceSheet: selected }, other), selected);
  assert.equal(collectionStoreSheetId({ priceSheet: "My Price Sheet" }, other), other);
  assert.equal(collectionStoreSheetId({ priceSheetId: "", priceSheet: selected }, other), "");
});

test("free requests and printer settings never send or overwrite the saved paid sheet", () => {
  assert.deepEqual(editedCollectionStoreSettings(form, { printRequestsEnabled: true, printLabEmail: form.printLabEmail }), {
    printRequestsEnabled: true, printLabEmail: "print@example.test",
  });
});

test("choosing a specific sheet and enabling paid sales sends the exact id", () => {
  assert.deepEqual(editedCollectionStoreSettings(form, { priceSheetId: selected, enabled: true }), {
    priceSheetId: selected, enabled: true, storeStatus: true,
  });
});

test("enabling a legacy-linked gallery pins the resolved sheet rather than an implied default", () => {
  assert.deepEqual(editedCollectionStoreSettings(form, { enabled: true }), {
    enabled: true, storeStatus: true, priceSheetId: selected,
  });
});
