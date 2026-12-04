"use client";

import { promptAction } from "@/lib/app-dialog";
import { startGalleryDownload, startSinglePhotoDownload, galleryDownloadNotice, openGalleryDownloadTab, closeGalleryDownloadTab } from "@/lib/gallery-download";
import { downloadClientZip, reserveClientZipDestination } from "@/lib/client-zip-download";
import { downloadOwnerOriginal } from "@/lib/owner-original-download";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Masonry, { ResponsiveMasonry } from "react-responsive-masonry";
import { Camera, Check, ChevronLeft, ChevronRight, Copy, Download, Ellipsis, EyeOff, Loader2, Lock, Play, Printer, Search, Share2, ShoppingBag, Star, X } from "lucide-react";

import { CoverPreview } from "@/components/dashboard/cover-designs";
import { ScreenCaptureGuard } from "@/components/privacy/screen-capture-guard";
import { ProgressivePhotoPreview } from "@/components/ui/progressive-photo-preview";
import { PhotoViewerArrows } from "@/components/ui/photo-viewer-arrows";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useDashboardStore, type PresetDesignSettings, type PresetDownloadSettings } from "@/lib/dashboard-store";
import { galleryLanguageCode } from "@/lib/gallery-language";
import { resolveGalleryFontFamily } from "@/lib/gallery-fonts";
import { galleryGridDensity } from "@/lib/gallery-grid-density";
import { resolveCoverSmallTitle } from "@/lib/cover-small-title";
import type { BrandSettings } from "@/lib/home-cms";
import { cn } from "@/lib/utils";
import { imageDisplayName } from "@/lib/image-display-name";
import {
  ImageWatermarkOverlay,
  type ImageWatermark,
} from "@/components/ui/image-watermark-overlay";
import { usePublicGalleryFavorites } from "./public-gallery-favorites";
import { PublicFaceOption } from "./public-face-option";
import { galleryFaceView, faceMatchesBySet } from "@/lib/gallery-face-filter";
import { FaceIndexProgressBar } from "./face-index-progress";
import { validFaceIndexProgress, type FaceIndexProgress } from "@/lib/face-index-progress";

type PublicImage = {
  _id: string;
  setId?: string;
  url: string;
  thumbnailUrl?: string;
  fallbackUrl?: string;
  fallbackThumbnailUrl?: string;
  fallbackWatermarked?: boolean;
  watermarked?: boolean;
  responsive?: {
    small?: string;
    medium?: string;
    large?: string;
  };
  blurDataUrl?: string;
  originalName?: string;
  sizeBytes?: number;
  mimetype?: string;
  mediaType?: "image" | "video";
  faceScore?: number;
  width?: number;
  height?: number;
  watermark?: ImageWatermark;
  metadata?: {
    filename?: string;
    fileTitle?: string;
    title?: string;
    description?: string;
    caption?: string;
  };
};

type PublicFace = {
  id: string;
  reference: string;
  label: string;
  imageId?: string;
  imageUrl?: string;
  box?: { x: number; y: number; width: number; height: number };
  photoCount: number;
};


type PublicCollection = {
  _id: string;
  ownerPreview?: boolean;
  previewInitialSetId?: string;
  name: string;
  slug?: string;
  eventDate?: string;
  coverImage?: string;
  sets?: Array<{ id: string; name: string }>;
  images?: PublicImage[];
  imagesPage?: { total: number; limit: number; offset: number; hasMore: boolean };
  design?: Partial<PresetDesignSettings>;
  branding?: Partial<BrandSettings>;
  settings?: {
    general?: {
      emailRegistration?: boolean | string;
      marketingSubscription?: boolean | string;
      galleryAssist?: boolean | string;
      slideshow?: boolean | string;
      slideshowSpeed?: "slow" | "regular" | "fast";
      slideshowAutoLoop?: boolean | string;
      socialSharing?: boolean | string;
      language?: string;
    };
    download?: Partial<PresetDownloadSettings>;
    favorite?: { favoritePhotos?: boolean; favoriteNotes?: boolean; maxFavorites?: string; description?: string; autoShareToPrintShop?: boolean };
    store?: { storeStatus?: boolean; enabled?: boolean; printRequestsEnabled?: boolean; showPrintStoreNav?: boolean; showBuyPhotoButton?: boolean };
    access?: { emailRequired?: boolean; emailAuthorized?: boolean; emailStatus?: string; email?: string; pinRequired?: boolean; pinAuthorized?: boolean };
  };
  preferences?: {
    filenameDisplay?: "show" | "hide";
    searchEngineVisibility?: "homepage" | "all" | "hidden";
    sharpeningLevel?: "optimal" | "low" | "high";
    rawPhotoSupport?: boolean;
    termsOfService?: string;
    privacyPolicy?: string;
  };
  planCapabilities?: {
    aiFaceSearch?: boolean;
    advancedFaceSearch?: boolean;
    downloads?: boolean;
    store?: boolean;
  };
  marketing?: {
    optIn?: {
      emailRegistration?: boolean;
      storeCheckout?: boolean;
      download?: boolean;
      favoriteSignIn?: boolean;
    };
    popup?: {
      enabled?: boolean;
      title?: string;
      body?: string;
      button?: string;
      imageUrl?: string;
    };
  };
};

const PUBLIC_GALLERY_PAGE_SIZE = 20;

const fallbackPhotos = [
  "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=900&q=80",
  "https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=900&q=80",
  "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=80",
];

const themeMap = {
  Light: ["#ffffff", "#111111", "#555555"],
  White: ["#ffffff", "#111111", "#555555"],
  Gold: ["#fffdf8", "#2a241b", "#a99167"],
  Rose: ["#fbf7f6", "#2d2020", "#a9807c"],
  Terracotta: ["#fbf8f5", "#352018", "#aa7b60"],
  Sand: ["#f5f3f1", "#2f2924", "#9f8f82"],
  Olive: ["#f3f4f0", "#24261b", "#96977a"],
} as const;

const typeMap = {
  Sans: "Arial, sans-serif",
  Serif: "Georgia, serif",
  Modern: "Helvetica, sans-serif",
  Timeless: "Times New Roman, serif",
  Bold: "Arial Black, sans-serif",
  Subtle: "Helvetica, sans-serif",
  Classic: "Georgia, serif",
} as const;

const defaultDesign: PresetDesignSettings = {
  cover: "Center",
  coverSmallTitle: "Avery Studio",
  coverTitle: "Sarah & Daniel",
  coverDate: "June 14, 2026",
  coverButtonText: "View Gallery",
  showCoverSmallTitle: true,
  showCoverTitle: true,
  showCoverDate: true,
  showCoverButton: true,
  typography: "Classic",
  customFontName: "",
  customFontDataUrl: "",
  coverSmallTitleFontSizePx: 12,
  coverTitleFontSizePx: 60,
  coverDateFontSizePx: 14,
  coverButtonFontSizePx: 12,
  galleryTitleFontSizePx: 16,
  galleryNavigationFontSizePx: 12,
  coverSmallTitleColor: "#ffffff",
  coverTitleColor: "#ffffff",
  coverDateColor: "#ffffff",
  coverButtonColor: "#ffffff",
  galleryTitleColor: "#202326",
  galleryNavigationColor: "#6b7280",
  logoRevealEnabled: false,
  logoRevealStyle: "scale",
  logoRevealDurationMs: 1800,
  logoRevealOncePerSession: true,
  coverMotion: "slow-zoom",
  coverAnimationPreset: "none",
  coverAnimationSpeed: 1,
  coverAnimations: {},
  coverParallaxEnabled: false,
  coverParallaxStrength: 36,
  galleryParallaxEnabled: false,
  galleryParallaxStrength: 36,
  color: "White",
  gridStyle: "Vertical",
  thumbnailSize: "Regular",
  gridSpacing: "Regular",
  gridColumns: 4,
  gridSpacingPx: 4,
  customAspectRatio: "natural",
  navigationStyle: "Icon Only",
};

const defaultDownload: PresetDownloadSettings = {
  photoDownload: true,
  galleryDownload: true,
  singlePhotoDownload: true,
  singlePhotoDownloadEmailTracking: true,
  restrictedSinglePhotoDownloadSize: false,
  highResolution: true,
  highResolutionSize: "3600px",
  webSize: true,
  webSizePx: "1024px",
  videoDownload: false,
  downloadPin: false,
  downloadPinCode: "1234",
  restrictDownloads: false,
  limitDownloads: false,
  limitPinUsage: "",
};

function responsiveGalleryFont(value: number | undefined, fallback: number, minimum: number, mobileCap: number) {
  const requested = Math.max(1, Number(value) || fallback);
  const minPx = Math.min(requested, minimum);
  const fluidTarget = Math.min(requested, mobileCap);
  return `clamp(${minPx}px, ${(fluidTarget / 7.68).toFixed(3)}vw, ${requested}px)`;
}

export function PublicGallery({
  name,
  galary,
  collection: initialCollection,
  visitorCode = "ANONYMOUS",
}: {
  name: string;
  galary: string;
  collection?: PublicCollection | null;
  visitorCode?: string;
}) {
  const [collection, setCollection] = useState(initialCollection);
  useEffect(() => setCollection(initialCollection), [initialCollection]);
  const initialSetId = String(
    initialCollection?.previewInitialSetId ??
      initialCollection?.sets?.[0]?.id ??
      "highlights",
  );
  const [loadedImages, setLoadedImages] = useState<PublicImage[]>(initialCollection?.images ?? []);
  const [setHasMoreById, setSetHasMoreById] = useState<Record<string, boolean>>(
    () => ({ [initialSetId]: Boolean(initialCollection?.imagesPage?.hasMore) }),
  );
  const [imagesLoadingMore, setImagesLoadingMore] = useState(false);
  const [loadingSetId, setLoadingSetId] = useState("");
  const loaderRef = useRef<HTMLDivElement | null>(null);
  const pageRequestRef = useRef(0);
  const pageLoadingRef = useRef(false);
  useEffect(() => {
    const firstSetId = String(
      initialCollection?.previewInitialSetId ??
        initialCollection?.sets?.[0]?.id ??
        "highlights",
    );
    setLoadedImages(initialCollection?.images ?? []);
    setSetHasMoreById({
      [firstSetId]: Boolean(initialCollection?.imagesPage?.hasMore),
    });
    pageRequestRef.current += 1;
    pageLoadingRef.current = false;
    setLoadingSetId("");
    setImagesLoadingMore(false);
  }, [initialCollection]);
  const fallbackPresetDesign = useDashboardStore((state) => state.presetDesign);
  const fallbackPresetDownload = useDashboardStore((state) => state.presetDownload);
  const fallbackPresetStore = useDashboardStore((state) => state.presetStore);
  const fallbackPresetGeneral = useDashboardStore((state) => state.presetGeneral);
  const ownerPreview = collection?.ownerPreview === true;
  const design = {
    ...defaultDesign,
    ...(collection?.design ?? fallbackPresetDesign),
  };
  const advancedCoverAnimationActive = Boolean(design.coverAnimationPreset && design.coverAnimationPreset !== "none");
  const [logoRevealVisible, setLogoRevealVisible] = useState(false);
  const [logoRevealLeaving, setLogoRevealLeaving] = useState(false);
  useEffect(() => {
    if (!design.logoRevealEnabled || ownerPreview) return;
    const storageKey = `gallery-logo-reveal:${collection?._id || galary}`;
    const oncePerSession = design.logoRevealOncePerSession !== false;
    if (oncePerSession && window.sessionStorage.getItem(storageKey) === "1") return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reducedMotion ? 450 : Math.min(6000, Math.max(900, Number(design.logoRevealDurationMs) || 1800));
    const showFrame = window.requestAnimationFrame(() => {
      setLogoRevealLeaving(false);
      setLogoRevealVisible(true);
      if (oncePerSession) window.sessionStorage.setItem(storageKey, "1");
    });
    const leaveTimer = window.setTimeout(() => setLogoRevealLeaving(true), Math.max(150, duration - (reducedMotion ? 150 : 420)));
    const hideTimer = window.setTimeout(() => setLogoRevealVisible(false), duration);
    return () => {
      window.cancelAnimationFrame(showFrame);
      window.clearTimeout(leaveTimer);
      window.clearTimeout(hideTimer);
    };
  }, [collection?._id, design.logoRevealDurationMs, design.logoRevealEnabled, design.logoRevealOncePerSession, galary, ownerPreview]);
  const navigationWithText = design.navigationStyle === "Icon & Text";
  const studioName = decodeRouteText(name);
  const aiFaceSearchEnabled = collection?.planCapabilities?.aiFaceSearch !== false;
  const advancedFaceSearchEnabled = collection?.planCapabilities?.advancedFaceSearch === true;
  const title = collection?.name ?? decodeRouteText(galary);
  design.coverTitle = coverTextOrDefault(design.coverTitle, title);
  design.coverSmallTitle = resolveCoverSmallTitle(
    design.coverSmallTitle,
    collection?.branding?.brandText || studioName,
  );
  design.coverDate = coverTextOrDefault(
    design.coverDate,
    collection?.eventDate ? formatPublicDate(collection.eventDate) : defaultDesign.coverDate
  );
  design.coverButtonText = coverTextOrDefault(design.coverButtonText, "View Gallery");
  const download = {
    ...defaultDownload,
    ...(collection ? (collection.settings?.download ?? {}) : fallbackPresetDownload),
  };
  const storeConfig = collection?.settings?.store;
  const paidStoreEnabled = Boolean(collection ? (storeConfig?.enabled || storeConfig?.storeStatus) : fallbackPresetStore.storeStatus);
  const printRequestsEnabled = Boolean(collection && storeConfig?.printRequestsEnabled);
  const storeStatus = Boolean(
    collection
      ? paidStoreEnabled && storeConfig?.showPrintStoreNav !== false
      : fallbackPresetStore.showPrintStoreNav ?? fallbackPresetStore.storeStatus,
  );
  const showBuyPhotoButton = Boolean(paidStoreEnabled && storeConfig?.showBuyPhotoButton !== false);
  const showPrintRequestButton = printRequestsEnabled;
  const generalSettings = collection?.settings?.general ?? fallbackPresetGeneral;
  const slideshowEnabled = collection
    ? boolSetting(generalSettings.slideshow ?? true)
    : boolSetting(fallbackPresetGeneral.slideshow);
  const slideshowSpeed = (generalSettings.slideshowSpeed ?? "regular") as "slow" | "regular" | "fast";
  const slideshowDelay = slideshowSpeed === "slow" ? 5200 : slideshowSpeed === "fast" ? 1800 : 3200;
  const slideshowAutoLoop = boolSetting(generalSettings.slideshowAutoLoop ?? true);
  const socialSharingEnabled = boolSetting(generalSettings.socialSharing ?? true);
  const galleryAssistEnabled = boolSetting(generalSettings.galleryAssist);
  const emailRegistrationEnabled = !ownerPreview && boolSetting(generalSettings.emailRegistration);
  const marketingSubscriptionEnabled = !ownerPreview && boolSetting(
    generalSettings.marketingSubscription ?? true,
  );
  const marketing = collection?.marketing ?? {};
  const marketingOptIn = marketing.optIn ?? {};
  const marketingPopup = marketing.popup ?? {};
  const marketingEmailRegistrationEnabled = marketingOptIn.emailRegistration !== false;
  const showEmailRegistrationMarketingOptIn = Boolean(
    emailRegistrationEnabled &&
      marketingSubscriptionEnabled &&
      marketingEmailRegistrationEnabled,
  );
  const marketingPopupEnabled = marketingPopup.enabled !== false;
  const maxDownloads = boolSetting(download.limitDownloads) ? Number(download.limitPinUsage) || 0 : 0;
  const images: PublicImage[] = collection
    ? loadedImages
    : fallbackPhotos.map((url, index) => ({ _id: `sample-${index}`, url }));
  const collectionCoverImage = collection?.coverImage;
  const coverMatch = collectionCoverImage
    ? images.find((image) => imageSrc(image.url) === imageSrc(collectionCoverImage))
    : null;
  const coverImage = collectionCoverImage
    ? { ...(coverMatch ?? {}), _id: coverMatch?._id ?? "cover-photo", url: collectionCoverImage, originalName: coverMatch?.originalName ?? "Cover photo" }
    : null;
  const galleryImages = coverImage
    ? [coverImage, ...images.filter((image) => imageSrc(image.url) !== imageSrc(coverImage.url))]
    : images;
  const gallerySets = useMemo(() => {
    const seen = new Set<string>();
    const unique = (collection?.sets ?? []).filter((set) => {
      const id = String(set?.id ?? "").trim();
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    }).map((set) =>
      set.id === "highlights" && set.name === "Highlights"
        ? { ...set, name: "Featured" }
        : set,
    );

    // Legacy galleries can contain valid images whose setId is missing from the
    // current collection.sets array. Never hide those photos in preview.
    for (const image of images) {
      const id = imageSetId(image);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      unique.push({
        id,
        name: id === "highlights" ? "Featured" : "Photos",
      });
    }

    return unique.length ? unique : [{ id: "highlights", name: "Featured" }];
  }, [collection?.sets, images]);
  const showSetTabs = gallerySets.length > 0;
  const coverPhoto = imageSrc(collection?.coverImage || images.find((image) => !isVideo(image))?.url || "");
  const coverMediaType = coverMatch?.mediaType ?? design.coverMediaType;
  const [activeSetId, setActiveSetId] = useState(
    () => initialCollection?.previewInitialSetId ?? gallerySets[0]?.id ?? "highlights",
  );
  const manualSetSelectionRef = useRef(false);
  const autoProbedEmptySetsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    manualSetSelectionRef.current = false;
    autoProbedEmptySetsRef.current = new Set();
    faceSearchInFlightRef.current?.abort();
    faceSearchInFlightRef.current = null;
    faceListInFlightRef.current?.abort();
    faceListInFlightRef.current = null;
    setFaceResults(null);
    setSelectedFace(null);
    lastFaceSearchRef.current = null;
    setFaceScope(null);
    setFaceMatchThreshold(null);
    setFaces([]);
    facePageCursorRef.current = undefined;
    faceProgressRef.current = null;
    setFacePageCursor(undefined);
    setFaceNextCursor(null);
    setFaceLegacyLimited(false);
    setFaceMinPhotos(2);
    setFaceProgress(null);
    setFaceProgressStale(false);
    setFaceReady(true);
    setFaceError("");
    setFaceBusy(false);
    setFaceListLoading(false);
    return () => {
      faceSearchInFlightRef.current?.abort();
      faceSearchInFlightRef.current = null;
      faceListInFlightRef.current?.abort();
      faceListInFlightRef.current = null;
    };
  }, [collection?._id]);
  const [activeImage, setActiveImage] = useState<PublicImage | null>(null);
  const [enteredPin, setEnteredPin] = useState("");
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [downloadCount, setDownloadCount] = useState(0);
  const [visitorEmail, setVisitorEmail] = useState("");
  const [visitorEmailSaved, setVisitorEmailSaved] = useState(false);
  const [visitorMarketingOptIn, setVisitorMarketingOptIn] = useState(false);
  const [downloadMarketingOptIn, setDownloadMarketingOptIn] = useState(true);
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupEmail, setPopupEmail] = useState("");
  const [privateImageIds, setPrivateImageIds] = useState<Set<string>>(() => new Set());
  const [privateImageBusy, setPrivateImageBusy] = useState("");
  const [zipDownloading, setZipDownloading] = useState(false);
  const [downloadScopeOpen, setDownloadScopeOpen] = useState(false);
  const [zipStage, setZipStage] = useState("Preparing your photos");
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceError, setFaceError] = useState("");
  const [faceResults, setFaceResults] = useState<PublicImage[] | null>(null);
  const [selectedFace, setSelectedFace] = useState<PublicFace | null>(null);
  // null means every set; this is a view scope, not a new search.
  const [faceScope, setFaceScope] = useState<string | null>(null);
  const faceFilterActive = faceResults !== null;
  const matchesBySet = useMemo(() => faceMatchesBySet(faceResults), [faceResults]);
  const [faceMatchThreshold, setFaceMatchThreshold] = useState<number | null>(null);
  const faceSearchInFlightRef = useRef<AbortController | null>(null);
  const lastFaceSearchRef = useRef<{ selection: string; progress: string; startedAt: number } | null>(null);
  const faceListInFlightRef = useRef<AbortController | null>(null);
  const [faceListLoading, setFaceListLoading] = useState(false);
  const [faces, setFaces] = useState<PublicFace[]>([]);
  const faceGridRef = useRef<HTMLDivElement>(null);
  const verifiedCountsRef = useRef(new Map<string, number>());
  const [verifiedCounts, setVerifiedCounts] = useState<Record<string, number>>({});
  const facePageCursorRef = useRef<string | undefined>(undefined);
  const [facePageCursor, setFacePageCursor] = useState<string | undefined>(undefined);
  const [faceNextCursor, setFaceNextCursor] = useState<string | null>(null);
  const [faceLegacyLimited, setFaceLegacyLimited] = useState(false);
  const [faceMinPhotos, setFaceMinPhotos] = useState(2);
  const faceProgressRef = useRef<FaceIndexProgress | null>(null);
  const [faceReady, setFaceReady] = useState(true);
  const [faceProgress, setFaceProgress] = useState<FaceIndexProgress | null>(null);
  const [faceProgressStale, setFaceProgressStale] = useState(false);
  const facesIndexing = faceProgress?.indexing ?? true;
  const [faceSheetOpen, setFaceSheetOpen] = useState(false);
  // Count previews use the same gallery revision as the actual face filter.
  const faceCountRevision = JSON.stringify([collection?._id, faceProgress?.model, faceProgress?.requestedAt,
    faceProgress?.indexedImages, faceProgress?.lastIndexedAt, faceProgress?.indexing, faceProgress?.totalImages]);
  const [shareNotice, setShareNotice] = useState("");
  const [readyDownloadUrl, setReadyDownloadUrl] = useState("");
  const [shareTarget, setShareTarget] = useState<{
    title: string;
    text?: string;
    url: string;
    notice: string;
    kind: "photo" | "gallery";
  } | null>(null);
  const [slideshowIndex, setSlideshowIndex] = useState<number | null>(null);
  const [downloadEmail, setDownloadEmail] = useState("");
  const [downloadEmailDraft, setDownloadEmailDraft] = useState("");
  const [downloadEmailOpen, setDownloadEmailOpen] = useState(false);
  const [quickShareDownload, setQuickShareDownload] = useState<string | null>(null);
  const [pendingDownload, setPendingDownload] = useState<
    { type: "single"; photo: PublicImage; index: number } | { type: "all"; scope: "all" | "set" | "favorites" } | null
  >(null);
  const [accessEmail, setAccessEmail] = useState("");
  const [accessPin, setAccessPin] = useState("");
  const [accessReason, setAccessReason] = useState("");
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessNotice, setAccessNotice] = useState("");
  const accessSettings = collection?.settings?.access;
  const pinAccessLocked = Boolean(collection && accessSettings?.pinRequired && !accessSettings?.pinAuthorized);
  const emailAccessLocked = Boolean(
    collection &&
      !accessSettings?.pinRequired &&
      (accessSettings?.emailRequired || emailRegistrationEnabled) &&
      !accessSettings?.emailAuthorized,
  );
  const activeGalleryImages = showSetTabs
    ? galleryImages.filter((image) => imageSetId(image) === activeSetId)
    : galleryImages;
  const [bg, fg, accent] =
    themeMap[design.color as keyof typeof themeMap] ?? themeMap.Rose;
  const fallbackFontFamily =
    typeMap[design.typography as keyof typeof typeMap] ?? typeMap.Classic;
  const customFontName = design.customFontName?.trim();
  const fontFamily = resolveGalleryFontFamily(customFontName, fallbackFontFamily, Boolean(design.customFontDataUrl));
  const masonryGapPx = design.gridStyle === "Custom"
    ? Math.min(40, Math.max(0, Number(design.gridSpacingPx ?? 4)))
    : design.gridSpacing === "Large" ? 20 : 4;
  const photoGridDensity = galleryGridDensity(design.thumbnailSize);
  const customGridColumns = design.gridColumns === 2
    ? "grid grid-cols-1 sm:grid-cols-2"
    : design.gridColumns === 3
      ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
      : design.gridColumns === 5
        ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        : design.gridColumns === 6
          ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
          : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
  const customAspectClass = design.customAspectRatio === "portrait" ? "aspect-[4/5]"
    : design.customAspectRatio === "landscape" ? "aspect-[3/2]"
      : design.customAspectRatio === "square" ? "aspect-square" : "";
  const galleryLayout =
    design.gridStyle === "Art"
      ? "art"
      : design.gridStyle === "Horizontal"
        ? "classic"
        : design.gridStyle === "Custom" ? "custom" : "masonry";
  const tileImageSizes =
    galleryLayout === "art"
      ? "(max-width: 640px) 50vw, 50vw"
      : galleryLayout === "custom"
        ? design.gridColumns === 2
          ? "(max-width: 640px) 100vw, 50vw"
          : design.gridColumns === 3
            ? "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            : design.gridColumns === 5
              ? "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 20vw"
              : design.gridColumns === 6
                ? "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 17vw"
                : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
        : photoGridDensity.imageSizes;
  const photoDownloadsEnabled =
    quickShareDownload === "1"
      ? true
      : quickShareDownload === "0"
        ? false
        : boolSetting(download.photoDownload);
  const videoDownloadsEnabled = boolSetting(download.videoDownload);
  const galleryDownloadEnabled = download.galleryDownload !== false;
  const singlePhotoDownloadEnabled = download.singlePhotoDownload !== false;
  const preferences = collection?.preferences ?? {};
  const showFilenames =
    String(preferences.filenameDisplay ?? "show").toLowerCase() !== "hide";
  const sharpeningLevel = preferences.sharpeningLevel ?? "optimal";
  const favoriteSettings = collection?.settings?.favorite;
  const favoritesEnabled = favoriteSettings?.favoritePhotos !== false;
  const maxFavoriteCount = Number(favoriteSettings?.maxFavorites || 0);
  const favoriteTools = usePublicGalleryFavorites({
    collectionId: collection?._id,
    identifier: collection?.slug ?? galary,
    collectionTitle: title,
    images: galleryImages,
    enabled: favoritesEnabled,
    maxFavorites: maxFavoriteCount,
    marketingOptIn: marketingOptIn.favoriteSignIn,
    siteSlug: name,
  });
  const {
    favoriteImageIds,
    favoriteImageBusy,
    toggleImageFavorite,
    openFavorites,
  } = favoriteTools;
  const [favoritesPanelOpen, setFavoritesPanelOpen] = useState(false);
  const favoriteGalleryImages = useMemo(
    () => galleryImages.filter((image) => favoriteImageIds.has(image._id)),
    [favoriteImageIds, galleryImages],
  );
  const visibleImages = useMemo(() => [...galleryFaceView(
    faceResults, activeGalleryImages, favoriteGalleryImages, faceScope, favoritesPanelOpen, favoriteImageIds,
  )], [faceResults, activeGalleryImages, favoriteGalleryImages, faceScope, favoritesPanelOpen, favoriteImageIds]);
  const faceSetTabs = useMemo(() => {
    const tabs = [...gallerySets];
    const known = new Set(tabs.map(set => set.id));
    if (faceFilterActive) for (const id of matchesBySet.keys()) {
      if (!known.has(id)) tabs.push({ id, name: id === "highlights" ? "Featured" : "Photos" });
    }
    return tabs;
  }, [gallerySets, matchesBySet, faceFilterActive]);
  const activeSetLoadedCount = loadedImages.filter(
    (image) => imageSetId(image) === activeSetId,
  ).length;
  const activeSetHasMore =
    setHasMoreById[activeSetId] ??
    (activeSetLoadedCount === 0 && Boolean(collection));
  const activeSetLoading = loadingSetId === activeSetId;
  const canLoadMoreImages = Boolean(
    collection && !favoritesPanelOpen && !faceResults && activeSetHasMore,
  );
  const showInitialSetSkeleton = Boolean(
    activeSetLoading &&
      activeSetLoadedCount === 0 &&
      !favoritesPanelOpen &&
      !faceResults,
  );
  const slideshowImage = slideshowIndex === null ? null : visibleImages[slideshowIndex];
  const slideshowPosition = slideshowIndex ?? 0;
  const pinRequired = !ownerPreview && (photoDownloadsEnabled || videoDownloadsEnabled) && boolSetting(download.downloadPin);
  const pinOk = !pinRequired || enteredPin.trim() === String(download.downloadPinCode ?? "").trim();
  const limitOk = ownerPreview || !boolSetting(download.limitDownloads) || maxDownloads <= 0 || downloadCount < maxDownloads;
  const canDownloadPhoto = photoDownloadsEnabled && pinOk && limitOk;
  const canDownloadVideo = videoDownloadsEnabled && pinOk && limitOk;
  const canDownloadAll = canDownloadPhoto && galleryDownloadEnabled;
  const canDownloadSingle = canDownloadPhoto && singlePhotoDownloadEnabled;
  const canDownloadMedia = (photo: PublicImage) =>
    isVideo(photo) ? canDownloadVideo : canDownloadSingle;
  const requestPhotoDownload = (photo: PublicImage, index = 0) => {
    const mediaEnabled = isVideo(photo)
      ? videoDownloadsEnabled
      : photoDownloadsEnabled && singlePhotoDownloadEnabled;
    if (!mediaEnabled) {
      setShareNotice("Downloads are disabled for this gallery");
      return;
    }
    if (pinRequired && !pinOk) {
      setPinDialogOpen(true);
      return;
    }
    if (!limitOk) {
      setShareNotice("Download limit reached");
      return;
    }
    void downloadPhoto(photo, index);
  };
  const onDownload = () => setDownloadCount((count) => count + 1);
  const unlockDownloads = () => {
    setEnteredPin(pinDraft.trim());
    if (pinDraft.trim() === String(download.downloadPinCode ?? "").trim()) {
      setPinDialogOpen(false);
      setShareNotice("Downloads unlocked");
    }
  };
  const recordEmailRegistration = async (
    email: string,
    marketingAccepted: boolean,
    source: "email-registration" | "popup" | "download" | "favorite",
  ) => {
    const identifier = collection?.slug ?? galary;
    const response = await fetch(
      `/api/public/collections/${encodeURIComponent(identifier)}/email-registration?siteSlug=${encodeURIComponent(name)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          marketingOptIn: marketingAccepted,
          source,
        }),
      },
    );
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.message || "Email registration failed");
    return payload?.data;
  };

  const savedDownloadEmail = () => downloadEmail || window.localStorage.getItem("pixieset-download-email") || "";
  const openDownloadEmail = (pending: typeof pendingDownload) => {
    setDownloadEmailDraft(savedDownloadEmail());
    setPendingDownload(pending);
    setDownloadEmailOpen(true);
  };
  const persistDownloadEmail = (value: string) => {
    const email = value.trim().toLowerCase();
    if (!email.includes("@")) return "";
    setDownloadEmail(email);
    window.localStorage.setItem("pixieset-download-email", email);
    return email;
  };
  const submitDownloadEmail = () => {
    const email = persistDownloadEmail(downloadEmailDraft);
    if (!email) {
      setShareNotice("Email is required before download");
      return;
    }
    if (marketingOptIn.download && downloadMarketingOptIn) {
      void recordEmailRegistration(email, true, "download").catch(() => null);
    }
    const pending = pendingDownload;
    setDownloadEmailOpen(false);
    setPendingDownload(null);
    if (pending?.type === "single") void downloadPhoto(pending.photo, pending.index, email);
    if (pending?.type === "all") void downloadAllImages(email, pending.scope);
  };
  const ensureDownloadEmail = (pending: typeof pendingDownload, emailOverride = "") => {
    const existing = emailOverride || accessSettings?.email || savedDownloadEmail();
    if (!existing.trim() || !existing.includes("@")) {
      openDownloadEmail(pending);
      return "";
    }
    return persistDownloadEmail(existing);
  };
  const requestDownloadDelivery = async (
    email: string,
    scope: "single" | "set" | "favorites" | "all",
    imageIds?: string[],
  ) => {
    const identifier = collection?.slug ?? galary;
    const response = await fetch(`${apiBase}/public/collections/${encodeURIComponent(identifier)}/download-request?siteSlug=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        scope,
        setId: scope === "set" ? activeSetId : undefined,
        imageIds,
        pin: accessPin || undefined,
        downloadPin: enteredPin || undefined,
      }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    if (!response?.ok) throw new Error(payload?.message ?? "Download request failed");
    return payload?.data;
  };
  const downloadPhoto = async (photo: PublicImage, index = 0, emailOverride = "") => {
    if (!canDownloadMedia(photo)) return;
    if (ownerPreview) {
      if (!collection?._id || !isPersistedImageId(photo._id)) {
        setShareNotice("This photo is not ready for download yet");
        return;
      }
      try {
        await downloadOwnerOriginal(collection._id, photo._id);
        onDownload();
      } catch (error) {
        setShareNotice(error instanceof Error ? error.message : "Original download failed");
      }
      return;
    }
    // The email-tracking toggle is not a gallery access requirement.
    const requiresEmail = Boolean(accessSettings?.emailRequired) ||
      (!accessSettings?.pinRequired && emailRegistrationEnabled) ||
      boolSetting(download.restrictDownloads) ||
      (boolSetting(download.limitDownloads) && maxDownloads > 0);
    const knownEmail = emailOverride || accessSettings?.email ||
      (visitorEmailSaved ? visitorEmail : "") || downloadEmail;
    const email = requiresEmail
      ? ensureDownloadEmail({ type: "single", photo, index }, knownEmail)
      : boolSetting(download.singlePhotoDownloadEmailTracking) ? knownEmail : "";
    if (requiresEmail && !email) return;
    if (!isPersistedImageId(photo._id)) {
      setShareNotice("This photo is not ready for download yet");
      return;
    }
    try {
      const result = await requestDownloadDelivery(email, "single", [photo._id]);
      if (result?.directDownload) {
        startSinglePhotoDownload(result.downloadUrl, result.filename);
      } else {
        // Compatibility with older backends during deployment.
        setReadyDownloadUrl(result?.downloadUrl || "");
        startGalleryDownload(result?.downloadUrl);
      }
      setShareNotice(galleryDownloadNotice(result?.emailStatus));
      onDownload();
    } catch (error) {
      setShareNotice(error instanceof Error ? error.message : "Download request failed");
    }
  };
  const downloadAllImages = async (emailOverride = "", scope: "all" | "set" | "favorites" = "all") => {
    if (!canDownloadAll || zipDownloading) return;
    const email = ownerPreview ? "" : ensureDownloadEmail({ type: "all", scope }, emailOverride);
    if (!ownerPreview && !email) return;
    const ownerZipSuffix = scope === "set"
      ? `-${safeDownloadName(gallerySets.find((set) => set.id === activeSetId)?.name || "set")}`
      : scope === "favorites" ? "-favorites" : "";
    const ownerZipName = `${safeDownloadName(title)}${ownerZipSuffix}`;
    const ownerDestinationPromise = ownerPreview
      ? reserveClientZipDestination(ownerZipName).then(
          (value) => ({ value, error: null as unknown }),
          (error) => ({ value: null, error }),
        )
      : null;
    if (!ownerPreview) {
      const favoriteIds = scope === "favorites"
        ? Array.from(favoriteImageIds).filter(isPersistedImageId)
        : undefined;
      if (scope === "favorites" && !favoriteIds?.length) {
        setShareNotice("Favorite some photos before requesting a favorites download");
        return;
      }
      setZipDownloading(true);
      setZipStage("Getting your download link");
      const downloadTab = openGalleryDownloadTab();
      try {
        const result = await requestDownloadDelivery(email, scope, favoriteIds);
        setReadyDownloadUrl(result?.downloadUrl || "");
        setDownloadCount((count) => count + Number(result?.fileCount ?? 0));
        startGalleryDownload(result?.downloadUrl, downloadTab);
        setShareNotice(galleryDownloadNotice(result?.emailStatus));
      } catch (error) {
        closeGalleryDownloadTab(downloadTab);
        setShareNotice(error instanceof Error ? error.message : "Download request failed");
      } finally {
        setZipDownloading(false);
        setZipStage("Preparing your photos");
      }
      return;
    }
    let allImages = galleryImages.filter((photo) => !isVideo(photo));
    if (collection) {
      setZipStage("Loading remaining gallery photos");
      let offset = 0;
      let hasMore = true;
      const loaded: PublicImage[] = [];
      const setId = scope === "set" ? activeSetId : "__all__";

      while (hasMore) {
        const params = new URLSearchParams({
          limit: "120",
          offset: String(offset),
          setId,
        });
        const pageUrl = `/api/collections/${encodeURIComponent(collection._id)}/owner-preview?${params.toString()}`;
        const response = await fetch(pageUrl).catch(() => null);
        const payload = response?.ok ? await response.json().catch(() => null) : null;
        const page = payload?.data;
        if (!page?.items?.length) break;
        loaded.push(...page.items);
        offset += page.items.length;
        hasMore = Boolean(page.hasMore);
      }

      if (loaded.length) {
        const seen = new Set<string>();
        allImages = loaded.filter((image) => {
          if (seen.has(image._id) || isVideo(image)) return false;
          seen.add(image._id);
          return true;
        });
      }
    }
    if (scope === "set") {
      allImages = allImages.filter((photo) => imageSetId(photo) === activeSetId);
    } else if (scope === "favorites") {
      allImages = allImages.filter((photo) => favoriteImageIds.has(photo._id));
    }
    const remaining = !ownerPreview && boolSetting(download.limitDownloads) && maxDownloads > 0
      ? Math.max(0, maxDownloads - downloadCount)
      : allImages.length;
    const downloadable = allImages.slice(0, remaining || allImages.length);
    if (!downloadable.length) return;
    setZipDownloading(true);
    setZipStage("Preparing ZIP in your browser");
    try {
      const destinationResult = ownerDestinationPromise
        ? await ownerDestinationPromise
        : { value: null, error: null };
      if (destinationResult.error) throw destinationResult.error;
      const destination = destinationResult.value;
      const zipFiles = downloadable.map((photo, index) => ({
        url: imageSrc(photo.url),
        name: photo.originalName || `photo-${index + 1}`,
        sizeBytes: photo.sizeBytes,
      }));
      const estimatedSizeBytes = zipFiles.reduce((sum, file) => sum + Math.max(0, Number(file.sizeBytes || 0)), 0);
      await downloadClientZip(zipFiles, ownerZipName, {
        estimatedSizeBytes,
        totalFiles: zipFiles.length,
      }, destination);
      setDownloadCount((count) => count + downloadable.length);
      setShareNotice("ZIP download started");
    } catch (error) {
      setShareNotice(error instanceof Error ? error.message : "Download failed");
    } finally {
      setZipDownloading(false);
      setZipStage("Preparing your photos");
    }
  };

  useEffect(() => {
    if (!slideshowEnabled) setSlideshowIndex(null);
  }, [slideshowEnabled]);

  useEffect(() => {
    if (!showSetTabs) return;
    if (!gallerySets.some((set) => set.id === activeSetId)) {
      setActiveSetId(gallerySets[0]?.id ?? "highlights");
    }
  }, [activeSetId, gallerySets, showSetTabs]);

  // Automatic album tab changes must never discard a face-search result.
  useEffect(() => {
    setSlideshowIndex(null);
    setActiveImage(null);
  }, [activeSetId, faceScope, favoritesPanelOpen]);
  const clearFaceSearch = () => {
    faceSearchInFlightRef.current?.abort();
    faceSearchInFlightRef.current = null;
    setFaceBusy(false);
    setFaceError("");
    setFaceResults(null);
    setSelectedFace(null);
    lastFaceSearchRef.current = null;
    setFaceScope(null);
    setFavoritesPanelOpen(false);
    setFaceMatchThreshold(null);
    setSlideshowIndex(null);
    setActiveImage(null);
  };
  const apiBase = process.env.NEXT_PUBLIC_BASE_URL || "https://ai-photo-book-moment-backend.wrtsxa.easypanel.host";
  const loadMoreImages = async (setId = activeSetId) => {
    if (!collection || pageLoadingRef.current) return;

    const loadedForSet = loadedImages.filter(
      (image) => imageSetId(image) === setId,
    ).length;
    const hasMore =
      setHasMoreById[setId] ?? (loadedForSet === 0 && Boolean(collection));
    if (!hasMore) return;

    const requestId = ++pageRequestRef.current;
    pageLoadingRef.current = true;
    setImagesLoadingMore(true);
    setLoadingSetId(setId);
    const params = new URLSearchParams({
      limit: String(PUBLIC_GALLERY_PAGE_SIZE),
      offset: String(loadedForSet),
      siteSlug: name,
      setId,
    });
    const email = accessSettings?.email || visitorEmail || accessEmail;
    if (email) params.set("email", email);
    if (accessPin) params.set("pin", accessPin);

    try {
      const identifier = collection.slug ?? galary;
      const pageUrl = ownerPreview
        ? `/api/collections/${encodeURIComponent(collection._id)}/owner-preview?${params.toString()}`
        : `/api/public/collections/${encodeURIComponent(identifier)}/images?${params.toString()}`;
      const response = await fetch(pageUrl, { cache: "no-store" }).catch(() => null);
      const payload = response?.ok ? await response.json().catch(() => null) : null;
      const page = payload?.data;

      if (page?.items?.length) {
        setLoadedImages((current) => {
          const seen = new Set(current.map((image) => image._id));
          return [
            ...current,
            ...page.items.filter((image: PublicImage) => !seen.has(image._id)),
          ];
        });
      }
      setSetHasMoreById((current) => ({
        ...current,
        [setId]: Boolean(page?.hasMore),
      }));
    } finally {
      if (pageRequestRef.current === requestId) {
        pageLoadingRef.current = false;
        setImagesLoadingMore(false);
        setLoadingSetId("");
      }
    }
  };

  useEffect(() => {
    if (!collection || favoritesPanelOpen || faceResults || imagesLoadingMore) return;

    if (
      activeSetLoadedCount === 0 &&
      setHasMoreById[activeSetId] === false &&
      !manualSetSelectionRef.current
    ) {
      autoProbedEmptySetsRef.current.add(activeSetId);
      const nextSet = gallerySets.find(
        (set) => !autoProbedEmptySetsRef.current.has(set.id),
      );
      if (nextSet) {
        setActiveSetId(nextSet.id);
        return;
      }
    }

    if (activeSetLoadedCount > 0 || setHasMoreById[activeSetId] === false) return;
    void loadMoreImages(activeSetId);
  }, [
    activeSetId,
    activeSetLoadedCount,
    collection,
    favoritesPanelOpen,
    faceResults,
    imagesLoadingMore,
    setHasMoreById,
  ]);

  useEffect(() => {
    if (!canLoadMoreImages || activeSetLoading) return;
    const target = loaderRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMoreImages(activeSetId);
        }
      },
      { rootMargin: "1400px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
    activeSetId,
    activeSetLoading,
    canLoadMoreImages,
    activeSetLoadedCount,
    imagesLoadingMore,
  ]);
  const verifyAccessPin = async () => {
    const pin = accessPin.trim();
    if (!pin || accessBusy) return;
    setAccessBusy(true); setAccessNotice("");
    try {
      const response = await fetch(`${apiBase}/public/collections/${encodeURIComponent(galary)}?pin=${encodeURIComponent(pin)}&limit=${PUBLIC_GALLERY_PAGE_SIZE}&offset=0&siteSlug=${encodeURIComponent(name)}`).catch(() => null);
      const payload = response ? await response.json().catch(() => null) : null;
      if (!response?.ok || !payload?.data?.settings?.access?.pinAuthorized) {
        setAccessNotice("Incorrect PIN"); return;
      }
      setCollection(payload.data);
      setLoadedImages(payload.data?.images ?? []);
      const pageSetId = String(payload.data?.sets?.[0]?.id ?? "highlights");
      setSetHasMoreById({
        [pageSetId]: Boolean(payload.data?.imagesPage?.hasMore),
      });
      window.sessionStorage.setItem(`collection-access-pin:${galary}`, pin);
    } finally { setAccessBusy(false); }
  };

  const verifyAccessEmail = async () => {
    const email = accessEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email) || accessBusy) return;
    setAccessBusy(true);
    setAccessNotice("");
    try {
      const response = await fetch(`${apiBase}/public/collections/${encodeURIComponent(galary)}?email=${encodeURIComponent(email)}&limit=${PUBLIC_GALLERY_PAGE_SIZE}&offset=0&siteSlug=${encodeURIComponent(name)}`).catch(() => null);
      const payload = response ? await response.json().catch(() => null) : null;
      if (!response?.ok || !payload?.data) {
        setAccessNotice(payload?.message ?? "Access check failed");
        return;
      }
      if (!payload.data?.settings?.access?.emailAuthorized) {
        setCollection(payload.data);
        setLoadedImages([]);
        setSetHasMoreById({});
        setAccessNotice("This email is not allowed to view this collection.");
        return;
      }
      await recordEmailRegistration(
        email,
        Boolean(showEmailRegistrationMarketingOptIn && visitorMarketingOptIn),
        "email-registration",
      );
      setCollection(payload.data);
      setLoadedImages(payload.data?.images ?? []);
      const pageSetId = String(payload.data?.sets?.[0]?.id ?? "highlights");
      setSetHasMoreById({
        [pageSetId]: Boolean(payload.data?.imagesPage?.hasMore),
      });
      setVisitorEmail(email);
      setVisitorEmailSaved(true);
      setDownloadEmail(email);
      window.localStorage.setItem(`collection-access-email:${galary}`, email);
      setAccessNotice("");
    } catch (error) {
      setAccessNotice(error instanceof Error ? error.message : "Email access failed");
    } finally {
      setAccessBusy(false);
    }
  };

  const requestAccess = async () => {
    const email = accessEmail.trim().toLowerCase();
    if (!email.includes("@") || accessBusy) return;
    setAccessBusy(true);
    const response = await fetch(`${apiBase}/public/collections/${encodeURIComponent(galary)}/access-request?siteSlug=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, reason: accessReason }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    setAccessBusy(false);
    setAccessNotice(response?.ok ? "Access request sent. You will be approved by gallery owner." : payload?.message ?? "Request failed");
  };
  const currentPublicUrl = (photoId?: string) => {
    const url = `${window.location.origin}${window.location.pathname}`;
    return photoId ? `${url}#photo-${encodeURIComponent(photoId)}` : url;
  };
  const shareItem = (
    share: { title: string; text?: string; url: string },
    notice: string,
    kind: "photo" | "gallery",
  ) => {
    setShareTarget({ ...share, notice, kind });
  };
  const copyShareLink = async () => {
    if (!shareTarget) return;
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        copied = await navigator.clipboard.writeText(shareTarget.url).then(() => true).catch(() => false);
      }
      if (!copied) {
        const input = document.createElement("textarea");
        input.value = shareTarget.url;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) throw new Error("Copy failed");
      }
      setShareTarget(null);
      setShareNotice("Link copied");
    } catch {
      setShareNotice("Could not copy link");
    }
  };
  const shareWithDevice = async () => {
    if (!shareTarget) return;
    if (!navigator.share) {
      await copyShareLink();
      return;
    }
    try {
      await navigator.share({
        title: shareTarget.title,
        text: shareTarget.text,
        url: shareTarget.url,
      });
      setShareNotice(shareTarget.notice);
      setShareTarget(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareNotice("Could not open share options");
    }
  };
  const togglePrivatePhoto = async (photo: PublicImage) => {
    if (!isPersistedImageId(photo._id) || privateImageBusy) return;
    let email =
      accessSettings?.email ||
      visitorEmail ||
      favoriteTools.favoriteEmail ||
      downloadEmail ||
      window.localStorage.getItem(`collection-access-email:${galary}`) ||
      "";
    if (!email.includes("@")) {
      email = (await promptAction("Enter your email to request hiding this photo", ""))?.trim().toLowerCase() || "";
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setShareNotice("Email is required");
      return;
    }
    setPrivateImageBusy(photo._id);
    try {
      const response = await fetch(
        `/api/public/collections/${encodeURIComponent(collection?.slug ?? galary)}/private-images/${encodeURIComponent(photo._id)}?siteSlug=${encodeURIComponent(name)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message || "Private photo update failed");
      setPrivateImageIds((current) => {
        const next = new Set(current);
        if (payload?.data?.requested) next.add(photo._id);
        else next.delete(photo._id);
        if (collection?._id) {
          window.localStorage.setItem(
            `collection-private-photos:${collection._id}`,
            JSON.stringify(Array.from(next)),
          );
        }
        return next;
      });
      setShareNotice(payload?.data?.requested ? "Hide request sent" : "Hide request cancelled");
    } catch (error) {
      setShareNotice(error instanceof Error ? error.message : "Private photo update failed");
    } finally {
      setPrivateImageBusy("");
    }
  };

  const shareCollection = () =>
    shareItem(
      { title, text: `View ${title}`, url: currentPublicUrl() },
      "Collection shared",
      "gallery",
    );
  const sharePhoto = (photo: PublicImage) =>
    shareItem(
      { title: displayFilename(photo) || title, text: title, url: currentPublicUrl(photo._id) },
      "Photo shared",
      "photo",
    );
  const startSlideshow = () => {
    if (!visibleImages.length) return;
    setActiveImage(null);
    setSlideshowIndex(0);
  };
  const closeSlideshow = () => setSlideshowIndex(null);
  const showNextSlide = () => setSlideshowIndex((index) => {
    if (!visibleImages.length || index === null) return 0;
    if (index >= visibleImages.length - 1) return slideshowAutoLoop ? 0 : index;
    return index + 1;
  });
  const showPreviousSlide = () => setSlideshowIndex((index) => {
    if (!visibleImages.length || index === null) return 0;
    if (index <= 0) return slideshowAutoLoop ? visibleImages.length - 1 : 0;
    return index - 1;
  });
  const loadFaces = async (force = false, openSheet = true, pageCursor: string | null = openSheet ? null : facePageCursorRef.current ?? null) => {
    if (openSheet) setFaceSheetOpen(true);
    const collectionId = collection?._id;
    if (!collectionId || faceSearchInFlightRef.current || faceListInFlightRef.current) return;
    const controller = new AbortController();
    faceListInFlightRef.current = controller;
    setFaceListLoading(true);
    if (!force) setFaceError("");
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(
        apiBase + "/public/face-search/" + encodeURIComponent(collectionId) + "/faces" +
          (pageCursor ? "?cursor=" + encodeURIComponent(pageCursor) : ""),
        { cache: "no-store", signal: controller.signal },
      );
      const payload = await response.json().catch(() => null);
      if (faceListInFlightRef.current !== controller) return;
      if (!response.ok) throw new Error(payload?.message ?? "Could not load the face list.");
      if (String(payload?.data?.collectionId) !== String(collectionId)) throw new Error("The returned face progress belongs to a different gallery. Retrying...");
      const ready = payload?.data?.ready !== false;
      const currentProgress = faceProgressRef.current;
      // A previous job's response must not restore cards after a restart.
      if (currentProgress && String(currentProgress.requestedAt || "") !== String(payload?.data?.requestedAt || "")) return;
      const nextFaces: PublicFace[] = Array.isArray(payload?.data?.faces)
        ? payload.data.faces.filter((face: PublicFace) =>
            typeof face.id === "string" && typeof face.reference === "string" && Boolean(face.reference && face.imageUrl && face.box))
        : [];
      if (ready && payload?.data?.faces?.length && !nextFaces.length) {
        throw new Error("The face list needs to be refreshed by the updated backend.");
      }
      setFaceError("");
      setFaceReady(ready);
      if (ready) {
        const minimum = Math.max(2, Number(payload?.data?.minPhotos) || 2);
        setFaceMinPhotos(minimum);
        setFaces(nextFaces.filter(face => Number(face.photoCount) >= minimum).sort((a, b) => b.photoCount - a.photoCount));
        facePageCursorRef.current = pageCursor ?? undefined;
        setFacePageCursor(pageCursor ?? undefined);
        setFaceNextCursor(typeof payload?.data?.nextCursor === "string" ? payload.data.nextCursor : null);
        setFaceLegacyLimited(payload?.data?.legacyLimited === true);
      }

    } catch (error) {
      if (faceListInFlightRef.current !== controller) return;
      // Retain the last successful snapshot while the server is busy.
      setFaceReady(false);
      setFaceError(controller.signal.aborted ? "Face list took too long. Retrying..." : error instanceof Error ? error.message : "Could not load faces.");
    } finally {
      window.clearTimeout(timeout);
      if (faceListInFlightRef.current === controller) {
        faceListInFlightRef.current = null;
        setFaceListLoading(false);
      }
    }
  };
  const verifiedFaceCountKey = (face: Pick<PublicFace, "id" | "reference">) =>
    faceCountRevision + ":" + face.id + ":" + face.reference;
  const rememberVerifiedFaceCount = (key: string, count: number) => {
    const cache = verifiedCountsRef.current;
    cache.delete(key);
    cache.set(key, count);
    while (cache.size > 256) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    setVerifiedCounts(Object.fromEntries(cache));
  };
  const faceSearchProgressKey = (progress: FaceIndexProgress | null) => JSON.stringify([
    progress?.model ?? '', progress?.requestedAt ?? '', progress?.indexedImages ?? -1,
    progress?.lastIndexedAt ?? '', progress?.indexing ?? true,
  ]);
  const runFaceSearch = async (
    request: (signal: AbortSignal) => Promise<Response>,
    timeoutMs: number,
    fromSidebar: boolean,
    options: { selected?: PublicFace; refresh?: boolean } = {},
  ) => {
    if (faceSearchInFlightRef.current) return;
    const controller = new AbortController();
    faceSearchInFlightRef.current = controller;
    if (options.selected) lastFaceSearchRef.current = {
      selection: options.selected.id + ":" + options.selected.reference,
      progress: faceSearchProgressKey(faceProgressRef.current), startedAt: Date.now(),
    };
    else lastFaceSearchRef.current = null;
    // An empty result array is an active filter, not the unfiltered gallery.
    // Never leave a previous person's results visible during a new request.
    manualSetSelectionRef.current = true;
    if (!options.refresh) {
      setSelectedFace(options.selected ?? null);
      setFaceScope(null);
      setFavoritesPanelOpen(false);
      setFaceResults([]);
      setFaceMatchThreshold(null);
      setSlideshowIndex(null);
      setActiveImage(null);
    }
    setFaceBusy(true);
    setFaceError("");
    let refreshReference = false;
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await request(controller.signal);
      const payload = await response.json().catch(() => null);
      if (faceSearchInFlightRef.current !== controller) return;
      if (!response.ok) {
        refreshReference = fromSidebar && (response.status === 409 || /face not found|reference changed/i.test(String(payload?.message ?? "")));
        throw new Error(refreshReference ? "The face list changed. Select the face again after it refreshes." : payload?.message ?? "Face search failed.");
      }
      const data = payload?.data;
      const matching = data?.matching;
      const threshold = matching?.similarityThreshold;
      if (matching?.policyVersion !== 3 || matching.metric !== "cosine" || matching.verifiedVectors !== true ||
          typeof threshold !== "number" || !Number.isFinite(threshold) || threshold < 0.1 || threshold > 0.99) {
        throw new Error("Face search is not using the updated verification policy. Please refresh after the backend is updated.");
      }
      if (!Array.isArray(data.images) || data.count !== data.images.length ||
          (collection?._id && String(data.collectionId) !== String(collection._id)) ||
          data.images.some((image: PublicImage) => !image || typeof image._id !== "string" || !image._id ||
            typeof image.faceScore !== "number" || !Number.isFinite(image.faceScore) || image.faceScore < threshold || image.faceScore > 1) ||
          new Set(data.images.map((image: PublicImage) => image._id)).size !== data.images.length) {
        throw new Error("The face-search results could not be verified. Please retry.");
      }
      setFaceMatchThreshold(threshold);
      setFaceResults(data.images);
      if (options.selected && !data.truncated) {
        rememberVerifiedFaceCount(verifiedFaceCountKey(options.selected), data.count);
      }
      if (!options.refresh) {
        setSlideshowIndex(null);
        setActiveImage(null);
      }
      if (payload.data.truncated) setFaceError("The search reached its configured result limit.");
      if (fromSidebar && !options.refresh) setFaceSheetOpen(false);
    } catch (error) {
      if (faceSearchInFlightRef.current !== controller) return;
      setFaceError(controller.signal.aborted ? "Face search took too long. Please try again." : error instanceof Error ? error.message : "Face search failed.");
    } finally {
      window.clearTimeout(timeout);
      if (faceSearchInFlightRef.current === controller) {
        faceSearchInFlightRef.current = null;
        setFaceBusy(false);
        if (refreshReference) {
          lastFaceSearchRef.current = null;
          setSelectedFace(null);
          setFaceMatchThreshold(null);
          setFaceResults([]);
          setFaces([]);
          void loadFaces(true, false);
        }
      }
    }
  };
  const filterBySavedFace = (face: PublicFace, refresh = false) => {
    if (!face.reference) return;
    // Always ask the backend. The reference ensures the selected point still
    // represents the face shown in the card, even during a gallery re-index.
    return runFaceSearch(
      (signal) => fetch(
        `${apiBase}/public/face-search/${encodeURIComponent(collection?._id || galary)}/faces/${encodeURIComponent(face.id)}?reference=${encodeURIComponent(face.reference)}`,
        { cache: "no-store", signal },
      ), 30000, true, { selected: face, refresh },
    );
  };
  const searchByFace = (file?: File) => {
    if (!file) return;
    return runFaceSearch(async (signal) => {
      const uploadFile = await compressFaceSearchImage(file).catch(() => file);
      const formData = new FormData();
      formData.append("file", uploadFile);
      return fetch(`${apiBase}/public/face-search/${encodeURIComponent(collection?._id || galary)}`, {
        method: "POST", body: formData, signal, cache: "no-store",
      });
    }, 150000, false);
  };


  useEffect(() => {
    const collectionId = collection?._id;
    if ((!faceSheetOpen && !faceFilterActive) || !advancedFaceSearchEnabled || !collectionId) return;
    let stopped = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 12000);
      let delay = 2000;
      try {
        const response = await fetch(apiBase + "/public/face-search/" + encodeURIComponent(collectionId) + "/progress", {
          cache: "no-store", signal: controller.signal,
        });
        const payload = await response.json();
        if (!response.ok || !validFaceIndexProgress(payload?.data, collectionId)) throw new Error("Progress unavailable");
        if (stopped) return;
        const previous = faceProgressRef.current;
        const newRun = previous && (String(previous.requestedAt || "") !== String(payload.data.requestedAt || "") ||
          String(previous.model || "") !== String(payload.data.model || ""));
        if (newRun || (payload.data.status === "preparing" && previous?.status !== "preparing")) {
          // A model switch or rebuild invalidates the old reference. Keep an
          // active empty filter rather than silently displaying all photos.
          if (faceFilterActive || faceSearchInFlightRef.current) {
            faceSearchInFlightRef.current?.abort();
            faceSearchInFlightRef.current = null;
            lastFaceSearchRef.current = null;
            setSelectedFace(null);
            setFaceResults([]);
            setFaceMatchThreshold(null);
            setFaceBusy(false);
            setFaceError("The face index changed. Select a face again after the list refreshes.");
          }
          faceListInFlightRef.current?.abort();
          faceListInFlightRef.current = null;
          setFaceListLoading(false);
          facePageCursorRef.current = undefined;
          setFacePageCursor(undefined);
          setFaceNextCursor(null);
          setFaces([]);
        }
        faceProgressRef.current = payload.data;
        setFaceProgress(payload.data);
        setFaceProgressStale(false);
        delay = payload.data.indexing ? 2000 : faceSheetOpen ? 3000 : 15000;
      } catch {
        if (!stopped) setFaceProgressStale(true);
      } finally {
        window.clearTimeout(timeout);
        if (!stopped) timer = window.setTimeout(refresh, delay);
      }
    };
    void refresh();
    return () => {
      stopped = true;
      controller?.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [faceSheetOpen, faceFilterActive, advancedFaceSearchEnabled, collection?._id, apiBase]);

  // Keep a selected reference current as new photos are indexed. Coalesce
  // progress updates and never run multiple full searches simultaneously.
  // On completion, refresh the final result without resetting the set scope.
  useEffect(() => {
    if (!selectedFace || !faceProgress || faceProgressStale || faceProgress.status === "preparing" ||
      !faceFilterActive || faceBusy || faceMatchThreshold === null || !advancedFaceSearchEnabled) return;
    const last = lastFaceSearchRef.current;
    const selection = selectedFace.id + ":" + selectedFace.reference;
    const progress = faceSearchProgressKey(faceProgress);
    if (!last || last.selection !== selection || last.progress === progress) return;
    const delay = Math.max(0, (faceProgress.indexing ? 10000 : 1500) - (Date.now() - last.startedAt));
    const timer = window.setTimeout(() => {
      if (!faceSearchInFlightRef.current && lastFaceSearchRef.current === last &&
        faceProgressRef.current?.status !== "preparing") void filterBySavedFace(selectedFace, true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [selectedFace, faceProgress?.model, faceProgress?.requestedAt, faceProgress?.indexedImages, faceProgress?.lastIndexedAt,
    faceProgress?.indexing, faceProgress?.status, faceProgressStale, faceFilterActive, faceBusy, faceMatchThreshold, advancedFaceSearchEnabled]);

  // Count only visible sidebar cards, one request at a time, once the
  // gallery is indexed. An unverified membership count is never advertised
  // as a matching-photo count. Clicking a card always runs the real search.
  useEffect(() => {
    const grid = faceGridRef.current;
    const collectionId = collection?._id;
    if (!grid || !collectionId || !faceSheetOpen || !faceReady || faceBusy || faceListLoading ||
        !faceProgress || faceProgress.indexing || faceProgressStale || faceProgress.status === "preparing" ||
        !advancedFaceSearchEnabled || typeof IntersectionObserver === "undefined") return;
    let stopped = false;
    let running = false;
    let controller: AbortController | undefined;
    const visible = new Map<string, PublicFace>();
    const attempted = new Set<string>();
    const byKey = new Map(faces.map(face => [face.id + ":" + face.reference, face]));
    const pump = async () => {
      if (stopped || running) return;
      running = true;
      try {
        while (!stopped && !faceSearchInFlightRef.current) {
          const next = [...visible.entries()].find(([key]) =>
            !attempted.has(key) && !verifiedCountsRef.current.has(key));
          if (!next) break;
          const [key, face] = next;
          attempted.add(key);
          controller = new AbortController();
          const timeout = window.setTimeout(() => controller?.abort(), 12000);
          try {
            const response = await fetch(apiBase + "/public/face-search/" + encodeURIComponent(collectionId) +
              "/faces/" + encodeURIComponent(face.id) + "/count?reference=" + encodeURIComponent(face.reference),
              { cache: "no-store", signal: controller.signal });
            if (!response.ok) continue;
            const data = (await response.json())?.data;
            if (!stopped && data?.collectionId === String(collectionId) && data.reference === face.reference &&
                data.matching?.verifiedVectors === true && data.matching?.policyVersion === 3 &&
                !data.truncated && Number.isSafeInteger(data.count) && data.count >= 0) {
              rememberVerifiedFaceCount(key, data.count);
            }
          } catch {
            // A count is optional. The user can still select the face.
          } finally {
            window.clearTimeout(timeout);
          }
        }
      } finally {
        running = false;
      }
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        const face = byKey.get(element.dataset.faceId + ":" + element.dataset.faceReference);
        if (!face) continue;
        const key = verifiedFaceCountKey(face);
        if (entry.isIntersecting) visible.set(key, face);
        else visible.delete(key);
      }
      void pump();
    }, { root: grid.closest("aside"), threshold: 0.05 });
    grid.querySelectorAll("[data-face-id]").forEach(element => observer.observe(element));
    return () => {
      stopped = true;
      controller?.abort();
      observer.disconnect();
    };
  }, [faceCountRevision, faces, faceSheetOpen, faceReady, faceBusy, faceListLoading, faceProgressStale,
    advancedFaceSearchEnabled, collection?._id, apiBase]);

  // Refresh as soon as a completed scan changes the authoritative revision,
  // without waiting for the whole gallery or interrupting an active search.
  useEffect(() => {
    if (!faceSheetOpen || !advancedFaceSearchEnabled || !collection?._id || faceProgress?.status === "preparing") return;
    void loadFaces(true, false);
  }, [faceSheetOpen, advancedFaceSearchEnabled, collection?._id, faceProgress?.requestedAt, faceProgress?.indexedImages, faceProgress?.lastIndexedAt, faceProgress?.status]);

  // A bounded fallback refresh also covers missed revisions and transient errors.
  useEffect(() => {
    if (!faceSheetOpen || !advancedFaceSearchEnabled || !collection?._id) return;
    const timer = window.setInterval(() => {
      if (faceProgressRef.current?.status !== "preparing") void loadFaces(true, false);
    }, facesIndexing ? 2500 : 10000);
    return () => window.clearInterval(timer);
  }, [faceSheetOpen, facesIndexing, advancedFaceSearchEnabled, collection?._id]);

  useEffect(() => {
    if (!shareNotice) return;
    const timer = window.setTimeout(() => setShareNotice(""), 1800);
    return () => window.clearTimeout(timer);
  }, [shareNotice]);

  useEffect(() => {
    if (!collection?._id) return;
    try {
      const saved = JSON.parse(
        window.localStorage.getItem(`collection-private-photos:${collection._id}`) || "[]",
      );
      setPrivateImageIds(new Set(Array.isArray(saved) ? saved : []));
    } catch {
      setPrivateImageIds(new Set());
    }
  }, [collection?._id]);

  useEffect(() => {
    const startUrl = `${window.location.pathname}${window.location.search}`;
    const manifestHref = `/manifest.webmanifest?start=${encodeURIComponent(startUrl)}`;
    let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestLink) {
      manifestLink = document.createElement("link");
      manifestLink.rel = "manifest";
      document.head.appendChild(manifestLink);
    }
    manifestLink.href = manifestHref;
  }, []);

  useEffect(() => {
    setQuickShareDownload(new URLSearchParams(window.location.search).get("download"));
  }, []);

  useEffect(() => {
    if (slideshowIndex === null || visibleImages.length <= 1) return;
    if (!slideshowAutoLoop && slideshowIndex >= visibleImages.length - 1) return;
    const timer = window.setTimeout(showNextSlide, slideshowDelay);
    return () => window.clearTimeout(timer);
  }, [slideshowAutoLoop, slideshowDelay, slideshowIndex, visibleImages.length]);

  useEffect(() => {
    setPopupOpen(
      Boolean(
        collection &&
          marketingSubscriptionEnabled &&
          marketingPopupEnabled &&
          !emailAccessLocked &&
          !pinAccessLocked,
      ),
    );
  }, [
    collection?._id,
    emailAccessLocked,
    pinAccessLocked,
    marketingPopupEnabled,
    marketingSubscriptionEnabled,
  ]);

  const closeMarketingPopup = () => setPopupOpen(false);

  const submitMarketingPopup = async () => {
    const email = popupEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return;
    try {
      await recordEmailRegistration(email, true, "popup");
      window.localStorage.setItem("gallery-marketing-email", email);
      closeMarketingPopup();
    } catch (error) {
      setShareNotice(error instanceof Error ? error.message : "Subscription failed");
    }
  };

  const galleryTiles = visibleImages.map((photo, index) => (
    <div
      key={photo._id}
      className={cn(
        "w-full min-w-0",
        galleryLayout === "classic" && "aspect-square",
        galleryLayout === "art" && index % 7 === 0 && "col-span-2 row-span-2",
        galleryLayout === "custom" && customAspectClass,
      )}
    >
      <GalleryTile
        photo={photo}
        masonry={galleryLayout === "masonry"}
        crop={galleryLayout !== "masonry" && !(galleryLayout === "custom" && !customAspectClass)}
        imageSizes={tileImageSizes}
        sharpeningLevel={sharpeningLevel}
        showFilename={showFilenames}
        priority={index < 5}
        parallax={Boolean(design.galleryParallaxEnabled)}
        parallaxStrength={design.galleryParallaxStrength ?? 36}
        onPreview={setActiveImage}
      />
    </div>
  ));

  const photoOptions = (photo: PublicImage, index = 0) => (
    <DropdownMenu key={photo._id}>
      <DropdownMenuTrigger asChild>
        <button
          className="polished-icon-button absolute right-3 top-3 z-30 sm:right-5 sm:top-5"
          type="button"
          aria-label="More photo options"
          title="More photo options"
        >
          <Ellipsis className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="z-[80] w-56">
        {favoritesEnabled && isPersistedImageId(photo._id) && (
          <DropdownMenuItem
            disabled={favoriteImageBusy === photo._id}
            onSelect={() => void toggleImageFavorite(photo)}
          >
            <Star className={cn("size-4", favoriteImageIds.has(photo._id) && "fill-amber-400 text-amber-500")} />
            {favoriteImageIds.has(photo._id) ? "Remove favorite" : "Add to favorites"}
          </DropdownMenuItem>
        )}
        {isPersistedImageId(photo._id) && (
          <DropdownMenuItem
            disabled={privateImageBusy === photo._id}
            onSelect={() => void togglePrivatePhoto(photo)}
          >
            <EyeOff className="size-4" />
            {privateImageIds.has(photo._id) ? "Cancel hide request" : "Request hide"}
          </DropdownMenuItem>
        )}
        {socialSharingEnabled && (
          <DropdownMenuItem onSelect={() => sharePhoto(photo)}>
            <Share2 className="size-4" />
            Share photo
          </DropdownMenuItem>
        )}
        {(isVideo(photo) ? videoDownloadsEnabled : photoDownloadsEnabled && singlePhotoDownloadEnabled) && (
          <DropdownMenuItem onSelect={() => requestPhotoDownload(photo, index)}>
            <Download className="size-4" />
            Download photo
          </DropdownMenuItem>
        )}
        {(showBuyPhotoButton || (showPrintRequestButton && !isVideo(photo))) && isPersistedImageId(photo._id) && (
          <DropdownMenuSeparator />
        )}
        {showBuyPhotoButton && isPersistedImageId(photo._id) && (
          <DropdownMenuItem
            data-buy-photo-open={photo._id}
            data-buy-photo-url={photo.url}
            data-buy-photo-thumbnail={photo.thumbnailUrl}
            data-buy-photo-name={displayFilename(photo)}
            data-buy-photo-media-type={photo.mediaType}
          >
            <ShoppingBag className="size-4" />
            Print order
          </DropdownMenuItem>
        )}
        {showPrintRequestButton && !isVideo(photo) && isPersistedImageId(photo._id) && (
          <DropdownMenuItem
            data-print-request-open={photo._id}
            data-print-request-url={photo.url}
            data-print-request-thumbnail={photo.thumbnailUrl}
            data-print-request-name={displayFilename(photo)}
          >
            <Printer className="size-4" />
            Request print
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      <span hidden data-gallery-language={galleryLanguageCode(generalSettings.language)} />
      {customFontName && design.customFontDataUrl && (
        <style>{`@font-face{font-family:"${customFontName.replace(/"/g, "")}";src:url("${design.customFontDataUrl}");font-display:swap;}`}</style>
      )}
      {design.coverFontName && design.coverFontDataUrl && (
        <style>{`@font-face{font-family:"${design.coverFontName.replace(/"/g, "")}";src:url("${design.coverFontDataUrl}");font-display:swap;}`}</style>
      )}
      <ScreenCaptureGuard />
      {logoRevealVisible && (
        <div className={cn("gallery-logo-reveal fixed inset-0 z-[120] grid place-items-center bg-[#101010] text-white", `gallery-logo-reveal--${design.logoRevealStyle || "scale"}`, logoRevealLeaving && "is-leaving")}>
          <button type="button" onClick={() => setLogoRevealVisible(false)} className="absolute right-5 top-5 rounded-full border border-white/25 px-4 py-2 text-[10px] font-bold uppercase tracking-[.18em] text-white/70 transition hover:border-white/60 hover:text-white">Skip intro</button>
          <div className="gallery-logo-reveal__mark flex max-w-[80vw] flex-col items-center gap-5 text-center">
            {collection?.branding?.logoUrl || collection?.branding?.brandImageUrl ? (
              <img src={imageSrc(collection.branding.logoUrl || collection.branding.brandImageUrl || "")} alt={collection.branding.brandText || studioName} className="max-h-28 max-w-[min(72vw,420px)] object-contain" />
            ) : (
              <div className="text-2xl font-semibold uppercase tracking-[.22em] sm:text-4xl">{collection?.branding?.brandText || studioName}</div>
            )}
            <span className="gallery-logo-reveal__line h-px w-16 bg-white/55" />
          </div>
        </div>
      )}
      {popupOpen && marketingSubscriptionEnabled && marketingPopupEnabled && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4">
          <div className="relative w-full max-w-[450px] bg-white p-8 text-[#111] shadow-[0_24px_80px_rgba(0,0,0,0.22)] sm:p-10">
            <button className="absolute right-4 top-4" onClick={closeMarketingPopup} aria-label="Close marketing signup" type="button">
              <X className="size-5" />
            </button>
            {marketingPopup.imageUrl && <img src={marketingPopup.imageUrl} alt="" className="mb-6 h-32 w-full object-cover" />}
            <h2 className="text-2xl font-bold uppercase tracking-[0.12em]">{marketingPopup.title || "Stay Connected"}</h2>
            <p className="mt-6 whitespace-pre-line text-sm leading-6">{marketingPopup.body || "Sign up to get updates and special offers."}</p>
            <input
              value={popupEmail}
              onChange={(event) => setPopupEmail(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitMarketingPopup();
              }}
              placeholder="Your email"
              className="mt-7 h-12 w-full border bg-white px-4 text-sm outline-none"
              autoFocus
            />
            <button className="mt-5 h-11 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-xs font-bold uppercase tracking-[0.18em] text-white shadow-[0_10px_24px_rgba(99,55,216,.18)] disabled:opacity-50" disabled={!popupEmail.includes("@")} onClick={submitMarketingPopup} type="button">
              {marketingPopup.button || "Subscribe"}
            </button>
            <p className="mt-7 text-xs leading-5 text-[#777]">
              By signing up, you agree to receive promotional emails and updates. You can unsubscribe anytime.
            </p>
          </div>
        </div>
      )}
      {pinAccessLocked ? (
      <main className="relative flex min-h-screen items-center justify-center bg-[#f6f6f4] p-6">
        <section className="w-full max-w-md bg-white p-8 shadow-[0_24px_80px_rgba(0,0,0,0.14)]">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#6337d8]">PIN Access</p>
          <h1 className="mt-4 text-2xl font-semibold">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-[#666]">Enter the gallery PIN to view this collection.</p>
          <Input type="password" value={accessPin} onChange={(event) => setAccessPin(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void verifyAccessPin(); }} placeholder="Gallery PIN" className="mt-6 h-11 rounded-none" autoFocus />
          <Button className="mt-5 h-11 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-white" disabled={accessBusy || !accessPin.trim()} onClick={() => void verifyAccessPin()}>{accessBusy ? "Opening..." : "View collection"}</Button>
          {accessNotice && <p className="mt-4 text-sm font-semibold text-red-600">{accessNotice}</p>}
        </section>
      </main>
      ) : emailAccessLocked ? (
      <main className="relative flex min-h-screen items-center justify-center bg-[#f6f6f4] p-6">
        <section className="w-full max-w-md bg-white p-8 shadow-[0_24px_80px_rgba(0,0,0,0.14)]">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#6337d8]">Email registration</p>
          <h1 className="mt-4 text-2xl font-semibold">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-[#666]">
            Enter your email address to view this collection.
          </p>
          <Input
            type="email"
            value={accessEmail}
            onChange={(event) => setAccessEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void verifyAccessEmail();
            }}
            placeholder="you@example.com"
            className="mt-6 h-11 rounded-none"
            autoFocus
          />
          {showEmailRegistrationMarketingOptIn && (
            <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#666]">
              <input
                type="checkbox"
                checked={visitorMarketingOptIn}
                onChange={(event) => setVisitorMarketingOptIn(event.target.checked)}
                className="mt-1"
              />
              <span>Subscribe to updates and special offers</span>
            </label>
          )}
          <Button
            className="mt-5 h-11 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-white shadow-[0_10px_24px_rgba(99,55,216,.18)]"
            disabled={accessBusy || !accessEmail.includes("@")}
            onClick={() => void verifyAccessEmail()}
          >
            {accessBusy ? "Opening..." : "View collection"}
          </Button>
          {accessNotice && <p className="mt-4 text-sm font-semibold text-red-600">{accessNotice}</p>}
        </section>
      </main>
      ) : (
    <main style={{ backgroundColor: bg, color: fg, fontFamily }} className="public-gallery-page min-h-screen overflow-x-hidden scroll-smooth pb-[calc(6rem+env(safe-area-inset-bottom))]" lang={galleryLanguageCode(generalSettings.language)} dir={galleryLanguageCode(generalSettings.language) === "ar" ? "rtl" : "ltr"}>
      <section className="w-full p-0">
        <div className={cn("cover-preview-container aspect-video w-full overflow-hidden", `gallery-cover-motion--${advancedCoverAnimationActive ? "none" : design.coverMotion || "slow-zoom"}`)}>
          <CoverPreview
            design={{
              ...design,
              coverTitle: design.coverTitle || title,
              coverSmallTitle: design.coverSmallTitle || studioName,
              branding: collection?.branding,
            }}
            image={coverPhoto}
            mediaType={coverMediaType}
            className="h-full min-h-0"
          />
        </div>
      </section>

      <section className="px-0 py-0">
        <div className="sticky top-0 z-20 grid min-h-[76px] grid-cols-1 items-center gap-2 border-y border-black/10 bg-white/95 px-3 py-3 text-[#202326] shadow-[0_10px_28px_rgba(0,0,0,0.08)] backdrop-blur sm:gap-3 sm:px-4 md:grid-cols-[minmax(180px,0.75fr)_minmax(0,1.6fr)_auto] md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {collection?.branding?.logoUrl && (
              <img
                src={imageSrc(collection.branding.logoUrl)}
                alt={collection.branding.brandText || studioName}
                className="h-9 w-auto max-w-24 shrink-0 object-contain sm:h-10"
              />
            )}
            <div className="min-w-0">
              <h1 className="break-words font-bold uppercase leading-tight tracking-[0.1em]" style={{ fontSize: responsiveGalleryFont(design.galleryTitleFontSizePx, 16, 16, 36), color: design.galleryTitleColor || undefined }}>{title}</h1>
              <p className="mt-1 break-words text-[10px] uppercase leading-tight tracking-[0.18em] text-black/45 sm:text-[11px] sm:tracking-[0.22em]" style={{ color: collection?.branding?.accentColor || undefined }}>{collection?.branding?.brandText || studioName}</p>
            </div>
          </div>
          <div className="public-gallery-scroll-row -mx-1 flex min-w-0 gap-4 overflow-x-auto px-1 pb-1 font-semibold uppercase tracking-[0.1em] sm:gap-5 sm:tracking-[0.12em] md:justify-center" style={{ fontSize: responsiveGalleryFont(design.galleryNavigationFontSizePx, 12, 12, 24), color: design.galleryNavigationColor || undefined }}>
            {faceFilterActive && <button
              type="button"
              aria-pressed={faceScope === null && !favoritesPanelOpen}
              className={cn("shrink-0 transition hover:opacity-100", faceScope === null && !favoritesPanelOpen ? "opacity-100 underline decoration-2 underline-offset-4" : "opacity-55")}
              onClick={() => { setFaceScope(null); setFavoritesPanelOpen(false); }}
            >All sets ({faceResults.length})</button>}
            {showSetTabs && faceSetTabs.map((set) => (
              <button
                key={set.id}
                className={cn(
                  "shrink-0 transition hover:opacity-100",
                  (faceFilterActive ? faceScope === set.id : activeSetId === set.id) && !favoritesPanelOpen ? "opacity-100 underline decoration-2 underline-offset-4" : "opacity-55",
                )}
                onClick={() => {
                  manualSetSelectionRef.current = true;
                  setFavoritesPanelOpen(false);
                  setActiveSetId(set.id);
                  if (faceFilterActive) setFaceScope(set.id);
                }}
                type="button"
              >
                {set.name}{faceFilterActive ? " (" + (matchesBySet.get(set.id) ?? 0) + ")" : ""}
              </button>
            ))}
          </div>
          <div className="public-gallery-actions -mx-1 flex min-w-0 flex-wrap items-center justify-start gap-1 px-1 pb-1 sm:gap-2 md:mx-0 md:flex-nowrap md:justify-end md:px-0 md:pb-0">
            {storeStatus && <span data-print-store-nav-host="true" />}
            <span data-public-store-cart-host="true" />
            <button className={cn("inline-flex h-10 shrink-0 items-center justify-center border-l border-black/10 text-black/70 transition hover:text-[#6337d8]", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} onClick={() => { setFavoritesPanelOpen((value) => !value); }} type="button" title="My Starred" aria-label="My Starred">
              <Star className={cn("size-5", favoritesPanelOpen && "fill-current text-amber-500")} />
              {navigationWithText && <span>Favorites</span>}
            </button>
            {canDownloadAll && (
              <button className={cn("inline-flex h-10 shrink-0 items-center justify-center text-black/70 transition hover:text-[#6337d8] disabled:opacity-50", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} onClick={() => setDownloadScopeOpen(true)} disabled={zipDownloading} type="button" title="Download" aria-label={zipDownloading ? "Preparing download" : "Choose download"}>
                {zipDownloading ? <Loader2 className="size-5 animate-spin" /> : <Download className="size-5" />}
                {navigationWithText && <span>Download</span>}
              </button>
            )}
            {socialSharingEnabled && (
              <button className={cn("inline-flex h-10 shrink-0 items-center justify-center text-black/70 transition hover:text-[#6337d8]", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} onClick={() => void shareCollection()} type="button" title="Share" aria-label="Share">
                <Share2 className="size-5" />
                {navigationWithText && <span>Share</span>}
              </button>
            )}
            {slideshowEnabled && (
              <button className={cn("inline-flex h-10 shrink-0 items-center justify-center text-black/70 transition hover:text-[#6337d8]", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} onClick={startSlideshow} type="button" title="Slideshow" aria-label="Slideshow">
                <Play className="size-5" />
                {navigationWithText && <span>Slideshow</span>}
              </button>
            )}
            {aiFaceSearchEnabled && (
              <>
                <label className={cn("inline-flex h-10 shrink-0 cursor-pointer items-center justify-center text-black/70 transition hover:text-[#6337d8]", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} title={faceBusy ? "Searching" : "Find me"} aria-label="Find me">
                  {faceBusy ? <Search className="size-5 animate-pulse" /> : <Camera className="size-5" />}
                  {navigationWithText && <span>{faceBusy ? "Searching" : "Find me"}</span>}
                  <input type="file" accept="image/*" capture="user" disabled={faceBusy} className="hidden" onChange={(event) => {
                    void searchByFace(event.target.files?.[0]);
                    event.target.value = "";
                  }} />
                </label>
                {advancedFaceSearchEnabled && (
                  <button className={cn("inline-flex h-10 shrink-0 items-center justify-center text-black/70 transition hover:text-[#6337d8]", navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10")} onClick={() => void loadFaces()} type="button" title="Faces" aria-label="Faces">
                    <Search className="size-5" />
                    {navigationWithText && <span>Faces</span>}
                  </button>
                )}
              </>
            )}
            {faceResults && (
              <button className="inline-flex h-10 shrink-0 items-center border border-black/10 px-3 text-xs font-bold uppercase tracking-[0.12em]" onClick={clearFaceSearch} type="button">
                Show all
              </button>
            )}
            {pinRequired && !pinOk && (
              <button className="inline-flex h-10 shrink-0 items-center gap-2 bg-[#6337d8] px-4 text-sm font-bold text-white transition hover:opacity-90" onClick={() => setPinDialogOpen(true)} type="button">
                <Lock className="size-4" />
                Unlock
              </button>
            )}
          </div>
        </div>

        {galleryAssistEnabled && (
          <div className="mx-4 mt-5 flex max-w-3xl flex-wrap items-center gap-3 border border-black/10 bg-[#f4f4f2] px-4 py-3 text-sm md:mx-8">
            <Check className="size-4" />
            <span>Use favorite, share, slideshow, face search, and download tools from the gallery bar.</span>
          </div>
        )}

        {favoritesPanelOpen && (
          <section className="border-b border-black/10 bg-[#fbfaf8] px-4 py-7 md:px-8">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-black/45">My Favorite</p>
                <h2 className="mt-2 text-2xl font-semibold">{title}</h2>
              </div>
              <p className="text-sm text-black/55">{favoriteGalleryImages.length} photo{favoriteGalleryImages.length === 1 ? "" : "s"}</p>
            </div>
            {favoriteGalleryImages.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {favoriteGalleryImages.map((photo) => (
                  <button key={photo._id} className="group relative aspect-[4/3] overflow-hidden bg-white" onClick={() => setActiveImage(photo)} type="button">
                    <GalleryImage src={imageSrc(photo.thumbnailUrl || photo.url)} fallbackSrc={imageSrc(photo.fallbackThumbnailUrl || photo.fallbackUrl || photo.url)} fallbackWatermarked={photo.fallbackWatermarked} alt={displayCaption(photo)} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" watermark={photo.watermark} />
                    <span className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-white text-red-500 shadow">
                      <Star className="size-4 fill-current" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex min-h-36 items-center justify-center border border-dashed border-black/15 bg-white text-sm text-black/50">
                Favorite photos from this collection will show here.
              </div>
            )}
            {favoriteSettings?.autoShareToPrintShop && favoriteImageIds.size > 0 && (
              <button type="button" onClick={openFavorites} className="mt-5 inline-flex h-11 items-center gap-2 bg-[#6337d8] px-5 text-sm font-bold text-white">
                <Printer className="size-4" /> Review & finish selection
              </button>
            )}
          </section>
        )}

        {emailRegistrationEnabled && !visitorEmailSaved && (
          <div className="mx-4 mt-5 flex max-w-xl flex-wrap items-center gap-3 border border-black/10 bg-white px-4 py-3 md:mx-8">
            <input
              value={visitorEmail}
              onChange={(event) => setVisitorEmail(event.target.value)}
              placeholder="Email for gallery access"
              className="h-10 min-w-0 flex-1 border bg-white px-3 text-sm text-black outline-none"
            />
            {showEmailRegistrationMarketingOptIn && (
              <label className="flex min-w-full items-center gap-2 text-xs text-[#666]">
                <input type="checkbox" checked={visitorMarketingOptIn} onChange={(event) => setVisitorMarketingOptIn(event.target.checked)} />
                <span>Subscribe to updates and special offers</span>
              </label>
            )}
            <button
              className="h-10 shrink-0 rounded-[6px] bg-gradient-to-r from-[#5527c9] to-[#7436db] px-4 text-sm font-bold text-white disabled:opacity-45"
              disabled={!visitorEmail.includes("@")}
              onClick={() => setVisitorEmailSaved(true)}
              type="button"
            >
              Continue
            </button>
          </div>
        )}

        {(photoDownloadsEnabled || videoDownloadsEnabled) && boolSetting(download.limitDownloads) && maxDownloads > 0 && (
          <p className="mx-4 mt-4 text-sm md:mx-8" style={{ color: accent }}>
            {Math.max(0, maxDownloads - downloadCount)} downloads remaining
          </p>
        )}

        {readyDownloadUrl && (
          <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-white px-5 py-3 text-black shadow-xl">
            <a href={readyDownloadUrl} rel="noreferrer" className="font-semibold underline">Download again (valid 24 hours)</a>
            <button type="button" onClick={() => setReadyDownloadUrl("")} aria-label="Dismiss download link"><X className="size-4" /></button>
          </div>
        )}
        {shareNotice && (
          <p className="mx-4 mt-5 inline-flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full bg-black px-4 py-2 text-sm font-semibold text-white md:mx-8">
            <Check className="size-4" />
            <span className="min-w-0 break-words">{shareNotice}</span>
          </p>
        )}
        {favoriteSettings?.description && (
          <p className="mx-4 mt-5 max-w-2xl text-sm leading-6 md:mx-8" style={{ color: accent }}>
            {favoriteSettings.description}
          </p>
        )}
        {maxFavoriteCount > 0 && (
          <p className="mx-4 mt-2 text-sm font-semibold md:mx-8" style={{ color: accent }}>
            {favoriteImageIds.size} / {maxFavoriteCount} favorites used
          </p>
        )}
        {faceError && !faceSheetOpen && !faceBusy && (
          <p role="alert" className="mx-4 mt-5 text-sm text-red-700 md:mx-8">{faceError}</p>
        )}
        {faceResults !== null && (
          <div className="mx-4 mt-5 flex flex-wrap items-center justify-between gap-2 text-sm md:mx-8" style={{ color: accent }}>
            <div role="status">
              {faceBusy ? "Finding matching photos..." : faceError && faceMatchThreshold === null
                ? "Face filter active - no verified results yet"
                : "Face filter active - " + visibleImages.length + " matching photos" +
                  (faceScope !== null || favoritesPanelOpen ? " in this view (" + faceResults.length + " across all sets)" : " across all sets")}
              {selectedFace && faceMatchThreshold !== null && !faceBusy && (
                <p className="mt-1 text-xs text-[#777]">
                  {faceResults.length.toLocaleString()} verified matches across all sets. {faceProgress?.indexing ? "Matches update as new photos are indexed." : "Search completed."}
                </p>
              )}
              {ownerPreview && faceMatchThreshold !== null && <span className="ml-2 text-xs opacity-70">(Cosine threshold: {faceMatchThreshold.toFixed(2)})</span>}
              {faceProgress?.indexing && <p className="mt-1 text-xs text-[#777]">
                {faceProgress.indexedImages} / {faceProgress.totalImages} photos scanned. More results may become available as indexing finishes.
              </p>}
            </div>
            {selectedFace && <button
              type="button"
              disabled={faceBusy || faceProgress?.status === "preparing"}
              className="shrink-0 border border-black/10 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50"
              onClick={() => void filterBySavedFace(selectedFace, true)}
            >Refresh matches</button>}
          </div>
        )}

        <div
          id="gallery"
          className="mt-0 bg-white p-0"
        >
          {showInitialSetSkeleton ? (
            <div
              className={cn(
                "grid gap-1",
                galleryLayout === "masonry"
                  ? photoGridDensity.masonrySkeleton
                  : galleryLayout === "classic"
                    ? photoGridDensity.classic
                    : galleryLayout === "custom"
                      ? customGridColumns
                      : "grid-cols-2 lg:grid-cols-4",
              )}
              aria-label="Loading photos"
              aria-busy="true"
            >
              {Array.from({ length: 8 }).map((_, index) => (
                <div
                  key={index}
                  className={cn(
                    "animate-pulse bg-gradient-to-br from-[#eeeeeb] via-[#f8f8f6] to-[#e9e9e6]",
                    index % 3 === 0 ? "aspect-[4/5]" : index % 3 === 1 ? "aspect-[3/2]" : "aspect-square",
                  )}
                />
              ))}
            </div>
          ) : faceFilterActive && !faceBusy && visibleImages.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[#777]">
              No matching photos in this view. Choose another set or All sets; Show all clears the filter.
            </div>
          ) : galleryLayout === "masonry" ? (
            <ResponsiveMasonry columnsCountBreakPoints={photoGridDensity.masonryBreakpoints}>
              <Masonry gutter={`${masonryGapPx}px`}>{galleryTiles}</Masonry>
            </ResponsiveMasonry>
          ) : (
            <div
              className={cn(
                galleryLayout === "classic" && "grid",
                galleryLayout === "classic" && photoGridDensity.classic,
                galleryLayout === "art" && "grid auto-rows-[minmax(180px,46vw)] grid-cols-2 sm:auto-rows-[260px] lg:grid-cols-4 lg:auto-rows-[300px]",
                galleryLayout === "custom" && customGridColumns,
              )}
              style={{ gap: `${masonryGapPx}px` }}
            >
              {galleryTiles}
            </div>
          )}
          {canLoadMoreImages && (
            <div ref={loaderRef} className="flex h-20 items-center justify-center">
              {imagesLoadingMore && activeSetLoadedCount > 0 && (
                <Loader2 className="size-5 animate-spin text-black/45" />
              )}
            </div>
          )}
        </div>
      </section>

      {(preferences.termsOfService || preferences.privacyPolicy) && (
        <section className="border-t border-black/10 bg-white px-5 py-8 md:px-8">
          <div className="mx-auto grid max-w-4xl gap-4 text-sm leading-6" style={{ color: fg }}>
            {preferences.termsOfService && (
              <details className="border border-black/10 p-4">
                <summary className="cursor-pointer font-bold">Terms of Service</summary>
                <p className="mt-3 whitespace-pre-line text-[#666]">{preferences.termsOfService}</p>
              </details>
            )}
            {preferences.privacyPolicy && (
              <details className="border border-black/10 p-4">
                <summary className="cursor-pointer font-bold">Privacy Policy</summary>
                <p className="mt-3 whitespace-pre-line text-[#666]">{preferences.privacyPolicy}</p>
              </details>
            )}
          </div>
        </section>
      )}

      {favoriteTools.overlays}
      {downloadScopeOpen && (
        <div className="fixed inset-0 z-[71] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white p-6 text-[#202326] shadow-[0_28px_90px_rgba(0,0,0,0.32)]">
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-[0.22em] text-[#777]">Download photos</p><h2 className="mt-2 text-2xl font-semibold">What would you like to download?</h2></div>
              <button type="button" onClick={() => setDownloadScopeOpen(false)} aria-label="Close download options"><X className="size-5" /></button>
            </div>
            <div className="mt-6 grid gap-3">
              <button type="button" className="border px-4 py-4 text-left transition hover:border-[#6337d8] hover:bg-[#f7f4ff]" onClick={() => { setDownloadScopeOpen(false); void downloadAllImages("", "all"); }}><span className="block font-semibold">Full gallery</span><span className="mt-1 block text-xs text-[#666]">Download every available photo.</span></button>
              <button type="button" className="border px-4 py-4 text-left transition hover:border-[#6337d8] hover:bg-[#f7f4ff]" onClick={() => { setDownloadScopeOpen(false); void downloadAllImages("", "set"); }}><span className="block font-semibold">Current set</span><span className="mt-1 block text-xs text-[#666]">Download only {gallerySets.find((set) => set.id === activeSetId)?.name || "this set"}.</span></button>
              <button type="button" disabled={!favoriteImageIds.size} className="border px-4 py-4 text-left transition hover:border-[#6337d8] hover:bg-[#f7f4ff] disabled:cursor-not-allowed disabled:opacity-40" onClick={() => { setDownloadScopeOpen(false); void downloadAllImages("", "favorites"); }}><span className="block font-semibold">Favorites</span><span className="mt-1 block text-xs text-[#666]">Download your {favoriteImageIds.size} favorite photo{favoriteImageIds.size === 1 ? "" : "s"}.</span></button>
            </div>
          </div>
        </div>
      )}
      {zipDownloading && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white p-7 text-center text-[#202326] shadow-[0_28px_90px_rgba(0,0,0,0.32)]">
            <div className="relative mx-auto flex size-20 items-center justify-center rounded-full bg-[#f2edff] text-[#6337d8]">
              <Download className="size-7 animate-bounce" />
              <span className="absolute inset-0 animate-ping rounded-full border border-[#7d55e7]/30" />
            </div>
            <h2 className="mt-6 text-xl font-semibold">Preparing ZIP download</h2>
            <p className="mt-2 text-sm text-[#666]">{zipStage}</p>
            <div className="mx-auto mt-6 flex w-28 items-end justify-center gap-1.5">
              {[0, 1, 2, 3, 4].map((index) => <span key={index} className="h-2 w-3 animate-pulse rounded-full bg-[#6337d8]" style={{ animationDelay: `${index * 120}ms` }} />)}
            </div>
          </div>
        </div>
      )}
      {downloadEmailOpen && (
        <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-[390px] bg-white p-6 text-[#111] shadow-[0_24px_70px_rgba(0,0,0,0.28)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#777]">Download access</p>
                <h2 className="mt-2 text-2xl font-semibold">Enter your email</h2>
              </div>
              <button onClick={() => { setDownloadEmailOpen(false); setPendingDownload(null); }} aria-label="Close email dialog">
                <X className="size-5" />
              </button>
            </div>
            <input
              value={downloadEmailDraft}
              onChange={(event) => setDownloadEmailDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitDownloadEmail();
              }}
              placeholder="you@example.com"
              className="mt-6 h-12 w-full border bg-white px-4 text-sm text-black outline-none"
              autoFocus
            />
            {marketingOptIn.download && (
              <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#666]">
                <input type="checkbox" checked={downloadMarketingOptIn} onChange={(event) => setDownloadMarketingOptIn(event.target.checked)} className="mt-1" />
                <span>Send me updates and special offers.</span>
              </label>
            )}
            <button
              className="mt-5 h-11 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-sm font-bold text-white disabled:opacity-50"
              onClick={submitDownloadEmail}
              disabled={!downloadEmailDraft.includes("@")}
              type="button"
            >
              Continue download
            </button>
          </div>
        </div>
      )}
      {pinDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-[380px] bg-white p-6 text-[#111] shadow-[0_24px_70px_rgba(0,0,0,0.28)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#777]">Protected downloads</p>
                <h2 className="mt-2 text-2xl font-semibold">Enter PIN</h2>
              </div>
              <button onClick={() => setPinDialogOpen(false)} aria-label="Close PIN dialog">
                <X className="size-5" />
              </button>
            </div>
            <input
              value={pinDraft}
              onChange={(event) => setPinDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") unlockDownloads();
              }}
              placeholder="Download PIN"
              className="mt-6 h-12 w-full border bg-white px-4 text-sm text-black outline-none"
              autoFocus
            />
            {pinDraft && pinDraft.trim() !== String(download.downloadPinCode ?? "").trim() && (
              <p className="mt-3 text-xs font-semibold text-red-600">PIN does not match.</p>
            )}
            <button
              className="mt-5 h-11 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-sm font-bold text-white disabled:opacity-50"
              onClick={unlockDownloads}
              disabled={!pinDraft.trim()}
              type="button"
            >
              Unlock downloads
            </button>
          </div>
        </div>
      )}

      <Dialog open={Boolean(shareTarget)} onOpenChange={(open) => !open && setShareTarget(null)}>
        <DialogContent className="max-w-[calc(100%-1.5rem)] gap-0 overflow-hidden p-0 sm:max-w-[440px]">
          <DialogHeader className="px-6 pb-5 pt-6 pr-14">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
                <Share2 aria-hidden="true" />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <DialogTitle>
                  {shareTarget?.kind === "photo" ? "Share photo" : "Share gallery"}
                </DialogTitle>
                <DialogDescription>
                  Copy link or send it from your device.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="px-6 pb-6">
            <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground" htmlFor="share-link">
              Direct link
            </label>
            <InputGroup className="h-12 rounded-xl bg-muted/45 pl-1">
              <InputGroupInput
                id="share-link"
                aria-label="Share link"
                value={shareTarget?.url ?? ""}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label="Copy share link"
                  className="h-8 rounded-lg px-3"
                  onClick={() => void copyShareLink()}
                  variant="default"
                >
                  <Copy data-icon="inline-start" />
                  Copy
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </div>

          <DialogFooter className="m-0 rounded-none p-4 sm:justify-stretch">
            <Button className="h-11 w-full" onClick={() => void shareWithDevice()} type="button">
              <Share2 data-icon="inline-start" />
              Share
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {activeImage && (
        <div className="fixed inset-0 z-50 isolate flex items-center justify-center overflow-hidden bg-black px-2 pb-4 pt-16 sm:p-4" role="dialog" data-photo-viewer aria-modal="true" aria-label={`Preview ${displayFilename(activeImage) || "photo"}`}>
          <button className="polished-icon-button absolute left-3 top-3 z-30 sm:left-5 sm:top-5" onClick={() => setActiveImage(null)} aria-label="Back to gallery" title="Back">
            <ChevronLeft className="size-5" />
          </button>
          <PhotoViewerArrows
            key={activeSetId}
            items={visibleImages}
            activeId={activeImage._id}
            onSelect={setActiveImage}
            hasMore={canLoadMoreImages}
            loadingMore={imagesLoadingMore}
            loadMore={() => loadMoreImages(activeSetId)}
            keyboardEnabled={!downloadEmailOpen && !pinDialogOpen && !shareTarget && !downloadScopeOpen && !popupOpen && !faceSheetOpen}
          />
          {photoOptions(activeImage, Math.max(0, visibleImages.findIndex((photo) => photo._id === activeImage._id)))}
          {isVideo(activeImage) ? (
            <video key={activeImage._id} src={imageSrc(activeImage.url)} className="relative z-0 max-h-full max-w-full object-contain" controls autoPlay />
          ) : (
            <ProgressivePhotoPreview
              key={activeImage._id}
              src={imageSrc(activeImage.url)}
              previewSrc={imageSrc(activeImage.thumbnailUrl || activeImage.responsive?.small || activeImage.fallbackThumbnailUrl)}
              fallbackSrc={imageSrc(activeImage.fallbackUrl || activeImage.fallbackThumbnailUrl || activeImage.thumbnailUrl || activeImage.url)}
              srcSet={responsiveImageSrcSet(activeImage)}
              sizes="100vw"
              alt={displayCaption(activeImage)}
              width={activeImage.width}
              height={activeImage.height}
              placeholder={activeImage.blurDataUrl}
              watermark={activeImage.watermark}
              previewWatermarked={activeImage.thumbnailUrl || activeImage.responsive?.small ? activeImage.watermarked : activeImage.fallbackWatermarked}
              fallbackWatermarked={activeImage.fallbackWatermarked}
              className="h-full w-full"
            />
          )}
          {showFilenames && displayFilename(activeImage) && (
            <p className="absolute bottom-4 left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 truncate rounded-full bg-black/70 px-4 py-2 text-sm font-semibold text-white backdrop-blur">
              {displayFilename(activeImage)}
            </p>
          )}
        </div>
      )}

      {slideshowImage && (
        <div className="fixed inset-0 z-50 isolate flex items-center justify-center overflow-hidden bg-black px-2 pb-4 pt-16 sm:p-4" onDoubleClick={closeSlideshow}>
          <button className="polished-icon-button absolute left-3 top-3 z-30 sm:left-5 sm:top-5" onClick={closeSlideshow} aria-label="Back to gallery" title="Back">
            <ChevronLeft className="size-5" />
          </button>
          <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-white/10 px-3 py-2 text-sm font-bold text-white backdrop-blur sm:left-5 sm:right-auto sm:top-20 sm:translate-x-0 sm:px-4">
            {slideshowPosition + 1} / {visibleImages.length}
          </div>
          <button className="absolute left-2 top-1/2 z-30 -translate-y-1/2 rounded-full bg-white/90 p-2.5 text-black shadow sm:left-5 sm:p-3" onClick={showPreviousSlide} aria-label="Previous slide" type="button">
            <ChevronLeft className="size-5 sm:size-6" />
          </button>
          <button className="absolute right-2 top-1/2 z-30 -translate-y-1/2 rounded-full bg-white/90 p-2.5 text-black shadow sm:right-5 sm:p-3" onClick={showNextSlide} aria-label="Next slide" type="button">
            <ChevronRight className="size-5 sm:size-6" />
          </button>
          {photoOptions(slideshowImage, slideshowPosition)}
          {isVideo(slideshowImage) ? (
            <video key={slideshowImage._id} src={imageSrc(slideshowImage.url)} className="relative z-0 max-h-full max-w-full object-contain" controls autoPlay />
          ) : (
            <ProgressivePhotoPreview
              key={slideshowImage._id}
              src={imageSrc(slideshowImage.url)}
              previewSrc={imageSrc(slideshowImage.thumbnailUrl || slideshowImage.responsive?.small || slideshowImage.fallbackThumbnailUrl)}
              fallbackSrc={imageSrc(slideshowImage.fallbackUrl || slideshowImage.fallbackThumbnailUrl || slideshowImage.thumbnailUrl || slideshowImage.url)}
              srcSet={responsiveImageSrcSet(slideshowImage)}
              sizes="100vw"
              alt={displayCaption(slideshowImage)}
              width={slideshowImage.width}
              height={slideshowImage.height}
              placeholder={slideshowImage.blurDataUrl}
              watermark={slideshowImage.watermark}
              previewWatermarked={slideshowImage.thumbnailUrl || slideshowImage.responsive?.small ? slideshowImage.watermarked : slideshowImage.fallbackWatermarked}
              fallbackWatermarked={slideshowImage.fallbackWatermarked}
              className="h-full w-full"
            />
          )}
          {showFilenames && displayFilename(slideshowImage) && (
            <p className="absolute bottom-4 left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 truncate rounded-full bg-white/90 px-4 py-2 text-sm font-semibold text-black shadow">
              {displayFilename(slideshowImage)}
            </p>
          )}
        </div>
      )}

      {faceSheetOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30">
          <aside className="h-full w-full max-w-[380px] overflow-y-auto overscroll-contain bg-white px-5 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] text-[#111] shadow-[-18px_0_40px_rgba(0,0,0,0.18)] sm:px-6 sm:pt-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 pt-1">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#777]">Face filter</p>
                <h2 className="mt-2 text-2xl font-semibold leading-tight">People in album</h2>
              </div>
              <button
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white text-black/70 transition hover:bg-black hover:text-white"
                onClick={() => setFaceSheetOpen(false)}
                aria-label="Close face filter"
                type="button"
              >
                <X className="size-4" />
              </button>
            </div>
            {(faceBusy || (faceListLoading && !faces.length)) && (
              <div className="mt-7 flex items-center gap-2 text-sm font-medium text-[#666]">
                <Loader2 className="size-4 animate-spin" />
                {faceBusy ? "Finding matching photos..." : "Loading faces..."}
              </div>
            )}
            {faceError && !faceBusy && (
              <p className="mt-6 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                {faceError}
              </p>
            )}
            {!faceReady && !faceBusy && !faceError && (
              <div className="mt-6 rounded-lg bg-[#f6f3ff] px-4 py-3 text-sm leading-6 text-[#5d45a5]">
                <div className="flex items-center gap-2 font-semibold">
                  <Loader2 className="size-4 animate-spin" />
                  Face indexing is reconnecting
                </div>
                <p className="mt-1 text-xs text-[#7665aa]">
                  Your photos stay queued. This panel will refresh automatically when the background face service is ready.
                </p>
              </div>
            )}
            <div className="mt-6 rounded-xl border border-black/5 bg-[#f6f6f4] px-4 py-4">
              {faceProgress ? <FaceIndexProgressBar progress={faceProgress} stale={faceProgressStale} scanned /> :
                <p className="text-xs text-[#777]">{faceProgressStale ? "Progress unavailable. Retrying..." : "Loading indexing progress..."}</p>}
              {facesIndexing && <p className="mt-3 text-xs leading-5 text-[#777]">
                {faceProgress?.status === "preparing" ? "Preparing the new index." : faces.length > 0
                  ? "Available groups will refresh while the remaining photos are indexed."
                  : "Face groups appear after at least " + faceMinPhotos + " distinct photos."}
              </p>}
            </div>
            {faceReady && !faceBusy && !faceListLoading && !faces.length && !facesIndexing && !faceError && (
              <p className="mt-8 text-sm leading-6 text-[#666]">
                {faceNextCursor ? "No usable face previews on this page. Open the next page." : "No usable face previews found yet."}
              </p>
            )}
            {faces.length > 0 && <p className="mt-4 text-xs leading-5 text-[#777]">
              Select a face to see matching photos across all sets. Counts are verified before they appear.
            </p>}
            <div ref={faceGridRef} className="mt-8 grid grid-cols-3 gap-3 sm:gap-5">
              {(faceProgress?.status === "preparing" ? [] : faces).map((face) => (
                <PublicFaceOption
                  key={face.id + ":" + face.reference + ":" + face.imageUrl}
                  src={imageSrc(face.imageUrl)}
                  label={face.label}
                  box={face.box}
                  photoCount={face.photoCount}
                  faceId={face.id}
                  reference={face.reference}
                  selected={selectedFace?.id === face.id && selectedFace?.reference === face.reference}
                  lastSearchCount={selectedFace?.id === face.id && selectedFace?.reference === face.reference && faceMatchThreshold !== null && faceResults !== null && !faceBusy
                    ? faceResults.length : verifiedCounts[verifiedFaceCountKey(face)]}
                  disabled={faceBusy || !faceReady}
                  onSelect={() => void filterBySavedFace(face)}
                />
              ))}
            </div>
            {(facePageCursor || faceNextCursor) && <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <Button size="sm" variant="outline" disabled={!facePageCursor || faceListLoading || faceBusy} onClick={() => void loadFaces(false, false, null)}>Most photos</Button>
              <Button size="sm" variant="outline" disabled={!faceNextCursor || faceListLoading || faceBusy} onClick={() => void loadFaces(false, false, faceNextCursor)}>Next faces <ChevronRight className="size-4" /></Button>
            </div>}
            {faceLegacyLimited && <p className="mt-4 text-xs leading-5 text-[#777]">This older index has a limited face preview. The photographer can re-index the collection to restore all pages.</p>}
          </aside>
        </div>
      )}
    </main>
      )}
    </>
  );
}

function imageSrc(url?: string) {
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://ai-photo-book-moment-backend.wrtsxa.easypanel.host";
  return url.startsWith("/") ? `${baseUrl}${url}` : url;
}

function warmPublicImageCache(url?: string) {
  if (typeof window === "undefined") return;
  const src = imageSrc(url);
  if (!src) return;
  const image = new Image();
  image.decoding = "async";
  image.fetchPriority = "high";
  image.src = src;
}

function isPersistedImageId(value: string) {
  return /^[a-f\d]{24}$/i.test(value);
}

function displayImageUrl(image: PublicImage) {
  return image.thumbnailUrl || image.url;
}

function responsiveImageSrcSet(image: PublicImage) {
  if (!image.responsive) return undefined;
  return [
    image.responsive.small
      ? `${imageSrc(image.responsive.small)} 480w`
      : "",
    image.responsive.medium
      ? `${imageSrc(image.responsive.medium)} 960w`
      : "",
    image.responsive.large
      ? `${imageSrc(image.responsive.large)} 1600w`
      : "",
    image.url ? `${imageSrc(image.url)} 2560w` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function displayFilename(image: PublicImage) {
  return imageDisplayName(image, "");
}

function displayCaption(image: PublicImage) {
  return (
    image.metadata?.caption ||
    image.metadata?.description ||
    image.metadata?.title ||
    displayFilename(image) ||
    "Photo"
  );
}

function sharpenStyle(level: "optimal" | "low" | "high"): CSSProperties | undefined {
  if (level === "low") return { filter: "contrast(1.01)" };
  if (level === "high") return { filter: "contrast(1.08) saturate(1.04)" };
  return { filter: "contrast(1.04) saturate(1.02)" };
}

function isVideo(image: PublicImage) {
  return image.mediaType === "video" || String(image.mimetype || "").startsWith("video/");
}

function imageSetId(image: PublicImage) {
  return image.setId || "highlights";
}

function safeDownloadName(value: string) {
  return value
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "collection";
}

function GalleryTile({
  photo,
  masonry,
  crop,
  imageSizes,
  sharpeningLevel,
  showFilename,
  priority,
  parallax,
  parallaxStrength,
  onPreview,
}: {
  photo: PublicImage;
  masonry: boolean;
  crop: boolean;
  imageSizes: string;
  sharpeningLevel: "optimal" | "low" | "high";
  showFilename: boolean;
  priority: boolean;
  parallax: boolean;
  parallaxStrength: number;
  onPreview: (photo: PublicImage) => void;
}) {
  return (
    <div
      id={`photo-${photo._id}`}
      className={cn(
        "relative mb-0 w-full break-inside-avoid bg-[#f4f4f2] text-left",
        crop && "h-full overflow-hidden",
      )}
      style={{
        contentVisibility: masonry ? "visible" : "auto",
        containIntrinsicSize:
          !masonry && Number(photo.width) > 0 && Number(photo.height) > 0
            ? `auto ${Math.max(
                180,
                Math.round((320 * Number(photo.height)) / Number(photo.width)),
              )}px`
            : masonry ? undefined : "auto 300px",
      }}
    >
      <button
        className={cn("block w-full", crop && "h-full")}
        onPointerEnter={() => warmPublicImageCache(photo.url)}
        onFocus={() => warmPublicImageCache(photo.url)}
        onClick={() => onPreview(photo)}
        type="button"
        aria-label={`Open ${displayFilename(photo) || "photo"}`}
      >
        {isVideo(photo) ? (
          <span className={cn("relative block w-full bg-black", crop ? "h-full" : "aspect-video")}>
            <video src={imageSrc(photo.url)} className="h-full w-full object-cover opacity-80" preload={priority ? "metadata" : "none"} muted />
            <span className="absolute inset-0 flex items-center justify-center text-white">
              <Play className="size-10 fill-current" />
            </span>
          </span>
        ) : (
          <GalleryImage
            src={imageSrc(displayImageUrl(photo))}
            fallbackSrc={imageSrc(photo.fallbackThumbnailUrl || photo.fallbackUrl || photo.url)}
            srcSet={responsiveImageSrcSet(photo)}
            sizes={imageSizes}
            alt={displayCaption(photo)}
            width={photo.width}
            height={photo.height}
            className={crop ? "block h-full w-full object-cover" : "block h-auto w-full"}
            style={sharpenStyle(sharpeningLevel)}
            priority={priority}
            parallax={parallax}
            parallaxStrength={parallaxStrength}
            watermark={photo.watermark}
            fallbackWatermarked={photo.fallbackWatermarked}
          />
        )}
      </button>
      {showFilename && displayFilename(photo) && (
        <p className={cn("truncate border-t border-black/5 bg-white px-3 py-2 text-xs text-[#555]", crop && "absolute inset-x-0 bottom-0 bg-white/90 backdrop-blur")}>
          {displayFilename(photo)}
        </p>
      )}
    </div>
  );
}

function GalleryImage({
  src,
  fallbackSrc,
  srcSet,
  sizes,
  alt,
  width,
  height,
  className,
  style,
  onShape,
  priority = false,
  parallax = false,
  parallaxStrength = 36,
  watermark,
  fallbackWatermarked = false,
  showLoader = false,
}: {
  src: string;
  fallbackSrc?: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: CSSProperties;
  onShape?: (shape: "portrait" | "landscape" | "square") => void;
  priority?: boolean;
  parallax?: boolean;
  parallaxStrength?: number;
  watermark?: ImageWatermark;
  fallbackWatermarked?: boolean;
  showLoader?: boolean;
}) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [useSrcSet, setUseSrcSet] = useState(Boolean(srcSet));
  const [fallbackActive, setFallbackActive] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    setCurrentSrc(src);
    setUseSrcSet(Boolean(srcSet));
    setFallbackActive(false);
    setLoaded(false);
  }, [src, srcSet]);

  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
  }, [currentSrc, useSrcSet]);

  useEffect(() => {
    if (
      loaded ||
      fallbackActive ||
      !fallbackSrc ||
      currentSrc === fallbackSrc ||
      (!priority && !showLoader)
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLoaded(false);
      setUseSrcSet(false);
      setCurrentSrc(fallbackSrc);
      setFallbackActive(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [
    currentSrc,
    fallbackActive,
    fallbackSrc,
    loaded,
    priority,
    showLoader,
  ]);

  useEffect(() => {
    const image = imageRef.current;
    const frame = frameRef.current;
    if (!image || !frame) return;
    if (!parallax || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      image.style.transform = "";
      image.style.willChange = "";
      return;
    }

    let raf = 0;
    const strength = Math.min(80, Math.max(12, Number(parallaxStrength) || 36));
    const scrollParent = (() => {
      let node = frame.parentElement;
      while (node && node !== document.body) {
        const overflowY = window.getComputedStyle(node).overflowY;
        if (/(auto|scroll|overlay)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
        node = node.parentElement;
      }
      return null;
    })();
    const update = () => {
      raf = 0;
      const rect = frame.getBoundingClientRect();
      const rootRect = scrollParent?.getBoundingClientRect();
      const top = rootRect?.top ?? 0;
      const height = Math.max(1, rootRect?.height ?? window.innerHeight);
      const center = top + height / 2;
      const progress = Math.min(1, Math.max(-1, (rect.top + rect.height / 2 - center) / (height * 0.55)));
      const y = -progress * strength;
      image.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(1.12)`;
    };
    const requestUpdate = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    image.style.willChange = "transform";
    image.style.transformOrigin = "center center";
    update();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    scrollParent?.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", requestUpdate);
      scrollParent?.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      image.style.transform = "";
      image.style.willChange = "";
    };
  }, [currentSrc, parallax, parallaxStrength, useSrcSet]);
  const validWidth = Math.max(0, Number(width ?? 0));
  const validHeight = Math.max(0, Number(height ?? 0));
  const hasIntrinsicSize = validWidth > 0 && validHeight > 0;
  const fullHeight = Boolean(className?.includes("h-full"));

  return (
    <span
      ref={frameRef}
      className={cn(
        "relative block w-full overflow-hidden bg-[#f4f4f2]",
        (parallax || fullHeight) && "overflow-hidden",
        fullHeight && "h-full",
        showLoader && "min-h-[45vh] bg-black/20",
      )}
      style={
        hasIntrinsicSize && !fullHeight && !showLoader
          ? { aspectRatio: `${validWidth} / ${validHeight}` }
          : undefined
      }
    >
      {!loaded && (
        <span
          className={cn(
            "pointer-events-none absolute inset-0 z-10 flex items-center justify-center",
            showLoader
              ? "bg-black/20"
              : "animate-pulse bg-gradient-to-br from-[#eeeeeb] via-[#f7f7f5] to-[#e9e9e6]",
          )}
          aria-hidden="true"
        >
          {showLoader && (
            <span className="flex size-12 items-center justify-center rounded-full bg-black/55 text-white shadow-lg backdrop-blur">
              <Loader2 className="size-6 animate-spin" />
            </span>
          )}
        </span>
      )}
      <img
        key={`${currentSrc}|${useSrcSet ? "responsive" : "single"}`}
        ref={imageRef}
        src={currentSrc}
        srcSet={useSrcSet && currentSrc === src ? srcSet : undefined}
        sizes={useSrcSet && currentSrc === src ? sizes : undefined}
        alt={alt}
        width={hasIntrinsicSize ? validWidth : undefined}
        height={hasIntrinsicSize ? validHeight : undefined}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={(event) => {
          setLoaded(true);
          const image = event.currentTarget;
          const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
          onShape?.(
            ratio > 1.12 ? "landscape" : ratio < 0.9 ? "portrait" : "square",
          );
        }}
        onError={() => {
          setLoaded(false);
          if (useSrcSet && srcSet && currentSrc === src) {
            setUseSrcSet(false);
            return;
          }
          if (fallbackSrc && currentSrc !== fallbackSrc) {
            setCurrentSrc(fallbackSrc);
            setUseSrcSet(false);
            setFallbackActive(true);
          }
        }}
        className={cn(
          className,
          "transition-opacity duration-200",
          loaded ? "opacity-100" : "opacity-0",
        )}
        style={style}
      />
      {fallbackActive && loaded && watermark && !fallbackWatermarked && (
        <ImageWatermarkOverlay watermark={watermark} />
      )}
    </span>
  );
}

function coverTextOrDefault(value: string | undefined, fallback: string) {
  return value && !["Avery Studio", "Sarah & Daniel", "June 14, 2026", "View Gallery"].includes(value)
    ? value
    : fallback;
}

function boolSetting(value: unknown) {
  if (typeof value === "string") return value.toLowerCase() !== "false" && value !== "0";
  return Boolean(value);
}

async function compressFaceSearchImage(file: File) {
  if (!file.type.startsWith("image/") || file.size <= 1024 * 1024 * 2) return file;
  const bitmap = await createImageBitmap(file);
  const maxSize = 1280;
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], "face-search.jpg", { type: "image/jpeg" });
}

function decodeRouteText(value: string) {
  let decoded = value;
  for (let index = 0; index < 3; index += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded;
}

function formatPublicDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
