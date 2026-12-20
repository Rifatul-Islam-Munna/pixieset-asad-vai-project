import type { QueryClient, QueryKey } from "@tanstack/react-query";

export type CacheTarget = { key: QueryKey; exact?: boolean };
export const cacheTarget = (key: QueryKey, exact = false): CacheTarget => ({ key, exact });

/** Match the union once: no overlapping list/detail refetches. */
export function matchesCacheTarget(key: QueryKey, targets: readonly CacheTarget[]): boolean {
  return targets.some(target => (!target.exact || key.length === target.key.length) &&
    target.key.length <= key.length && target.key.every((part, index) => Object.is(part, key[index])));
}

/** Discard pre-write in-flight responses and refresh only mounted queries.
 * Inactive queries are marked stale and fetch on their next mount.
 * Never erase unrelated data or retry a mutation. */
export async function invalidateRelated(client: QueryClient, targets: readonly CacheTarget[]) {
  if (!targets.length) return;
  const predicate = (query: { queryKey: QueryKey }) => matchesCacheTarget(query.queryKey, targets);
  await client.cancelQueries({ predicate });
  await client.invalidateQueries({ predicate, refetchType: "active" });
}

export function galleryCacheTargets(ids: readonly (string | undefined)[] = [], options: { media?: boolean; activity?: boolean; list?: boolean; storage?: boolean; contacts?: boolean } = {}): CacheTarget[] {
  const targets: CacheTarget[] = [];
  if (options.list !== false) targets.push(cacheTarget(["collections"], true), cacheTarget(["client-gallery-dashboard-overview"], true), cacheTarget(["price-sheet-galleries"]));
  for (const id of new Set(ids.filter((id): id is string => Boolean(id)))) {
    targets.push(cacheTarget(["collections", id], true), cacheTarget(["collection-store-catalog", id]));
    if (options.media) targets.push(cacheTarget(["image-metadata", id]), cacheTarget(["collections", id, "face-reindex-status"], true), cacheTarget(["collections", id, "upload-processing"], true));
    if (options.activity || options.media) targets.push(cacheTarget(["collections", id, "activity"], true));
  }
  if (options.media) targets.push(cacheTarget(["collection-images"], true), cacheTarget(["face-identities"]));
  if (options.list !== false || options.activity) targets.push(cacheTarget(["dashboard-notifications"], true));
  if (options.contacts) targets.push(cacheTarget(["marketing-contacts"]), cacheTarget(["client-contacts"]));
  if (options.storage) targets.push(cacheTarget(["account-profile"], true), cacheTarget(["billing-capabilities"], true), cacheTarget(["client-gallery-dashboard-overview"], true));
  return targets;
}

export function invalidateGallery(client: QueryClient, ids: readonly (string | undefined)[] = [], options: Parameters<typeof galleryCacheTargets>[1] = {}) {
  return invalidateRelated(client, galleryCacheTargets(ids, options));
}

export function invalidateBilling(client: QueryClient) {
  return invalidateRelated(client, [cacheTarget(["account-profile"]), cacheTarget(["billing-capabilities"]), cacheTarget(["client-gallery-dashboard-overview"])]);
}

export function invalidateStoreOrders(client: QueryClient) {
  return invalidateRelated(client, ["store-orders", "store-customers", "store-dashboard", "client-gallery-dashboard-overview", "dashboard-notifications", "store-activity"].map(key => cacheTarget([key])));
}

export function storePriceSheetAssignmentTargets(ids: readonly string[] = []): CacheTarget[] {
  return [
    cacheTarget(["store-price-sheets"]),
    // A reassignment changes the old sheet's gallery membership as well.
    cacheTarget(["store-price-sheet"]),
    cacheTarget(["store-dashboard"]),
    ...galleryCacheTargets(ids),
  ];
}

export function invalidateStoreCatalog(client: QueryClient, sheetId?: string) {
  return invalidateRelated(client, [cacheTarget(["store-price-sheets"]), cacheTarget(sheetId ? ["store-price-sheet", sheetId] : ["store-price-sheet"]), cacheTarget(["price-sheet-galleries"]), cacheTarget(["collection-store-catalog"]), cacheTarget(["store-dashboard"])]);
}
