export type CollectionSetSelection = { collectionId: string; setId: string };

export function resolveCollectionSetSelection(
  collectionId: string,
  orderedSets: readonly { id: string }[] | undefined,
  selection: CollectionSetSelection | null,
): string {
  // A manual selection belongs only to the collection where it was made.
  if (selection?.collectionId === collectionId && selection.setId) return selection.setId;
  return orderedSets?.find(set => String(set?.id ?? "").trim())?.id ?? "highlights";
}
