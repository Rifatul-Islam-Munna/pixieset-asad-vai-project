export type FaceIndexProgress = {
  collectionId: string;
  status: "preparing" | "queued" | "processing" | "completed" | "";
  requestedAt?: string;
  model?: string;
  totalImages: number;
  indexedImages: number;
  missingImages: number;
  retryingImages: number;
  failedImages: number;
  skippedImages?: number;
  indexing: boolean;
  lastIndexedAt?: string;
  sidebarCountsRevision?: string;
};

export function validFaceIndexProgress(value: unknown, collectionId: string): value is FaceIndexProgress {
  if (!value || typeof value !== "object") return false;
  const p = value as FaceIndexProgress;
  return p.collectionId === collectionId && ["", "preparing", "queued", "processing", "completed"].includes(p.status) &&
    typeof p.indexing === "boolean" &&
    [p.totalImages, p.indexedImages, p.missingImages, p.retryingImages, p.failedImages].every(n => Number.isSafeInteger(n) && n >= 0) &&
    (p.skippedImages === undefined || (Number.isSafeInteger(p.skippedImages) && p.skippedImages >= 0 && p.skippedImages <= p.missingImages)) &&
    p.indexedImages + p.missingImages === p.totalImages;
}

export function faceIndexPercentage(p: FaceIndexProgress) {
  return p.totalImages === 0 ? (p.indexing ? 0 : 100) : Math.floor(p.indexedImages / p.totalImages * 100);
}
