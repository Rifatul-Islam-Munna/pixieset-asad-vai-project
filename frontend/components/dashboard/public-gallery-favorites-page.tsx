"use client";

import { browserStorageReady, localStore, sessionStore } from "@/lib/browser-storage.mjs";

import { promptAction } from "@/lib/app-dialog";
import { startGalleryDownload, startSinglePhotoDownload, galleryDownloadNotice, openGalleryDownloadTab, closeGalleryDownloadTab } from "@/lib/gallery-download";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  Star,
  ImageIcon,
  Loader2,
  Mail,
  Printer,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { imageDisplayName } from "@/lib/image-display-name";
import { galleryLanguageCode } from "@/lib/gallery-language";
import { FallbackImage } from "@/components/ui/fallback-image";

type FavoritePageImage = {
  _id: string;
  url: string;
  thumbnailUrl?: string;
  originalName?: string;
  metadata?: Record<string, unknown>;
};

type FavoritePageCollection = {
  _id: string;
  name: string;
  slug?: string;
  coverImage?: string;
  eventDate?: string;
  images?: FavoritePageImage[];
  settings?: {
    general?: { language?: string; emailRegistration?: boolean | string };
    favorite?: { autoShareToPrintShop?: boolean };
    access?: { emailRequired?: boolean; pinRequired?: boolean; email?: string };
    download?: { downloadPin?: boolean | string; restrictDownloads?: boolean | string; limitDownloads?: boolean | string; limitPinUsage?: string | number; singlePhotoDownloadEmailTracking?: boolean | string };
  };
};

type StoredFavorites = {
  collectionFavorited: boolean;
  imageIds: string[];
};

export function PublicGalleryFavoritesPage({
  name,
  galary,
  collection,
}: {
  name: string;
  galary: string;
  collection: FavoritePageCollection;
}) {
  const galleryPath = `/${encodeURIComponent(galary)}`;
  const storageKey = `pixieset-public-favorites:${collection._id || collection.slug || galary}`;
  const images = useMemo(() => collection.images ?? [], [collection.images]);
  const [loaded, setLoaded] = useState(false);
  const [email, setEmail] = useState("");
  const [collectionFavorited, setCollectionFavorited] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [zipBusy, setZipBusy] = useState(false);
  const [printShopBusy, setPrintShopBusy] = useState(false);
  const [submittedSignature, setSubmittedSignature] = useState("");
  const [notice, setNotice] = useState("");
  const [readyDownloadUrl, setReadyDownloadUrl] = useState("");
  const language = galleryLanguageCode(collection.settings?.general?.language);

  const favoriteImages = useMemo(
    () => images.filter((image) => favoriteIds.has(image._id)),
    [favoriteIds, images],
  );
  const printShopHandoffEnabled = Boolean(collection.settings?.favorite?.autoShareToPrintShop);
  const favoriteSignature = useMemo(
    () => Array.from(favoriteIds).sort().join("|"),
    [favoriteIds],
  );
  const submissionStorageKey = `pixieset-print-shop-submission:${collection._id || collection.slug || galary}`;

  useEffect(() => {
    let active = true;
    void browserStorageReady().then(() => {
      if (!active) return;
      setEmail(localStore.getItem("pixieset-favorite-email") || "");
      setSubmittedSignature(localStore.getItem(submissionStorageKey) || "");
      try {
        const stored = JSON.parse(localStore.getItem(storageKey) || "null") as StoredFavorites | null;
        const ids = new Set(Array.isArray(stored?.imageIds) ? stored.imageIds.filter((id) => typeof id === "string") : []);
        setCollectionFavorited(Boolean(stored?.collectionFavorited));
        setFavoriteIds(ids);
        setSelectedIds(new Set());
      } catch {
        localStore.removeItem(storageKey);
      } finally {
        setLoaded(true);
      }
    });
    return () => { active = false; };
  }, [storageKey, submissionStorageKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const persist = (collectionValue: boolean, ids: Set<string>) => {
    localStore.setItem(storageKey, JSON.stringify({
      collectionFavorited: collectionValue,
      imageIds: Array.from(ids),
    } satisfies StoredFavorites));
  };

  const removePhoto = (imageId: string) => {
    const nextFavorites = new Set(favoriteIds);
    nextFavorites.delete(imageId);
    const nextSelected = new Set(selectedIds);
    nextSelected.delete(imageId);
    setFavoriteIds(nextFavorites);
    setSelectedIds(nextSelected);
    persist(collectionFavorited, nextFavorites);
    setNotice("Photo removed from My Favorites");
  };

  const removeCollection = () => {
    setCollectionFavorited(false);
    persist(false, favoriteIds);
    setNotice("Collection removed from My Favorites");
  };

  const toggleSelected = (imageId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(imageId)) next.delete(imageId);
      else next.add(imageId);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(favoriteImages.map((image) => image._id)));
  const clearSelection = () => setSelectedIds(new Set());

  const ensureDownloadEmail = async () => {
    let clientEmail = (localStore.getItem("pixieset-download-email") || email || "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(clientEmail)) {
      clientEmail = (await promptAction("Where should we email your secure download link?", clientEmail))?.trim().toLowerCase() || "";
    }
    if (!/^\S+@\S+\.\S+$/.test(clientEmail)) {
      setNotice("A valid email is required for downloads");
      return "";
    }
    setEmail(clientEmail);
    localStore.setItem("pixieset-download-email", clientEmail);
    localStore.setItem("pixieset-favorite-email", clientEmail);
    return clientEmail;
  };

  const requestDownload = async (scope: "single" | "favorites", imageIds: string[]) => {
    const settings = collection.settings;
    const enabled = (value: unknown) => value === true || ["true", "1", "yes", "on", "enabled"].includes(String(value ?? "").toLowerCase());
    const requiresEmail = scope === "favorites" || settings?.access?.emailRequired ||
      (!settings?.access?.pinRequired && enabled(settings?.general?.emailRegistration)) ||
      enabled(settings?.download?.restrictDownloads) ||
      (enabled(settings?.download?.limitDownloads) && Number(settings?.download?.limitPinUsage) > 0);
    const accessEmail = settings?.access?.email || localStore.getItem("collection-access-email:" + galary) || "";
    const clientEmail = requiresEmail
      ? accessEmail || await ensureDownloadEmail()
      : enabled(settings?.download?.singlePhotoDownloadEmailTracking) ? email : "";
    if (requiresEmail && !clientEmail) return null;
    let downloadPin = "";
    if (enabled(settings?.download?.downloadPin)) {
      downloadPin = (await promptAction("Enter the download PIN", ""))?.trim() || "";
      if (!downloadPin) return null;
    }
    const apiBase = process.env.NEXT_PUBLIC_BASE_URL || "https://ai-photo-book-moment-backend.wrtsxa.easypanel.host";
    const pin = sessionStore.getItem(`collection-access-pin:${galary}`) || "";
    const response = await fetch(`${apiBase}/public/collections/${encodeURIComponent(collection.slug || galary)}/download-request?siteSlug=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: clientEmail, scope, imageIds, pin: pin || undefined, downloadPin: downloadPin || undefined }),
      cache: "no-store",
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    if (!response?.ok) throw new Error(payload?.message || "Download request failed");
    return payload?.data;
  };

  const downloadOne = async (image: FavoritePageImage, _index: number) => {
    void _index;
    if (zipBusy) return;
    setZipBusy(true);
    try {
      const data = await requestDownload("single", [image._id]);
      if (!data) return;
      if (data.directDownload) {
        startSinglePhotoDownload(data.downloadUrl, data.filename);
      } else {
        setReadyDownloadUrl(data.downloadUrl || "");
        startGalleryDownload(data.downloadUrl);
      }
      setNotice(galleryDownloadNotice(data.emailStatus));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Download request failed");
    } finally {
      setZipBusy(false);
    }
  };

  const downloadSelected = async () => {
    const selectedIdSnapshot = new Set(selectedIds);
    const selected = images.filter((image) => favoriteIds.has(image._id) && selectedIdSnapshot.has(image._id));
    if (!selected.length || zipBusy) return;
    setZipBusy(true);
    const downloadTab = openGalleryDownloadTab();
    try {
      const data = await requestDownload("favorites", selected.map((image) => image._id));
      if (!data) {
        closeGalleryDownloadTab(downloadTab);
        return;
      }
      setReadyDownloadUrl(data.downloadUrl || "");
      startGalleryDownload(data.downloadUrl, downloadTab);
      setNotice(galleryDownloadNotice(data.emailStatus));
    } catch (error) {
      closeGalleryDownloadTab(downloadTab);
      setNotice(error instanceof Error ? error.message : "Download request failed");
    } finally {
      setZipBusy(false);
    }
  };


  const finishAndSendToPrintShop = async () => {
    if (!printShopHandoffEnabled || printShopBusy || !favoriteIds.size) return;
    let clientEmail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(clientEmail)) {
      clientEmail = (await promptAction("Enter the email used for your favorites", clientEmail))?.trim().toLowerCase() || "";
    }
    if (!/^\S+@\S+\.\S+$/.test(clientEmail)) {
      setNotice("A valid email is required to finish the selection");
      return;
    }
    if (clientEmail !== email) {
      setEmail(clientEmail);
      localStore.setItem("pixieset-favorite-email", clientEmail);
    }
    setPrintShopBusy(true);
    try {
      const response = await fetch(
        `/api/public/collections/${encodeURIComponent(collection.slug || galary)}/favorite-submission?siteSlug=${encodeURIComponent(name)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: clientEmail, imageIds: Array.from(favoriteIds) }),
          cache: "no-store",
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message || "Could not send the favorite selection");
      if (!payload?.data?.sent) {
        throw new Error(payload?.data?.reason === "SMTP_NOT_CONFIGURED" ? "Print shop email delivery is not configured yet" : "Print shop email could not be sent");
      }
      localStore.setItem(submissionStorageKey, favoriteSignature);
      setSubmittedSignature(favoriteSignature);
      setNotice(`Sent ${payload.data.requestedCount ?? favoriteIds.size} favorite photo${(payload.data.requestedCount ?? favoriteIds.size) === 1 ? "" : "s"} to the print shop`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not send the favorite selection");
    } finally {
      setPrintShopBusy(false);
    }
  };

  if (!loaded) {
    return <main data-gallery-language={language} className="flex min-h-screen items-center justify-center bg-[#f5f5f2]"><Loader2 className="size-7 animate-spin" /></main>;
  }

  return (
    <main
      className="min-h-screen bg-[#f5f5f2] text-[#202326]"
      data-gallery-language={language}
      lang={language}
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8 lg:px-12">
          <Link href={galleryPath} className="inline-flex items-center gap-2 text-sm font-bold"><ArrowLeft className="size-4" />Back to gallery</Link>
          <div className="flex items-center gap-2 text-xs text-[#777]">{email && <><Mail className="size-3.5" />{email}</>}</div>
        </div>
      </header>

      <section className="mx-auto max-w-[1500px] px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#16a894]">My Favorites</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{collection.name}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#687078]">Review the photos saved on this device, open any photo back inside the original gallery, or download individual images and a selected ZIP.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={galleryPath} className="inline-flex h-11 items-center gap-2 border bg-white px-5 text-sm font-bold"><ExternalLink className="size-4" />Go to collection</Link>
            <button onClick={downloadSelected} disabled={!selectedIds.size || zipBusy} className="inline-flex h-11 items-center gap-2 bg-[#202326] px-5 text-sm font-bold text-white disabled:opacity-40">{zipBusy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}Download selected ({selectedIds.size})</button>
            {printShopHandoffEnabled && (
              <button onClick={() => void finishAndSendToPrintShop()} disabled={!favoriteIds.size || printShopBusy || (Boolean(favoriteSignature) && submittedSignature === favoriteSignature)} className="inline-flex h-11 items-center gap-2 bg-[#6337d8] px-5 text-sm font-bold text-white disabled:opacity-45">
                {printShopBusy ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-4" />}
                {favoriteSignature && submittedSignature === favoriteSignature ? "Sent to print shop" : `Finish & send (${favoriteIds.size})`}
              </button>
            )}
          </div>
        </div>

        {printShopHandoffEnabled && (
          <div className="mt-6 flex items-start gap-3 border border-[#6337d8]/20 bg-[#f6f2ff] p-4 text-sm leading-6 text-[#4f3b84]">
            <Printer className="mt-0.5 size-5 shrink-0" />
            <span>When your favorites are final, use <strong>Finish & send</strong>. The print shop receives your requested photo numbers plus the available files automatically.</span>
          </div>
        )}

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <Stat label="Favorite photos" value={String(favoriteImages.length)} />
          <Stat label="Selected" value={String(selectedIds.size)} />
          <Stat label="Collection saved" value={collectionFavorited ? "Yes" : "No"} />
        </div>

        {collectionFavorited && (
          <div className="mt-8 flex flex-col gap-5 border bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-center gap-4">
              <span className="flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-500"><Star className="size-5 fill-current" /></span>
              <div><p className="font-semibold">Entire collection is saved</p><p className="mt-1 text-sm text-[#777]">Open the full gallery whenever you need to continue viewing or selecting photos.</p></div>
            </div>
            <div className="flex gap-2"><Link href={galleryPath} className="inline-flex h-10 items-center gap-2 border px-4 text-sm font-bold"><ExternalLink className="size-4" />Open collection</Link><button onClick={removeCollection} className="inline-flex size-10 items-center justify-center border text-red-600" aria-label="Remove collection favorite"><Trash2 className="size-4" /></button></div>
          </div>
        )}

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-b pb-4">
          <div><h2 className="text-xl font-semibold">Favorite photos</h2><p className="mt-1 text-sm text-[#777]">Select photos for a ZIP or manage them one at a time.</p></div>
          <div className="flex gap-2"><button onClick={selectAll} className="h-9 border bg-white px-4 text-xs font-bold">Select all</button><button onClick={clearSelection} className="h-9 border bg-white px-4 text-xs font-bold">Clear</button></div>
        </div>

        {favoriteImages.length ? (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {favoriteImages.map((image, index) => {
              const selected = selectedIds.has(image._id);
              const photoPath = `${galleryPath}#photo-${encodeURIComponent(image._id)}`;
              return (
                <article key={image._id} className={cn("group overflow-hidden border bg-white transition", selected && "border-[#16a894] ring-2 ring-[#16a894]/20")}>
                  <div className="relative aspect-[4/3] overflow-hidden bg-[#e9e9e6]">
                    <FallbackImage src={imageSrc(image.thumbnailUrl || image.url)} fallbackSrc={imageSrc(image.url)} alt={imageDisplayName(image, `Favorite photo ${index + 1}`)} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]" />
                    <button onClick={() => toggleSelected(image._id)} className={cn("absolute left-3 top-3 flex size-9 items-center justify-center rounded-full border shadow", selected ? "border-[#16a894] bg-[#16a894] text-white" : "border-white/70 bg-white/95")} aria-label={selected ? "Deselect photo" : "Select photo"}>{selected ? <Check className="size-4" /> : <span className="size-3 rounded-full border" />}</button>
                  </div>
                  <div className="p-4">
                    <p className="truncate text-sm font-semibold">{imageDisplayName(image, `Favorite photo ${index + 1}`)}</p>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <Link href={photoPath} className="inline-flex h-10 items-center justify-center gap-2 border text-xs font-bold"><ImageIcon className="size-4" />Open in gallery</Link>
                      <button onClick={() => void downloadOne(image, index)} className="inline-flex h-10 items-center justify-center gap-2 bg-[#202326] text-xs font-bold text-white"><Download className="size-4" />Download</button>
                    </div>
                    <button onClick={() => removePhoto(image._id)} className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 text-xs font-bold text-red-600 hover:bg-red-50"><Trash2 className="size-4" />Remove from favorites</button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 border border-dashed bg-white px-6 py-20 text-center">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#f2f2f0]"><Star className="size-6 text-[#999]" /></span>
            <h3 className="mt-5 text-xl font-semibold">No favorite photos yet</h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#777]">Return to the collection and use the heart button on any image. Your selections will appear here automatically.</p>
            <Link href={galleryPath} className="mt-6 inline-flex h-11 items-center gap-2 bg-[#202326] px-5 text-sm font-bold text-white"><ExternalLink className="size-4" />Browse collection</Link>
          </div>
        )}
      </section>

      {readyDownloadUrl && <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-white px-5 py-3 text-black shadow-xl"><a href={readyDownloadUrl} rel="noreferrer" className="font-semibold underline">Download again (valid 24 hours)</a><button type="button" onClick={() => setReadyDownloadUrl("")} aria-label="Dismiss download link">&times;</button></div>}
      {notice && <div className="fixed bottom-5 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-black px-5 py-3 text-center text-sm font-semibold text-white shadow-xl">{notice}</div>}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="border bg-white p-5"><p className="text-xs font-bold uppercase tracking-[0.15em] text-[#888]">{label}</p><p className="mt-3 text-2xl font-semibold">{value}</p></div>;
}

function imageSrc(url?: string) {
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  return url.startsWith("/") ? `${baseUrl}${url}` : url;
}

