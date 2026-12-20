type ProductImagesInput = { images?: unknown; previewImages?: unknown };

/** Studio uploads are authoritative, including an intentionally empty cover list. */
export function productCoverImages(input: ProductImagesInput): string[] {
  const source = Array.isArray(input.images) ? input.images
    : Array.isArray(input.previewImages) ? input.previewImages : [];
  return source.filter((image): image is string => typeof image === 'string' && image.trim().length > 0)
    .map((image) => image.trim());
}

/** Keep the older alias readable without allowing it to override a Studio edit. */
export function productImagePatch(input: ProductImagesInput) {
  if (!Array.isArray(input.images) && !Array.isArray(input.previewImages)) return {};
  const covers = productCoverImages(input);
  return { images: covers, previewImages: [...covers] };
}
