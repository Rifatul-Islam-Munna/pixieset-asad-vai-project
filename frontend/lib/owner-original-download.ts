"use client";

/** The preview URL is never used to download an original. */
export async function downloadOwnerOriginal(collectionId: string, imageId: string) {
  const response = await fetch(
    "/api/collections/" + encodeURIComponent(collectionId) + "/images/" +
      encodeURIComponent(imageId) + "/original-download",
    { cache: "no-store" },
  );
  const payload = await response.json().catch(() => null);
  const file = payload?.data;
  if (!response.ok || typeof file?.url !== "string" || !file.url) {
    throw new Error(typeof payload?.message === "string" ? payload.message : "Original download failed.");
  }
  const link = document.createElement("a");
  link.href = file.url;
  link.download = file.name || "photo";
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
