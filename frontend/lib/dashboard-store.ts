import { create } from "zustand";
import type { CollectionCampaignScope } from "@/lib/collection-email-audience";
import type { CoverAnimationDesign } from "@/lib/cover-animation";
import { EMAIL_DEFAULT_BLOCK_ORDER } from "@/lib/gallery-email";
import {
  defaultEmailTemplates,
  type CustomCoverTemplate,
  type EmailTemplateItem as CmsEmailTemplateItem,
} from "@/lib/home-cms";

export type EmailTemplateItem = CmsEmailTemplateItem;

export type PresetEditorPanel =
  | "general"
  | "design"
  | "privacy"
  | "download"
  | "favorite"
  | "store";

export type PresetDesignSettings = CoverAnimationDesign & {
  cover: string;
  coverSmallTitle: string;
  coverTitle: string;
  coverDate: string;
  coverButtonText: string;
  showCoverSmallTitle: boolean;
  showCoverTitle: boolean;
  showCoverDate: boolean;
  showCoverButton: boolean;
  typography: string;
  customFontName?: string;
  customFontDataUrl?: string;
  coverFontName?: string;
  coverFontDataUrl?: string;
  coverSmallTitleFontSizePx?: number;
  coverTitleFontSizePx?: number;
  coverDateFontSizePx?: number;
  coverButtonFontSizePx?: number;
  galleryTitleFontSizePx?: number;
  galleryNavigationFontSizePx?: number;
  coverSmallTitleColor?: string;
  coverTitleColor?: string;
  coverDateColor?: string;
  coverButtonColor?: string;
  galleryTitleColor?: string;
  galleryNavigationColor?: string;
  textColor?: string;
  coverFocalX?: number;
  coverFocalY?: number;
  coverMediaType?: "image" | "video";
  logoRevealEnabled?: boolean;
  logoRevealStyle?: "fade" | "scale" | "slide" | "blur" | "shutter";
  logoRevealDurationMs?: number;
  logoRevealOncePerSession?: boolean;
  coverMotion?: "none" | "fade" | "slow-zoom" | "rise";
  galleryParallaxEnabled?: boolean;
  galleryParallaxStrength?: number;
  color: string;
  gridStyle: "Vertical" | "Horizontal" | "Art" | "Custom";
  thumbnailSize: "Regular" | "Large" | "Extra Large";
  gridSpacing: "Regular" | "Large";
  gridColumns?: 2 | 3 | 4 | 5 | 6;
  gridSpacingPx?: number;
  customAspectRatio?: "natural" | "square" | "portrait" | "landscape";
  navigationStyle: "Icon Only" | "Icon & Text";
  customCoverTemplate?: CustomCoverTemplate;
};

export type PresetDownloadSettings = {
  photoDownload: boolean;
  galleryDownload: boolean;
  singlePhotoDownload: boolean;
  singlePhotoDownloadEmailTracking: boolean;
  restrictedSinglePhotoDownloadSize: boolean;
  highResolution: boolean;
  highResolutionSize: "Original" | "3600px";
  webSize: boolean;
  webSizePx: "2048px" | "1024px" | "640px";
  videoDownload: boolean;
  downloadPin: boolean;
  downloadPinCode: string;
  restrictDownloads: boolean;
  limitDownloads: boolean;
  limitPinUsage: string;
};

export type PresetGeneralSettings = {
  collectionTags: string;
  photoSets: string;
  defaultWatermark: string;
  emailRegistration: boolean;
  marketingSubscription: boolean;
  galleryAssist: boolean;
  slideshow: boolean;
  slideshowSpeed: "slow" | "regular" | "fast";
  slideshowAutoLoop: boolean;
  socialSharing: boolean;
  language: string;
  filenameDisplay?: "show" | "hide";
  searchEngineVisibility?: "homepage" | "all" | "hidden";
  sharpeningLevel?: "optimal" | "low" | "high";
  rawPhotoSupport?: boolean;
  termsOfService?: string;
  privacyPolicy?: string;
};

export type PresetFavoriteSettings = {
  favoritePhotos: boolean;
  favoriteNotes: boolean;
  maxFavorites: string;
  description: string;
  autoShareToPrintShop: boolean;
  printShopEmail: string;
};

export type PresetStoreSettings = {
  storeStatus: boolean;
  priceSheet: string;
  productPreview: boolean;
  showPrintStoreNav?: boolean;
  showBuyPhotoButton?: boolean;
};

export type PresetItem = {
  id: string;
  name: string;
  collectionId?: string;
  general: PresetGeneralSettings;
  design: PresetDesignSettings;
  download: PresetDownloadSettings;
  favorite: PresetFavoriteSettings;
  store: PresetStoreSettings;
  updatedAt: string;
};

export type WatermarkItem = {
  id: string;
  name: string;
  type: "text" | "image";
  text: string;
  font: string;
  color: string;
  scale: number;
  opacity: number;
  position: { x: number; y: number };
  image: string;
  applyDownloads: boolean;
};

export type DashboardSettingRecord<T = unknown> = {
  _id: string;
  type: "watermark" | "preset" | "email-template" | "branding" | "preference" | "integration" | "marketing" | "album-design" | "blog-post";
  localId: string;
  name: string;
  data: T;
};

type DashboardState = {
  activeNav: string;
  collapsed: boolean;
  wizardOpen: boolean;
  wizardStep: 1 | 2 | 3;
  collectionName: string;
  eventDate: string;
  coverDesign: string;
  photos: string[];
  libraryQuery: string;
  campaignBuilderOpen: boolean;
  campaignTemplate: string;
  campaignSubject: string;
  campaignStudioName: string;
  campaignPreviewText: string;
  campaignMessage: string;
  campaignImage: string;
  campaignEyebrowText: string;
  campaignShowImage: boolean;
  campaignButtonText: string;
  campaignButtonLink: string;
  campaignButtonColor: string;
  campaignFooterText: string;
  campaignBlockOrder: string[];
  campaignTab: "email" | "recipients";
  campaignSearch: string;
  showCampaignTemplates: boolean;
  selectedRecipients: string[];
  campaignCollectionScope?: CollectionCampaignScope;
  watermarkType: "text" | "image";
  watermarkText: string;
  watermarkFont: string;
  watermarkColor: string;
  watermarkScale: number;
  watermarkOpacity: number;
  watermarkPosition: { x: number; y: number };
  watermarkImage: string;
  watermarkApplyDownloads: boolean;
  watermarkSaved: boolean;
  watermarkItems: WatermarkItem[];
  activeWatermarkId: string;
  presetEditorPanel: PresetEditorPanel;
  presetCollectionId: string;
  presetName: string;
  presetGeneral: PresetGeneralSettings;
  presetDesign: PresetDesignSettings;
  presetDownload: PresetDownloadSettings;
  presetFavorite: PresetFavoriteSettings;
  presetStore: PresetStoreSettings;
  presetSaved: boolean;
  presetItems: PresetItem[];
  activePresetId: string;
  emailTemplates: EmailTemplateItem[];
  globalEmailTemplates: EmailTemplateItem[];
  userEmailTemplates: EmailTemplateItem[];
  activeEmailTemplateId: string;
  emailTemplateSaved: boolean;
  setActiveNav: (value: string) => void;
  toggleCollapsed: () => void;
  startWizard: () => void;
  setWizardStep: (value: 1 | 2 | 3) => void;
  setCollectionName: (value: string) => void;
  setEventDate: (value: string) => void;
  setCoverDesign: (value: string) => void;
  setLibraryQuery: (value: string) => void;
  startCampaignBuilder: (template?: string, buttonLink?: string, scope?: CollectionCampaignScope) => void;
  clearCampaignRecipients: () => void;
  setCampaignTemplate: (value: string) => void;
  setCampaignSubject: (value: string) => void;
  setCampaignStudioName: (value: string) => void;
  setCampaignPreviewText: (value: string) => void;
  setCampaignMessage: (value: string) => void;
  setCampaignImage: (value: string) => void;
  setCampaignEyebrowText: (value: string) => void;
  setCampaignShowImage: (value: boolean) => void;
  setCampaignButtonText: (value: string) => void;
  setCampaignButtonLink: (value: string) => void;
  setCampaignButtonColor: (value: string) => void;
  setCampaignFooterText: (value: string) => void;
  setCampaignBlockOrder: (value: string[]) => void;
  setCampaignTab: (value: "email" | "recipients") => void;
  setCampaignSearch: (value: string) => void;
  setShowCampaignTemplates: (value: boolean) => void;
  toggleRecipient: (value: string) => void;
  closeCampaignBuilder: () => void;
  addSamplePhotos: () => void;
  resetWizard: () => void;
  setWatermarkType: (value: "text" | "image") => void;
  setWatermarkText: (value: string) => void;
  setWatermarkFont: (value: string) => void;
  setWatermarkColor: (value: string) => void;
  setWatermarkScale: (value: number) => void;
  setWatermarkOpacity: (value: number) => void;
  setWatermarkPosition: (value: { x: number; y: number }) => void;
  setWatermarkImage: (value: string) => void;
  setWatermarkApplyDownloads: (value: boolean) => void;
  addWatermarkDraft: () => void;
  selectWatermark: (id: string) => void;
  saveWatermarkSettings: () => void;
  setPresetEditorPanel: (value: PresetEditorPanel) => void;
  setPresetCollectionId: (value: string) => void;
  setPresetName: (value: string) => void;
  setPresetGeneral: (value: Partial<PresetGeneralSettings>) => void;
  setPresetDesign: (value: Partial<PresetDesignSettings>) => void;
  setPresetDownload: (value: Partial<PresetDownloadSettings>) => void;
  setPresetFavorite: (value: Partial<PresetFavoriteSettings>) => void;
  setPresetStore: (value: Partial<PresetStoreSettings>) => void;
  savePresetSettings: () => void;
  addPresetDraft: () => void;
  selectPreset: (id: string) => void;
  deletePreset: (id: string) => void;
  addEmailTemplateDraft: () => void;
  selectEmailTemplate: (id: string) => void;
  updateEmailTemplate: (value: Partial<EmailTemplateItem>) => void;
  saveEmailTemplate: () => void;
  deleteEmailTemplate: (id: string) => void;
  hydrateGlobalEmailTemplates: (templates: EmailTemplateItem[]) => void;
  hydrateUserEmailTemplates: (templates: EmailTemplateItem[]) => void;
  hydrateDashboardSettings: (settings: DashboardSettingRecord[]) => void;
};

const samplePhotos = [
  "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=500&q=80",
  "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=500&q=80",
  "https://images.unsplash.com/photo-1508808787069-421e7986016e?auto=format&fit=crop&w=500&q=80",
];

const defaultFooterText = "";

export const baseEmailTemplates: EmailTemplateItem[] = defaultEmailTemplates;

const mergeEmailTemplates = (
  userTemplates: EmailTemplateItem[],
  globalTemplates: EmailTemplateItem[] = baseEmailTemplates,
) => [
  // User-owned templates always come first everywhere: Settings, campaign
  // creation, automation creation, sharing, and any future template picker.
  ...userTemplates.map((template) => ({ ...template, source: "user" as const })),
  ...globalTemplates.map((template) => ({ ...template, source: "admin" as const })),
];

const emptyPresetGeneral: PresetGeneralSettings = {
  collectionTags: "",
  photoSets: "",
  defaultWatermark: "No watermark",
  emailRegistration: false,
  marketingSubscription: true,
  galleryAssist: false,
  slideshow: true,
  slideshowSpeed: "regular",
  slideshowAutoLoop: true,
  socialSharing: true,
  language: "English",
};

const emptyPresetDesign: PresetDesignSettings = {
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
  coverFontName: "",
  coverFontDataUrl: "",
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
  textColor: "#ffffff",
  coverFocalX: 50,
  coverFocalY: 50,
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

const emptyPresetDownload: PresetDownloadSettings = {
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

const emptyPresetFavorite: PresetFavoriteSettings = {
  favoritePhotos: true,
  favoriteNotes: true,
  maxFavorites: "",
  description: "",
  autoShareToPrintShop: false,
  printShopEmail: "",
};

const emptyPresetStore: PresetStoreSettings = {
  storeStatus: true,
  priceSheet: "",
  productPreview: false,
  showPrintStoreNav: true,
  showBuyPhotoButton: true,
};

const defaultPresetItems: PresetItem[] = [
  {
    id: "builtin-clean-classic",
    name: "Clean Classic",
    general: { ...emptyPresetGeneral, photoSets: "Featured, Ceremony, Portraits" },
    design: { ...emptyPresetDesign, cover: "Center", typography: "Classic", color: "White", gridStyle: "Vertical", gridSpacing: "Regular" },
    download: { ...emptyPresetDownload },
    favorite: { ...emptyPresetFavorite },
    store: { ...emptyPresetStore, storeStatus: false },
    updatedAt: "Built in",
  },
  {
    id: "builtin-modern-story",
    name: "Modern Story",
    general: { ...emptyPresetGeneral, photoSets: "Story, Favorites", socialSharing: true },
    design: { ...emptyPresetDesign, cover: "Left", typography: "Modern", color: "Sand", gridStyle: "Horizontal", thumbnailSize: "Large", gridSpacing: "Large", navigationStyle: "Icon & Text" },
    download: { ...emptyPresetDownload, downloadPin: true },
    favorite: { ...emptyPresetFavorite, favoriteNotes: false },
    store: { ...emptyPresetStore, storeStatus: true },
    updatedAt: "Built in",
  },
  {
    id: "builtin-wedding-gallery",
    name: "Wedding Gallery",
    general: { ...emptyPresetGeneral, collectionTags: "Wedding", photoSets: "Preview, Ceremony, Family, Couple Portraits, Reception", emailRegistration: true },
    design: { ...emptyPresetDesign, cover: "Center", typography: "Classic", color: "White", gridStyle: "Vertical", gridSpacing: "Regular" },
    download: { ...emptyPresetDownload, downloadPin: true, restrictDownloads: true },
    favorite: { ...emptyPresetFavorite, description: "Choose favorite images for the final album." },
    store: { ...emptyPresetStore, storeStatus: true, productPreview: true },
    updatedAt: "Built in",
  },
  {
    id: "builtin-portrait-proofing",
    name: "Portrait Proofing",
    general: { ...emptyPresetGeneral, collectionTags: "Portrait", photoSets: "Proofs, Retouched, Favorites", emailRegistration: true, socialSharing: false },
    design: { ...emptyPresetDesign, cover: "Left", typography: "Modern", color: "White", gridStyle: "Vertical", thumbnailSize: "Large" },
    download: { ...emptyPresetDownload, galleryDownload: false, highResolution: false, downloadPin: true, limitDownloads: true, limitPinUsage: "25" },
    favorite: { ...emptyPresetFavorite, maxFavorites: "20", description: "Select images for retouching." },
    store: { ...emptyPresetStore, storeStatus: true, productPreview: true },
    updatedAt: "Built in",
  },
  {
    id: "builtin-newborn-soft",
    name: "Newborn Soft",
    general: { ...emptyPresetGeneral, collectionTags: "Newborn", photoSets: "Featured, Family, Baby Details", emailRegistration: true },
    design: { ...emptyPresetDesign, cover: "Center", typography: "Serif", color: "Sand", gridStyle: "Vertical", gridSpacing: "Large" },
    download: { ...emptyPresetDownload, downloadPin: true },
    favorite: { ...emptyPresetFavorite, maxFavorites: "30" },
    store: { ...emptyPresetStore, storeStatus: true, productPreview: true },
    updatedAt: "Built in",
  },
  {
    id: "builtin-event-delivery",
    name: "Event Delivery",
    general: { ...emptyPresetGeneral, collectionTags: "Event", photoSets: "Featured, Speakers, Guests, Details", socialSharing: true },
    design: { ...emptyPresetDesign, cover: "Left", typography: "Modern", color: "White", gridStyle: "Horizontal", navigationStyle: "Icon & Text" },
    download: { ...emptyPresetDownload, webSizePx: "2048px", videoDownload: true },
    favorite: { ...emptyPresetFavorite, favoriteNotes: false },
    store: { ...emptyPresetStore, storeStatus: false },
    updatedAt: "Built in",
  },
  {
    id: "builtin-family-lifestyle",
    name: "Family Lifestyle",
    general: { ...emptyPresetGeneral, collectionTags: "Family", photoSets: "Featured, Kids, Parents, Full Session", emailRegistration: true },
    design: { ...emptyPresetDesign, cover: "Center", typography: "Classic", color: "Sand", gridStyle: "Vertical" },
    download: { ...emptyPresetDownload, downloadPin: true },
    favorite: { ...emptyPresetFavorite, maxFavorites: "40" },
    store: { ...emptyPresetStore, storeStatus: true, productPreview: true },
    updatedAt: "Built in",
  },
  {
    id: "builtin-commercial-product",
    name: "Commercial Product",
    general: { ...emptyPresetGeneral, collectionTags: "Commercial", photoSets: "Selects, Final Edits, Usage Approved", emailRegistration: true, socialSharing: false },
    design: { ...emptyPresetDesign, cover: "Left", typography: "Modern", color: "White", gridStyle: "Horizontal", thumbnailSize: "Large" },
    download: { ...emptyPresetDownload, highResolutionSize: "Original", downloadPin: true, restrictDownloads: true },
    favorite: { ...emptyPresetFavorite, favoriteNotes: true, description: "Leave usage notes and selects." },
    store: { ...emptyPresetStore, storeStatus: false },
    updatedAt: "Built in",
  },
];

const readEmailTemplates = () => {
  return mergeEmailTemplates([]);
};

const writeEmailTemplates = (templates: EmailTemplateItem[]) => {
  return templates;
};

export const useDashboardStore = create<DashboardState>((set) => {
  const initialEmailTemplates = readEmailTemplates();

  return ({
  activeNav: "Collections",
  collapsed: false,
  wizardOpen: false,
  wizardStep: 1,
  collectionName: "",
  eventDate: "",
  coverDesign: "Left",
  photos: [],
  libraryQuery: "",
  campaignBuilderOpen: false,
  campaignTemplate: "",
  campaignSubject: "",
  campaignStudioName: "",
  campaignPreviewText: "",
  campaignMessage: "",
  campaignImage: "",
  campaignEyebrowText: "Client Gallery",
  campaignShowImage: true,
  campaignButtonText: "Open Gallery",
  campaignButtonLink: "Collection URL",
  campaignButtonColor: "#444444",
  campaignFooterText: defaultFooterText,
  campaignBlockOrder: [],
  campaignTab: "email",
  campaignSearch: "",
  showCampaignTemplates: false,
  selectedRecipients: [],
  campaignCollectionScope: undefined,
  watermarkType: "text",
  watermarkText: "",
  watermarkFont: "Times New Roman",
  watermarkColor: "#ffffff",
  watermarkScale: 42,
  watermarkOpacity: 90,
  watermarkPosition: { x: 15, y: 85 },
  watermarkImage: "",
  watermarkApplyDownloads: false,
  watermarkSaved: false,
  watermarkItems: [],
  activeWatermarkId: "",
  presetEditorPanel: "general",
  presetCollectionId: "",
  presetName: "",
  presetGeneral: emptyPresetGeneral,
  presetDesign: emptyPresetDesign,
  presetDownload: emptyPresetDownload,
  presetFavorite: emptyPresetFavorite,
  presetStore: emptyPresetStore,
  presetSaved: false,
  presetItems: defaultPresetItems,
  activePresetId: defaultPresetItems[0].id,
  emailTemplates: initialEmailTemplates,
  globalEmailTemplates: baseEmailTemplates,
  userEmailTemplates: [],
  activeEmailTemplateId: initialEmailTemplates[0]?.id ?? "",
  emailTemplateSaved: true,
  setActiveNav: (value) => set({ activeNav: value }),
  toggleCollapsed: () => set((state) => ({ collapsed: !state.collapsed })),
  startWizard: () =>
    set({ activeNav: "Collections", wizardOpen: true, wizardStep: 1 }),
  setWizardStep: (value) => set({ wizardStep: value }),
  setCollectionName: (value) => set({ collectionName: value }),
  setEventDate: (value) => set({ eventDate: value }),
  setCoverDesign: (value) => set({ coverDesign: value }),
  setLibraryQuery: (value) => set({ libraryQuery: value }),
  startCampaignBuilder: (template = "New Campaign", buttonLink, scope) =>
    set((state) => {
      const savedTemplate = state.emailTemplates.find(
        (item) => item.id === template || item.name === template,
      );

      if (savedTemplate) {
        return {
          campaignBuilderOpen: true,
          campaignCollectionScope: scope,
          selectedRecipients: [],
          campaignTemplate: savedTemplate.title,
          campaignSubject: savedTemplate.subject,
          campaignStudioName: savedTemplate.studioName ?? "",
          campaignPreviewText: savedTemplate.previewText,
          campaignMessage: savedTemplate.message,
          campaignButtonText: savedTemplate.buttonText,
          campaignButtonLink: buttonLink ?? savedTemplate.buttonLink,
          campaignButtonColor: savedTemplate.buttonColor,
          campaignFooterText: savedTemplate.footerText,
          campaignImage: savedTemplate.image,
          campaignEyebrowText: savedTemplate.eyebrowText ?? "Client Gallery",
          campaignShowImage: savedTemplate.showImage ?? true,
          campaignBlockOrder: savedTemplate.blockOrder ?? [],
          campaignTab: "email",
          showCampaignTemplates: false,
        };
      }

      return {
      campaignBuilderOpen: true,
      campaignCollectionScope: scope,
      selectedRecipients: [],
      campaignTemplate: template,
      campaignSubject: "",
      campaignStudioName: "",
      campaignPreviewText: "",
      campaignMessage: "",
      campaignButtonText: "Open Gallery",
      campaignButtonLink: buttonLink ?? "Collection URL",
      campaignButtonColor: "#444444",
      campaignFooterText: defaultFooterText,
      campaignImage: "",
      campaignEyebrowText: "Client Gallery",
      campaignShowImage: true,
      campaignBlockOrder: [],
      campaignTab: "email",
      showCampaignTemplates: false,
    };
    }),
  setCampaignTemplate: (value) => set({ campaignTemplate: value }),
  setCampaignSubject: (value) => set({ campaignSubject: value }),
  setCampaignStudioName: (value) => set({ campaignStudioName: value }),
  setCampaignPreviewText: (value) => set({ campaignPreviewText: value }),
  setCampaignMessage: (value) => set({ campaignMessage: value }),
  setCampaignImage: (value) => set({ campaignImage: value }),
  setCampaignEyebrowText: (value) => set({ campaignEyebrowText: value }),
  setCampaignShowImage: (value) => set({ campaignShowImage: value }),
  setCampaignButtonText: (value) => set({ campaignButtonText: value }),
  setCampaignButtonLink: (value) => set({ campaignButtonLink: value }),
  setCampaignButtonColor: (value) => set({ campaignButtonColor: value }),
  setCampaignFooterText: (value) => set({ campaignFooterText: value }),
  setCampaignBlockOrder: (value) => set({ campaignBlockOrder: value }),
  setCampaignSearch: (value) => set({ campaignSearch: value }),
  setShowCampaignTemplates: (value) => set({ showCampaignTemplates: value }),
  setCampaignTab: (value) => set({ campaignTab: value }),
  toggleRecipient: (value) =>
    set((state) => ({
      selectedRecipients: state.selectedRecipients.includes(value)
        ? state.selectedRecipients.filter((item) => item !== value)
        : [...state.selectedRecipients, value],
    })),
  clearCampaignRecipients: () => set({ selectedRecipients: [] }),
  closeCampaignBuilder: () => set({ campaignBuilderOpen: false, campaignCollectionScope: undefined, selectedRecipients: [] }),
  addSamplePhotos: () => set({ photos: samplePhotos }),
  resetWizard: () =>
    set({
      activeNav: "Collections",
      wizardOpen: false,
      wizardStep: 1,
      collectionName: "",
      eventDate: "",
      coverDesign: "Left",
      photos: [],
    }),
  setWatermarkType: (value) => set({ watermarkType: value, watermarkSaved: false }),
  setWatermarkText: (value) => set({ watermarkText: value, watermarkSaved: false }),
  setWatermarkFont: (value) => set({ watermarkFont: value, watermarkSaved: false }),
  setWatermarkColor: (value) => set({ watermarkColor: value, watermarkSaved: false }),
  setWatermarkScale: (value) => set({ watermarkScale: value, watermarkSaved: false }),
  setWatermarkOpacity: (value) => set({ watermarkOpacity: value, watermarkSaved: false }),
  setWatermarkPosition: (value) => set({ watermarkPosition: value, watermarkSaved: false }),
  setWatermarkImage: (value) => set({ watermarkImage: value, watermarkSaved: false }),
  setWatermarkApplyDownloads: (value) =>
    set({ watermarkApplyDownloads: value, watermarkSaved: false }),
  addWatermarkDraft: () =>
    set((state) => {
      const id = `wm-${Date.now()}`;
      const draft: WatermarkItem = {
        id,
        name: "Untitled text watermark",
        type: "text",
        text: "",
        font: "Times New Roman",
        color: "#ffffff",
        scale: 42,
        opacity: 90,
        position: { x: 15, y: 85 },
        image: "",
        applyDownloads: false,
      };

      return {
        activeWatermarkId: id,
        watermarkItems: [...state.watermarkItems, draft],
        watermarkType: draft.type,
        watermarkText: draft.text,
        watermarkFont: draft.font,
        watermarkColor: draft.color,
        watermarkScale: draft.scale,
        watermarkOpacity: draft.opacity,
        watermarkPosition: draft.position,
        watermarkImage: draft.image,
        watermarkApplyDownloads: draft.applyDownloads,
        watermarkSaved: false,
      };
    }),
  selectWatermark: (id) =>
    set((state) => {
      const item = state.watermarkItems.find((watermark) => watermark.id === id);
      if (!item) return {};
      return {
        activeWatermarkId: item.id,
        watermarkType: item.type,
        watermarkText: item.text,
        watermarkFont: item.font,
        watermarkColor: item.color,
        watermarkScale: item.scale,
        watermarkOpacity: item.opacity,
        watermarkPosition: item.position,
        watermarkImage: item.image,
        watermarkApplyDownloads: item.applyDownloads,
        watermarkSaved: true,
      };
    }),
  saveWatermarkSettings: () =>
    set((state) => {
      const id = state.activeWatermarkId;
      const saved: WatermarkItem = {
        id,
        name:
          state.watermarkType === "text"
            ? `${state.watermarkText || "Untitled"} text watermark`
            : "Image watermark",
        type: state.watermarkType,
        text: state.watermarkText,
        font: state.watermarkFont,
        color: state.watermarkColor,
        scale: state.watermarkScale,
        opacity: state.watermarkOpacity,
        position: state.watermarkPosition,
        image: state.watermarkImage,
        applyDownloads: state.watermarkApplyDownloads,
      };
      const exists = state.watermarkItems.some((item) => item.id === id);
      return {
        activeWatermarkId: id,
        watermarkItems: exists
          ? state.watermarkItems.map((item) => (item.id === id ? saved : item))
          : [...state.watermarkItems, saved],
        watermarkSaved: true,
      };
    }),
  setPresetEditorPanel: (value) => set({ presetEditorPanel: value }),
  setPresetCollectionId: (value) =>
    set({ presetCollectionId: value, presetSaved: false }),
  setPresetName: (value) => set({ presetName: value, presetSaved: false }),
  setPresetGeneral: (value) =>
    set((state) => ({
      presetGeneral: { ...state.presetGeneral, ...value },
      presetSaved: false,
    })),
  setPresetDesign: (value) =>
    set((state) => ({
      presetDesign: { ...state.presetDesign, ...value },
      presetSaved: false,
    })),
  setPresetDownload: (value) =>
    set((state) => ({
      presetDownload: { ...state.presetDownload, ...value },
      presetSaved: false,
    })),
  setPresetFavorite: (value) =>
    set((state) => ({
      presetFavorite: { ...state.presetFavorite, ...value },
      presetSaved: false,
    })),
  setPresetStore: (value) =>
    set((state) => ({
      presetStore: { ...state.presetStore, ...value },
      presetSaved: false,
    })),
  savePresetSettings: () =>
    set((state) => {
      const id = state.activePresetId || `preset-${Date.now()}`;
      const saved: PresetItem = {
        id,
        name: state.presetName || "Untitled Preset",
        collectionId: state.presetCollectionId || undefined,
        general: state.presetGeneral,
        design: { ...emptyPresetDesign, ...state.presetDesign },
        download: { ...emptyPresetDownload, ...state.presetDownload },
        favorite: state.presetFavorite,
        store: state.presetStore,
        updatedAt: new Date().toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
      };
      const exists = state.presetItems.some((preset) => preset.id === id);

      return {
        activePresetId: id,
        presetName: saved.name,
        presetCollectionId: saved.collectionId ?? "",
        presetItems: exists
          ? state.presetItems.map((preset) => (preset.id === id ? saved : preset))
          : [saved, ...state.presetItems],
        presetSaved: true,
      };
    }),
  addPresetDraft: () =>
    set((state) => {
      const id = `preset-${Date.now()}`;
      const draft: PresetItem = {
        id,
        name: "Untitled Preset",
        general: emptyPresetGeneral,
        design: emptyPresetDesign,
        download: emptyPresetDownload,
        favorite: emptyPresetFavorite,
        store: emptyPresetStore,
        updatedAt: "Draft",
      };

      return {
        presetItems: [draft, ...state.presetItems],
        activePresetId: id,
        presetName: draft.name,
        presetCollectionId: draft.collectionId ?? "",
        presetGeneral: draft.general,
        presetDesign: draft.design,
        presetDownload: draft.download,
        presetFavorite: draft.favorite,
        presetStore: draft.store,
        presetEditorPanel: "general",
        presetSaved: false,
      };
    }),
  selectPreset: (id) =>
    set((state) => {
      const preset = state.presetItems.find((item) => item.id === id);
      if (!preset) return {};

      return {
        activePresetId: preset.id,
        presetName: preset.name,
        presetCollectionId: preset.collectionId ?? "",
        presetGeneral: { ...emptyPresetGeneral, ...preset.general },
        presetDesign: { ...emptyPresetDesign, ...preset.design },
        presetDownload: { ...emptyPresetDownload, ...preset.download },
        presetFavorite: { ...emptyPresetFavorite, ...preset.favorite },
        presetStore: preset.store,
        presetEditorPanel: "general",
        presetSaved: true,
      };
    }),
  deletePreset: (id) =>
    set((state) => {
      const presetItems = state.presetItems.filter((preset) => preset.id !== id);
      const nextPreset = presetItems[0];

      return {
        presetItems,
        activePresetId: nextPreset?.id ?? "",
        presetName: nextPreset?.name ?? "",
        presetCollectionId: nextPreset?.collectionId ?? "",
        presetGeneral: nextPreset ? { ...emptyPresetGeneral, ...nextPreset.general } : emptyPresetGeneral,
        presetDesign: nextPreset ? { ...emptyPresetDesign, ...nextPreset.design } : emptyPresetDesign,
        presetDownload: nextPreset ? { ...emptyPresetDownload, ...nextPreset.download } : emptyPresetDownload,
        presetFavorite: nextPreset?.favorite ?? emptyPresetFavorite,
        presetStore: nextPreset?.store ?? emptyPresetStore,
        presetSaved: true,
      };
    }),
  addEmailTemplateDraft: () =>
    set((state) => {
      const id = `tpl-${Date.now()}`;
      const template: EmailTemplateItem = {
        id,
        name: "Untitled Template",
        subject: "",
        previewText: "",
        title: "Untitled Template",
        message: "",
        buttonText: "Open Gallery",
        buttonLink: "Collection URL",
        buttonColor: "#22bda7",
        footerText: defaultFooterText,
        image: "",
        eyebrowText: "Client Gallery",
        showImage: true,
        blockOrder: [...EMAIL_DEFAULT_BLOCK_ORDER],
        category: "Gallery Delivery",
        galleryCategory: "Wedding",
        customGalleryCategoryLabel: "",
        language: "English",
        updatedAt: "Draft",
        source: "user",
      };

      const userEmailTemplates = [template, ...state.userEmailTemplates];
      const emailTemplates = mergeEmailTemplates(userEmailTemplates, state.globalEmailTemplates);
      writeEmailTemplates(emailTemplates);

      return {
        emailTemplates,
        userEmailTemplates,
        activeEmailTemplateId: id,
        emailTemplateSaved: false,
      };
    }),
  selectEmailTemplate: (id) => set({ activeEmailTemplateId: id, emailTemplateSaved: true }),
  updateEmailTemplate: (value) =>
    set((state) => {
      const active = state.emailTemplates.find(
        (template) => template.id === state.activeEmailTemplateId,
      );
      if (!active) return state;
      const editingGlobal = active.source !== "user";
      const cloneId = editingGlobal ? `tpl-${Date.now()}` : active.id;
      const edited: EmailTemplateItem = {
        ...active,
        ...(editingGlobal
          ? {
              id: cloneId,
              name: `${active.name || "Untitled Template"} Copy`,
              source: "user" as const,
              sourceTemplateId: active.id,
              updatedAt: "Draft",
            }
          : {}),
        ...value,
      };
      const userEmailTemplates = editingGlobal
        ? [edited, ...state.userEmailTemplates]
        : state.userEmailTemplates.map((template) =>
            template.id === active.id ? edited : template,
          );
      const emailTemplates = mergeEmailTemplates(userEmailTemplates, state.globalEmailTemplates);
      writeEmailTemplates(emailTemplates);

      return {
        emailTemplates,
        userEmailTemplates,
        activeEmailTemplateId: cloneId,
        emailTemplateSaved: false,
      };
    }),
  saveEmailTemplate: () =>
    set((state) => {
      const userEmailTemplates = state.userEmailTemplates.map((template) =>
        template.id === state.activeEmailTemplateId
          ? { ...template, updatedAt: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) }
          : template,
      );
      const emailTemplates = mergeEmailTemplates(userEmailTemplates, state.globalEmailTemplates);
      writeEmailTemplates(emailTemplates);

      return {
        emailTemplates,
        userEmailTemplates,
        emailTemplateSaved: true,
      };
    }),
  deleteEmailTemplate: (id) =>
    set((state) => {
      const userEmailTemplates = state.userEmailTemplates.filter((template) => template.id !== id);
      const emailTemplates = mergeEmailTemplates(userEmailTemplates, state.globalEmailTemplates);
      writeEmailTemplates(emailTemplates);
      return {
        emailTemplates,
        userEmailTemplates,
        activeEmailTemplateId: emailTemplates[0]?.id ?? "",
        emailTemplateSaved: true,
      };
    }),
  hydrateGlobalEmailTemplates: (templates) =>
    set((state) => {
      const globalEmailTemplates = (templates.length ? templates : baseEmailTemplates).map(
        (template) => ({ ...template, source: "admin" as const }),
      );
      const emailTemplates = mergeEmailTemplates(state.userEmailTemplates, globalEmailTemplates);
      return {
        globalEmailTemplates,
        emailTemplates,
        activeEmailTemplateId:
          emailTemplates.some((template) => template.id === state.activeEmailTemplateId)
            ? state.activeEmailTemplateId
            : emailTemplates[0]?.id ?? "",
      };
    }),
  hydrateUserEmailTemplates: (templates) =>
    set((state) => {
      const userEmailTemplates = templates.map((template) => ({ ...template, source: "user" as const }));
      const emailTemplates = mergeEmailTemplates(userEmailTemplates, state.globalEmailTemplates);
      return {
        userEmailTemplates,
        emailTemplates,
        activeEmailTemplateId: emailTemplates.some((template) => template.id === state.activeEmailTemplateId)
          ? state.activeEmailTemplateId : emailTemplates[0]?.id ?? "",
        emailTemplateSaved: true,
      };
    }),
  hydrateDashboardSettings: (settings) =>
    set((state) => {
      const watermarks = settings
        .filter((setting) => setting.type === "watermark")
        .map((setting) => setting.data as WatermarkItem);
      const hasEmailTemplateSettings = settings.some(
        (setting) => setting.type === "email-template",
      );
      const emailTemplates = hasEmailTemplateSettings
        ? settings
            .filter((setting) => setting.type === "email-template")
            .map((setting) => ({
              ...(setting.data as EmailTemplateItem),
              source: "user" as const,
            }))
        : state.userEmailTemplates;
      const combinedEmailTemplates = mergeEmailTemplates(
        emailTemplates,
        state.globalEmailTemplates,
      );
      const presetItems = settings
        .filter((setting) => setting.type === "preset")
        .map((setting) => {
          const data = setting.data as Partial<PresetItem> & {
            presetName?: string;
            presetGeneral?: PresetGeneralSettings;
            presetDesign?: PresetDesignSettings;
            presetDownload?: PresetDownloadSettings;
            presetFavorite?: PresetFavoriteSettings;
            presetStore?: PresetStoreSettings;
          };

          return {
            id: data.id ?? setting.localId,
            name: data.name ?? data.presetName ?? setting.name,
            collectionId: data.collectionId,
            general: { ...emptyPresetGeneral, ...(data.general ?? data.presetGeneral ?? {}) },
            design: { ...emptyPresetDesign, ...(data.design ?? data.presetDesign ?? {}) },
            download: { ...emptyPresetDownload, ...(data.download ?? data.presetDownload ?? {}) },
            favorite: { ...emptyPresetFavorite, ...(data.favorite ?? data.presetFavorite ?? {}) },
            store: data.store ?? data.presetStore ?? emptyPresetStore,
            updatedAt: data.updatedAt ?? "Saved",
          } satisfies PresetItem;
        });
      const combinedPresets = [...presetItems, ...defaultPresetItems.filter((builtIn) => !presetItems.some((item) => item.id === builtIn.id))];
      const activePreset = combinedPresets[0];

      if (emailTemplates.length) {
        writeEmailTemplates(emailTemplates);
      }

      return {
        watermarkItems: watermarks.length ? watermarks : state.watermarkItems,
        activeWatermarkId: watermarks[0]?.id ?? state.activeWatermarkId,
        emailTemplates: combinedEmailTemplates,
        userEmailTemplates: emailTemplates,
        activeEmailTemplateId: combinedEmailTemplates.some(
          (template) => template.id === state.activeEmailTemplateId,
        )
          ? state.activeEmailTemplateId
          : combinedEmailTemplates[0]?.id ?? "",
        presetItems: combinedPresets,
        activePresetId: activePreset?.id ?? state.activePresetId,
        presetName: activePreset?.name ?? state.presetName,
        presetCollectionId: activePreset?.collectionId ?? state.presetCollectionId,
        presetGeneral: activePreset?.general ?? state.presetGeneral,
        presetDesign: activePreset ? { ...emptyPresetDesign, ...activePreset.design } : state.presetDesign,
        presetDownload: activePreset ? { ...emptyPresetDownload, ...activePreset.download } : state.presetDownload,
        presetFavorite: activePreset ? { ...emptyPresetFavorite, ...activePreset.favorite } : state.presetFavorite,
        presetStore: activePreset?.store ?? state.presetStore,
        watermarkSaved: true,
        emailTemplateSaved: true,
        presetSaved: true,
      };
    }),
  });
});
