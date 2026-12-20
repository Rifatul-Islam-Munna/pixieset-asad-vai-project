import type { StoreSettingsForm } from "@/components/dashboard/collection-store-settings-panel";

export function collectionStoreSheetId(store: Record<string, unknown>, catalogId?: string) {
  if (Object.prototype.hasOwnProperty.call(store, "priceSheetId")) {
    return typeof store.priceSheetId === "string" ? store.priceSheetId : "";
  }
  const legacy = typeof store.priceSheet === "string" ? store.priceSheet : "";
  return /^[a-f0-9]{24}$/i.test(legacy) ? legacy : catalogId ?? "";
}

export function editedCollectionStoreSettings(
  next: StoreSettingsForm,
  changes: Partial<StoreSettingsForm>,
): Record<string, unknown> {
  const values: Record<string, unknown> = Object.fromEntries(
    Object.keys(changes).map((key) => [key, next[key as keyof StoreSettingsForm]]),
  );
  if (changes.enabled !== undefined) values.storeStatus = next.enabled;
  if (changes.enabled === true) values.priceSheetId = next.priceSheetId;
  if (changes.printLabEmail !== undefined) values.printLabEmail = next.printLabEmail.trim();
  if (changes.minimumOrderAmount !== undefined) values.minimumOrderAmount = Number(next.minimumOrderAmount || 0);
  return values;
}
