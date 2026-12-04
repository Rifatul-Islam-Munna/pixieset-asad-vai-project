/** View selection never mutates the collection-wide search result. */
type GalleryItem = { _id: string; setId?: string };

export function galleryFaceView<T extends GalleryItem>(
  matches: readonly T[] | null,
  ordinaryImages: readonly T[],
  favorites: readonly T[],
  scope: string | null,
  favoritesOpen: boolean,
  favoriteIds: ReadonlySet<string>,
): readonly T[] {
  if (matches === null) return favoritesOpen ? favorites : ordinaryImages;
  return matches.filter(image =>
    (scope === null || (image.setId || "highlights") === scope) &&
    (!favoritesOpen || favoriteIds.has(image._id)));
}

export function faceMatchesBySet<T extends GalleryItem>(matches: readonly T[] | null) {
  const counts = new Map<string, number>();
  for (const image of matches ?? []) {
    const id = image.setId || "highlights";
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
