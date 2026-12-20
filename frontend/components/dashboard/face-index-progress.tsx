"use client";

import { faceIndexPercentage, type FaceIndexProgress } from "@/lib/face-index-progress";

export function FaceIndexProgressBar({ progress, stale = false, scanned = false }: { progress: FaceIndexProgress; stale?: boolean; scanned?: boolean }) {
  const percent = faceIndexPercentage(progress);
  const skipped = progress.skippedImages ?? 0;
  return <div className="space-y-2" aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#555]">
      <span>{progress.indexedImages.toLocaleString()} / {progress.totalImages.toLocaleString()} photos {scanned ? "scanned" : "indexed"}</span>
      <span>{percent}%</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-black/10" role="progressbar" aria-label="Face indexing progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-[#6337d8] transition-[width] duration-300" style={{width: percent + "%"}} />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#777]">
      <span>{progress.status === "preparing" ? "Preparing re-index..." : progress.indexing ? progress.status === "queued" ? "Waiting for indexing worker" : "Indexing photos" : skipped > 0 ? "Finished with skipped photos" : "Indexing complete"}</span>
      <span>{Math.max(0, progress.missingImages - skipped).toLocaleString()} remaining</span>
    </div>
    {progress.status === "queued" && <p className="text-xs leading-5 text-[#777]">This gallery is queued. The worker may be scanning another gallery; no photos from this job have finished yet.</p>}
    {progress.lastIndexedAt && <p className="text-xs text-[#777]">Last saved photo: {new Date(progress.lastIndexedAt).toLocaleTimeString()}</p>}
    {skipped > 0 && <p className="text-xs text-amber-700">{skipped.toLocaleString()} photos skipped because they exceed the safe image size. They can be indexed after a resized preview is available.</p>}
    {progress.failedImages > 0 && <p className="text-xs text-amber-700">{progress.failedImages.toLocaleString()} photos have had an indexing error and are not yet indexed.</p>}
    {progress.retryingImages > 0 && <p className="text-xs text-amber-700">{progress.retryingImages.toLocaleString()} photos awaiting retry.</p>}
    {stale && <p className="text-xs text-amber-700">Progress connection interrupted. Retrying; last confirmed counts shown.</p>}
  </div>;
}
