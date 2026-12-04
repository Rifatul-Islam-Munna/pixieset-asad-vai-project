export function photoPreviewNeighbors<T extends { _id: string }>(items: readonly T[], activeId: string) {
  const index = items.findIndex((item) => item._id === activeId);
  return {
    index,
    previous: index > 0 ? items[index - 1] : undefined,
    next: index >= 0 ? items[index + 1] : undefined,
  };
}
