import { NotFoundException } from '@nestjs/common';

export function resolveCollectionDownloadSource(image: any, preferThumbnails = false) {
  const filename = String(image.originalFilename || image.originalName || image.filename || 'photo').split(/[\\/]/).pop() || 'photo';
  const metadata = image.metadata ?? {};
  if (!preferThumbnails) {
    const directKey = String(metadata.directUploadObjectKey ?? '').trim();
    const originalKey = String(image.originalObjectKey ?? '').trim() ||
      (/^(private-direct\/|direct\/|originals\/)/.test(directKey) ? directKey : '');
    if (originalKey) {
      return { reference: originalKey, filename, privateObject: !originalKey.startsWith('direct/') };
    }
    const url = String(image.url ?? '').trim();
    if (/^original-(imagor|imgproxy)$/.test(String(metadata.storageMode ?? '')) ||
        Object.values(metadata.imageCache?.urls ?? {}).includes(url)) {
      throw new NotFoundException('The original photo is unavailable. Please contact the gallery owner.');
    }
  }
  const reference = String(preferThumbnails
    ? metadata.imageCache?.urls?.small || image.thumbnailUrl || image.url || ''
    : image.url || '').trim();
  if (!reference) throw new NotFoundException('The photo is unavailable.');
  const extension = reference.split(/[?#]/)[0].match(/\.(avif|webp|png|jpe?g)$/i)?.[0];
  const downloadName = extension ? filename.replace(/\.[^.]+$/, '') + extension : filename;
  return { reference, filename: downloadName, privateObject: false };
}
