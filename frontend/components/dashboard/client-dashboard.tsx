"use client";

import { browserStorageReady, flushBrowserStorage, localStore, sessionStore, readBrowserCookie } from "@/lib/browser-storage.mjs";

import { buildProductVariants, parseProductOptionValues, productOptionError } from "@/lib/store-product-options";

import { confirmAction, promptAction } from "@/lib/app-dialog";
import { createEmailTemplateDraft, prepareEmailTemplateSave, savedEmailTemplates } from "@/lib/email-template-library";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type DragEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { FaceIndexProgressBar } from "@/components/dashboard/face-index-progress";
import { PlanCheckoutDialog } from "@/components/dashboard/plan-checkout-dialog";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";
import { resolveCollectionSetSelection, type CollectionSetSelection } from "@/lib/collection-set-selection";
import { PageHelp } from "@/components/dashboard/dashboard-help";
import { collectionMarketingHelp, dashboardHelpForPath } from "@/lib/dashboard-help";
import { collectionEmailAudience, selectedAudienceEmails, type CollectionAudience, type CollectionCampaignScope } from "@/lib/collection-email-audience";
import { SearchableCollectionPicker } from "@/components/dashboard/searchable-collection-picker";
import { PriceSheetCover, PriceSheetCoverField, PriceSheetCoverUpload, PriceSheetGalleryDialog } from "@/components/dashboard/price-sheet-actions";
import { DashboardProductSwitcher } from "@/components/dashboard/dashboard-product-switcher";
import { resolveTemplateStudioName } from "@/lib/template-studio-name";
import { useRouter } from "next/navigation";
import Masonry from "react-responsive-masonry";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateBilling } from "@/lib/cache-invalidation";
import dynamic from "next/dynamic";
import { format, isValid, parse, parseISO } from "date-fns";
import LinkExtension from "@tiptap/extension-link";
import UnderlineExtension from "@tiptap/extension-underline";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { toast } from "sonner";
import { downloadOwnerOriginal } from "@/lib/owner-original-download";
import { PhotoViewerArrows } from "@/components/ui/photo-viewer-arrows";
import { customerFacingStorageMessage } from "@/lib/customer-facing-storage-message";
import { resolveCoverSmallTitle } from "@/lib/cover-small-title";
import { ReactSortable } from "react-sortablejs";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarDays,
  Bold,
  ChevronDown,
  Check,
  ChevronsLeft,
  CircleDollarSign,
  CircleUserRound,
  Clock3,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Heart,
  Home,
  Images,
  Info,
  Italic,
  LayoutGrid,
  Link2,
  ListFilter,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  MessageCircle,
  Megaphone,
  MoreHorizontal,
  Monitor,
  Menu,
  Newspaper,
  Package,
  Palette,
  PanelTop,
  Pencil,
  Play,
  PlusCircle,
  Printer,
  Lock,
  QrCode,
  RefreshCw,
  Save,
  Settings,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Search,
  Send,
  Star,
  Store,
  Smartphone,
  Sparkles,
  Trash2,
  Underline,
  Unlink,
  Upload,
  Users,
  FileUp,
  Wrench,
  X,
} from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  ImageWatermarkOverlay,
  watermarkLayout,
} from "@/components/ui/image-watermark-overlay";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { FallbackImage } from "@/components/ui/fallback-image";
import { ProgressivePhotoPreview } from "@/components/ui/progressive-photo-preview";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  useCollectionDetail,
  useCollectionActivity,
  useCollectionActivityActions,
  useCollectionImages,
  useCollections,
  useImageActions,
  useImageMetadata,
  fetchCollectionImagesPage,
  type CollectionDownloadActivityRecord,
  type CollectionEmailRegistrationRecord,
  type CollectionFavoriteActivityRecord,
  type CollectionPrivatePhotoActivityRecord,
  type CollectionImageRecord,
  type CollectionRecord,
} from "@/api-hooks/use-collections";
import { GetRequestNormal, PostRequestAxios } from "@/api-hooks/api-hooks";
import { useDashboardSettings } from "@/api-hooks/use-dashboard-settings";
import { logOutUser } from "@/actions/auth";
import {
  checkoutPlan,
  confirmPlanCheckout,
  confirmPayPalPlanCheckout,
  getBillingOverview,
  getPurchaseHistory,
  recordEmailUsage,
  type BillingUser,
  type BillingPaymentMethods,
  type PlanPurchase,
} from "@/actions/billing";
import { restoreAdminSession, type AdminPlan } from "@/actions/admin";
import {
  CoverPreview,
  coverOptions,
} from "@/components/dashboard/cover-designs";

import {
  useStorePriceSheet,
  useStorePriceSheetDetails,
  useStoreProductDelete,
  useStoreProductUpdate,
  useStorePriceSheets,
  usePriceSheetCoverUpdate,
  useStoreCustomers,
  useStoreDashboard,
  useStoreOrders,
  useStoreRules,
  useStoreSettings,
  type StoreCouponRecord,
  type StoreCustomerRecord,
  type StoreDashboardRecord,
  type StoreOrderRecord,
  type StoreOrderStatus,
  type StorePackageItem,
  type StoreProductOption,
  type StoreProductPayload,
  type StoreProductRecord,
  type StoreProductType,
  type StoreProductVariant,
  type StorePriceSheetRecord,
  type StoreShippingRecord,
  type StoreSettingsRecord,
  type StoreTaxRecord,
} from "@/api-hooks/use-store";
import {
  useDashboardStore,
  type PresetDesignSettings,
  type PresetDownloadSettings,
  type EmailTemplateItem,
  type PresetFavoriteSettings,
  type PresetGeneralSettings,
  type PresetItem,
  type PresetStoreSettings,
  type WatermarkItem,
} from "@/lib/dashboard-store";
import {
  EMAIL_TEMPLATE_CATEGORIES,
  EMAIL_TEMPLATE_LANGUAGES,
  type BrandSettings,
  type CustomCoverTemplate,
  type HomeCmsData,
} from "@/lib/home-cms";
import { cn } from "@/lib/utils";
import { imageDisplayName } from "@/lib/image-display-name";
import { GALLERY_LANGUAGES, normalizeGalleryLanguage, type GalleryLanguage } from "@/lib/gallery-language";
import { CLIENT_GALLERY_CATEGORIES } from "@/lib/gallery-categories";
import { GALLERY_FONT_CATEGORIES, GALLERY_FONT_OPTIONS, galleryFontSample, resolveGalleryFontFamily, type GalleryFontCategory } from "@/lib/gallery-fonts";
import { galleryGridDensity } from "@/lib/gallery-grid-density";
import { CoverFontSelector } from "@/components/dashboard/cover-font-selector";

import { EmailBlockOrderEditor } from "@/components/dashboard/email-block-order-editor";
import { usePlanFeatureAccess } from "@/api-hooks/use-plan-capabilities";
import {
  PlanFeatureLock,
  PlanFeatureNotice,
} from "@/components/dashboard/plan-feature-lock";






import { CollectionStoreSettingsPanel } from "@/components/dashboard/collection-store-settings-panel";
import { CollectionRegistrationActivity } from "@/components/dashboard/collection-registration-activity";
import { PublishRecipientsField } from "@/components/dashboard/publish-recipients-field";
import { MarketingAutomationPanel } from "@/components/dashboard/marketing-automation-panel";
import { MarketingContactsGrid } from "@/components/dashboard/marketing-contacts-grid";
import { MarketingScheduleDialog } from "@/components/dashboard/marketing-schedule-dialog";
import { useCollectionStoreAdmin } from "@/api-hooks/use-collection-store-admin";
import { useHomepageSettings } from "@/api-hooks/use-homepage";
import { collectionShareSiteSlug, publicCollectionUrl } from "@/lib/public-site-url";
import { storeProductImages, stripHtml } from "@/lib/public-store";
import {
  buildGalleryEmailHtml,
  canInlineEmailAsset,
  emailInlineAsset,
} from "@/lib/gallery-email";
import { useMarketingSchedules, type MarketingScheduleRecord } from "@/api-hooks/use-marketing-schedules";
import {
  checkUsername,
  useAccount,
  type AccountProfile,
} from "@/api-hooks/use-account";

const CoverAnimationStudio = dynamic(() => import("@/components/dashboard/cover-animation-studio").then(module => module.CoverAnimationStudio), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const ClientGalleryOverview = dynamic(() => import("@/components/dashboard/client-gallery-overview").then(module => module.ClientGalleryOverview), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const HomepageSettingsPanel = dynamic(() => import("@/components/dashboard/homepage-settings-panel").then(module => module.HomepageSettingsPanel), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const AlbumDesigner = dynamic(() => import("@/components/dashboard/album-designer").then(module => module.AlbumDesigner), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const ClientBlogManager = dynamic(() => import("@/components/dashboard/client-blog-manager").then(module => module.ClientBlogManager), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const SupportChat = dynamic(() => import("@/components/dashboard/support-chat").then(module => module.SupportChat), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const BookingManager = dynamic(() => import("@/components/dashboard/booking-manager").then(module => module.BookingManager), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });
const FaceIdentitySettings = dynamic(() => import("@/components/dashboard/face-identity-settings").then(module => module.FaceIdentitySettings), { loading: () => <div className="min-h-24 animate-pulse rounded-lg bg-neutral-100" aria-label="Loading section" /> });

export type DashboardSection = "client-gallery" | "store-gallery";
export type DashboardPage =
  | "dashboard"
  | "collections"
  | "collection-new"
  | "library"
  | "starred"
  | "homepage"
  | "email-templates"
  | "album-design"
  | "blog"
  | "bookings"
  | "settings"
  | "marketing"
  | "pricing"
  | "products"
  | "orders"
  | "customers"
  | "taxes"
  | "shipping"
  | "coupons"
  | "get-started"
  | "storefront"
  | "storage"
  | "support"
  | "account";
export type MarketingPage = "email-campaigns" | "automations" | "contacts" | "settings";
export type SettingsPage =
  | "branding"
  | "watermark"
  | "watermark-editor"
  | "presets"
  | "preset-new"
  | "people"
  | "preferences"
  | "integrations";

const sidebarItems = {
  "client-gallery": [
    { label: "Galleries", icon: Images, page: "collections" },
    { label: "Library", icon: LayoutGrid, page: "library" },
    { label: "Starred", icon: Star, page: "starred" },
    { label: "Homepage", icon: PanelTop, page: "homepage" },
    { label: "Email Templates", icon: Mail, page: "email-templates" },
    { label: "Album Designer", icon: BookOpen, page: "album-design" },
    { label: "Blog", icon: Newspaper, page: "blog" },
    { label: "Bookings", icon: CalendarDays, page: "bookings" },
    { label: "Settings", icon: Settings, page: "settings" },
  ],
  "store-gallery": [
    { label: "Get Started", icon: Info, page: "get-started" },
    { label: "Dashboard", icon: Store, page: "storefront" },
    { label: "Orders", icon: ShoppingBag, page: "orders" },
    { label: "Customers", icon: Users, page: "customers" },
    { label: "Products", icon: CreditCard, page: "products" },
    { label: "Taxes", icon: ListFilter, page: "taxes" },
    { label: "Shipping", icon: Package, page: "shipping" },
    { label: "Coupons", icon: Copy, page: "coupons" },
    { label: "Settings", icon: Settings, page: "settings" },
  ],
} satisfies Record<
  DashboardSection,
  { label: string; icon: typeof Images; page: DashboardPage }[]
>;

const marketingSidebarItems = [
  { label: "Email", slug: "email-campaigns", icon: Mail },
  { label: "Automations", slug: "automations", icon: Sparkles },
  { label: "Contacts", slug: "contacts", icon: Users },
  { label: "Settings", slug: "settings", icon: MailCheck },
] satisfies { label: string; slug: MarketingPage; icon: typeof Mail }[];

const dashboardCopy = {
  "client-gallery": {
    title: "Client Gallery",
    eyebrow: "Get Started",
    heading: "Create beautiful photo galleries in 3 steps",
    cta: "Get Started with Sample Photos",
    hero: "AUTUMN FLORALS",
    bg: "bg-[#dfe9eb]",
    image:
      "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=1200&q=80",
  },
  "store-gallery": {
    title: "Store Gallery",
    eyebrow: "Store Setup",
    heading: "Start selling prints and downloads in 3 steps",
    cta: "Create Store with Sample Products",
    hero: "FINE ART PRINTS",
    bg: "bg-[#ece7df]",
    image:
      "https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=1200&q=80",
  },
};

async function sendUniversalEmail(payload: {
  to: string | string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  senderName?: string;
  inlineImages?: { url: string; cid: string; filename: string }[];
}) {
  const [data, error] = await PostRequestAxios<{
    data: { sent: boolean; skipped?: boolean; reason?: string };
  }>("/mail/send", payload);
  if (error || !data) throw new Error(error?.message || "Email send failed");
  if (!data.data?.sent) throw new Error(data.data?.reason === "SMTP_NOT_CONFIGURED" ? "SMTP is not configured" : "Email delivery failed");
  return data.data;
}

const libraryFilters = [
  {
    title: "Camera Settings",
    items: [
      "Camera",
      "Lens",
      "Focal Length",
      "Shutter Speed",
      "Aperture",
      "ISO",
      "Flash",
    ],
  },
  {
    title: "Metadata",
    items: [
      "Filename",
      "Title",
      "Caption",
      "Headline",
      "Keyword",
      "Orientation",
      "Rating",
      "Color Label",
      "Color Space",
    ],
  },
];

const libraryPhotos = [
  {
    src: "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=600&q=80",
    title: "yellow floral detail",
    tags: "Camera Lens Focal Length Aperture Keyword Caption Color Space",
  },
  {
    src: "https://images.unsplash.com/photo-1508808787069-421e7986016e?auto=format&fit=crop&w=600&q=80",
    title: "green mountain texture",
    tags: "Filename Title Orientation Rating Keyword",
  },
  {
    src: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=600&q=80",
    title: "forest wedding frame",
    tags: "Starred Caption Headline Camera Flash",
  },
  {
    src: "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=600&q=80",
    title: "vintage pine landscape",
    tags: "Lens ISO Color Label Orientation",
  },
  {
    src: "https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=600&q=80",
    title: "desert novel cover",
    tags: "Shutter Speed Aperture Title Keyword",
  },
  {
    src: "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=600&q=80",
    title: "soft studio print",
    tags: "Filename Color Space Rating Camera",
  },
  {
    src: "https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=600&q=80",
    title: "portrait print store",
    tags: "Starred Lens Caption ISO",
  },
  {
    src: "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=600&q=80",
    title: "wedding gallery",
    tags: "Headline Keyword Camera Orientation",
  },
];

export function ClientDashboard({
  section,
  page,
  marketingPage = "email-campaigns",
  settingsPage = "watermark",
  collectionId,
  priceSheetId,
  productId,
  productType,
  emailTemplateId,
}: {
  section: DashboardSection;
  page: DashboardPage;
  marketingPage?: MarketingPage;
  settingsPage?: SettingsPage;
  collectionId?: string;
  priceSheetId?: string;
  productId?: string;
  productType?: StoreProductType;
  emailTemplateId?: string;
}) {
  const router = useRouter();
  const {
    collapsed,
    campaignBuilderOpen,
    wizardOpen,
    closeCampaignBuilder,
    hydrateGlobalEmailTemplates,
    hydrateUserEmailTemplates,
    startWizard,
    setActiveNav,
    toggleCollapsed,
  } = useDashboardStore();
  const needsEmailTemplates = page === "email-templates" || page === "marketing" || Boolean(collectionId) || wizardOpen || campaignBuilderOpen;
  const globalEmailTemplatesQuery = useQuery({
    enabled: needsEmailTemplates,
    queryKey: ["global-email-templates"],
    queryFn: async () => {
      const response = await fetch("/api/home-cms?scope=email-templates", { cache: "no-store" });
      if (!response.ok) throw new Error("Pre-built templates could not be loaded");
      const payload = (await response.json()) as { data?: HomeCmsData };
      return payload.data?.emailTemplates ?? [];
    },
    staleTime: 60_000,
  });
  useEffect(() => {
    if (globalEmailTemplatesQuery.data) {
      hydrateGlobalEmailTemplates(globalEmailTemplatesQuery.data);
    }
  }, [globalEmailTemplatesQuery.data, hydrateGlobalEmailTemplates]);
  const savedTemplateSettings = useDashboardSettings<EmailTemplateItem>("email-template", undefined, needsEmailTemplates).query;
  useEffect(() => {
    if (savedTemplateSettings.isSuccess && Array.isArray(savedTemplateSettings.data?.data)) {
      hydrateUserEmailTemplates(savedEmailTemplates(savedTemplateSettings.data.data));
    }
  }, [savedTemplateSettings.isSuccess, savedTemplateSettings.data, hydrateUserEmailTemplates]);
  const activeNav =
    page === "dashboard"
      ? "Dashboard"
      : page === "support"
        ? "Support"
        : (sidebarItems[section].find((item) => item.page === page)?.label ??
          (page === "marketing" ? "Marketing" : "Storage"));
  const isCollectionIndex =
    page === "collections" ||
    (section === "store-gallery" && page === "products");
  const isCollectionDetail = page === "collections" && Boolean(collectionId);
  const isPriceSheetDetail =
    (page === "products" && Boolean(priceSheetId)) ||
    (section === "store-gallery" && page === "pricing" && Boolean(productId));
  const dashboardChromeOpen =
    !campaignBuilderOpen && !isCollectionDetail && !isPriceSheetDetail;
  const storeTopNavOpen = false;
  const [logoutPending, startLogoutTransition] = useTransition();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [adminImpersonating, setAdminImpersonating] = useState(false);
  const queryClient = useQueryClient();
  const profileQuery = useQuery({
    queryKey: ["account-profile"],
    queryFn: () => GetRequestNormal<{ data: BillingUser }>("/user/get-my-profile"),
    staleTime: 30_000,
  });
  const billingUser = profileQuery.data?.data ?? null;
  useEffect(() => {
    setAdminImpersonating(readBrowserCookie().split(";").some((item) => item.trim() === "admin_impersonating=1"));
  }, []);
  const hasPaidPlan = Boolean(
    billingUser?.planName && !/free|starter/i.test(billingUser.planName),
  );
  const showUpgradeCard = Boolean(billingUser && !hasPaidPlan);
  const sidebarUsedGb = bytesToGb(billingUser?.storageUsedBytes ?? 0);
  const sidebarLimitGb = Math.max(0, Number(billingUser?.storageLimitGb ?? 0));
  const sidebarStorageLeftGb = Math.max(0, sidebarLimitGb - sidebarUsedGb);
  const sidebarStoragePercent =
    sidebarLimitGb > 0
      ? Math.min(100, (sidebarUsedGb / sidebarLimitGb) * 100)
      : 0;
  const sidebarEmailLimit = Number(billingUser?.monthlyEmailLimit ?? 0);
  const sidebarEmailsUsed = Number(billingUser?.monthlyEmailsUsed ?? 0);
  const sidebarEmailsLeft =
    sidebarEmailLimit > 0
      ? Math.max(0, sidebarEmailLimit - sidebarEmailsUsed)
      : 0;
  const sidebarEmailPercent =
    sidebarEmailLimit > 0
      ? Math.min(100, (sidebarEmailsUsed / sidebarEmailLimit) * 100)
      : 0;
  const logout = () => {
    startLogoutTransition(async () => {
      await logOutUser();
      queryClient.clear();
      window.location.replace("/login");
    });
  };
  const returnToAdmin = () => {
    startLogoutTransition(async () => {
      const restored = await restoreAdminSession();
      if (restored) window.location.href = "/admin?tab=users";
      else toast.error("Admin session backup expired");
    });
  };

  return (
    <main className="gallerista-editorial min-h-screen overflow-x-hidden bg-[#fbfbfd] text-[#171717]">
      {adminImpersonating && (
        <div className="fixed inset-x-0 top-0 z-[100] flex min-h-11 items-center justify-center gap-3 bg-[#6337d8] px-4 py-2 text-center text-sm font-semibold text-white shadow-md">
          <span>You are signed in as this user from Admin.</span>
          <button type="button" onClick={returnToAdmin} disabled={logoutPending} className="rounded bg-white px-3 py-1.5 text-xs font-bold text-[#6337d8] hover:bg-[#f5f1ff] disabled:opacity-60">Return to Admin</button>
        </div>
      )}
      {dashboardChromeOpen && !storeTopNavOpen && (
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden border-r border-[#e8e8e8] bg-white shadow-[4px_0_20px_rgba(0,0,0,0.025)] transition-[width] duration-200 md:flex md:flex-col",
            collapsed ? "w-[84px]" : "w-[268px]",
          )}
        >
          <div
            className={cn(
              "flex h-[72px] items-center border-b border-[#f1f1f1]",
              collapsed ? "justify-center px-2" : "justify-between px-4",
            )}
          >
            <DashboardProductSwitcher active={section} collapsed={collapsed} />

            <div
              className={cn("flex items-center gap-4", collapsed && "hidden")}
            >
              {section === "client-gallery" && <DashboardNotifications />}
              <DashboardProfileMenu
                billingUser={billingUser}
                logoutPending={logoutPending}
                onLogout={logout}
              />
            </div>
          </div>

          <nav
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-y-auto py-5",
              collapsed ? "px-2" : "px-3",
            )}
          >
            <div className="flex flex-col gap-2">
              {section === "client-gallery" && (
                <Link href="/" title="Go to website home" aria-label="Go to website home" className={cn("flex h-12 items-center rounded-md text-sm text-[#333] transition hover:bg-[#f0ebff] hover:text-[#6337d8]", collapsed ? "justify-center px-0" : "gap-4 px-3")}>
                  <Home className="size-5 shrink-0" />{!collapsed && "Home"}
                </Link>
              )}
              {section === "client-gallery" && (
                <Link
                  href="/dashboard/client-gallery/dashboard"
                  className={cn(
                    "group flex h-12 items-center rounded-md text-sm transition hover:bg-[#e9e1ff]",
                    collapsed ? "justify-center px-0" : "gap-4 px-3",
                    page === "dashboard"
                      ? "bg-[#f0ebff] font-semibold text-[#6337d8]"
                      : "text-[#333]",
                  )}
                >
                  <LayoutGrid
                    className={cn(
                      "size-5",
                      page === "dashboard" ? "text-[#6337d8]" : "text-[#333]",
                    )}
                  />
                  {!collapsed && "Dashboard"}
                </Link>
              )}
              {sidebarItems[section].map((item) => (
                <Link
                  key={item.label}
                  href={
                    item.page === "collections"
                      ? `/dashboard/${section}/collections`
                      : `/dashboard/${section}/${item.page}`
                  }
                  className={cn(
                    "group flex h-12 items-center rounded-md text-left text-sm text-[#333] transition-colors hover:bg-[#f5f7f7]",
                    collapsed ? "justify-center px-0" : "gap-4 px-3",
                    activeNav === item.label &&
                      "bg-[#f0ebff] font-semibold text-[#6337d8]",
                  )}
                  title={collapsed ? item.label : undefined}
                >
                  <item.icon
                    className={cn(
                      "size-5 text-[#333]",
                      activeNav === item.label && "text-[#6337d8]",
                    )}
                  />
                  {!collapsed && item.label}
                </Link>
              ))}
              {section === "client-gallery" && Boolean(billingUser?.planFeatures?.vipSupport) && (
                <Link
                  href="/dashboard/client-gallery/support"
                  className={cn(
                    "group flex h-12 items-center rounded-md text-sm transition-colors hover:bg-[#f5f7f7]",
                    collapsed ? "justify-center px-0" : "gap-4 px-3",
                    page === "support" ? "bg-[#f0ebff] font-semibold text-[#6337d8]" : "text-[#333]",
                  )}
                  title={collapsed ? "Support" : undefined}
                >
                  <MessageCircle className={cn("size-5", page === "support" && "text-[#6337d8]")} />
                  {!collapsed && "Support"}
                </Link>
              )}
            </div>

            {section === "client-gallery" && (
              <div className="mt-5 flex flex-col gap-2 border-t border-[#eeeeee] pt-5">
                {!collapsed && <p className="text-base text-[#777]">Tools</p>}
                <Link
                  href={`/dashboard/${section}/marketing/email-campaigns`}
                  className={cn(
                    "flex h-12 items-center rounded-md text-left text-sm text-[#333] transition-colors hover:bg-[#f5f7f7]",
                    collapsed ? "justify-center px-0" : "gap-4 px-3",
                    page === "marketing" &&
                      "bg-[#f0ebff] font-semibold text-[#6337d8]",
                  )}
                  title={collapsed ? "Marketing" : undefined}
                >
                  <Megaphone
                    className={cn(
                      "size-5 text-[#333]",
                      page === "marketing" && "text-[#6337d8]",
                    )}
                  />
                  {!collapsed && "Marketing"}
                </Link>
                <div
                  className={cn(
                    collapsed
                      ? "flex flex-col gap-2"
                      : "ml-5 flex flex-col border-l border-[#e8e8e8] pl-3",
                  )}
                >
                  {marketingSidebarItems.map((item) => (
                    <Link
                      key={item.slug}
                      href={`/dashboard/${section}/marketing/${item.slug}`}
                      className={cn(
                        "flex h-11 items-center rounded-md text-sm text-[#333] hover:bg-[#f7f7f7]",
                        collapsed ? "justify-center px-0" : "gap-3 px-3",
                        marketingPage === item.slug &&
                          "bg-[#f3f3f3] font-medium",
                      )}
                      title={collapsed ? item.label : undefined}
                    >
                      <item.icon className="size-5" />
                      {!collapsed && item.label}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {section === "client-gallery" && !collapsed && showUpgradeCard && (
              <div className="mb-5 mt-auto rounded-[10px] bg-gradient-to-br from-[#f4efff] to-[#eee5ff] p-5 shadow-[0_12px_30px_rgba(99,55,216,.08)]">
                <Star className="size-7 text-[#6337d8]" />
                <h3 className="mt-4 text-base font-bold">Upgrade to Plus</h3>
                <p className="mt-2 text-xs leading-5 text-[#6f6a79]">
                  Unlock premium features and grow your business.
                </p>
                <Link
                  href="/pricing"
                  className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[6px] bg-gradient-to-r from-[#5527c9] to-[#7135dc] text-sm font-semibold text-white"
                >
                  Upgrade Now <ArrowRight className="size-4" />
                </Link>
              </div>
            )}
            <div className="grid gap-2 border-t border-[#eeeeee] pt-4">
              {section === "client-gallery" && (
                <Link
                  href={`/dashboard/${section}/storage`}
                  className={cn(
                    "flex items-center rounded-md text-left transition-colors hover:bg-[#f3efff]",
                    collapsed
                      ? "mx-auto size-11 justify-center p-0"
                      : "w-full gap-3 bg-[#f6f3ff] p-3",
                  )}
                  title="Storage"
                >
                  <div className="flex size-9 items-center justify-center rounded-md bg-[#eee8ff] text-[#19bba7]">
                    <Database className="size-5" />
                  </div>
                  {!collapsed && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium text-[#6337d8]">
                          Storage
                        </p>
                        <PlusCircle className="size-4 text-[#7a4ce2]" />
                      </div>
                      <p className="mt-1 text-xs text-[#777]">
                        {sidebarUsedGb.toFixed(2)} GB used /{" "}
                        {sidebarStorageLeftGb.toFixed(2)} GB left
                      </p>
                      <Progress
                        value={sidebarStoragePercent}
                        className="mt-2 bg-[#e8e0ff]"
                      />
                      {sidebarEmailLimit > 0 && (
                        <>
                          <p className="mt-3 text-xs text-[#777]">
                            {sidebarEmailsUsed} emails used /{" "}
                            {sidebarEmailsLeft} left
                          </p>
                          <Progress
                            value={sidebarEmailPercent}
                            className="mt-2 bg-[#e8e0ff]"
                          />
                        </>
                      )}
                    </div>
                  )}
                </Link>
              )}
              {section === "client-gallery" && collapsed && (
                <div
                  className="flex h-11 items-center justify-center"
                  title="Notifications"
                >
                  <DashboardNotifications />
                </div>
              )}
              {collapsed && (
                <DashboardProfileMenu
                  billingUser={billingUser}
                  logoutPending={logoutPending}
                  onLogout={logout}
                  collapsed
                />
              )}
              <button
                className={cn(
                  "flex h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold text-[#555] hover:bg-red-50 hover:text-red-600 disabled:opacity-50",
                  collapsed && "justify-center px-0",
                )}
                title={collapsed ? "Log out" : undefined}
                onClick={logout}
                disabled={logoutPending}
              >
                <LogOut className="size-5" />
                {!collapsed && "Logout"}
              </button>
              <button
                className={cn(
                  "flex h-11 items-center rounded-md px-3 text-[#555] hover:bg-[#f5f7f7]",
                  collapsed ? "justify-center px-0" : "gap-3",
                )}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={toggleCollapsed}
                aria-label="Toggle sidebar"
              >
                <ChevronsLeft
                  className={cn(
                    "size-5 transition-transform",
                    collapsed && "rotate-180",
                  )}
                />
                {!collapsed && (
                  <span className="text-sm font-medium">Collapse</span>
                )}
              </button>
            </div>
          </nav>
        </aside>
      )}

      <section
        className={cn(
          "min-h-screen transition-all",
          dashboardChromeOpen && !storeTopNavOpen
            ? collapsed
              ? "md:pl-[84px]"
              : "md:pl-[268px]"
            : "",
        )}
      >
        {storeTopNavOpen && (
          <StoreTopNavigation
            activePage={page}
            logout={logout}
            logoutPending={logoutPending}
          />
        )}
        {dashboardChromeOpen && !storeTopNavOpen && (
          <div className="flex h-14 items-center justify-between border-b border-[#f1f1f1] px-4 md:hidden">
            <button
              className="flex size-10 items-center justify-center bg-[#111] text-white"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open dashboard menu"
            >
              <Menu className="size-5" />
            </button>
            <DashboardProductSwitcher active={section} className="max-w-[calc(100%-110px)]" />
            <div className="flex items-center gap-2">
              {section === "client-gallery" && (
                <DashboardNotifications mobile />
              )}
              <button
                aria-label="Logout"
                onClick={logout}
                disabled={logoutPending}
                className="flex size-10 items-center justify-center bg-[#f4f4f4]"
              >
                <LogOut className="size-5" />
              </button>
            </div>
          </div>
        )}

        {mobileMenuOpen && dashboardChromeOpen && !storeTopNavOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 md:hidden">
            <aside className="h-full w-[88vw] max-w-[330px] overflow-y-auto bg-white px-5 py-5 shadow-[20px_0_60px_rgba(0,0,0,0.25)]">
              <div className="flex items-center justify-between border-b pb-4">
                <DashboardProductSwitcher active={section} onNavigate={() => setMobileMenuOpen(false)} />
                <button
                  className="flex size-10 items-center justify-center bg-[#f4f4f4]"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close dashboard menu"
                >
                  <X className="size-5" />
                </button>
              </div>

              <nav className="mt-7 grid gap-5">
                {section === "client-gallery" && (
                  <Link href="/" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-4 text-base text-[#222]"><Home className="size-5" /> Home</Link>
                )}
                {section === "client-gallery" && (
                  <Link
                    href="/dashboard/client-gallery/dashboard"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-4 font-semibold text-[#6337d8]"
                  >
                    <LayoutGrid className="size-5" /> Dashboard
                  </Link>
                )}
                {sidebarItems[section].map((item) => (
                  <Link
                    key={item.label}
                    href={
                      item.page === "collections"
                        ? `/dashboard/${section}/collections`
                        : `/dashboard/${section}/${item.page}`
                    }
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-4 text-base text-[#222]",
                      activeNav === item.label &&
                        "font-semibold text-[#6337d8]",
                    )}
                  >
                    <item.icon
                      className={cn(
                        "size-5 text-[#333]",
                        activeNav === item.label && "text-[#6337d8]",
                      )}
                    />
                    {item.label}
                  </Link>
                ))}
                {section === "client-gallery" && Boolean(billingUser?.planFeatures?.vipSupport) && (
                  <Link
                    href="/dashboard/client-gallery/support"
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn("flex items-center gap-4 text-base text-[#222]", page === "support" && "font-semibold text-[#6337d8]")}
                  >
                    <MessageCircle className={cn("size-5", page === "support" && "text-[#6337d8]")} /> Support
                  </Link>
                )}
                {section === "client-gallery" && (
                  <>
                    <p className="mt-4 text-sm font-semibold text-[#777]">
                      Tools
                    </p>
                    <Link
                      href={`/dashboard/${section}/marketing/email-campaigns`}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center gap-4 text-base text-[#222]",
                        page === "marketing" && "font-semibold text-[#6337d8]",
                      )}
                    >
                      <Megaphone
                        className={cn(
                          "size-5 text-[#333]",
                          page === "marketing" && "text-[#6337d8]",
                        )}
                      />
                      Marketing
                    </Link>
                    <div className="ml-9 grid gap-3">
                      {[
                        [
                          "Email Campaigns",
                          `/dashboard/${section}/marketing/email-campaigns`,
                        ],
                        [
                          "Automations",
                          `/dashboard/${section}/marketing/automations`,
                        ],
                        [
                          "Contacts",
                          `/dashboard/${section}/marketing/contacts`,
                        ],
                        [
                          "Settings",
                          `/dashboard/${section}/marketing/settings`,
                        ],
                      ].map(([label, href]) => (
                        <Link
                          key={href}
                          href={href}
                          onClick={() => setMobileMenuOpen(false)}
                          className="text-sm text-[#555]"
                        >
                          {label}
                        </Link>
                      ))}
                    </div>
                    <Link
                      href={`/dashboard/${section}/storage`}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-start gap-4 text-base text-[#222]"
                    >
                      <Database className="mt-0.5 size-5 text-[#333]" />
                      <span>
                        <span className="block">Storage</span>
                        <span className="mt-1 block text-xs text-[#777]">
                          {sidebarUsedGb.toFixed(2)} GB used /{" "}
                          {sidebarStorageLeftGb.toFixed(2)} GB left
                        </span>
                      </span>
                    </Link>
                  </>
                )}
              </nav>

              <button
                className="mt-10 flex items-center gap-3 text-sm font-semibold text-[#555] hover:text-red-600 disabled:opacity-50"
                onClick={logout}
                disabled={logoutPending}
              >
                <LogOut className="size-5" />
                Logout
              </button>
            </aside>
          </div>
        )}

        <div
          className={cn(
            "mx-auto min-h-screen",
            campaignBuilderOpen
              ? ""
              : isCollectionDetail || isPriceSheetDetail || page === "dashboard"
                ? "max-w-none px-0 py-0"
                : storeTopNavOpen
                  ? "max-w-[1220px] px-4 py-10 sm:px-5 md:py-14"
                  : "max-w-[1220px] px-4 py-10 sm:px-5 md:py-20",
          )}
        >
          <PlanFeatureLock
            feature={section === "store-gallery" ? "store" : "marketingEmails"}
            label={section === "store-gallery" ? "Store" : "Marketing email"}
            className={
              section === "store-gallery" ||
              page === "marketing" ||
              campaignBuilderOpen
                ? "min-h-[520px]"
                : "contents"
            }
            bypass={section !== "store-gallery"}
          >
            {campaignBuilderOpen ? (
              <CampaignBuilder section={section} onClose={closeCampaignBuilder} />
            ) : wizardOpen ? (
              <CollectionWizard />
            ) : page === "library" ? (
              <LibraryPanel onNewCollection={startWizard} />
            ) : page === "starred" ? (
              <StarredPanel />
            ) : section === "store-gallery" && page === "settings" ? (
              <StoreSettingsPanel />
            ) : page === "settings" ? (
              <SettingsPanel
                section={section}
                settingsPage={settingsPage}
              />
            ) : page === "email-templates" ? (
              <EmailTemplatesPanel editorId={emailTemplateId} prebuiltLoading={globalEmailTemplatesQuery.isLoading} />
            ) : page === "homepage" ? (
              <HomepageSettings />
            ) : page === "album-design" ? (
              <AlbumDesigner />
            ) : page === "blog" ? (
              <ClientBlogManager />
            ) : page === "bookings" ? (
              <BookingManager />
            ) : page === "storage" ? (
              <StoragePlanPanel />
            ) : page === "support" ? (
              billingUser === null ? (
                <div className="mx-auto max-w-[900px] p-8"><Skeleton className="h-[620px] w-full rounded-2xl" /></div>
              ) : billingUser.planFeatures?.vipSupport ? (
                <SupportChat />
              ) : (
                <div className="mx-auto max-w-[760px] rounded-2xl border border-[#e9e3f6] bg-white p-8 text-center shadow-sm">
                  <MessageCircle className="mx-auto size-10 text-[#6337d8]" />
                  <h2 className="mt-4 text-2xl font-semibold">VIP Support is not enabled</h2>
                  <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#777]">This live support area is available only on plans that include VIP Support.</p>
                  <Link href="/pricing" className="mt-5 inline-flex rounded-lg bg-[#6337d8] px-5 py-3 text-sm font-semibold text-white">View plans</Link>
                </div>
              )
            ) : page === "account" ? (
              <AccountPanel />
            ) : page === "marketing" ? (
              <MarketingPanel marketingPage={marketingPage} />
            ) : page === "collection-new" ? (
              <CollectionNewPanel section={section} />
            ) : section === "store-gallery" && page === "get-started" ? (
              <StoreGetStartedPanel />
            ) : section === "store-gallery" && page === "storefront" ? (
              <StoreDashboardPanel />
            ) : section === "store-gallery" && page === "orders" ? (
              <StoreOrdersPanel />
            ) : section === "store-gallery" && page === "customers" ? (
              <StoreCustomersPanel />
            ) : section === "store-gallery" && page === "coupons" ? (
              <StoreCouponsPanel />
            ) : section === "store-gallery" && page === "taxes" ? (
              <StoreTaxesPanel />
            ) : section === "client-gallery" && page === "dashboard" ? (
              <ClientGalleryDashboardPanel billingUser={billingUser} />
            ) : section === "store-gallery" && page === "shipping" ? (
              <StoreShippingPanel />
            ) : section === "store-gallery" &&
              page === "pricing" &&
              productId ? (
              <StorePricingRouteEditor
                productId={productId}
                productType={productType}
              />
            ) : section === "store-gallery" && page === "pricing" ? (
              <StorePricingPanel />
            ) : page === "products" && priceSheetId && productId ? (
              <StoreProductRouteEditor
                priceSheetId={priceSheetId}
                productId={productId}
                productType={productType}
              />
            ) : page === "products" && priceSheetId ? (
              <StorePriceSheetDetail priceSheetId={priceSheetId} />
            ) : page === "collections" && collectionId ? (
              <CollectionDetailView
                section={section}
                collectionId={collectionId}
              />
            ) : section === "store-gallery" && page === "products" ? (
              <StoreProductsPanel />
            ) : isCollectionIndex ? (
              <CollectionsPanel section={section} />
            ) : (
              <DashboardPlaceholder page={page} title={activeNav} />
            )}
          </PlanFeatureLock>
        </div>
      </section>
    </main>
  );
}

function ClientGalleryDashboardPanel({
  billingUser,
}: {
  billingUser: BillingUser | null;
}) {
  return (
    <PlanFeatureLock feature="basicAnalytics" label="Basic Gallery & Sales Analytics">
      <ClientGalleryOverview billingUser={billingUser} />
    </PlanFeatureLock>
  );
}

function AccountPanel() {
  const { query, update } = useAccount();
  const [tab, setTab] = useState<"profile" | "account" | "purchases">(
    "profile",
  );
  const [purchases, setPurchases] = useState<PlanPurchase[]>([]);
  const [form, setForm] = useState<
    Partial<AccountProfile> & { password?: string }
  >({});
  const [usernameState, setUsernameState] = useState<
    "idle" | "checking" | "available" | "unavailable"
  >("idle");
  const [usernameMessage, setUsernameMessage] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);

  useEffect(() => {
    if (query.data?.data) setForm(query.data.data);
  }, [query.data]);

  useEffect(() => {
    getPurchaseHistory("client-gallery")
      .then(setPurchases)
      .catch(() => setPurchases([]));
  }, []);

  useEffect(() => {
    const username = form.username?.trim() || "";
    if (!username || username === query.data?.data?.username) {
      setUsernameState("idle");
      setUsernameMessage("");
      return;
    }
    setUsernameState("checking");
    const timer = window.setTimeout(() => {
      checkUsername(username)
        .then(({ data }) => {
          setUsernameState(data.available ? "available" : "unavailable");
          setUsernameMessage(
            data.available ? "Username available" : data.reason,
          );
        })
        .catch(() => {
          setUsernameState("unavailable");
          setUsernameMessage("Could not check username");
        });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [form.username, query.data?.data?.username]);

  const field = (key: keyof AccountProfile, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const uploadAvatar = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Profile image must be 10 MB or smaller");
      return;
    }

    const previousAvatar = form.avatar || query.data?.data?.avatar || "";
    const previewUrl = URL.createObjectURL(file);
    setForm((current) => ({ ...current, avatar: previewUrl }));
    setAvatarUploading(true);
    try {
      const url = await uploadDashboardAsset(file);
      setForm((current) => ({ ...current, avatar: url }));
      await update.mutateAsync({ avatar: url });
      toast.success("Profile image uploaded");
    } catch (error) {
      setForm((current) => ({ ...current, avatar: previousAvatar }));
      toast.error(
        error instanceof Error ? error.message : "Profile image upload failed",
      );
    } finally {
      URL.revokeObjectURL(previewUrl);
      setAvatarUploading(false);
    }
  };
  const removeAvatar = () => {
    setForm((current) => ({ ...current, avatar: "" }));
    update.mutate(
      { avatar: "" },
      {
        onSuccess: () => toast.success("Profile image removed"),
        onError: (error: Error) => toast.error(error.message),
      },
    );
  };
  const save = () =>
    update.mutate(form, {
      onSuccess: () => toast.success("Account saved"),
      onError: (error: Error) => toast.error(error.message),
    });
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "gallerista.app";

  if (query.isLoading)
    return (
      <div className="mx-auto max-w-[800px]">
        <Skeleton className="h-[520px] w-full" />
      </div>
    );
  if (query.isError)
    return <p className="text-center text-red-600">Could not load account.</p>;

  return (
    <section className="mx-auto max-w-[800px] pb-20">
      <header className="border-b pb-5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#6337d8]">
          Workspace identity
        </p>
        <h1 className="mt-2 text-3xl font-medium">
          {tab === "profile"
            ? "Profile"
            : tab === "account"
              ? "Account"
              : "Purchases"}
        </h1>
      </header>
      <nav className="mt-6 flex gap-8 border-b" aria-label="Account sections">
        {(["profile", "account", "purchases"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={cn(
              "border-b-2 px-1 pb-3 text-sm capitalize",
              tab === item
                ? "border-[#6337d8] font-semibold text-[#111]"
                : "border-transparent text-[#777]",
            )}
          >
            {item}
          </button>
        ))}
        <Link
          href="/dashboard/client-gallery/storage"
          className="px-1 pb-3 text-sm text-[#777]"
        >
          Billing
        </Link>
      </nav>

      {tab === "profile" ? (
        <div className="mt-10 grid gap-7">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#999]">
            Business details
          </p>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar className="size-24 shrink-0 rounded-none bg-[#f1f1f1]">
              <AvatarImage src={form.avatar || ""} className="object-cover" />
              <AvatarFallback className="rounded-none text-2xl">
                {form.businessName?.slice(0, 1) || "+"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">Profile image</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label
                  className={cn(
                    "inline-flex h-11 cursor-pointer items-center gap-2 bg-[#202326] px-5 text-sm font-bold text-white",
                    avatarUploading && "pointer-events-none opacity-60",
                  )}
                >
                  {avatarUploading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Upload className="size-4" />
                  )}
                  {avatarUploading ? "Uploading..." : "Upload image"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="hidden"
                    disabled={avatarUploading}
                    onChange={(event) => {
                      void uploadAvatar(event.target.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
                {form.avatar && (
                  <button
                    type="button"
                    className="inline-flex h-11 items-center gap-2 border px-4 text-sm font-bold text-red-600"
                    disabled={avatarUploading || update.isPending}
                    onClick={removeAvatar}
                  >
                    <Trash2 className="size-4" />
                    Remove
                  </button>
                )}
              </div>
              <p className="mt-3 text-xs leading-5 text-[#888]">
                Upload a JPG, PNG, WEBP, or AVIF image up to 10 MB. Square
                images work best.
              </p>
            </div>
          </div>
          <FieldInput
            label="Business Name"
            value={form.businessName || ""}
            onChange={(value) => field("businessName", value)}
          />
          <div className="grid gap-6 sm:grid-cols-2">
            <FieldInput
              label="First Name"
              value={form.firstName || ""}
              onChange={(value) => field("firstName", value)}
            />
            <FieldInput
              label="Last Name"
              value={form.lastName || ""}
              onChange={(value) => field("lastName", value)}
            />
          </div>
          <FieldInput
            label="Contact Email"
            value={form.email || ""}
            onChange={(value) => field("email", value)}
            type="email"
          />
          <FieldInput
            label="Phone Number"
            value={form.phoneNumber || ""}
            onChange={(value) => field("phoneNumber", value)}
          />
          <FieldInput
            label="Website"
            value={form.website || ""}
            onChange={(value) => field("website", value)}
          />
          <FieldInput
            label="Business Address"
            value={form.businessAddress || ""}
            onChange={(value) => field("businessAddress", value)}
          />
          <label className="grid gap-2">
            <span className="text-sm font-bold">Biography</span>
            <Textarea
              value={form.biography || ""}
              onChange={(event) => field("biography", event.target.value)}
              className="min-h-32 rounded-none"
            />
          </label>
        </div>
      ) : tab === "account" ? (
        <div className="mt-10 grid gap-7">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#999]">
            Account info
          </p>
          <FieldInput
            label="Username"
            value={form.username || ""}
            onChange={(value) =>
              field("username", value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
            }
            help={`Homepage: https://${form.username || "username"}.${rootDomain}`}
          />
          {usernameState !== "idle" && (
            <p
              className={cn(
                "-mt-5 text-sm font-semibold",
                usernameState === "available"
                  ? "text-[#6337d8]"
                  : usernameState === "checking"
                    ? "text-[#777]"
                    : "text-red-600",
              )}
            >
              {usernameState === "checking" ? "Checking..." : usernameMessage}
            </p>
          )}
          <FieldInput
            label="Account Email"
            value={form.email || ""}
            onChange={(value) => field("email", value)}
            type="email"
          />
          <FieldInput
            label="New Password"
            value={form.password || ""}
            onChange={(value) =>
              setForm((current) => ({ ...current, password: value }))
            }
            type="password"
            help="Leave blank to keep current password."
          />
        </div>
      ) : (
        <div className="mt-10">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#999]">
            Plan purchase history
          </p>
          {purchases.length ? (
            <div className="mt-5 divide-y border-y">
              {purchases.map((purchase) => (
                <div
                  key={purchase._id}
                  className="flex items-center justify-between py-5"
                >
                  <div>
                    <b>{purchase.planName}</b>
                    <p className="mt-1 text-xs capitalize text-[#888]">
                      {purchase.source} {" \u00B7 "} {purchase.status}
                    </p>
                  </div>
                  <div className="text-right">
                    <b>{"\u20AC"}{Number(purchase.amount).toFixed(2)}</b>
                    <p className="mt-1 text-xs text-[#888]">
                      {new Date(purchase.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-5 text-sm text-[#888]">No plan purchases yet.</p>
          )}
        </div>
      )}
      {tab !== "purchases" && (
        <div className="mt-10 border-t pt-6">
          <Button
            type="button"
            onClick={save}
            disabled={
              update.isPending ||
              usernameState === "checking" ||
              usernameState === "unavailable"
            }
            className="h-11 rounded-none bg-[#6337d8] px-8 font-bold text-white"
          >
            {update.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              "Save changes"
            )}
          </Button>
        </div>
      )}
    </section>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  help,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  type?: string;
}) {
  return (
    <label className="grid w-full gap-2">
      <span className="text-sm font-bold">{label}</span>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 rounded-none border-[#d8d8d8] px-4 shadow-none focus-visible:ring-[#6337d8]"
      />
      {help && <span className="text-xs leading-5 text-[#888]">{help}</span>}
    </label>
  );
}

function StoreTopNavigation({
  activePage,
  logout,
  logoutPending,
}: {
  activePage: DashboardPage;
  logout: () => void;
  logoutPending: boolean;
}) {
  const items = sidebarItems["store-gallery"];

  return (
    <header className="border-t-[5px] border-[#202020] bg-white text-[#1e1e1e]">
      <div className="bg-[#f7f7f7] px-4 sm:px-8">
        <div className="mx-auto flex h-[50px] max-w-[1220px] items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <DashboardProductSwitcher active="store-gallery" />
          </div>

          <div className="flex shrink-0 items-center gap-3 text-[#666]">
            <DashboardNotifications />
            <button
              className="flex size-8 items-center justify-center rounded-full bg-white text-[#555] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              onClick={logout}
              disabled={logoutPending}
              aria-label="Logout"
              title="Logout"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </div>
      <nav className="overflow-x-auto border-b border-[#ececec] bg-white px-4 sm:px-8">
        <div className="mx-auto max-w-[1220px]">
          <div className="flex min-w-max items-center gap-7">
            {items.map((item) => (
              <Link
                key={item.label}
                href={
                  item.page === "storefront"
                    ? "/dashboard/store-gallery"
                    : `/dashboard/store-gallery/${item.page}`
                }
                className={cn(
                  "flex h-10 items-center border-b-2 border-transparent text-sm text-[#777] transition-colors hover:text-[#111]",
                  activePage === item.page && "border-[#6337d8] text-[#111]",
                )}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </nav>
    </header>
  );
}

function StoreGetStartedPanel() {
  const router = useRouter();
  const steps = [
    {
      title: "1. Review Products",
      text: "Manage your products and adjust pricing.",
      icon: CreditCard,
      href: "/dashboard/store-gallery/products",
    },
    {
      title: "2. Setup Checkout",
      text: "Connect Stripe or Paypal to start accepting online payments.",
      icon: ShoppingCart,
      href: "/dashboard/store-gallery/settings",
    },
  ];

  return (
    <div className="mx-auto max-w-[950px] pb-20 text-[#1f2933]">
      <div className="border-b border-[#e8e8e8] pb-4">
        <h1 className="text-[25px] font-normal tracking-wide">
          Launch your Store in 2 easy steps
        </h1>
      </div>

      <div className="mt-7 grid gap-3 md:grid-cols-2">
        {steps.map((step) => (
          <button
            key={step.title}
            onClick={() => router.push(step.href)}
            className="flex h-40 flex-col items-center justify-center bg-[#f2f2f2] text-center transition-colors hover:bg-[#ebebeb]"
          >
            <step.icon className="size-9 stroke-[1.8] text-[#29313a]" />
            <span className="mt-6 text-base font-semibold text-[#151515]">
              {step.title}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-3 grid gap-6 text-sm text-[#6a7280] md:grid-cols-2">
        {steps.map((step) => (
          <p key={step.title}>{step.text}</p>
        ))}
      </div>
    </div>
  );
}

function StoragePlanPanel() {
  const billingQueryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checkoutSelection, setCheckoutSelection] = useState<AdminPlan | null>(null);
  const [billingInterval, setBillingInterval] = useState<"month" | "year">(
    "month",
  );
  const [paymentProvider, setPaymentProvider] = useState<"stripe" | "paypal">("stripe");
  const [data, setData] = useState<{
    plans: AdminPlan[];
    user: BillingUser;
    paymentMethods: BillingPaymentMethods;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");
    const paypalOrderId = params.get("provider") === "paypal" ? params.get("token") : null;
    const load = async (confirmCheckout = false) => {
      if (confirmCheckout && paypalOrderId) {
        const confirmed = await confirmPayPalPlanCheckout(paypalOrderId).catch(() => null);
        if (confirmed) void invalidateBilling(billingQueryClient);
      } else if (confirmCheckout && sessionId) {
        const confirmed = await confirmPlanCheckout(sessionId).catch(() => null);
        if (confirmed) void invalidateBilling(billingQueryClient);
      }
      return getBillingOverview();
    };
    const applyBilling = (
      value: Awaited<ReturnType<typeof getBillingOverview>>,
    ) => {
      if (!active) return;
      setData(value);
      if (value.paymentMethods.paypal && !value.paymentMethods.stripe) setPaymentProvider("paypal");
      else if (value.paymentMethods.stripe) setPaymentProvider("stripe");
    };
    const onStorageChanged = () => {
      void load()
        .then(applyBilling)
        .catch(() => undefined);
    };
    load(true)
      .then((value) => {
        applyBilling(value);
      })
      .catch((err) => {
        if (active)
          setError(err instanceof Error ? err.message : "Billing failed");
      });
    window.addEventListener("storage-usage-changed", onStorageChanged);
    return () => {
      active = false;
      window.removeEventListener("storage-usage-changed", onStorageChanged);
    };
  }, []);

  const user = data?.user;
  const usedGb = bytesToGb(user?.storageUsedBytes ?? 0);
  const limitGb = Number(user?.storageLimitGb ?? 0);
  const storagePercent =
    limitGb > 0 ? Math.min(100, (usedGb / limitGb) * 100) : 0;
  const emailLimit = Number(user?.monthlyEmailLimit ?? 0);
  const emailsUsed = Number(user?.monthlyEmailsUsed ?? 0);
  const emailPercent =
    emailLimit > 0 ? Math.min(100, (emailsUsed / emailLimit) * 100) : 0;

  const buyPlan = (plan: AdminPlan, customer?: PlanCheckoutCustomer) => {
    if (!customer) {
      setError("");
      setCheckoutSelection(plan);
      return;
    }
    startTransition(async () => {
      setError("");
      try {
        const result = await checkoutPlan(plan._id, billingInterval, paymentProvider, "client-gallery", customer);
        if (result.checkoutUrl) window.location.href = result.checkoutUrl;
        else if (result.activated) {
          setData(await getBillingOverview());
          void invalidateBilling(billingQueryClient);
          setNotice("Free plan activated successfully");
        } else setError("Plan activation failed");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Checkout failed");
      }
    });
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title="Storage & Plan" />
        <Button
          asChild
          className="h-11 rounded-none bg-[#6337d8] px-6 text-sm font-bold text-white hover:bg-[#542bc2]"
        >
          <Link href="/pricing">View Pricing Plans</Link>
        </Button>
      </div>
      {error && (
        <p className="mt-5 border-l-2 border-red-500 pl-3 text-sm font-semibold text-red-600">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-5 border-l-2 border-[#6337d8] pl-3 text-sm font-semibold text-[#5a2fc5]">
          {notice}
        </p>
      )}
      <div
        className="mt-6 inline-flex border bg-white p-1"
        aria-label="Billing frequency"
      >
        <button
          type="button"
          onClick={() => setBillingInterval("month")}
          className={cn(
            "h-10 px-5 text-sm font-bold",
            billingInterval === "month"
              ? "bg-[#111] text-white"
              : "text-[#555]",
          )}
        >
          Monthly
        </button>
        <button
          type="button"
          onClick={() => setBillingInterval("year")}
          className={cn(
            "h-10 px-5 text-sm font-bold",
            billingInterval === "year" ? "bg-[#111] text-white" : "text-[#555]",
          )}
        >
          Yearly
        </button>
      </div>
      {data && (data.paymentMethods.stripe || data.paymentMethods.paypal) && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[#777]">Payment method</p>
          <div className="inline-flex border bg-white p-1">
            {data.paymentMethods.stripe && (
              <button type="button" onClick={() => setPaymentProvider("stripe")} className={cn("h-10 px-5 text-sm font-bold", paymentProvider === "stripe" ? "bg-[#635bff] text-white" : "text-[#555]")}>Stripe</button>
            )}
            {data.paymentMethods.paypal && (
              <button type="button" onClick={() => setPaymentProvider("paypal")} className={cn("h-10 px-5 text-sm font-bold", paymentProvider === "paypal" ? "bg-[#003087] text-white" : "text-[#555]")}>PayPal</button>
            )}
          </div>
          <p className="mt-2 text-xs text-[#777]">{data.paymentMethods.stripe && data.paymentMethods.paypal ? "Both are available. Choose how you want to pay." : `Checkout will use ${data.paymentMethods.paypal ? "PayPal" : "Stripe"}.`}</p>
        </div>
      )}
      {data && !data.paymentMethods.stripe && !data.paymentMethods.paypal && (
        <p className="mt-4 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">No paid checkout provider is enabled right now.</p>
      )}
      <div className="mt-5 border-l-4 border-[#6337d8] bg-[#f5f1ff] px-5 py-4">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#5a2fc5]">
          Current plan
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <p>
            <b>{user?.planName ?? "Free"}</b>
            {user?.planBillingInterval
              ? ` - ${user.planBillingInterval === "year" ? "Yearly" : "Monthly"}`
              : ""}
          </p>
          <p>
            <span className="text-[#666]">Expires:</span>{" "}
            <b>
              {user?.planExpiresAt
                ? new Intl.DateTimeFormat(undefined, {
                    dateStyle: "long",
                  }).format(new Date(user.planExpiresAt))
                : "No expiry"}
            </b>
          </p>
        </div>
      </div>
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <UsagePanel
          icon={<Database className="size-5" />}
          title={user?.planName ?? "Free"}
          label="Storage"
          value={`${usedGb.toFixed(2)} GB used`}
          limit={limitGb > 0 ? `${limitGb} GB total` : "Uploads disabled"}
          percent={storagePercent}
        />
        <UsagePanel
          icon={<Mail className="size-5" />}
          title="Monthly emails"
          label="Emails"
          value={`${emailsUsed} sent`}
          limit={
            emailLimit > 0 ? `${emailLimit} emails / month` : "Email disabled"
          }
          percent={emailPercent}
        />
      </div>
      <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {(data?.plans ?? []).map((plan) => {
          const yearlyAvailable =
            Boolean(plan.yearlyEnabled) && Number(plan.priceYearly ?? 0) > 0;
          const monthlyEquivalent =
            billingInterval === "year"
              ? yearlyAvailable
                ? Number(plan.priceYearly ?? 0) / 12
                : 0
              : Number(plan.priceMonthly ?? 0);
          return (
            <article key={plan._id} className="border bg-white p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold">{plan.name}</h2>
                  <p className="mt-2 text-sm text-[#666]">
                    Storage allowance + monthly email quota
                  </p>
                </div>
                <CreditCard className="size-5 text-[#6337d8]" />
              </div>
              <div className="mt-8 grid gap-3 text-sm">
                <div className="flex justify-between">
                  <span>Storage</span>
                  <b>{plan.storageGb} GB</b>
                </div>
                <div className="flex justify-between">
                  <span>Emails</span>
                  <b>{plan.monthlyEmails}</b>
                </div>
                <div className="flex justify-between">
                  <span>Price</span>
                  <b>
                    {"\u20AC"}{monthlyEquivalent.toFixed(2)}{" "}
                    {billingInterval === "year" ? "/yearly" : "/month"}
                  </b>
                </div>
                {/* {billingInterval === "year" && (
                  <div className="flex justify-between">
                    <span>Billed</span>
                    <b>
                      {yearlyAvailable
                        ? `\u20AC${Number(plan.priceYearly).toFixed(2)} yearly`
                        : "Unavailable"}
                    </b>
                  </div>
                )} */}
              </div>
              <Button
                className="mt-6 h-11 w-full rounded-none bg-[#111] text-white"
                disabled={
                  pending ||
                  (!data?.paymentMethods.stripe && !data?.paymentMethods.paypal) ||
                  (billingInterval === "year"
                    ? !yearlyAvailable
                    : !Number(plan.priceMonthly ?? 0))
                }
                onClick={() => buyPlan(plan)}
              >
                {pending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Buy Plan"
                )}
              </Button>
            </article>
          );
        })}
      </div>
      {checkoutSelection && <PlanCheckoutDialog plan={checkoutSelection} billingInterval={billingInterval} paymentProvider={paymentProvider} pending={pending} error={error} initialContact={user} onClose={() => { setCheckoutSelection(null); setError(""); }} onSubmit={(customer) => buyPlan(checkoutSelection, customer)} />}
    </div>
  );
}

function UsagePanel({
  icon,
  title,
  label,
  value,
  limit,
  percent,
}: {
  icon: ReactNode;
  title: string;
  label: string;
  value: string;
  limit: string;
  percent: number;
}) {
  return (
    <div className="border bg-white p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center bg-[#eee8ff] text-[#6337d8]">
          {icon}
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#777]">
            {label}
          </p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
        </div>
      </div>
      <div className="mt-6 flex justify-between text-sm">
        <span>{value}</span>
        <span className="font-semibold">{limit}</span>
      </div>
      <Progress value={percent} className="mt-4 h-2 bg-[#e8e8e8]" />
    </div>
  );
}

type DashboardNotificationItem = {
  id: string;
  title: string;
  meta: string;
  time?: string;
};

function DashboardNotifications({ mobile = false }: { mobile?: boolean }) {
  const feed = useQuery({
    queryKey: ["dashboard-notifications"],
    queryFn: () => GetRequestNormal<{ data: DashboardNotificationItem[] }>("/collections/dashboard-notifications"),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const recentItems = feed.data?.data ?? [];
  const [readIds, setReadIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void browserStorageReady({ refresh: true }).then(() => {
      if (!active) return;
      const saved = localStore.getItem(
        "dashboard-notification-read-ids",
      );
      if (!saved) return;
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setReadIds(parsed);
      } catch {
        localStore.removeItem("dashboard-notification-read-ids");
      }
    });
    return () => { active = false; };
  }, []);

  const unreadCount = recentItems.filter(
    (item) => !readIds.includes(item.id),
  ).length;
  const markRead = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen || !recentItems.length) return;
    setReadIds((current) => {
      const next = [
        ...new Set([...current, ...recentItems.map((item) => item.id)]),
      ].slice(-80);
      localStore.setItem(
        "dashboard-notification-read-ids",
        JSON.stringify(next),
      );
      return next;
    });
  };

  return (
    <DropdownMenu open={open} onOpenChange={markRead}>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Notifications"
          className={cn(
            "relative flex items-center justify-center text-[#555]",
            mobile ? "size-10 bg-[#f4f4f4]" : "size-8",
          )}
        >
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-[#6337d8] px-1 text-[10px] font-bold text-white">
              {Math.min(unreadCount, 9)}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[calc(100vw-1.5rem)] max-w-[380px] rounded-xl p-0 shadow-[0_22px_55px_rgba(0,0,0,0.18)]"
      >
        <div className="flex items-start justify-between gap-4 border-b px-4 py-4">
          <div>
            <p className="text-sm font-bold text-[#222]">Notifications</p>
            <p className="mt-1 text-xs text-[#777]">
              Recent collection and store activity
            </p>
          </div>
          <span className="rounded-full bg-[#f3efff] px-2.5 py-1 text-[11px] font-bold text-[#5a2fc5]">
            {recentItems.length}
          </span>
        </div>
        <ScrollArea className="h-[430px]">
          {recentItems.length ? (
            recentItems.map((item) => (
              <div
                key={item.id}
                className="flex gap-3 border-b px-4 py-3.5 last:border-b-0"
              >
                <span className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-full bg-[#f3efff] text-[#6337d8]">
                  {item.id.startsWith("download") ? (
                    <Download />
                  ) : item.id.startsWith("favorite") ? (
                    <Star className="fill-current" />
                  ) : (
                    <ShoppingBag />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#222]">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#666]">
                    {item.meta}
                  </p>
                  <p className="mt-2 text-[11px] font-medium uppercase text-[#999]">
                    {formatActivityDate(item.time)}
                  </p>
                </div>
              </div>
            ))
          ) : (
            <div className="px-4 py-8 text-center text-sm text-[#777]">
              No notifications yet.
            </div>
          )}
        </ScrollArea>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DashboardProfileMenu({
  billingUser,
  logoutPending,
  onLogout,
  collapsed = false,
}: {
  billingUser: BillingUser | null;
  logoutPending: boolean;
  onLogout: () => void;
  collapsed?: boolean;
}) {
  const avatar = (
    <Avatar className={collapsed ? "size-8" : "size-7"}>
      <AvatarImage src={billingUser?.avatar || ""} />
      <AvatarFallback className="bg-[#eee8ff] text-[#6337d8]">
        {billingUser?.name?.slice(0, 1).toUpperCase() || "U"}
      </AvatarFallback>
    </Avatar>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "flex items-center justify-center rounded-md outline-none hover:bg-[#f5f7f7]",
            collapsed ? "h-11 w-full" : "size-9",
          )}
          aria-label="Account menu"
          title={collapsed ? "Account" : undefined}
        >
          {avatar}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={collapsed ? "right" : "bottom"}
        align={collapsed ? "center" : "end"}
        className="w-[260px] rounded-none border-0 p-0 shadow-[0_18px_45px_rgba(0,0,0,0.12)]"
      >
        <div className="flex items-center gap-3 border-b px-5 py-4">
          {avatar}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#222]">
              {billingUser?.name || "Profile"}
            </p>
            <p className="truncate text-xs text-[#777]">
              {billingUser?.planName || "Free"}
            </p>
          </div>
        </div>
        <DropdownMenuGroup className="p-2">
          {[
            {
              label: "Profile",
              href: "/dashboard/client-gallery/account",
              icon: CircleUserRound,
            },
            {
              label: "Billing",
              href: "/dashboard/client-gallery/storage",
              icon: CreditCard,
            },
            {
              label: "Advanced Settings",
              href: "/dashboard/client-gallery/settings/preferences",
              icon: Settings,
            },
            {
              label: "Account",
              href: "/dashboard/client-gallery/account",
              icon: Wrench,
            },
          ].map((item) => (
            <DropdownMenuItem
              key={item.label}
              asChild
              className="rounded-none p-0"
            >
              <Link
                href={item.href}
                className="flex h-11 items-center gap-3 px-4 text-sm text-[#222]"
              >
                <item.icon className="size-4 text-[#555]" />
                {item.label}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="m-0" />
        <DropdownMenuItem
          className="h-12 rounded-none px-6 text-sm text-[#222]"
          disabled={logoutPending}
          onClick={onLogout}
        >
          <LogOut className="mr-3 size-4 text-[#555]" />
          Log Out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function bytesToGb(value: number) {
  return Number(value ?? 0) / 1024 / 1024 / 1024;
}

type MarketingSettings = {
  optIn: {
    emailRegistration: boolean;
    storeCheckout: boolean;
    download: boolean;
    favoriteSignIn: boolean;
  };
  popup: {
    enabled: boolean;
    title: string;
    body: string;
    button: string;
    imageUrl: string;
  };
};

const defaultMarketingSettings: MarketingSettings = {
  optIn: {
    emailRegistration: true,
    storeCheckout: true,
    download: false,
    favoriteSignIn: false,
  },
  popup: {
    enabled: true,
    title: "Stay Connected",
    body: "Sign up to get updates and special offers from your photography studio.",
    button: "Subscribe",
    imageUrl: "",
  },
};

function optimiseMarketingPopupImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choose a JPG, PNG, or WebP image"));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error("Image must be smaller than 10 MB"));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => {
      try {
        const maxSide = 1400;
        const scale = Math.min(
          1,
          maxSide / Math.max(image.width, image.height),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image could not be processed");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const outputType =
          file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(outputType, 0.84));
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image could not be opened"));
    };
    image.src = objectUrl;
  });
}

function MarketingPanel({ marketingPage }: { marketingPage: MarketingPage }) {
  const emailTemplateSettings = useDashboardSettings<EmailTemplateItem>("email-template").query;
  const [campaignStatus, setCampaignStatus] = useState("all");
  const [campaignSort, setCampaignSort] = useState("newest");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const marketingSchedules = useMarketingSchedules();
  const scheduledCampaigns = Array.isArray(marketingSchedules.query.data?.data)
    ? marketingSchedules.query.data.data
    : [];
  const cancelScheduledCampaign = async (id: string) => {
    try {
      await marketingSchedules.cancel.mutateAsync(id);
      toast.success("Scheduled campaign cancelled");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not cancel schedule");
    }
  };
  const {
    campaignSearch,
    setCampaignSearch,
    setShowCampaignTemplates,
    showCampaignTemplates,
    startCampaignBuilder,
  } = useDashboardStore();
  const { query: marketingSettings, saveSetting: saveMarketingSettings } =
    useDashboardSettings<MarketingSettings>("marketing");

  if (marketingPage === "automations") {
    return <MarketingAutomationPanel />;
  }

  if (marketingPage === "contacts") {
    return (
      <div className="mx-auto w-full max-w-[1240px]">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-7">
          <div>
            <PageHeader title="Marketing Contacts" />
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#666]">
              Review everyone who subscribed from an email registration form,
              gallery pop-up, download, favorite sign-in, or checkout.
            </p>
          </div>
          <Link
            href="/dashboard/client-gallery/marketing/settings"
            className="inline-flex h-10 items-center gap-2 border bg-white px-4 text-sm font-bold text-[#222] hover:border-[#6337d8] hover:text-[#6337d8]"
          >
            <Settings className="size-4" />
            Subscription settings
          </Link>
        </div>
        <MarketingContactsGrid />
      </div>
    );
  }

  if (marketingPage === "settings") {
    return (
      <MarketingSettingsPanel
        query={marketingSettings}
        saveSetting={saveMarketingSettings}
      />
    );
  }

  return (
    <div>
      <CampaignListHeader
        query={campaignSearch}
        sort={campaignSort}
        status={campaignStatus}
        onNew={() => setShowCampaignTemplates(true)}
        onSchedule={() => setScheduleOpen(true)}
        onQueryChange={setCampaignSearch}
        onSortChange={setCampaignSort}
        onStatusChange={setCampaignStatus}
      />
      {showCampaignTemplates && (
        <button type="button" onClick={() => setShowCampaignTemplates(false)} className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#6337d8] hover:text-[#4f2db1]">
          <ArrowLeft className="size-4" />
          Back to campaigns
        </button>
      )}
      {showCampaignTemplates ? (
        <TemplateGrid
          isLoading={emailTemplateSettings.isLoading}
          onSelect={startCampaignBuilder}
        />
      ) : (
        <CampaignTable
          query={campaignSearch}
          sort={campaignSort}
          status={campaignStatus}
          schedules={scheduledCampaigns}
          onCancelSchedule={cancelScheduledCampaign}
        />
      )}
      <MarketingScheduleDialog open={scheduleOpen} onOpenChange={setScheduleOpen} />
    </div>
  );
}

function MarketingSettingsPanel({
  query,
  saveSetting,
}: {
  query: any;
  saveSetting: any;
}) {
  const saved =
    query.data?.data?.find((item: { localId: string; data: MarketingSettings }) => item.localId === "gallery-marketing")
      ?.data ?? defaultMarketingSettings;
  const [form, setForm] = useState<MarketingSettings>(saved);
  const [popupImageUploading, setPopupImageUploading] = useState(false);

  useEffect(() => {
    setForm({
      optIn: { ...defaultMarketingSettings.optIn, ...saved.optIn },
      popup: { ...defaultMarketingSettings.popup, ...saved.popup },
    });
  }, [
    saved.optIn?.emailRegistration,
    saved.optIn?.storeCheckout,
    saved.optIn?.download,
    saved.optIn?.favoriteSignIn,
    saved.popup?.enabled,
    saved.popup?.title,
    saved.popup?.body,
    saved.popup?.button,
    saved.popup?.imageUrl,
  ]);

  const updateOptIn = (key: keyof MarketingSettings["optIn"], value: boolean) =>
    setForm((current) => ({
      ...current,
      optIn: { ...current.optIn, [key]: value },
    }));
  const updatePopup = (
    key: keyof MarketingSettings["popup"],
    value: string | boolean,
  ) =>
    setForm((current) => ({
      ...current,
      popup: { ...current.popup, [key]: value },
    }));
  const uploadPopupImage = async (file?: File) => {
    if (!file) return;
    setPopupImageUploading(true);
    try {
      const imageUrl = await optimiseMarketingPopupImage(file);
      updatePopup("imageUrl", imageUrl);
      toast.success("Pop-up image ready. Save changes to publish it.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Image upload failed",
      );
    } finally {
      setPopupImageUploading(false);
    }
  };
  const save = () => {
    saveSetting.mutate(
      { localId: "gallery-marketing", name: "Gallery Marketing", data: form },
      {
        onSuccess: () => toast.success("Marketing settings saved"),
        onError: (error: Error) => toast.error(error.message),
      },
    );
  };
  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <div className="flex flex-wrap items-end justify-between gap-5 border-b pb-7">
        <div>
          <PageHeader title="Marketing Settings" />
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[#666]">
            Control where visitors can subscribe and customise the subscription
            form shown inside your public galleries.
          </p>
        </div>
        <Button
          className="h-11 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
          disabled={saveSetting.isPending}
          onClick={save}
        >
          {saveSetting.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {saveSetting.isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      <div className="mt-8 grid gap-10 xl:grid-cols-[minmax(0,1fr)_390px]">
        <div className="divide-y divide-[#e9e9e9] border-y border-[#e9e9e9] bg-white">
          <section className="px-1 py-8 sm:px-6">
            <div>
              <div className="flex items-start justify-between gap-5">
                <div className="flex gap-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-[#6337d8] shadow-sm">
                    <MailCheck className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-lg font-bold">
                      Email registration subscription
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-[#5d6b68]">
                      Show an optional "Subscribe to updates and special
                      offers" checkbox inside the collection email-registration
                      modal.
                    </p>
                  </div>
                </div>
                <Switch
                  checked={form.optIn.emailRegistration}
                  onCheckedChange={(value) =>
                    updateOptIn("emailRegistration", value)
                  }
                />
              </div>
            </div>
            <div className="mt-5 border-l-2 border-[#6337d8] pl-4 text-sm leading-6 text-[#666]">
              This appears only when both <strong>Email Registration</strong>{" "}
              and
              <strong> Marketing Subscription</strong> are enabled in that
              collection's Privacy settings.
            </div>
          </section>

          <section className="px-1 py-8 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#f4eeee] text-[#444]">
                  <Megaphone className="size-5" />
                </span>
                <div>
                  <h2 className="text-lg font-bold">
                    Gallery subscription pop-up
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-[#666]">
                    Invite collection visitors to subscribe with a clean pop-up
                    form. Each collection can enable or disable marketing
                    subscription independently.
                  </p>
                </div>
              </div>
              <Switch
                checked={form.popup.enabled}
                onCheckedChange={(value) => updatePopup("enabled", value)}
              />
            </div>

            <div className="mt-8 grid gap-6 border-t border-[#ededed] pt-8 sm:grid-cols-2">
              <Field className="sm:col-span-2">
                <FieldLabel className="font-bold">Headline</FieldLabel>
                <Input
                  value={form.popup.title}
                  onChange={(event) => updatePopup("title", event.target.value)}
                  className="h-12 rounded-none bg-white"
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel className="font-bold">Message</FieldLabel>
                <Textarea
                  value={form.popup.body}
                  maxLength={200}
                  onChange={(event) => updatePopup("body", event.target.value)}
                  className="min-h-32 rounded-none bg-white p-4"
                />
                <p className="text-right text-xs text-[#888]">
                  {form.popup.body.length} / 200
                </p>
              </Field>
              <Field>
                <FieldLabel className="font-bold">Button label</FieldLabel>
                <Input
                  value={form.popup.button}
                  onChange={(event) =>
                    updatePopup("button", event.target.value)
                  }
                  className="h-12 rounded-none bg-white"
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel className="font-bold">Pop-up image</FieldLabel>
                <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                  <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center border border-dashed border-[#cfcfcf] bg-[#fafafa] px-5 py-5 text-center transition hover:border-[#6337d8] hover:bg-[#f4fbf9]">
                    {popupImageUploading ? (
                      <Loader2 className="size-6 animate-spin text-[#6337d8]" />
                    ) : (
                      <Upload className="size-6 text-[#777]" />
                    )}
                    <span className="mt-3 text-sm font-bold text-[#222]">
                      {popupImageUploading
                        ? "Processing image..."
                        : "Upload image"}
                    </span>
                    <span className="mt-1 text-xs text-[#888]">
                      JPG, PNG, or WebP up to 10 MB
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={popupImageUploading}
                      className="hidden"
                      onChange={(event) => {
                        void uploadPopupImage(event.target.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                  <div className="relative min-h-28 overflow-hidden border bg-[#f4f4f4]">
                    {form.popup.imageUrl ? (
                      <>
                        <img
                          src={form.popup.imageUrl}
                          alt="Subscription pop-up preview"
                          className="h-full min-h-28 w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => updatePopup("imageUrl", "")}
                          className="absolute right-2 top-2 flex size-8 items-center justify-center bg-white/95 text-[#444] shadow hover:text-red-600"
                          aria-label="Remove pop-up image"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </>
                    ) : (
                      <div className="flex h-full min-h-28 items-center justify-center px-4 text-center text-xs text-[#999]">
                        Image preview
                      </div>
                    )}
                  </div>
                </div>
              </Field>
            </div>
          </section>
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#777]">
              Live preview
            </p>
            <span className="text-xs text-[#999]">Public gallery</span>
          </div>
          <MarketingPopupPreview settings={form} />
          <Link
            href="/dashboard/client-gallery/marketing/contacts"
            className="mt-4 flex items-center justify-between border bg-white px-5 py-4 text-sm font-bold hover:border-[#6337d8]"
          >
            View subscribed contacts
            <ArrowRight className="size-4 text-[#6337d8]" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function MarketingCheck({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onChange(Boolean(value))}
      />
      <span>{label}</span>
    </label>
  );
}

function MarketingPopupPreview({ settings }: { settings: MarketingSettings }) {
  return (
    <aside className="border border-[#e7e7e7] bg-[#f7f7f7] p-6">
      <div className="mx-auto max-w-[450px] border border-[#ededed] bg-white p-8 shadow-[0_14px_40px_rgba(0,0,0,0.06)]">
        {settings.popup.imageUrl && (
          <img
            src={settings.popup.imageUrl}
            alt=""
            className="mb-7 h-40 w-full object-cover"
          />
        )}
        <h3 className="text-3xl font-bold uppercase tracking-[0.12em] text-[#202326]">
          {settings.popup.title}
        </h3>
        <p className="mt-7 whitespace-pre-line text-sm leading-6 text-[#111]">
          {settings.popup.body}
        </p>
        <Input
          placeholder="Your email"
          className="mt-7 h-12 rounded-none bg-white"
          readOnly
        />
        <button
          className="mt-5 h-11 w-full bg-[#333] text-xs font-bold uppercase tracking-[0.18em] text-white"
          type="button"
        >
          {settings.popup.button}
        </button>
        <p className="mt-7 text-xs leading-5 text-[#777]">
          By signing up, you agree to receive promotional emails and updates.
          You can unsubscribe anytime.
        </p>
      </div>
    </aside>
  );
}

function CampaignListHeader({
  query,
  sort,
  status,
  onNew,
  onSchedule,
  onQueryChange,
  onSortChange,
  onStatusChange,
}: {
  query: string;
  sort: string;
  status: string;
  onNew: () => void;
  onSchedule: () => void;
  onQueryChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onStatusChange: (value: string) => void;
}) {
  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
          <h1 className="text-[28px] font-medium leading-none">
            Email Campaigns
          </h1>
          <div className="flex h-10 w-full items-center gap-3 bg-white sm:w-[280px]">
            <Search className="size-5 text-[#333]" />
            <Input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search"
              className="h-10 rounded-none border-0 px-0 focus-visible:ring-0"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-10 rounded-none border-[#6337d8] px-5 text-sm font-bold text-[#6337d8] hover:bg-[#f4f0ff]" onClick={onSchedule}>
            <CalendarDays className="size-4" /> New Schedule
          </Button>
          <Button
            className="h-10 rounded-none bg-[#6337d8] px-7 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={onNew}
          >
            New Campaign
          </Button>
        </div>
      </div>
      <div className="mt-7 flex items-center justify-between">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="rounded-full bg-[#f7f7f7] px-4">
              {status === "all" ? "Status" : `Status: ${titleCase(status)}`}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            <DropdownMenuLabel>Filter by status</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={status} onValueChange={onStatusChange}>
              <DropdownMenuRadioItem value="all">All campaigns</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="draft">Draft</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="scheduled">Scheduled</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="sent">Sent</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="failed">Failed</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="cancelled">Cancelled</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Sort campaigns" title="Sort campaigns">
              <ListFilter />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuLabel>Sort campaigns</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sort} onValueChange={onSortChange}>
              <DropdownMenuRadioItem value="newest">Newest first</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="oldest">Oldest first</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name">Name A-Z</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function CampaignTable({
  query,
  sort,
  status,
  schedules,
  onCancelSchedule,
}: {
  query: string;
  sort: string;
  status: string;
  schedules: MarketingScheduleRecord[];
  onCancelSchedule: (id: string) => void | Promise<void>;
}) {
  const regularCampaigns = [
    { _id: "draft-travel-dates", kind: "campaign" as const, name: "Travel Dates", status: "draft", sendDate: "-", recipients: 0, collectionName: "-", createdAt: "2026-06-14T00:00:00.000Z", templateName: "Campaign draft" },
  ];
  const scheduledCampaigns = schedules.map((item) => ({
    _id: item._id, kind: "schedule" as const, name: item.name, status: item.status,
    sendDate: formatScheduleLocal(item.scheduledLocal, item.timeZone), recipients: item.recipientsCount,
    collectionName: item.collectionName || "-", createdAt: item.createdAt || item.scheduledAt || "",
    templateName: item.templateName, recipientCategory: item.recipientCategory, lastError: item.lastError,
  }));
  const campaigns = [...regularCampaigns, ...scheduledCampaigns]
    .filter((item) => item.name.toLowerCase().includes(query.toLowerCase()))
    .filter((item) => status === "all" || item.status === status)
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      const left = Date.parse(a.createdAt || "") || 0;
      const right = Date.parse(b.createdAt || "") || 0;
      return (sort === "oldest" ? 1 : -1) * (left - right);
    });

  if (!campaigns.length) {
    return (
      <div className="mt-12 flex min-h-[420px] flex-col items-center justify-center text-center">
        <div className="relative"><div className="size-28 rounded-full bg-[#eee8ff]" /><Mail className="absolute -left-3 top-3 size-10 text-[#444]" /><CalendarDays className="absolute left-12 top-14 size-9 text-[#6337d8]" /></div>
        <h2 className="mt-10 text-lg font-bold">No campaigns found</h2>
        <p className="mt-5 max-w-[430px] text-sm leading-6 text-[#333]">Create a campaign now or schedule one to send automatically later.</p>
      </div>
    );
  }
  return (
    <div className="mt-8">
      <div className="hidden grid-cols-[2fr_130px_1.7fr_1fr_1.5fr_60px] border-b pb-4 text-[11px] font-bold uppercase tracking-widest text-[#777] md:grid">
        <span>Name</span><span>Status</span><span>Send Date</span><span>Recipients</span><span>Collection</span><span />
      </div>
      {campaigns.map((campaign) => (
        <div key={campaign._id} className="grid gap-3 border-b py-5 text-left text-sm md:grid-cols-[2fr_130px_1.7fr_1fr_1.5fr_60px] md:items-center md:gap-0">
          <span className="min-w-0">
            <span className="block truncate font-bold">{campaign.name}</span>
            <span className="mt-1 block truncate text-xs text-[#888]">{campaign.templateName}{campaign.kind === "schedule" && campaign.recipientCategory ? ` \u00B7 ${campaign.recipientCategory}` : ""}</span>
            {campaign.kind === "schedule" && campaign.lastError && <span className="mt-1 block line-clamp-1 text-xs font-semibold text-red-600" title={campaign.lastError}>{campaign.lastError}</span>}
          </span>
          <span><span className={cn("rounded-full px-4 py-2 text-[10px] font-bold uppercase", campaign.status === "sent" ? "bg-emerald-50 text-emerald-700" : campaign.status === "failed" ? "bg-red-50 text-red-700" : campaign.status === "cancelled" ? "bg-[#f1f1f1] text-[#777]" : campaign.status === "sending" ? "bg-amber-50 text-amber-700" : campaign.status === "draft" ? "bg-[#f4f4f4] text-[#555]" : "bg-[#f1ecff] text-[#6337d8]")}>{campaign.status}</span></span>
          <span>{campaign.sendDate}</span>
          <span>{campaign.recipients}</span>
          <span className="truncate pr-3">{campaign.collectionName}</span>
          <span className="flex justify-end">
            {campaign.kind === "schedule" && ["scheduled", "failed"].includes(campaign.status) ? (
              <button type="button" onClick={() => void onCancelSchedule(campaign._id)} className="text-xs font-bold text-red-600 hover:underline">Cancel</button>
            ) : (
              <MoreHorizontal className="size-5 text-[#aaa]" />
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

function formatScheduleLocal(value: string, timeZone: string) {
  if (!value) return "-";
  const [date, time] = value.split("T");
  return `${date} ${time || ""} \u00B7 ${timeZone}`;
}

function TemplateGrid({
  isLoading,
  onSelect,
}: {
  isLoading: boolean;
  onSelect: (template?: string) => void;
}) {
  const { emailTemplates } = useDashboardStore();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | "mine" | "prebuilt">("all");
  const [category, setCategory] = useState("All");
  const [language, setLanguage] = useState("All");
  const [page, setPage] = useState(1);
  const pageSize = 12;
  const filtered = emailTemplates
    .filter((template) => {
      const matchesQuery = [template.name, template.subject, template.category, template.galleryCategory, template.language]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase());
      const matchesSource =
        source === "all" ||
        (source === "mine" ? template.source === "user" : template.source !== "user");
      const matchesCategory =
        category === "All" || (template.category || "Gallery Delivery") === category;
      const matchesLanguage =
        language === "All" || (template.language || "English") === language;
      return matchesQuery && matchesSource && matchesCategory && matchesLanguage;
    })
    .sort((left, right) => {
      const mineFirst = Number(right.source === "user") - Number(left.source === "user");
      return mineFirst || (left.name || "").localeCompare(right.name || "");
    });
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const templates = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => setPage(1), [query, source, category, language]);

  if (isLoading && !emailTemplates.length) {
    return (
      <div className="mt-12 flex min-h-[280px] items-center justify-center text-sm font-semibold text-[#777]">
        Loading templates...
      </div>
    );
  }

  if (!emailTemplates.length) {
    return (
      <div className="mt-12 flex min-h-[280px] flex-col items-center justify-center text-center">
        <Mail className="size-10 text-[#999]" />
        <h2 className="mt-5 text-lg font-bold">No email templates yet</h2>
        <p className="mt-3 max-w-[420px] text-sm leading-6 text-[#666]">
          Create templates in Settings, then use them for new campaigns.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-2 border-b pb-5">
        <div className="flex h-10 min-w-[220px] flex-1 items-center gap-2 border bg-white px-3 sm:max-w-[320px]">
          <Search className="size-4 text-[#777]" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" className="h-9 rounded-none border-0 px-0 focus-visible:ring-0" />
        </div>
        <select value={source} onChange={(event) => setSource(event.target.value as typeof source)} className="h-10 border bg-white px-3 text-sm font-semibold">
          <option value="all">All templates</option>
          <option value="mine">My Templates</option>
          <option value="prebuilt">Pre-built</option>
        </select>
        <select value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 border bg-white px-3 text-sm font-semibold">
          <option value="All">All purposes</option>
          {EMAIL_TEMPLATE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select value={language} onChange={(event) => setLanguage(event.target.value)} className="h-10 border bg-white px-3 text-sm font-semibold">
          <option value="All">All languages</option>
          {EMAIL_TEMPLATE_LANGUAGES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>

      {templates.length ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {templates.map((template) => (
            <button
              key={template.id}
              className={cn("relative border bg-white p-4 text-left transition hover:border-[#6337d8] hover:shadow-sm", template.source === "user" && "border-[#d8ccfa]")}
              onClick={() => onSelect(template.id)}
            >
              <span className={cn("absolute right-6 top-6 z-10 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.08em]", template.source === "user" ? "bg-[#6337d8] text-white" : "bg-white/90 text-[#666]")}>
                {template.source === "user" ? "My Template" : "Pre-built"}
              </span>
              <div className="flex h-28 items-center justify-center overflow-hidden bg-[#090d0f] text-white">
                {template.image ? (
                  <img
                    src={template.image}
                    alt=""
                    className="h-full w-full object-cover opacity-75"
                  />
                ) : (
                  <span className="px-3 text-center text-xl font-bold uppercase tracking-wide">
                    {template.title}
                  </span>
                )}
              </div>
              <p className="mt-4 truncate font-bold">{template.name}</p>
              <p className="mt-2 line-clamp-2 text-sm text-[#666]">
                {template.subject}
              </p>
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-8 border border-dashed py-16 text-center text-sm font-semibold text-[#777]">
          No templates match these filters.
        </div>
      )}

      {filtered.length > 0 && pageCount > 1 && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
          <span className="text-[#777]">Showing {(safePage - 1) * pageSize + 1}-{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" className="h-9 rounded-none px-4" disabled={safePage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
            <span className="min-w-20 text-center font-semibold">{safePage} / {pageCount}</span>
            <Button type="button" variant="outline" className="h-9 rounded-none px-4" disabled={safePage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function CampaignBuilder({ section, onClose }: { section: DashboardSection; onClose: () => void }) {
  const router = useRouter();
  const {
    campaignButtonColor,
    campaignButtonLink,
    campaignButtonText,
    campaignFooterText,
    campaignEyebrowText,
    campaignTab,
    campaignImage,
    campaignShowImage,
    campaignMessage,
    campaignPreviewText,
    campaignSubject,
    campaignStudioName,
    campaignTemplate,
    campaignBlockOrder,
    setCampaignBlockOrder,
    selectedRecipients,
    campaignCollectionScope,
    clearCampaignRecipients,
    setCampaignTab,
    setCampaignButtonColor,
    setCampaignButtonLink,
    setCampaignButtonText,
    setCampaignFooterText,
    setCampaignEyebrowText,
    setCampaignImage,
    setCampaignShowImage,
    setCampaignMessage,
    setCampaignPreviewText,
    setCampaignSubject,
    setCampaignStudioName,
    setCampaignTemplate,
    toggleRecipient,
    addEmailTemplateDraft,
    updateEmailTemplate,
    saveEmailTemplate,
  } = useDashboardStore();
  const { saveSetting } = useDashboardSettings<EmailTemplateItem>("email-template");
  const campaignBrandingSettings = useDashboardSettings<BrandSettings>("branding");
  const campaignBranding =
    (campaignBrandingSettings.query.data?.data?.[0]?.data as BrandSettings | undefined) ??
    defaultCampaignBranding;
  const [sendPending, startSendTransition] = useTransition();
  const [sendError, setSendError] = useState("");
  const [recipientSearch, setRecipientSearch] = useState("");
  const [recipientCategory, setRecipientCategory] = useState("all");
  const [campaignCollectionId, setCampaignCollectionId] = useState(campaignCollectionScope?.collectionId ?? "");
  const [audience, setAudience] = useState<CollectionAudience>("subscribers");
  const scopedActivity = useCollectionActivity(campaignCollectionScope?.collectionId);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactCategory, setNewContactCategory] = useState("Manual Contacts");
  const [addContactPending, setAddContactPending] = useState(false);
  const { collectionsQuery } = useCollections();
  const accountQuery = useAccount().query;
  const homepageQuery = useHomepageSettings().query;
  const contactsQuery = useQuery({
    queryKey: ["marketing-contacts"],
    queryFn: () =>
      GetRequestNormal<{
        data: {
          _id: string;
          email: string;
          collectionId?: string;
          collectionName?: string;
          source?: string;
        }[];
      }>("/collections/marketing-contacts"),
    enabled: !campaignCollectionScope,
  });
  const globalContacts = Array.isArray(contactsQuery.data?.data) ? contactsQuery.data.data : [];
  const activity = scopedActivity.data?.data;
  const contacts = campaignCollectionScope
    ? collectionEmailAudience(campaignCollectionScope, activity?.emailRegistrations ?? [], audience,
        [...(activity?.favoriteLists ?? []).map((item) => item.email), ...(activity?.downloads ?? []).map((item) => item.email), ...(activity?.privatePhotos ?? []).map((item) => item.email)])
    : globalContacts;
  const campaignCollections = Array.isArray(collectionsQuery.data?.data)
    ? collectionsQuery.data.data
    : [];
  const campaignSiteSlug = homepageQuery.data?.data?.slug || accountQuery.data?.data?.username || "";
  const campaignOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const selectCampaignCollection = (collectionId: string) => {
    setCampaignCollectionId(collectionId);
    const selected = campaignCollections.find((item) => item._id === collectionId);
    if (!selected || !campaignSiteSlug) return;
    setCampaignButtonLink(
      publicCollectionUrl(
        campaignSiteSlug,
        selected.slug || selected._id,
        campaignOrigin,
      ),
    );
  };
  const recipientCategories = [
    ...new Set(
      contacts
        .map(
          (contact) => contact.collectionName || contact.source || "Contacts",
        )
        .filter(Boolean),
    ),
  ];
  const visibleRecipients = contacts.filter((contact) => {
    const category = contact.collectionName || contact.source || "Contacts";
    const term = recipientSearch.trim().toLowerCase();
    return (
      (recipientCategory === "all" || category === recipientCategory) &&
      (!term ||
        contact.email.toLowerCase().includes(term) ||
        category.toLowerCase().includes(term))
    );
  });
  const selectedEmails = campaignCollectionScope
    ? selectedAudienceEmails(selectedRecipients, contacts)
    : [...new Set(selectedRecipients.filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))];
  const toggleVisibleRecipients = () => {
    const missing = visibleRecipients
      .map((contact) => contact.email)
      .filter((email) => !selectedRecipients.includes(email));
    if (!missing.length) {
      visibleRecipients.forEach((contact) => toggleRecipient(contact.email));
      return;
    }
    missing.forEach((email) => toggleRecipient(email));
  };
  const addContactFromBuilder = async () => {
    const email = newContactEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email address");
      return;
    }
    setAddContactPending(true);
    try {
      const [, error] = await PostRequestAxios("/collections/marketing-contacts", {
        contacts: [{ email, category: newContactCategory.trim() || "Manual Contacts" }],
      });
      if (error) throw new Error(error.message);
      await contactsQuery.refetch();
      // The contact picker has a separate cache key.
      window.dispatchEvent(new Event("gallerista-contacts-changed"));
      if (!selectedRecipients.includes(email)) toggleRecipient(email);
      setNewContactEmail("");
      setAddContactOpen(false);
      toast.success("Contact added and selected");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add contact");
    } finally {
      setAddContactPending(false);
    }
  };

  const saveAsMyTemplate = async () => {
    if (!campaignSubject.trim()) {
      toast.error("Enter an email subject before saving this template");
      return;
    }
    addEmailTemplateDraft();
    const id = useDashboardStore.getState().activeEmailTemplateId;
    updateEmailTemplate({
      name: campaignTemplate.trim() || "Untitled Template",
      subject: campaignSubject.trim(),
      studioName: resolveTemplateStudioName({ studioName: campaignStudioName }, campaignBranding.brandText, accountQuery.data?.data?.businessName, accountQuery.data?.data?.name),
      previewText: campaignPreviewText,
      title: campaignTemplate.trim() || "Untitled Template",
      message: campaignMessage,
      buttonText: campaignButtonText,
      buttonLink: campaignButtonLink,
      buttonColor: campaignButtonColor,
      footerText: campaignFooterText,
      image: campaignImage,
      eyebrowText: campaignEyebrowText,
      showImage: campaignShowImage,
      blockOrder: campaignOrder,
    });
    const saved = useDashboardStore.getState().emailTemplates.find((item) => item.id === id);
    if (!saved) return;
    try {
      await saveSetting.mutateAsync({ localId: id, name: saved.name, data: { ...saved, source: "user" } });
      saveEmailTemplate();
      toast.success("Saved to My Templates with your subject");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save email template");
    }
  };

  const createNewTemplate = () => {
    onClose();
    router.push("/dashboard/client-gallery/email-templates?template=new");
  };

  const campaignOrder = campaignBlockOrder.length
    ? campaignBlockOrder
    : campaignBranding.blockOrder ?? [];
  const campaignBrandLogoUrl = imageSrc(
    campaignBranding.logoUrl || campaignBranding.brandImageUrl || "",
  );
  const campaignLogoAsset = emailInlineAsset(campaignBrandLogoUrl, "gallery-logo");
  const campaignCoverAsset = emailInlineAsset(campaignImage, "gallery-cover");
  const campaignSenderName = resolveTemplateStudioName({ studioName: campaignStudioName }, campaignBranding.brandText, accountQuery.data?.data?.businessName, accountQuery.data?.data?.name);
  const campaignEmailInput = {
    previewText: campaignPreviewText,
    eyebrowText: campaignEyebrowText,
    title: campaignTemplate || "Untitled Template",
    message: campaignMessage,
    buttonText: campaignButtonText || "Open Gallery",
    buttonLink:
      campaignButtonLink === "Collection URL" ? "#" : campaignButtonLink,
    buttonColor: campaignButtonColor || "#444444",
    footerText: campaignFooterText,
    brandText: campaignSenderName,
    showImage: campaignShowImage,
    showBranding: true,
    blockOrder: campaignOrder,
    brandingPosition: campaignBranding.brandingPosition,
  };
  // Preview uses the real sources so the dashboard shows the artwork.
  const campaignHtml = buildGalleryEmailHtml({
    ...campaignEmailInput,
    logoUrl: campaignBrandLogoUrl,
    imageUrl: campaignImage,
  });
  // Delivered email references CID attachments: Gmail blocks data: images.
  const campaignSendHtml = buildGalleryEmailHtml({
    ...campaignEmailInput,
    logoUrl: campaignLogoAsset.src,
    imageUrl: campaignCoverAsset.src,
  });
  const campaignInlineImages = [campaignLogoAsset.inline, campaignCoverAsset.inline]
    .filter((item): item is NonNullable<typeof campaignLogoAsset.inline> => Boolean(item));
  const campaignTextBody = [
    campaignMessage,
    "",
    campaignButtonText && campaignButtonLink
      ? `${campaignButtonText}: ${campaignButtonLink}`
      : "",
    "",
    campaignFooterText,
  ]
    .filter(Boolean)
    .join("\n");
  const campaignTestAddress =
    accountQuery.data?.data?.email || selectedEmails[0] || "";
  const [testPending, setTestPending] = useState(false);
  const sendTest = async () => {
    if (!campaignTestAddress) {
      toast.error("Select a recipient or save your account email to send a test");
      return;
    }
    setTestPending(true);
    try {
      await sendUniversalEmail({
        to: campaignTestAddress,
        subject: `[Test] ${campaignSubject || campaignTemplate}`,
        text: campaignTextBody || campaignPreviewText || campaignTemplate,
        html: campaignSendHtml,
        senderName: campaignSenderName || undefined,
        inlineImages: campaignInlineImages,
      });
      toast.success(`Test email sent to ${campaignTestAddress}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Test email could not be sent",
      );
    } finally {
      setTestPending(false);
    }
  };
  const sendNow = async () => {
    setSendError("");
    if (!selectedEmails.length || sendPending) return;
    if (!campaignSubject.trim()) { setSendError("Enter an email subject before sending."); return; }
    if (campaignButtonText.trim() && campaignButtonLink === "Collection URL") { setSendError("Choose a gallery or enter a button link before sending."); return; }
    if (campaignCollectionScope && scopedActivity.isError) { setSendError("Could not verify this gallery's recipients. Refresh the recipient list and try again."); return; }
    if (!(await confirmAction("Send this email to " + selectedEmails.length + " recipient(s)" + (campaignCollectionScope ? " in " + campaignCollectionScope.name : "") + "?" + (campaignCollectionScope && audience !== "subscribers" ? " This list is for gallery-related service messages, not promotions." : "")))) return;
    startSendTransition(async () => {
      try {
        const emails = selectedEmails;
        await recordEmailUsage(emails.length).then(value => { window.dispatchEvent(new Event("gallerista-billing-changed")); return value; });
        if (emails.length) {
          await sendUniversalEmail({
            to: [],
            bcc: emails,
            subject: campaignSubject || campaignTemplate,
            text: campaignTextBody || campaignPreviewText || campaignTemplate,
            html: campaignSendHtml,
            senderName: campaignSenderName || undefined,
            inlineImages: campaignInlineImages,
          });
          toast.success("Campaign sent by universal SMTP");
        }
        onClose();
      } catch (error) {
        setSendError(
          error instanceof Error ? error.message : "Email send failed",
        );
      }
    });
  };

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-[#f3f3f3]">
      <header className="flex min-h-12 flex-col gap-3 border-b bg-white px-4 py-3 sm:px-6 md:h-12 md:flex-row md:items-center md:justify-between md:gap-4 md:py-0">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={onClose} aria-label="Back">
            <ArrowLeft className="size-5 text-[#777]" />
          </button>
          <PageHelp content={dashboardHelpForPath("/dashboard/client-gallery/marketing", true)} />
          <h1 className="min-w-0 flex-1 truncate text-base font-bold sm:text-lg">{campaignTemplate}</h1>
          <span className="rounded-full bg-[#f3f3f3] px-5 py-2 text-xs font-bold text-[#777]">
            DRAFT
          </span>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:flex-nowrap md:gap-3">
          <Button variant="outline" className="h-10 rounded-none px-4 text-sm font-bold" onClick={createNewTemplate}><PlusCircle className="size-4" /> New Template</Button>
          <Button variant="outline" className="h-10 rounded-none px-4 text-sm font-bold" disabled={saveSetting.isPending} onClick={() => void saveAsMyTemplate()}><Save className="size-4" /> {saveSetting.isPending ? "Saving..." : "Save as My Template"}</Button>
          <button
            type="button"
            className="px-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
            disabled={testPending || !campaignTestAddress}
            onClick={() => void sendTest()}
          >
            {testPending ? "Sending test..." : "Send Test"}
          </button>
          <Button
            className="h-12 rounded-none bg-[#6337d8] px-9 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={sendNow}
            disabled={sendPending || !selectedEmails.length}
          >
            {sendPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              "Send Now"
            )}
          </Button>
        </div>
      </header>
      {campaignCollectionScope && <div className="border-b bg-[#f0ebff] px-5 py-3 text-sm text-[#542bc2]"><strong>Collection:</strong> {campaignCollectionScope.name}. Recipients are limited to this gallery.</div>}
      {sendError && (
        <p className="border-l-2 border-red-500 bg-white px-8 py-3 text-sm font-semibold text-red-600">
          {sendError}
        </p>
      )}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[468px_minmax(0,1fr)]">
        <aside className="border-r bg-white">
          <Tabs
            value={campaignTab}
            onValueChange={(value) =>
              setCampaignTab(value as "email" | "recipients")
            }
            className="gap-0"
          >
            <TabsList className="grid h-16 w-full grid-cols-2 rounded-none bg-[#fafafa] p-0">
              <TabsTrigger
                value="email"
                className="rounded-none data-active:border-b-2 data-active:border-[#6337d8] data-active:bg-white"
              >
                <Mail data-icon="inline-start" />
                Email
              </TabsTrigger>
              <TabsTrigger
                value="recipients"
                className="rounded-none data-active:border-b-2 data-active:border-[#6337d8] data-active:bg-white"
              >
                <Users data-icon="inline-start" />
                Recipients
              </TabsTrigger>
            </TabsList>

            <TabsContent value="email" className="p-4 sm:p-6 md:p-8">
              <h2 className="text-lg font-bold">Design Email</h2>
              <FieldGroup className="mt-8 gap-8">
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">Studio Name</FieldLabel>
                  <Input className="h-12 rounded-none" value={campaignStudioName} maxLength={120} placeholder={campaignBranding.brandText || "Use account branding"} onChange={(event) => setCampaignStudioName(event.target.value)} />
                  <p className="text-xs text-[#777]">Displayed in the email and as the sender name.</p>
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Subject
                  </FieldLabel>
                  <Input
                    className="h-12 rounded-none"
                    value={campaignSubject}
                    maxLength={180}
                    placeholder="Subject the recipient sees in their inbox"
                    onChange={(event) => setCampaignSubject(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Preview Text
                  </FieldLabel>
                  <Input
                    className="h-12 rounded-none"
                    value={campaignPreviewText}
                    onChange={(event) =>
                      setCampaignPreviewText(event.target.value)
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Header Label
                  </FieldLabel>
                  <Input
                    className="h-12 rounded-none"
                    value={campaignEyebrowText}
                    onChange={(event) =>
                      setCampaignEyebrowText(event.target.value)
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Title
                  </FieldLabel>
                  <Input
                    className="h-12 rounded-none"
                    value={campaignTemplate}
                    onChange={(event) =>
                      setCampaignTemplate(event.target.value)
                    }
                  />
                </Field>
                <Field>
                  <div className="mb-3 flex items-center justify-between gap-4">
                    <FieldLabel className="font-bold uppercase text-[#777]">
                      Image
                    </FieldLabel>
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <Switch
                        checked={campaignShowImage}
                        onCheckedChange={setCampaignShowImage}
                      />
                      Show image
                    </label>
                  </div>
                  {campaignShowImage && (
                    <>
                      <Input
                        type="file"
                        accept="image/*"
                        className="h-12 rounded-none"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          // A blob: URL cannot be fetched by the mail server, so
                          // read the file as a data URL and mail it inline.
                          const reader = new FileReader();
                          reader.onload = () =>
                            setCampaignImage(String(reader.result ?? ""));
                          reader.readAsDataURL(file);
                        }}
                      />
                      <div className="mt-3 flex h-28 items-center justify-center overflow-hidden bg-[#090d0f] text-white">
                        {campaignImage ? (
                          <img
                            src={campaignImage}
                            alt="Campaign preview"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-xl font-bold uppercase">
                            {campaignTemplate}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Message
                  </FieldLabel>
                  <div className="flex h-8 items-center gap-4 border bg-[#f3f3f3] px-3 text-[#777]">
                    <Bold className="size-4" />
                    <Italic className="size-4" />
                    <Underline className="size-4" />
                    <Link2 className="size-4" />
                    <Unlink className="size-4" />
                  </div>
                  <textarea
                    className="min-h-[180px] w-full border px-4 py-4 text-sm leading-6 outline-none"
                    value={campaignMessage}
                    onChange={(event) => setCampaignMessage(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Button Text
                  </FieldLabel>
                  <Input
                    className="h-12 rounded-none"
                    value={campaignButtonText}
                    onChange={(event) =>
                      setCampaignButtonText(event.target.value)
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Button Link
                  </FieldLabel>
                  {campaignCollectionScope ? <div className="flex h-12 items-center gap-2 rounded-md border bg-[#f7f4ff] px-3 text-sm font-semibold text-[#6337d8]"><Lock className="size-4" />{campaignCollectionScope.name}</div> : <SearchableCollectionPicker collections={campaignCollections} value={campaignCollectionId} onChange={selectCampaignCollection} disabled={collectionsQuery.isLoading || accountQuery.isLoading || homepageQuery.isLoading} />}
                  <Input
                    className="h-12 rounded-none"
                    value={campaignButtonLink}
                    readOnly={Boolean(campaignCollectionScope)}
                    onChange={(event) => {
                      setCampaignCollectionId("");
                      setCampaignButtonLink(event.target.value);
                    }}
                    placeholder="Or paste a custom URL"
                  />
                  <p className="text-xs leading-5 text-[#888]">
                    {campaignCollectionScope ? "This campaign uses the current gallery link." : "Choosing a collection fills its public gallery URL automatically. You can still paste a custom link."}
                  </p>
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Button Color
                  </FieldLabel>
                  <div className="flex gap-3">
                    <Input
                      type="color"
                      className="h-12 w-16 rounded-none p-1"
                      value={campaignButtonColor}
                      onChange={(event) =>
                        setCampaignButtonColor(event.target.value)
                      }
                    />
                    <Input
                      className="h-12 rounded-none"
                      value={campaignButtonColor}
                      onChange={(event) =>
                        setCampaignButtonColor(event.target.value)
                      }
                    />
                  </div>
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Email Layout — Drag To Arrange
                  </FieldLabel>
                  <EmailBlockOrderEditor
                    value={campaignOrder}
                    onChange={setCampaignBlockOrder}
                    hint="Grab any block and drop it anywhere: branding, label, headline, image, message, button, footer. The inbox email is generated from this exact order."
                  />
                </Field>
                <Field>
                  <FieldLabel className="font-bold uppercase text-[#777]">
                    Footer Text
                  </FieldLabel>
                  <div className="flex h-8 items-center gap-4 border bg-[#f3f3f3] px-3 text-[#777]">
                    <Bold className="size-4" />
                    <Italic className="size-4" />
                    <Underline className="size-4" />
                    <Link2 className="size-4" />
                  </div>
                  <textarea
                    className="min-h-[140px] w-full border px-4 py-4 text-sm leading-6 outline-none"
                    value={campaignFooterText}
                    onChange={(event) =>
                      setCampaignFooterText(event.target.value)
                    }
                  />
                </Field>
              </FieldGroup>
            </TabsContent>

            <TabsContent value="recipients" className="p-4 sm:p-6 md:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold">Recipients</h2>
                  <p className="mt-1 text-sm text-[#777]">
                    {selectedEmails.length} selected
                  </p>
                </div>
                {!campaignCollectionScope && <button
                  type="button"
                  onClick={() => setAddContactOpen(true)}
                  className="inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[#6337d8]"
                >
                  <PlusCircle className="size-4" /> Add contacts
                </button>}
              </div>
              <div className="mt-6 grid gap-4">
                <div className="flex h-12 items-center gap-3 border px-3">
                  <Search className="size-4 text-[#777]" />
                  <Input
                    value={recipientSearch}
                    onChange={(event) => setRecipientSearch(event.target.value)}
                    placeholder="Search email or category"
                    className="h-10 rounded-none border-0 px-0 focus-visible:ring-0"
                  />
                </div>
                {campaignCollectionScope ? (
                  <div className="grid gap-2">
                    <label className="text-sm font-semibold">Recipient group</label>
                    <select aria-label="Recipient group" value={audience} onChange={(event) => { setAudience(event.target.value as CollectionAudience); clearCampaignRecipients(); setRecipientSearch(""); }} className="h-12 rounded-md border bg-white px-3 text-sm">
                      <option value="subscribers">Marketing subscribers (opted in)</option>
                      <option value="access">Email access / assigned clients</option>
                      <option value="participants">Gallery participants</option>
                    </select>
                    <p className="text-xs leading-5 text-[#777]">{audience === "subscribers" ? "Only contacts from this gallery who opted in to marketing." : "For gallery delivery and service updates only. Use Marketing subscribers for promotional email."}</p>
                    {scopedActivity.isError && <div className="flex items-center gap-3 text-xs text-red-600">Could not load gallery recipients.<Button type="button" variant="outline" size="sm" onClick={() => void scopedActivity.refetch()}>Retry</Button></div>}
                  </div>
                ) : <select
                  value={recipientCategory}
                  onChange={(event) => setRecipientCategory(event.target.value)}
                  className="h-12 border bg-white px-3 text-sm outline-none"
                >
                  <option value="all">All contact categories</option>
                  {recipientCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>}
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 rounded-[7px] border-[#ded9ea] focus-visible:border-[#6337d8] focus-visible:ring-[#6337d8]/15"
                  disabled={!visibleRecipients.length}
                  onClick={toggleVisibleRecipients}
                >
                  {visibleRecipients.length > 0 && visibleRecipients.every((item) => selectedRecipients.includes(item.email)) ? "Deselect visible contacts" : "Select all visible contacts"}
                </Button>
                <div className="max-h-[520px] overflow-y-auto border bg-white">
                  {(campaignCollectionScope ? scopedActivity.isLoading : contactsQuery.isLoading) ? (
                    <div className="flex h-40 items-center justify-center text-[#777]">
                      <Loader2 className="size-5 animate-spin" />
                    </div>
                  ) : visibleRecipients.length ? (
                    visibleRecipients.map((contact) => {
                      const category =
                        contact.collectionName || contact.source || "Contacts";
                      return (
                        <label
                          key={contact._id}
                          className="flex cursor-pointer items-start gap-3 border-b p-4 last:border-b-0 hover:bg-[#fafafa]"
                        >
                          <Checkbox
                            checked={selectedRecipients.includes(contact.email)}
                            onCheckedChange={() =>
                              toggleRecipient(contact.email)
                            }
                          />
                          <span className="min-w-0">
                            <span className="block break-all font-bold">
                              {contact.email}
                            </span>
                            <span className="mt-1 block text-xs text-[#777]">
                              {campaignCollectionScope ? contact.source : category}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  ) : (
                    <div className="px-5 py-12 text-center text-sm text-[#777]">
                      {campaignCollectionScope ? "No recipients in this gallery match the selected group." : "No contacts found. Add manual contacts or upload CSV first."}
                    </div>
                  )}
                </div>
              </div>
            </TabsContent>
          </Tabs>
          <Dialog open={addContactOpen} onOpenChange={setAddContactOpen}>
            <DialogContent className="w-[calc(100%-2rem)] rounded-none sm:max-w-[460px]">
              <DialogHeader>
                <DialogTitle>Add contact</DialogTitle>
                <DialogDescription>Add a recipient without leaving the email builder. The new contact will be selected automatically.</DialogDescription>
              </DialogHeader>
              <FieldGroup className="gap-5">
                <Field><FieldLabel>Email</FieldLabel><Input type="email" value={newContactEmail} onChange={(event) => setNewContactEmail(event.target.value)} placeholder="client@example.com" className="h-11 rounded-none" /></Field>
                <Field><FieldLabel>Category</FieldLabel><Input value={newContactCategory} onChange={(event) => setNewContactCategory(event.target.value)} placeholder="Wedding Leads" className="h-11 rounded-none" /></Field>
              </FieldGroup>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button type="button" variant="outline" className="rounded-none" onClick={() => setAddContactOpen(false)}>Cancel</Button>
                <Button type="button" className="rounded-none bg-[#6337d8] text-white hover:bg-[#542bc2]" disabled={addContactPending || !newContactEmail.trim()} onClick={() => void addContactFromBuilder()}>
                  {addContactPending ? <Loader2 className="size-4 animate-spin" /> : <PlusCircle className="size-4" />}
                  {addContactPending ? "Adding..." : "Add & select"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </aside>

        <div className="bg-[#f3f3f3] lg:sticky lg:top-0 lg:h-[calc(100vh-48px)] lg:overflow-auto">
          <CampaignPreview
            html={campaignHtml}
            subject={campaignSubject || campaignTemplate}
            previewText={campaignPreviewText}
          />
        </div>
      </div>
    </div>
  );
}

function CollectionMarketingTemplateDialog({ open, onOpenChange, templates, onSelect }: { open: boolean; onOpenChange: (open: boolean) => void; templates: EmailTemplateItem[]; onSelect: (template: EmailTemplateItem) => void }) {
  const [tab, setTab] = useState<"mine" | "prebuilt">("mine");
  const [search, setSearch] = useState("");
  const filtered = templates.filter((item) => (tab === "mine" ? item.source === "user" : item.source !== "user") && [item.name, item.subject, item.studioName, item.language].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-[620px]">
    <DialogHeader><DialogTitle>Choose an email template</DialogTitle><DialogDescription>The current collection link will be filled in automatically. Choose recipients in the next step.</DialogDescription></DialogHeader>
    <div className="flex gap-2"><Button type="button" variant={tab === "mine" ? "default" : "outline"} onClick={() => { setTab("mine"); setSearch(""); }}>My Templates</Button><Button type="button" variant={tab === "prebuilt" ? "default" : "outline"} onClick={() => { setTab("prebuilt"); setSearch(""); }}>Pre-built Templates</Button></div>
    <Input aria-label="Search email templates" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates..." />
    <div className="max-h-[45dvh] overflow-y-auto rounded-lg border bg-white">
      {filtered.map((template) => <button key={template.id} type="button" className="flex w-full items-center gap-3 border-b p-4 text-left last:border-0 hover:bg-[#f7f4ff]" onClick={() => onSelect(template)}><Mail className="size-5 shrink-0 text-[#6337d8]" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{template.name}</span><span className="mt-1 block truncate text-xs text-[#777]">{template.subject}</span></span><ArrowRight className="size-4 shrink-0 text-[#6337d8]" /></button>)}
      {!filtered.length && <p className="p-6 text-center text-sm text-[#777]">{tab === "mine" ? "No saved templates match. Try Pre-built Templates or create a template from the sidebar." : "No pre-built templates match your search."}</p>}
    </div>
  </DialogContent></Dialog>;
}

function CampaignPreview({
  html,
  subject,
  previewText,
}: {
  html: string;
  subject: string;
  previewText: string;
}) {
  return (
    <section className="flex justify-center overflow-auto">
      <div className="w-full max-w-[640px] overflow-hidden bg-white shadow-[0_22px_80px_rgba(0,0,0,0.10)]">
        <div className="border-b bg-[#fafafa] px-6 py-4">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#8a8178]">
            {subject?.trim() || "Your gallery is ready"}
          </p>
          <p className="mt-1 truncate text-xs text-[#999]">
            {previewText?.trim() || "A short preview line will appear here."}
          </p>
        </div>
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </section>
  );
}

function PageHeader({ title, action }: { title: string; action?: string }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <h1 className="text-[28px] font-medium leading-none">{title}</h1>
      <div className="flex flex-wrap items-center gap-3 sm:gap-5">
        {action && (
          <Button className="h-10 rounded-none bg-[#6337d8] px-5 text-sm font-bold text-white hover:bg-[#542bc2] sm:px-7">
            {action}
          </Button>
        )}
      </div>
    </div>
  );
}

function ContactGrid() {
  const contacts = [
    ["Avery Woodward", "avery@example.com"],
    ["Jessie Ryan", "jessie@example.com"],
    ["Morgan Wells", "morgan@example.com"],
    ["Isla Bennett", "isla@example.com"],
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {contacts.map(([name, email]) => (
        <div key={email} className="border bg-white p-5">
          <p className="font-bold">{name}</p>
          <p className="mt-2 text-sm text-[#666]">{email}</p>
          <p className="mt-4 text-xs uppercase tracking-wide text-[#6337d8]">
            Opted in
          </p>
        </div>
      ))}
    </div>
  );
}

type FavoriteImageRecord = {
  _id: string;
  imageId: string;
  collectionId: string;
  url: string;
  thumbnailUrl?: string;
  mediaType?: "image" | "video";
  originalName?: string;
  metadata?: Record<string, any>;
  collectionName?: string;
  galleryUrl?: string;
};

type FavoriteCollectionRecord = {
  _id: string;
  collectionId: string;
  name: string;
  slug?: string;
  coverImage?: string;
  eventDate?: string;
  url?: string;
};

function FavoriteCollectionsPanel() {
  const [photoFavorites, setPhotoFavorites] = useState<FavoriteImageRecord[]>(
    [],
  );
  const [collectionFavorites, setCollectionFavorites] = useState<
    FavoriteCollectionRecord[]
  >([]);
  const [previewImage, setPreviewImage] = useState<FavoriteImageRecord | null>(
    null,
  );
  const [photosLoading, setPhotosLoading] = useState(true);
  const [collectionsLoading, setCollectionsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setPhotosLoading(true);
    fetch("/api/collection-image-favorites", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(payload?.message ?? "Favorite photos failed");
        if (active) setPhotoFavorites(payload?.data ?? []);
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error ? err.message : "Favorite photos failed",
          );
      })
      .finally(() => {
        if (active) setPhotosLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setCollectionsLoading(true);
    fetch("/api/collection-favorites", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(payload?.message ?? "Favorite collections failed");
        if (active) setCollectionFavorites(payload?.data ?? []);
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error ? err.message : "Favorite collections failed",
          );
      })
      .finally(() => {
        if (active) setCollectionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      <h1 className="text-[28px] font-medium leading-none">Favorites</h1>
      {error ? (
        <p className="mt-8 text-sm font-semibold text-red-600">{error}</p>
      ) : null}
      <Tabs defaultValue="albums" className="mt-8 gap-0">
        <TabsList className="h-auto gap-8 bg-transparent p-0">
          <TabsTrigger
            value="albums"
            className="h-auto rounded-none px-0 pb-2 text-sm font-semibold data-active:bg-transparent data-active:text-[#111] data-active:shadow-none data-active:underline data-active:decoration-[#6337d8] data-active:decoration-2 data-active:underline-offset-[10px]"
          >
            Albums
          </TabsTrigger>
          <TabsTrigger
            value="photos"
            className="h-auto rounded-none px-0 pb-2 text-sm font-semibold data-active:bg-transparent data-active:text-[#111] data-active:shadow-none data-active:underline data-active:decoration-[#6337d8] data-active:decoration-2 data-active:underline-offset-[10px]"
          >
            Photos
          </TabsTrigger>
        </TabsList>

        <TabsContent value="albums" className="mt-12">
          {collectionsLoading ? (
            <p className="text-sm font-semibold text-[#777]">
              Loading favorite albums...
            </p>
          ) : collectionFavorites.length ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {collectionFavorites.map((favorite) => (
                <button
                  key={favorite._id}
                  className="group text-left"
                  onClick={() =>
                    favorite.url &&
                    window.open(favorite.url, "_blank", "noopener,noreferrer")
                  }
                  type="button"
                >
                  <span className="relative block overflow-hidden bg-[#f3f3f3]">
                    {favorite.coverImage ? (
                      <img
                        src={imageSrc(favorite.coverImage)}
                        alt={favorite.name}
                        className="aspect-[1.35] w-full object-cover transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <span className="flex aspect-[1.35] items-center justify-center bg-[#f3f3f3]">
                        <Images className="size-8 text-[#bbb]" />
                      </span>
                    )}
                    <Heart className="absolute right-3 top-3 size-5 fill-red-500 text-red-500 drop-shadow" />
                  </span>
                  <span className="mt-3 block truncate text-sm font-semibold text-[#222]">
                    {favorite.name}
                  </span>
                  <span className="mt-1 block truncate text-xs text-[#777]">
                    {favorite.eventDate
                      ? format(parseISO(favorite.eventDate), "MMM d, yyyy")
                      : "Favorite album"}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mx-auto flex min-h-[360px] max-w-[420px] flex-col items-center justify-center text-center">
              <Heart className="size-10 text-[#6337d8]" />
              <h2 className="mt-5 text-xl font-semibold">
                No favorite albums yet
              </h2>
              <p className="mt-3 text-sm leading-6 text-[#666]">
                Favorite albums from public collection galleries.
              </p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="photos" className="mt-12">
          {photosLoading ? (
            <p className="text-sm font-semibold text-[#777]">
              Loading favorite photos...
            </p>
          ) : photoFavorites.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
              {photoFavorites.map((favorite) => (
                <button
                  key={favorite._id}
                  className="group text-left"
                  onClick={() => setPreviewImage(favorite)}
                  type="button"
                >
                  <span className="relative block overflow-hidden bg-[#f3f3f3]">
                    {favorite.url ? (
                      <FallbackImage
                        src={imageSrc(favorite.thumbnailUrl || favorite.url)}
                        fallbackSrc={imageSrc(favorite.url)}
                        alt={imageDisplayName(favorite)}
                        className="aspect-square w-full object-cover transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <span className="flex aspect-square items-center justify-center">
                        <Heart className="size-9 text-[#bbb]" />
                      </span>
                    )}
                    <Heart className="absolute right-3 top-3 size-5 fill-red-500 text-red-500 drop-shadow" />
                  </span>
                  <span className="mt-3 block truncate text-sm font-semibold text-[#222]">
                    {imageDisplayName(favorite, "Favorite photo")}
                  </span>
                  <span className="mt-1 block truncate text-xs text-[#777]">
                    {favorite.collectionName ?? "Gallery"}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mx-auto flex min-h-[360px] max-w-[420px] flex-col items-center justify-center text-center">
              <Heart className="size-10 text-[#6337d8]" />
              <h2 className="mt-5 text-xl font-semibold">
                No favorite photos yet
              </h2>
              <p className="mt-3 text-sm leading-6 text-[#666]">
                Favorite photos from public collection galleries.
              </p>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(previewImage)}
        onOpenChange={(open) => !open && setPreviewImage(null)}
      >
        <DialogContent data-photo-viewer className="max-h-[94dvh] overflow-y-auto rounded-none border-0 p-0 sm:max-w-[92vw]">
          {previewImage && (
            <div className="grid bg-white lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="relative flex min-h-[62dvh] items-center justify-center bg-[#111] p-4 lg:min-h-[86dvh]">
                <PhotoViewerArrows items={photoFavorites} activeId={previewImage._id} onSelect={setPreviewImage} />
                <img
                  src={imageSrc(previewImage.url)}
                  alt={collectionImageCaption(previewImage)}
                  className="max-h-[84dvh] max-w-full object-contain"
                />
              </div>
              <div className="flex flex-col justify-between gap-8 p-6">
                <div>
                  <DialogHeader className="text-left">
                    <DialogTitle className="truncate text-2xl">
                      {imageDisplayName(previewImage, "Favorite photo")}
                    </DialogTitle>
                    <DialogDescription>
                      {previewImage.collectionName ?? "Gallery"}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-8 rounded-none border border-[#e7e7e2] bg-[#fafafa] p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#777]">
                      Source
                    </p>
                    <p className="mt-2 truncate text-sm font-semibold text-[#222]">
                      {previewImage.collectionName ?? "Gallery"}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3">
                  <Button
                    className="h-11 rounded-none bg-[#6337d8] text-sm font-bold text-white hover:bg-[#542bc2]"
                    onClick={() =>
                      previewImage.galleryUrl &&
                      window.open(
                        previewImage.galleryUrl,
                        "_blank",
                        "noopener,noreferrer",
                      )
                    }
                    disabled={!previewImage.galleryUrl}
                  >
                    <Images data-icon="inline-start" />
                    Open Gallery
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 rounded-none"
                    onClick={() => setPreviewImage(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StarredPanel() {
  const { collectionsQuery } = useCollections();
  const imagesQuery = useCollectionImages();
  const starredCollections = (collectionsQuery.data?.data ?? []).filter(
    (collection) => collection.settings?.starred,
  );
  const starredPhotos = (imagesQuery.data?.data ?? []).filter(
    (image) => image.metadata?.starred === true,
  );

  return (
    <div>
      <h1 className="text-[28px] font-medium leading-none">Starred</h1>
      <Tabs defaultValue="collections" className="mt-8 gap-0">
        <TabsList className="h-auto gap-8 bg-transparent p-0">
          <TabsTrigger
            value="collections"
            className="h-auto rounded-none px-0 pb-2 text-sm font-semibold data-active:bg-transparent data-active:text-[#111] data-active:shadow-none data-active:underline data-active:decoration-[#6337d8] data-active:decoration-2 data-active:underline-offset-[10px]"
          >
            Galleries
          </TabsTrigger>
          <TabsTrigger
            value="photos"
            className="h-auto rounded-none px-0 pb-2 text-sm font-semibold data-active:bg-transparent data-active:text-[#111] data-active:shadow-none data-active:underline data-active:decoration-[#6337d8] data-active:decoration-2 data-active:underline-offset-[10px]"
          >
            Photos
          </TabsTrigger>
        </TabsList>

        <TabsContent value="collections" className="mt-20">
          <StarredGrid
            emptyText="You have no starred galleries yet"
            emptySubtext="Track your favorite galleries with stars."
            items={starredCollections}
            kind="collection"
          />
        </TabsContent>
        <TabsContent value="photos" className="mt-20">
          <StarredGrid
            emptyText="You have no starred photos yet"
            emptySubtext="Track your favorite photos with stars."
            items={starredPhotos}
            kind="photo"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StarredGrid({
  items,
  kind,
  emptyText,
  emptySubtext,
}: {
  items: (CollectionRecord | CollectionImageRecord)[];
  kind: "collection" | "photo";
  emptyText: string;
  emptySubtext: string;
}) {
  const router = useRouter();

  if (!items.length) {
    return (
      <div className="mx-auto flex min-h-[430px] max-w-[420px] flex-col items-center justify-center text-center">
        <div className="relative">
          <div className="size-28 rounded-full bg-[#edf3ef]" />
          <Star className="absolute left-0 top-6 size-7 fill-white text-[#444]" />
          <Images className="absolute left-1/2 top-1/2 size-16 -translate-x-1/2 -translate-y-1/2 text-[#444]" />
        </div>
        <p className="mt-8 text-lg font-bold">{emptyText}</p>
        <p className="mt-4 text-sm text-[#444]">{emptySubtext}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((item) => {
        const isCollection = kind === "collection";
        const collection = item as CollectionRecord;
        const image = item as CollectionImageRecord;
        const src = isCollection ? collection.coverImage : image.url;
        const title = isCollection
          ? collection.name
          : imageDisplayName(image, "Image");
        const subtitle = isCollection
          ? `${collection.imageCount ?? 0} images`
          : `${image.collectionName ?? "Gallery"} / ${image.setName ?? "Featured"}`;

        return (
          <button
            key={`${kind}-${item._id}`}
            className="group text-left"
            onClick={() =>
              isCollection
                ? router.push(
                    `/dashboard/client-gallery/collections/${collection._id}`,
                  )
                : router.push(
                    `/dashboard/client-gallery/collections/${image.collectionId}`,
                  )
            }
          >
            <span className="relative block overflow-hidden bg-[#f3f3f3]">
              {src ? (
                <img
                  src={imageSrc(src)}
                  alt={title}
                  className={cn(
                    "w-full object-cover transition-transform group-hover:scale-105",
                    isCollection ? "aspect-[1.35]" : "aspect-square",
                  )}
                />
              ) : (
                <span
                  className={cn(
                    "flex items-center justify-center bg-[#f3f3f3]",
                    isCollection ? "aspect-[1.35]" : "aspect-square",
                  )}
                >
                  <Images className="size-8 text-[#bbb]" />
                </span>
              )}
              <Star className="absolute right-3 top-3 size-5 fill-white text-white drop-shadow" />
            </span>
            <span className="mt-3 block truncate text-sm font-semibold text-[#222]">
              {title}
            </span>
            <span className="mt-1 block text-xs text-[#777]">{subtitle}</span>
          </button>
        );
      })}
    </div>
  );
}

function LibraryPanel({ onNewCollection }: { onNewCollection: () => void }) {
  const { libraryQuery, setLibraryQuery } = useDashboardStore();
  const router = useRouter();
  const imagesQuery = useCollectionImages();
  const { starImage } = useImageActions();
  const images = imagesQuery.data?.data ?? [];
  const [debouncedQuery, setDebouncedQuery] = useState(libraryQuery);
  const [collectionFilter, setCollectionFilter] = useState("all");
  const [previewImage, setPreviewImage] =
    useState<CollectionImageRecord | null>(null);
  const [libraryPage, setLibraryPage] = useState(1);
  const collections = Array.from(
    new Map(
      images.map((image) => [
        image.collectionId,
        image.collectionName ?? "Gallery",
      ]),
    ),
  );
  const normalizedQuery = debouncedQuery.trim().toLowerCase();
  const queryTerms = normalizedQuery.split(/\s+/).filter(Boolean);
  const visiblePhotos = images.filter((image) => {
    const matchesCollection =
      collectionFilter === "all" || image.collectionId === collectionFilter;
    const searchableValues = [
      image.originalName,
      image.collectionName,
      image.setName,
      image.metadata?.filename,
      image.metadata?.fileTitle,
      image.metadata?.title,
      image.metadata?.description,
      image.metadata?.caption,
      image.metadata?.headline,
      image.metadata?.objectName,
      image.metadata?.genre,
      image.metadata?.keyword,
      image.metadata?.keywords,
      image.metadata?.photographer,
      image.metadata?.credit,
      image.metadata?.source,
      image.metadata?.cityCountry,
      image.metadata?.city,
      image.metadata?.country,
      image.metadata?.transmissionRef,
      image.metadata?.itemNumber,
      image.metadata?.camera,
      image.metadata?.lens,
      image.metadata?.make,
      image.metadata?.model,
      image.metadata?.artist,
      image.metadata?.copyright,
    ]
      .filter(Boolean)
      .map((value) => String(value).toLowerCase());

    return (
      matchesCollection &&
      queryTerms.every((term) =>
        searchableValues.some((value) => value.includes(term)),
      )
    );
  });
  const libraryPageSize = 48;
  const totalLibraryPages = Math.max(
    1,
    Math.ceil(visiblePhotos.length / libraryPageSize),
  );
  const paginatedPhotos = visiblePhotos.slice(
    (libraryPage - 1) * libraryPageSize,
    libraryPage * libraryPageSize,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(libraryQuery), 300);
    return () => window.clearTimeout(timer);
  }, [libraryQuery]);

  useEffect(() => {
    setLibraryPage(1);
  }, [debouncedQuery, collectionFilter]);

  useEffect(() => {
    if (libraryPage > totalLibraryPages) setLibraryPage(totalLibraryPages);
  }, [libraryPage, totalLibraryPages]);

  return (
    <div className="mx-auto max-w-[1220px]">
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(160px,max-content)_minmax(340px,480px)_240px_1fr]">
        <h1 className="whitespace-nowrap text-[28px] font-medium leading-none tracking-normal">
          Photo Library
        </h1>
        <div className="flex h-10 items-center bg-[#fafafa]">
          <Search className="ml-4 size-5 text-[#333]" />
          <Input
            value={libraryQuery}
            onChange={(event) => setLibraryQuery(event.target.value)}
            placeholder="Search images"
            className="h-10 rounded-none border-0 bg-transparent focus-visible:ring-0"
          />
        </div>
        <select
          value={collectionFilter}
          onChange={(event) => setCollectionFilter(event.target.value)}
          className="h-10 border bg-white px-3 text-sm outline-none"
        >
          <option value="all">All galleries</option>
          {collections.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <div className="hidden justify-end lg:flex">
          <Button
            className="h-9 rounded-none bg-[#6337d8] px-4 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={onNewCollection}
          >
            <PlusCircle className="mr-2 size-4" />
            New Gallery
          </Button>
        </div>
      </div>

      {imagesQuery.isLoading ? (
        <p className="mt-10 text-sm text-[#666]">Loading images...</p>
      ) : (
        <div className="mt-10 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
          {paginatedPhotos.map((photo) => (
            <div key={photo._id} className="group text-left">
              <span className="relative block bg-[#f3f3f3]">
                <span className="block overflow-hidden">
                  <img
                    src={imageSrc(photo.url)}
                    alt={collectionImageCaption(photo)}
                    className="aspect-square w-full object-cover transition-transform group-hover:scale-105"
                  />
                </span>
                <span className="absolute right-2 top-2 hidden gap-1 group-hover:flex">
                  <button
                    className="flex size-8 items-center justify-center bg-white/90 text-[#333] shadow-sm hover:text-[#6337d8]"
                    onClick={() =>
                      starImage.mutate({
                        collectionId: photo.collectionId,
                        imageId: photo._id,
                        starred: photo.metadata?.starred !== true,
                      })
                    }
                    aria-label="Star image"
                  >
                    <Star
                      className={cn(
                        "size-4",
                        photo.metadata?.starred === true &&
                          "fill-[#6337d8] text-[#6337d8]",
                      )}
                    />
                  </button>
                  <button
                    className="flex size-8 items-center justify-center bg-white/90 text-[#333] shadow-sm hover:text-[#6337d8]"
                    onPointerEnter={() => warmImageCache(photo.url)}
                    onFocus={() => warmImageCache(photo.url)}
                    onClick={() => setPreviewImage(photo)}
                    aria-label="View image"
                  >
                    <Eye className="size-4" />
                  </button>
                  <a
                    className="flex size-8 items-center justify-center bg-white/90 text-[#333] shadow-sm hover:text-[#6337d8]"
                    href={imageSrc(photo.url)}
                    download={photo.originalName ?? "image"}
                    aria-label="Download image"
                  >
                    <Download className="size-4" />
                  </a>
                  <button
                    className="flex size-8 items-center justify-center bg-white/90 text-[#333] shadow-sm hover:text-[#6337d8]"
                    onClick={() =>
                      router.push(
                        `/dashboard/client-gallery/collections/${photo.collectionId}`,
                      )
                    }
                    aria-label="View in gallery"
                  >
                    <Images className="size-4" />
                  </button>
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {!imagesQuery.isLoading && visiblePhotos.length > libraryPageSize && (
        <div className="mt-6 flex items-center justify-end gap-3 text-sm">
          <Button
            variant="outline"
            className="h-9 rounded-none"
            disabled={libraryPage <= 1}
            onClick={() => setLibraryPage((page) => Math.max(1, page - 1))}
          >
            <ArrowLeft data-icon="inline-start" />
            Prev
          </Button>
          <span className="text-[#666]">
            {libraryPage} / {totalLibraryPages}
          </span>
          <Button
            variant="outline"
            className="h-9 rounded-none"
            disabled={libraryPage >= totalLibraryPages}
            onClick={() =>
              setLibraryPage((page) => Math.min(totalLibraryPages, page + 1))
            }
          >
            Next
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      )}

      <Dialog
        open={Boolean(previewImage)}
        onOpenChange={(open) => !open && setPreviewImage(null)}
      >
        <DialogContent data-photo-viewer className="max-h-[92dvh] overflow-y-auto rounded-none sm:max-w-[92vw]">
          <DialogHeader>
            <DialogTitle>View Image</DialogTitle>
            <DialogDescription>
              Preview the selected library image.
            </DialogDescription>
          </DialogHeader>
          {previewImage && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4 text-sm text-[#666]">
                <span className="truncate">
                  {imageDisplayName(previewImage, "Image")}
                </span>
                {imagePixelSize(previewImage) && (
                  <span className="shrink-0">{imagePixelSize(previewImage)}</span>
                )}
              </div>
              <div className="relative flex h-[58dvh] min-h-64 items-center justify-center overflow-hidden bg-[#f3f3f3] sm:h-[68dvh] sm:min-h-80">
                <PhotoViewerArrows items={visiblePhotos} activeId={previewImage._id} onSelect={setPreviewImage} />
                <ProgressivePhotoPreview
                  key={previewImage._id}
                  src={imageSrc(previewImage.url)}
                  previewSrc={imageSrc(previewImage.thumbnailUrl || previewImage.responsive?.small || previewImage.fallbackThumbnailUrl)}
                  fallbackSrc={imageSrc(previewImage.fallbackUrl || previewImage.fallbackThumbnailUrl || previewImage.thumbnailUrl || "")}
                  srcSet={collectionImageSrcSet(previewImage)}
                  sizes="90vw"
                  alt={collectionImageCaption(previewImage)}
                  width={previewImage.width}
                  height={previewImage.height}
                  placeholder={previewImage.blurDataUrl}
                  watermark={previewImage.watermark}
                  previewWatermarked={previewImage.thumbnailUrl || previewImage.responsive?.small ? previewImage.watermarked : previewImage.fallbackWatermarked}
                  fallbackWatermarked={previewImage.fallbackWatermarked}
                  theme="light"
                  className="h-full w-full"
                  />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {!imagesQuery.isLoading && !visiblePhotos.length && (
        <div className="mx-auto mt-24 max-w-[360px] text-center">
          <p className="text-lg font-bold">No matching photos</p>
          <p className="mt-4 text-sm leading-6 text-[#555]">
            Try filename, gallery, set, camera, lens, keyword, or title.
          </p>
          <Button
            className="mt-6 h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={() => {
              setLibraryQuery("");
              setCollectionFilter("all");
            }}
          >
            Show All Photos
          </Button>
        </div>
      )}
    </div>
  );
}

const settingsTabs = [
  { label: "Branding", page: "branding" },
  { label: "Watermark", page: "watermark" },
  { label: "Presets", page: "presets" },
  { label: "People", page: "people" },
  { label: "Preferences", page: "preferences" },
  { label: "Integrations", page: "integrations" },
] as const;

const watermarkFonts = [
  "Times New Roman",
  "Georgia",
  "Playfair Display",
  "Helvetica",
  "Arial",
  "Courier New",
];

function SettingsPanel({
  section,
  settingsPage,
}: {
  section: DashboardSection;
  settingsPage: SettingsPage;
}) {
  const hydrateDashboardSettings = useDashboardStore(
    (state) => state.hydrateDashboardSettings,
  );
  const watermarkSettings = useDashboardSettings("watermark").query;
  const presetSettings = useDashboardSettings("preset").query;
  const activeTab =
    settingsPage === "preset-new"
      ? "presets"
      : settingsPage === "watermark-editor"
        ? "watermark"
        : settingsPage;

  useEffect(() => {
    const settings = [
      ...(watermarkSettings.data?.data ?? []),
      ...(presetSettings.data?.data ?? []),
    ];

    if (settings.length) {
      hydrateDashboardSettings(settings);
    }
  }, [
    hydrateDashboardSettings,
    presetSettings.data,
    watermarkSettings.data,
  ]);

  return (
    <div>
      <h1 className="text-[28px] font-medium leading-none">Settings</h1>
      <div className="mt-9 flex flex-wrap gap-8">
        {settingsTabs.map((tab) => (
          <Link
            key={tab.page}
            href={`/dashboard/${section}/settings/${tab.page}`}
            className={cn(
              "pb-2 text-sm font-semibold",
              activeTab === tab.page &&
                "underline decoration-[#6337d8] decoration-2 underline-offset-[10px]",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <div className="mt-9">
        {settingsPage === "watermark" ? (
          <WatermarkList section={section} />
        ) : settingsPage === "branding" ? (
          <PlanFeatureLock feature="advancedBranding" label="Advanced Branding">
            <BrandingSettings />
          </PlanFeatureLock>
        ) : settingsPage === "watermark-editor" ? (
          <WatermarkSettings section={section} />
        ) : settingsPage === "presets" ? (
          <PresetList section={section} />
        ) : settingsPage === "preset-new" ? (
          <PresetEditor section={section} />
        ) : settingsPage === "people" ? (
          <FaceIdentitySettings />
        ) : settingsPage === "preferences" ? (
          <PreferencesPanel />
        ) : settingsPage === "integrations" ? (
          <IntegrationsPanel />
        ) : (
          <div className="max-w-[560px] bg-[#fafafa] p-8">
            <p className="font-bold">
              Settings
            </p>
            <p className="mt-3 text-sm leading-6 text-[#666]">
              Settings page ready.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

type PreferenceSettings = {
  defaultLanguage: GalleryLanguage;
  filenameDisplay: "show" | "hide";
  searchEngineVisibility: "homepage" | "all" | "hidden";
  sharpeningLevel: "optimal" | "low" | "high";
  rawPhotoSupport: boolean;
  termsOfService: string;
  privacyPolicy: string;
};

const defaultPreferenceSettings: PreferenceSettings = {
  defaultLanguage: "English",
  filenameDisplay: "show",
  searchEngineVisibility: "homepage",
  sharpeningLevel: "optimal",
  rawPhotoSupport: false,
  termsOfService: "",
  privacyPolicy: "",
};

function PreferencesPanel() {
  const { query, saveSetting } =
    useDashboardSettings<PreferenceSettings>("preference");
  const saved =
    (query.data?.data?.[0]?.data as PreferenceSettings | undefined) ??
    defaultPreferenceSettings;
  const [form, setForm] = useState<PreferenceSettings>(saved);

  useEffect(() => {
    setForm({
      ...defaultPreferenceSettings,
      ...saved,
      defaultLanguage: normalizeGalleryLanguage(saved.defaultLanguage),
    });
  }, [
    saved.defaultLanguage,
    saved.filenameDisplay,
    saved.searchEngineVisibility,
    saved.sharpeningLevel,
    saved.rawPhotoSupport,
    saved.termsOfService,
    saved.privacyPolicy,
  ]);

  const save = () => {
    saveSetting.mutate(
      { localId: "preferences", name: "Preferences", data: form },
      {
        onSuccess: () => toast.success("Preferences saved"),
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <div className="max-w-[560px] space-y-12">
      <FieldGroup>
        <Field>
          <FieldLabel className="font-bold">
            Default Gallery Language
          </FieldLabel>
          <select
            value={form.defaultLanguage}
            onChange={(event) =>
              setForm({
                ...form,
                defaultLanguage: normalizeGalleryLanguage(event.target.value),
              })
            }
            className="h-12 rounded-none border bg-white px-4 text-sm"
          >
            {GALLERY_LANGUAGES.map((language) => (
              <option key={language}>{language}</option>
            ))}
          </select>
          <p className="text-sm leading-6 text-[#666]">
            Select default language for newly created galleries.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Filename Display</FieldLabel>
          <select
            value={form.filenameDisplay}
            onChange={(event) =>
              setForm({
                ...form,
                filenameDisplay: event.target
                  .value as PreferenceSettings["filenameDisplay"],
              })
            }
            className="h-12 rounded-none border bg-white px-4 text-sm"
          >
            <option value="show">Show</option>
            <option value="hide">Hide</option>
          </select>
          <p className="text-sm leading-6 text-[#666]">
            Choose whether filenames show on gallery photos.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">
            Search Engine Visibility
          </FieldLabel>
          <select
            value={form.searchEngineVisibility}
            onChange={(event) =>
              setForm({
                ...form,
                searchEngineVisibility: event.target
                  .value as PreferenceSettings["searchEngineVisibility"],
              })
            }
            className="h-12 rounded-none border bg-white px-4 text-sm"
          >
            <option value="homepage">Homepage Only</option>
            <option value="all">All Public Pages</option>
            <option value="hidden">Hidden</option>
          </select>
          <p className="text-sm leading-6 text-[#666]">
            Choose whether galleries can be searchable on search engines.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Sharpening Level</FieldLabel>
          <select
            value={form.sharpeningLevel}
            onChange={(event) =>
              setForm({
                ...form,
                sharpeningLevel: event.target
                  .value as PreferenceSettings["sharpeningLevel"],
              })
            }
            className="h-12 rounded-none border bg-white px-4 text-sm"
          >
            <option value="optimal">Optimal</option>
            <option value="low">Low</option>
            <option value="high">High</option>
          </select>
          <p className="text-sm leading-6 text-[#666]">
            Applies to web display copies only. Originals stay unchanged.
          </p>
        </Field>
        <SettingSwitch
          label="RAW Photo Support"
          checked={form.rawPhotoSupport}
          onCheckedChange={(value) =>
            setForm({ ...form, rawPhotoSupport: value })
          }
          text="Enable RAW photos to be included alongside other file formats."
        />
      </FieldGroup>

      <FieldGroup>
        <Field>
          <FieldLabel className="font-bold">Terms of Service</FieldLabel>
          <Textarea
            value={form.termsOfService}
            onChange={(event) =>
              setForm({ ...form, termsOfService: event.target.value })
            }
            className="min-h-36 rounded-none border bg-white p-4 text-sm"
            placeholder="Terms shown on gallery pages"
          />
        </Field>
        <Field>
          <FieldLabel className="font-bold">Privacy Policy</FieldLabel>
          <Textarea
            value={form.privacyPolicy}
            onChange={(event) =>
              setForm({ ...form, privacyPolicy: event.target.value })
            }
            className="min-h-36 rounded-none border bg-white p-4 text-sm"
            placeholder="Privacy policy shown on gallery pages"
          />
        </Field>
      </FieldGroup>

      <Button
        className="h-11 rounded-none bg-[#6337d8] px-8 text-white"
        disabled={saveSetting.isPending}
        onClick={save}
      >
        {saveSetting.isPending ? "Saving..." : "Save Preferences"}
      </Button>
    </div>
  );
}

type GoogleAnalyticsSettings = {
  enabled: boolean;
  measurementId: string;
};

const defaultGoogleAnalyticsSettings: GoogleAnalyticsSettings = {
  enabled: false,
  measurementId: "",
};

function cleanGaId(value: string) {
  return value.trim().toUpperCase();
}

function IntegrationsPanel() {
  const { query, saveSetting } =
    useDashboardSettings<GoogleAnalyticsSettings>("integration");
  const saved =
    (query.data?.data?.find((item) => item.localId === "google-analytics")
      ?.data as GoogleAnalyticsSettings | undefined) ??
    defaultGoogleAnalyticsSettings;
  const [form, setForm] = useState<GoogleAnalyticsSettings>(saved);

  useEffect(() => {
    setForm({ ...defaultGoogleAnalyticsSettings, ...saved });
  }, [saved.enabled, saved.measurementId]);

  const save = () => {
    const measurementId = cleanGaId(form.measurementId);
    if (form.enabled && !/^G-[A-Z0-9]+$/.test(measurementId)) {
      toast.error("Enter a valid GA4 Measurement ID like G-XXXXXXXXXX");
      return;
    }
    saveSetting.mutate(
      {
        localId: "google-analytics",
        name: "Google Analytics",
        data: { enabled: form.enabled, measurementId },
      },
      {
        onSuccess: () => toast.success("Google Analytics saved"),
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <div className="max-w-[820px]">
      <div className="border border-[#e7e7e7] bg-white shadow-[0_18px_60px_rgba(20,28,35,0.06)]">
        <div className="flex flex-col gap-5 border-b bg-[#fbfbfa] px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-12 items-center justify-center bg-[#fff4df]">
              <span className="grid h-7 grid-cols-3 items-end gap-1">
                <span className="h-3 w-1.5 rounded-full bg-[#f9ab00]" />
                <span className="h-5 w-1.5 rounded-full bg-[#e37400]" />
                <span className="h-7 w-1.5 rounded-full bg-[#f9ab00]" />
              </span>
            </span>
            <div>
              <h2 className="text-lg font-bold">Google Analytics</h2>
              <p className="mt-1 text-sm text-[#666]">
                Public homepage and gallery page tracking.
              </p>
            </div>
          </div>
          <span
            className={cn(
              "w-fit px-3 py-1 text-xs font-bold uppercase",
              form.enabled
                ? "bg-[#eee8ff] text-[#5a2fc5]"
                : "bg-[#eeeeee] text-[#777]",
            )}
          >
            {form.enabled ? "Enabled" : "Off"}
          </span>
        </div>
        <div className="grid gap-8 px-6 py-7 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="grid gap-6">
            <SettingSwitch
              label="Google Analytics"
              checked={form.enabled}
              onCheckedChange={(value) => setForm({ ...form, enabled: value })}
              text="Track visits on public pages for this account."
            />
            <Field>
              <FieldLabel className="font-bold">GA4 Measurement ID</FieldLabel>
              <Input
                value={form.measurementId}
                onChange={(event) =>
                  setForm({ ...form, measurementId: event.target.value })
                }
                placeholder="G-XXXXXXXXXX"
                className="h-12 rounded-none border bg-white px-4 text-sm"
              />
              <p className="text-sm leading-6 text-[#666]">
                Used on `/home/your-name` and public gallery pages.
              </p>
            </Field>
            <Button
              className="h-11 w-fit rounded-none bg-[#6337d8] px-8 text-white hover:bg-[#542bc2]"
              disabled={saveSetting.isPending}
              onClick={save}
            >
              {saveSetting.isPending ? "Saving..." : "Save Google Analytics"}
            </Button>
          </div>
          <div className="border bg-[#f7f8f8] p-5">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#777]">
              Scope
            </p>
            <div className="mt-5 grid gap-4 text-sm">
              <div className="flex items-center gap-3">
                <Check className="size-4 text-[#6337d8]" />
                <span>Tenant homepage</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="size-4 text-[#6337d8]" />
                <span>Public galleries</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="size-4 text-[#6337d8]" />
                <span>GA4 only</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const defaultCampaignBranding: BrandSettings = {
  logoUrl: "",
  brandText: "",
  brandImageUrl: "",
  accentColor: "#6337d8",
  brandingPosition: "top",
};

const defaultBrandSettings: BrandSettings = {
  logoUrl: "",
  brandText: "Studio Brand",
  brandImageUrl: "",
  accentColor: "#6337d8",
};

function BrandingSettings() {
  const { query, saveSetting } =
    useDashboardSettings<BrandSettings>("branding");
  const saved =
    (query.data?.data?.[0]?.data as BrandSettings | undefined) ??
    defaultBrandSettings;
  const [form, setForm] = useState<BrandSettings>(saved);

  useEffect(() => {
    setForm(saved);
  }, [saved.logoUrl, saved.brandText, saved.brandImageUrl, saved.accentColor, saved.brandingPosition]);

  const readImage = (
    file: File | undefined,
    key: keyof Pick<BrandSettings, "logoUrl" | "brandImageUrl">,
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () =>
      setForm((current) => ({
        ...current,
        [key]: String(reader.result ?? ""),
      }));
    reader.readAsDataURL(file);
  };

  const save = () => {
    saveSetting.mutate(
      {
        localId: "branding",
        name: "Branding",
        data: form,
      },
      {
        onSuccess: () => toast.success("Branding saved"),
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <div className="grid gap-8 xl:grid-cols-[420px_minmax(0,1fr)]">
      <div className="bg-white">
        <h2 className="text-2xl font-medium">Branding</h2>
        <p className="mt-3 text-sm leading-6 text-[#666]">
          Brand logo, text, and accent color appear on the public gallery header and branded emails. Brand imagery is also available to cover templates.
        </p>
        <FieldGroup className="mt-8 gap-7">
          <Field>
            <FieldLabel className="font-bold">Brand Text</FieldLabel>
            <Input
              value={form.brandText}
              onChange={(event) =>
                setForm({ ...form, brandText: event.target.value })
              }
              className="h-12 rounded-none bg-white"
            />
          </Field>
          <Field>
            <FieldLabel className="font-bold">Accent Color</FieldLabel>
            <div className="flex gap-3">
              <Input
                type="color"
                value={form.accentColor}
                onChange={(event) =>
                  setForm({ ...form, accentColor: event.target.value })
                }
                className="size-12 rounded-none p-1"
              />
              <Input
                value={form.accentColor}
                onChange={(event) =>
                  setForm({ ...form, accentColor: event.target.value })
                }
                className="h-12 rounded-none bg-white"
              />
            </div>
          </Field>
          <Field>
            <FieldLabel className="font-bold">Brand Logo</FieldLabel>
            <Input
              type="file"
              accept="image/*"
              onChange={(event) =>
                readImage(event.target.files?.[0], "logoUrl")
              }
              className="h-12 rounded-none bg-white"
            />
          </Field>
          <Field>
            <FieldLabel className="font-bold">Brand Image</FieldLabel>
            <Input
              type="file"
              accept="image/*"
              onChange={(event) =>
                readImage(event.target.files?.[0], "brandImageUrl")
              }
              className="h-12 rounded-none bg-white"
            />
          </Field>
          <Field>
            <FieldLabel className="font-bold">
              Email Layout — Drag To Arrange
            </FieldLabel>
            <EmailBlockOrderEditor
              value={form.blockOrder}
              onChange={(order) => setForm({ ...form, blockOrder: order })}
              hint="Drag any block anywhere: branding, label, headline, image, message, button, footer. Every gallery email uses this exact order."
            />
            <p className="mt-2 text-xs leading-5 text-[#888]">
              This is the default layout for all your emails. Individual
              templates and campaigns can still be arranged separately.
            </p>
          </Field>
        </FieldGroup>
        <Button
          className="mt-8 h-11 rounded-none bg-[#6337d8] px-8 text-white"
          disabled={saveSetting.isPending}
          onClick={save}
        >
          {saveSetting.isPending ? "Saving..." : "Save Branding"}
        </Button>
      </div>

      <div className="flex min-h-[480px] items-center justify-center bg-[#f4f4f4] p-8">
        <div className="relative aspect-[1.45] w-full max-w-[760px] overflow-hidden bg-[#151515] text-white shadow-[0_24px_80px_rgba(0,0,0,0.18)]">
          {form.brandImageUrl ? (
            <img
              src={form.brandImageUrl}
              alt=""
              className="h-full w-full object-cover opacity-70"
            />
          ) : (
            <div className="h-full w-full bg-[#202326]" />
          )}
          <div className="absolute inset-0 bg-black/25" />
          <div className="absolute left-8 top-8 flex items-center gap-4">
            {form.logoUrl && (
              <img
                src={form.logoUrl}
                alt=""
                className="size-16 object-contain"
              />
            )}
            <p
              className="text-xl font-semibold uppercase tracking-[0.22em]"
              style={{ color: form.accentColor }}
            >
              {form.brandText}
            </p>
          </div>
          <div className="absolute bottom-10 left-10 max-w-[70%]">
            <p className="text-sm uppercase tracking-[0.28em]">
              Client Gallery
            </p>
            <h3 className="mt-4 text-5xl font-semibold uppercase tracking-[0.12em]">
              Brand Preview
            </h3>
          </div>
        </div>
      </div>
    </div>
  );
}

const TEMPLATE_LIBRARY_PATH = "/dashboard/client-gallery/email-templates";

function EmailTemplatesPanel({ editorId, prebuiltLoading }: { editorId?: string; prebuiltLoading: boolean }) {
  const router = useRouter();
  const { query, saveSetting, deleteSetting } = useDashboardSettings<EmailTemplateItem>("email-template");
  const brandingQuery = useDashboardSettings<BrandSettings>("branding").query;
  const accountQuery = useAccount().query;
  const globalTemplates = useDashboardStore((state) => state.globalEmailTemplates);
  const hydrateUserEmailTemplates = useDashboardStore((state) => state.hydrateUserEmailTemplates);
  const startCampaignBuilder = useDashboardStore((state) => state.startCampaignBuilder);
  const [tab, setTab] = useState<"mine" | "prebuilt">("mine");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [language, setLanguage] = useState("All");
  const [page, setPage] = useState(1);
  const myTemplates = useMemo(() => savedEmailTemplates(query.data?.data ?? []), [query.data]);
  const branding = brandingQuery.data?.data?.[0]?.data ?? defaultCampaignBranding;
  const account = accountQuery.data?.data;
  const defaultStudioName = resolveTemplateStudioName(undefined, branding.brandText, account?.businessName, account?.name);
  const openEditor = (id: string) => router.push(TEMPLATE_LIBRARY_PATH + "?template=" + encodeURIComponent(id));
  const backToLibrary = () => router.push(TEMPLATE_LIBRARY_PATH);
  const changeTab = (next: "mine" | "prebuilt") => {
    setTab(next); setSearch(""); setCategory("All"); setLanguage("All"); setPage(1);
  };
  const useTemplate = (template: EmailTemplateItem) => {
    // Use the latest database snapshot rather than an abandoned editor draft.
    hydrateUserEmailTemplates(myTemplates);
    startCampaignBuilder(template.id);
  };
  const persist = async (draft: EmailTemplateItem, existingId?: string) => {
    const updatedAt = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const id = existingId || ("tpl-" + (globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2)));
    try {
      const saved = prepareEmailTemplateSave({ ...draft, buttonColor: draft.useBrandColor !== false ? branding.accentColor || draft.buttonColor : draft.buttonColor }, defaultStudioName, existingId, id, updatedAt);
      const response = await saveSetting.mutateAsync({ localId: saved.id, name: saved.name, data: saved });
      const row = response?.data;
      if (!row) throw new Error("The server did not return a saved template.");
      const stored = savedEmailTemplates([row])[0];
      hydrateUserEmailTemplates([stored, ...myTemplates.filter((template) => template.id !== stored.id)]);
      changeTab("mine");
      toast.success("Template saved to My Templates");
      backToLibrary();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save template");
      return false;
    }
  };
  const remove = async (template: EmailTemplateItem) => {
    if (!(await confirmAction('Delete "' + template.name + '"?'))) return;
    try {
      await deleteSetting.mutateAsync(template.id);
      hydrateUserEmailTemplates(myTemplates.filter((item) => item.id !== template.id));
      toast.success("Template deleted");
      backToLibrary();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete template");
    }
  };

  const source = editorId && editorId !== "new"
    ? myTemplates.find((item) => item.id === editorId) ?? globalTemplates.find((item) => item.id === editorId)
    : undefined;
  if (query.isLoading || (editorId && (brandingQuery.isLoading || accountQuery.isLoading || (!source && editorId !== "new" && prebuiltLoading)))) {
    return <div className="flex min-h-[420px] items-center justify-center"><Loader2 className="size-7 animate-spin text-[#6337d8]" /><span className="sr-only">Loading templates</span></div>;
  }
  if (query.isError && !query.data) {
    return <div className="rounded-xl border bg-white p-8 text-center"><p className="font-semibold">Could not load your templates</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()}>Try again</Button></div>;
  }
  if (editorId) {
    if (editorId !== "new" && !source) {
      return <div className="rounded-xl border bg-white p-8 text-center"><p className="font-semibold">Template not found</p><Button variant="outline" className="mt-4" onClick={backToLibrary}>Back to templates</Button></div>;
    }
    return <EmailTemplateEditor
      key={editorId}
      initialTemplate={source}
      defaultStudioName={defaultStudioName}
      branding={branding}
      saving={saveSetting.isPending}
      deleting={deleteSetting.isPending}
      onBack={backToLibrary}
      onSave={(draft) => persist(draft, source?.source === "user" ? source.id : undefined)}
      onDelete={source?.source === "user" ? () => remove(source) : undefined}
    />;
  }

  const allTemplates = tab === "mine" ? myTemplates : globalTemplates;
  const term = search.trim().toLowerCase();
  const filtered = allTemplates.filter((template) => {
    const matches = [template.name, template.subject, template.studioName, template.category, template.galleryCategory, template.language].join(" ").toLowerCase().includes(term);
    return matches && (category === "All" || (template.category || "Gallery Delivery") === category) && (language === "All" || (template.language || "English") === language);
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 12));
  const current = Math.min(page, pages);
  const displayed = filtered.slice((current - 1) * 12, current * 12);
  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold sm:text-[28px]">Email Templates</h1>
          <p className="mt-2 text-sm leading-6 text-[#777]">Create, save and reuse your studio emails for galleries and campaigns.</p>
        </div>
        <Button className="h-11 rounded-lg bg-[#6337d8] px-5 text-white hover:bg-[#542bc2]" onClick={() => openEditor("new")}><PlusCircle className="size-4" /> Create Template</Button>
      </div>
      <div className="mt-8 flex gap-6 border-b border-[#e8e5ee]" aria-label="Template library">
        <button type="button" aria-pressed={tab === "mine"} onClick={() => changeTab("mine")} className={cn("border-b-2 px-1 pb-3 text-sm font-semibold", tab === "mine" ? "border-[#6337d8] text-[#6337d8]" : "border-transparent text-[#777]")}>My Templates <span className="ml-1 text-xs">({myTemplates.length})</span></button>
        <button type="button" aria-pressed={tab === "prebuilt"} onClick={() => changeTab("prebuilt")} className={cn("border-b-2 px-1 pb-3 text-sm font-semibold", tab === "prebuilt" ? "border-[#6337d8] text-[#6337d8]" : "border-transparent text-[#777]")}>Pre-built Templates</button>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#e5e2eb] bg-white px-3 sm:max-w-[350px]">
          <Search className="size-4 shrink-0 text-[#888]" /><Input aria-label="Search templates" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search templates..." className="border-0 px-0 shadow-none focus-visible:ring-0" />
        </div>
        {tab === "prebuilt" && <>
          <select aria-label="Email purpose" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} className="h-11 rounded-lg border bg-white px-3 text-sm"><option value="All">All purposes</option>{EMAIL_TEMPLATE_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="Template language" value={language} onChange={(event) => { setLanguage(event.target.value); setPage(1); }} className="h-11 rounded-lg border bg-white px-3 text-sm"><option value="All">All languages</option>{EMAIL_TEMPLATE_LANGUAGES.map((item) => <option key={item}>{item}</option>)}</select>
        </>}
      </div>
      {tab === "prebuilt" && prebuiltLoading ? (
        <div className="flex min-h-64 items-center justify-center"><Loader2 className="size-6 animate-spin text-[#6337d8]" /></div>
      ) : !allTemplates.length && tab === "mine" ? (
        <div className="mt-6 flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed bg-white px-6 py-10 text-center">
          <span className="grid size-16 place-items-center rounded-full bg-[#f0eaff] text-[#6337d8]"><Mail className="size-8" /></span>
          <h2 className="mt-5 text-xl font-semibold">Create your first template</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-[#777]">Start from scratch or customize a ready-made design. Your saved templates will appear here.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button className="bg-[#6337d8] text-white hover:bg-[#542bc2]" onClick={() => openEditor("new")}>Create Template</Button>
            <Button variant="outline" onClick={() => changeTab("prebuilt")}>Browse Pre-built</Button>
          </div>
        </div>
      ) : !displayed.length ? (
        <div className="mt-6 rounded-xl border bg-white p-10 text-center text-sm text-[#777]">No matching templates. Try another search.</div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {displayed.map((template) => (
            <article key={template.id} className="flex min-w-0 flex-col rounded-xl border border-[#e8e5ee] bg-white p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f0eaff] text-[#6337d8]"><Mail className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="break-words text-[15px] font-semibold">{template.name || "Untitled template"}</h2>
                  <p className="mt-1 text-xs text-[#777]">{template.category || "Gallery Delivery"} ? {template.language || "English"}</p>
                </div>
              </div>
              <div className="mt-4 flex-1 rounded-lg bg-[#f8f7fb] p-4">
                <p className="text-[11px] font-medium text-[#777]">Subject</p>
                <p className="mt-1 line-clamp-2 text-sm font-semibold">{template.subject || "No subject"}</p>
                <p className="mt-2 line-clamp-2 text-xs leading-5 text-[#777]">{template.previewText || template.message}</p>
              </div>
              {tab === "mine" && <p className="mt-3 truncate text-xs text-[#777]">Studio: {resolveTemplateStudioName(template, defaultStudioName) || "Account branding"}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                {tab === "mine" ? <>
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => openEditor(template.id)}><Pencil className="size-4" /> Edit</Button>
                  <Button size="sm" className="flex-1 bg-[#6337d8] text-white hover:bg-[#542bc2]" onClick={() => useTemplate(template)}><Send className="size-4" /> Use Template</Button>
                </> : <Button className="w-full bg-[#6337d8] text-white hover:bg-[#542bc2]" onClick={() => openEditor(template.id)}>Customize &amp; Save</Button>}
              </div>
            </article>
          ))}
        </div>
      )}
      {pages > 1 && <div className="mt-6 flex items-center justify-between gap-2 text-sm text-[#777]"><span>{(current - 1) * 12 + 1}-{Math.min(current * 12, filtered.length)} of {filtered.length}</span><div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={current >= pages} onClick={() => setPage(current + 1)}>Next</Button></div></div>}
    </div>
  );
}

function EmailTemplateEditor({ initialTemplate, defaultStudioName, branding, saving, deleting, onBack, onSave, onDelete }: {
  initialTemplate?: EmailTemplateItem;
  defaultStudioName: string;
  branding: BrandSettings;
  saving: boolean;
  deleting: boolean;
  onBack: () => void;
  onSave: (draft: EmailTemplateItem) => Promise<boolean>;
  onDelete?: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => createEmailTemplateDraft(initialTemplate));
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const { collectionsQuery } = useCollections();
  const homepageQuery = useHomepageSettings().query;
  const profileQuery = useAccount().query;
  const [pickedCollectionId, setPickedCollectionId] = useState("");
  const availableCollections = collectionsQuery.data?.data ?? [];
  const update = (patch: Partial<EmailTemplateItem>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
  };
  const studioName = resolveTemplateStudioName(draft, defaultStudioName);
  const isPrebuilt = initialTemplate?.source === "admin";
  const busy = saving || uploading || deleting;
  const back = async () => {
    if (!dirty || await confirmAction("Discard unsaved changes?")) onBack();
  };
  const uploadImage = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Choose an image file"); return; }
    setUploading(true);
    try { update({ image: imageSrc(await uploadDashboardAsset(file)), showImage: true }); toast.success("Image uploaded"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Image upload failed"); }
    finally { setUploading(false); }
  };
  const buttonColor = draft.useBrandColor !== false ? branding.accentColor || draft.buttonColor || "#6337d8" : draft.buttonColor || "#6337d8";
  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <button type="button" onClick={() => void back()} disabled={busy} className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-[#6337d8]"><ArrowLeft className="size-4" /> Back to templates</button>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="min-w-0"><h1 className="text-2xl font-semibold">{isPrebuilt ? "Customize template" : initialTemplate ? "Edit template" : "Create template"}</h1><p className="mt-2 text-sm text-[#777]">{isPrebuilt ? "Make your own copy. The original stays unchanged." : "Save it once and reuse it whenever you need."}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {onDelete && <Button type="button" variant="outline" className="text-red-600" disabled={busy} onClick={() => void onDelete()}><Trash2 className="size-4" /> Delete</Button>}
          <Button type="button" className="h-11 rounded-lg bg-[#6337d8] px-5 text-white hover:bg-[#542bc2]" disabled={busy} onClick={() => void onSave(draft)}>{saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} {isPrebuilt ? "Save to My Templates" : "Save Template"}</Button>
        </div>
      </div>
      <div className="mt-6 grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="grid min-w-0 gap-5 rounded-xl border border-[#e8e5ee] bg-white p-4 sm:p-6">
          <label className="grid gap-2 text-sm font-semibold">Template name<Input value={draft.name} maxLength={120} onChange={(event) => update({ name: event.target.value })} placeholder="e.g. Wedding gallery delivery" /></label>
          <div className="rounded-lg border border-[#e3dafb] bg-[#faf8ff] p-4">
            <label className="grid gap-2 text-sm font-semibold">Studio / Brand Name<Input value={draft.studioName ?? defaultStudioName} maxLength={120} onChange={(event) => update({ studioName: event.target.value })} placeholder="Your studio name" className="bg-white" /></label>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs leading-5 text-[#777]">Used in the email and the sender name. You can change it for this template only.</p><button type="button" className="text-xs font-semibold text-[#6337d8]" onClick={() => update({ studioName: undefined })}>Use my brand name</button></div>
          </div>
          <label className="grid gap-2 text-sm font-semibold">Subject<Input value={draft.subject} maxLength={180} onChange={(event) => update({ subject: event.target.value })} placeholder="Your gallery is ready!" /></label>
          <label className="grid gap-2 text-sm font-semibold">Email heading<Input value={draft.title} onChange={(event) => update({ title: event.target.value })} placeholder={draft.subject || "Your photos are ready"} /></label>
          <label className="grid gap-2 text-sm font-semibold">Message<Textarea value={draft.message} onChange={(event) => update({ message: event.target.value })} className="min-h-36 resize-y" placeholder="Write your email here..." /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-semibold">Button text<Input value={draft.buttonText} onChange={(event) => update({ buttonText: event.target.value })} /></label>
            <div className="grid gap-2 text-sm font-semibold"><span>Button link</span>
              <SearchableCollectionPicker collections={availableCollections} value={pickedCollectionId} disabled={collectionsQuery.isLoading || homepageQuery.isLoading || profileQuery.isLoading} emptyLabel="Use the current gallery (dynamic)" onChange={(id) => {
                setPickedCollectionId(id);
                const selected = availableCollections.find((item) => item._id === id);
                const site = homepageQuery.data?.data?.slug || profileQuery.data?.data?.username;
                update({ buttonLink: selected && site ? publicCollectionUrl(site, selected.slug || selected._id, window.location.origin) : "Collection URL" });
              }} />
              <Input value={draft.buttonLink} onChange={(event) => { setPickedCollectionId(""); update({ buttonLink: event.target.value }); }} placeholder="Collection URL or https://..." />
              <span className="text-xs font-normal text-[#777]">Choose a gallery, paste a URL, or keep Collection URL to reuse the template.</span>
            </div>
          </div>
          <label className="grid gap-2 text-sm font-semibold">Footer / Sign-off<Textarea value={draft.footerText} onChange={(event) => update({ footerText: event.target.value })} className="min-h-20" placeholder="Thank you, your photography team" /></label>
          <div className="grid gap-2 text-sm font-semibold">
            <span>Hero image (optional)</span>
            <div className="flex flex-wrap items-center gap-3">
              {draft.image && <img src={imageSrc(draft.image)} alt="Template hero" className="h-20 w-28 rounded-lg object-cover" />}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold"><Upload className="size-4" />{uploading ? "Uploading..." : draft.image ? "Replace image" : "Upload image"}<input type="file" className="sr-only" accept="image/*" disabled={busy} onChange={(event) => { void uploadImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
              {draft.image && <button type="button" className="text-xs text-red-600" disabled={busy} onClick={() => update({ image: "" })}>Remove</button>}
            </div>
          </div>
          <details className="rounded-lg border border-[#e8e5ee] p-4">
            <summary className="cursor-pointer text-sm font-semibold">More design options</summary>
            <div className="mt-5 grid gap-4">
              <label className="grid gap-2 text-sm font-semibold">Preview text<Input value={draft.previewText} onChange={(event) => update({ previewText: event.target.value })} /></label>
              <label className="grid gap-2 text-sm font-semibold">Small heading<Input value={draft.eyebrowText ?? ""} onChange={(event) => update({ eyebrowText: event.target.value })} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.showBranding !== false} onChange={(event) => update({ showBranding: event.target.checked })} /> Show studio branding in email</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.showImage !== false} onChange={(event) => update({ showImage: event.target.checked })} /> Show hero image</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.useBrandColor !== false} onChange={(event) => update({ useBrandColor: event.target.checked })} /> Use my brand color</label>
              {draft.useBrandColor === false && <label className="grid gap-2 text-sm font-semibold">Button color<Input type="color" value={draft.buttonColor || "#6337d8"} onChange={(event) => update({ buttonColor: event.target.value })} className="h-10 w-20 p-1" /></label>}
              <label className="grid gap-2 text-sm font-semibold">Email purpose<select value={draft.category || "Gallery Delivery"} onChange={(event) => update({ category: event.target.value })} className="h-10 rounded-md border bg-white px-3 font-normal">{EMAIL_TEMPLATE_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label className="grid gap-2 text-sm font-semibold">Gallery category<select value={draft.galleryCategory || ""} onChange={(event) => update({ galleryCategory: event.target.value || undefined })} className="h-10 rounded-md border bg-white px-3 font-normal"><option value="">General / all gallery types</option>{CLIENT_GALLERY_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
              {draft.galleryCategory === "Custom label" && <label className="grid gap-2 text-sm font-semibold">Custom gallery label<Input value={draft.customGalleryCategoryLabel || ""} onChange={(event) => update({ customGalleryCategoryLabel: event.target.value })} /></label>}
              <label className="grid gap-2 text-sm font-semibold">Language<select value={draft.language || "English"} onChange={(event) => update({ language: event.target.value })} className="h-10 rounded-md border bg-white px-3 font-normal">{EMAIL_TEMPLATE_LANGUAGES.map((item) => <option key={item}>{item}</option>)}</select></label>
              <EmailBlockOrderEditor value={draft.blockOrder?.length ? draft.blockOrder : branding.blockOrder} onChange={(order) => update({ blockOrder: order })} hint="Drag blocks to change the order in the email." />
            </div>
          </details>
          <Button type="button" className="h-11 w-full rounded-lg bg-[#6337d8] text-white hover:bg-[#542bc2]" disabled={busy} onClick={() => void onSave(draft)}>{saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} {isPrebuilt ? "Save to My Templates" : "Save Template"}</Button>
        </section>
        <aside className="min-w-0 rounded-xl border border-[#e8e5ee] bg-[#f5f4f8] p-3 sm:p-5 xl:sticky xl:top-6">
          <h2 className="text-sm font-semibold">Live Preview</h2>
          <p className="mb-4 mt-1 break-words text-xs text-[#777]">From: {studioName || "Your studio"}</p>
          <CampaignPreview html={buildGalleryEmailHtml({
            previewText: draft.previewText, eyebrowText: draft.eyebrowText ?? "Client Gallery",
            title: draft.title || draft.subject || "Your email heading", message: draft.message,
            buttonText: draft.buttonText, buttonLink: draft.buttonLink === "Collection URL" ? "#" : draft.buttonLink,
            buttonColor, footerText: draft.footerText, brandText: studioName,
            logoUrl: imageSrc(branding.logoUrl || branding.brandImageUrl || ""), imageUrl: imageSrc(draft.image),
            showImage: draft.showImage !== false, showBranding: draft.showBranding !== false,
            blockOrder: draft.blockOrder?.length ? draft.blockOrder : branding.blockOrder,
            brandingPosition: draft.brandingPosition ?? branding.brandingPosition,
          })} subject={draft.subject} previewText={draft.previewText} />
        </aside>
      </div>
    </div>
  );
}

function PresetList({ section }: { section: DashboardSection }) {
  const { addPresetDraft, presetItems, selectPreset } = useDashboardStore();

  return (
    <div>
      <div className="flex items-center justify-between gap-6">
        <div>
          <h2 className="text-[28px] font-medium leading-none">
            Gallery Presets
          </h2>
          <p className="mt-4 max-w-[560px] text-sm leading-6 text-[#666]">
            Presets save gallery defaults by user and can be applied when
            creating a gallery.
          </p>
        </div>
        <Link
          href={`/dashboard/${section}/settings/presets/new`}
          className="inline-flex h-10 items-center gap-2 rounded-none bg-[#6337d8] px-7 text-sm font-bold text-white"
          onClick={addPresetDraft}
        >
          <PlusCircle className="size-4" />
          Add Preset
        </Link>
      </div>

      {!presetItems.length ? (
        <div className="mt-12 flex min-h-[420px] flex-col items-center justify-center border bg-[#fafafa] text-center">
          <Wrench className="size-10 text-[#999]" />
          <p className="mt-5 font-bold">No presets yet</p>
          <p className="mt-2 max-w-[360px] text-sm leading-6 text-[#666]">
            Saved presets from your account will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto">
          <div className="min-w-[740px] md:min-w-[820px]">
            <div className="grid grid-cols-[1.6fr_1.2fr_1.2fr_1.3fr_1.1fr_40px] border-b pb-4 text-[11px] font-bold uppercase tracking-widest text-[#777]">
              <span>Name</span>
              <span>Gallery ID</span>
              <span>Photo Sets</span>
              <span>Default Watermark</span>
              <span>Last Updated</span>
              <span />
            </div>
            {presetItems.map((preset) => (
              <Link
                key={preset.id}
                href={`/dashboard/${section}/settings/presets/new`}
                className="grid grid-cols-[1.6fr_1.2fr_1.2fr_1.3fr_1.1fr_40px] items-center border-b py-5 text-left text-sm hover:bg-[#fafafa]"
                onClick={() => selectPreset(preset.id)}
              >
                <span className="font-bold">
                  {preset.name || "Untitled Preset"}
                </span>
                <span className="truncate pr-6 text-[#555]">
                  {preset.collectionId || "-"}
                </span>
                <span className="truncate pr-6 text-[#555]">
                  {preset.general.photoSets || "-"}
                </span>
                <span className="truncate pr-6 text-[#555]">
                  {preset.general.defaultWatermark || "No watermark"}
                </span>
                <span>{preset.updatedAt || "-"}</span>
                <MoreHorizontal className="size-5 text-[#777]" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PresetEditor({ section }: { section: DashboardSection }) {
  const {
    activePresetId,
    addPresetDraft,
    deletePreset,
    presetCollectionId,
    presetFavorite,
    presetGeneral,
    presetDesign,
    presetDownload,
    presetEditorPanel,
    presetName,
    presetSaved,
    savePresetSettings,
    setPresetFavorite,
    setPresetGeneral,
    setPresetDesign,
    setPresetDownload,
    setPresetEditorPanel,
    setPresetCollectionId,
    setPresetName,
    presetStore,
    setPresetStore,
  } = useDashboardStore();
  const { saveSetting, deleteSetting } = useDashboardSettings("preset");
  const [presetDesignPanel, setPresetDesignPanel] = useState<
    "cover" | "typography" | "color" | "grid"
  >("cover");
  useEffect(() => {
    if (!activePresetId) addPresetDraft();
  }, [activePresetId, addPresetDraft]);
  const sideItems = [
    { label: "General", panel: "general", icon: Wrench },
    { label: "Design", panel: "design", icon: Palette },
    { label: "Privacy", panel: "privacy", icon: Lock },
    { label: "Download", panel: "download", icon: Download },
    { label: "Favorite", panel: "favorite", icon: Heart },
    { label: "Store", panel: "store", icon: ShoppingCart },
  ] as const;
  const savePresetToDb = () => {
    const id = activePresetId || `preset-${Date.now()}`;
    const updatedAt = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    savePresetSettings();
    saveSetting.mutate({
      localId: id,
      name: presetName || "Gallery Preset",
      collectionId: presetCollectionId || undefined,
      data: {
        id,
        name: presetName || "Gallery Preset",
        collectionId: presetCollectionId || undefined,
        general: presetGeneral,
        design: presetDesign,
        download: presetDownload,
        favorite: presetFavorite,
        store: presetStore,
        updatedAt,
      },
    });
  };
  const deleteActivePreset = () => {
    if (!activePresetId) return;
    deletePreset(activePresetId);
    deleteSetting.mutate(activePresetId);
  };

  return (
    <div className="-mx-5 -mt-9 md:-mx-5">
      <div className="flex min-h-[72px] flex-col gap-3 border-b border-[#eee] bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <Link href={`/dashboard/${section}/settings/presets`}>
            <ArrowLeft className="size-5 text-[#777]" />
          </Link>
          <Input
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
            className="h-10 min-w-[180px] flex-1 rounded-none border-0 px-0 text-lg font-semibold focus-visible:ring-0 sm:w-[260px] sm:flex-none"
          />
          <Input
            value={presetCollectionId}
            onChange={(event) => setPresetCollectionId(event.target.value)}
            placeholder="Gallery ID (optional)"
            className="h-10 min-w-[180px] flex-1 rounded-none border-0 px-0 text-sm focus-visible:ring-0 sm:w-[230px] sm:flex-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          {presetSaved && (
            <span className="text-sm font-semibold text-[#6337d8]">Saved</span>
          )}
          <Link
            href={`/collection/${encodeURIComponent(presetName || "preset")}/sample-gallery`}
            className="text-sm font-semibold text-[#6337d8]"
          >
            Preview Gallery
          </Link>
          <Button
            className="h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={savePresetToDb}
          >
            Save
          </Button>
          {activePresetId && (
            <button
              className="text-sm font-bold text-red-600"
              onClick={deleteActivePreset}
            >
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="mx-auto grid max-w-[1000px] gap-16 px-5 py-10 md:grid-cols-[220px_1fr]">
        <div className="flex flex-col gap-7">
          {sideItems.map((item) => (
            <button
              key={item.label}
              className={cn(
                "flex items-center gap-6 border-l-2 py-1 pl-6 text-left text-base",
                presetEditorPanel === item.panel
                  ? "border-[#6337d8] font-semibold text-[#111]"
                  : "border-transparent text-[#777]",
              )}
              onClick={() => setPresetEditorPanel(item.panel)}
            >
              <item.icon className="size-5" />
              {item.label}
            </button>
          ))}
        </div>

        {presetEditorPanel === "general" && (
          <PresetGeneralPanel
            general={presetGeneral}
            onChange={setPresetGeneral}
            section={section}
          />
        )}
        {presetEditorPanel === "design" && (
          <div className="grid gap-8 lg:grid-cols-[160px_minmax(0,1fr)]">
            <div className="flex flex-col gap-1 border-r pr-4">
              {(
                [
                  ["cover", PanelTop, "Cover"],
                  ["typography", Bold, "Typography"],
                  ["color", Palette, "Color"],
                  ["grid", LayoutGrid, "Grid"],
                ] as const
              ).map(([panel, Icon, label]) => (
                <button
                  key={panel}
                  className={cn(
                    "flex h-12 items-center gap-3 px-3 text-left text-sm",
                    presetDesignPanel === panel &&
                      "bg-[#f5f5f5] font-bold text-[#6337d8]",
                  )}
                  onClick={() => setPresetDesignPanel(panel)}
                  type="button"
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              ))}
            </div>
            <PresetDesignPanel
              design={presetDesign}
              activePanel={presetDesignPanel}
              onChange={setPresetDesign}
            />
          </div>
        )}
        {presetEditorPanel === "download" && (
          <PresetDownloadPanel
            download={presetDownload}
            onChange={setPresetDownload}
          />
        )}
        {presetEditorPanel === "favorite" && (
          <PresetFavoritePanel
            favorite={presetFavorite}
            onChange={setPresetFavorite}
            onBack={() => setPresetEditorPanel("download")}
            onNext={() => setPresetEditorPanel("store")}
          />
        )}
        {presetEditorPanel === "store" && (
          <PresetStorePanel
            store={presetStore}
            onBack={() => setPresetEditorPanel("favorite")}
            onChange={setPresetStore}
          />
        )}
        {!["general", "design", "download", "favorite", "store"].includes(
          presetEditorPanel,
        ) && (
          <div className="max-w-[560px]">
            <h2 className="text-2xl font-medium capitalize">
              {presetEditorPanel}
            </h2>
            <p className="mt-6 text-sm text-[#666]">
              {presetEditorPanel} settings ready.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingSwitch({
  checked,
  label,
  onCheckedChange,
  text,
}: {
  checked: boolean;
  label: string;
  onCheckedChange: (value: boolean) => void;
  text: string;
}) {
  return (
    <Field>
      <FieldLabel className="font-bold">{label}</FieldLabel>
      <div className="flex items-center gap-3">
        <Switch checked={checked} onCheckedChange={onCheckedChange} />
        <span>{checked ? "On" : "Off"}</span>
      </div>
      <p className="text-sm leading-6 text-[#666]">{text}</p>
    </Field>
  );
}

function SlideshowAdditionalOptions({
  speed,
  autoLoop,
  onChange,
}: {
  speed: "slow" | "regular" | "fast";
  autoLoop: boolean;
  onChange: (value: {
    slideshowSpeed?: "slow" | "regular" | "fast";
    slideshowAutoLoop?: boolean;
  }) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="grid gap-4">
      <button
        type="button"
        className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-[#6337d8]"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        Additional options
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="grid gap-6 border-l-2 border-[#e8e8e8] pl-5">
          <div>
            <p className="text-sm font-bold">Slideshow Speed</p>
            <div className="mt-4 grid gap-4">
              {(["slow", "regular", "fast"] as const).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-3 text-sm capitalize"
                >
                  <input
                    type="radio"
                    name="slideshow-speed"
                    checked={speed === value}
                    onChange={() => onChange({ slideshowSpeed: value })}
                    className="size-5 accent-[#6337d8]"
                  />
                  {value}
                </label>
              ))}
            </div>
          </div>
          <div>
            <p className="text-sm font-bold">Auto Loop</p>
            <div className="mt-3 flex items-center gap-3">
              <Switch
                checked={autoLoop}
                onCheckedChange={(value) =>
                  onChange({ slideshowAutoLoop: value })
                }
              />
              <span>{autoLoop ? "On" : "Off"}</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#666]">
              Restart the slideshow after the last image.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function PresetGeneralPanel({
  general,
  onChange,
  section,
}: {
  general: {
    collectionTags: string;
    photoSets: string;
    defaultWatermark: string;
    emailRegistration: boolean;
    galleryAssist: boolean;
    slideshow: boolean;
    slideshowSpeed: "slow" | "regular" | "fast";
    slideshowAutoLoop: boolean;
    socialSharing: boolean;
    language: string;
  };
  onChange: (value: Partial<typeof general>) => void;
  section: DashboardSection;
}) {
  const { watermarkItems } = useDashboardStore();
  return (
    <div className="max-w-[560px]">
      <h2 className="text-2xl font-medium">General</h2>
      <FieldGroup className="mt-8 gap-12">
        <Field>
          <FieldLabel className="font-bold">Gallery Tags</FieldLabel>
          <Input
            value={general.collectionTags}
            onChange={(event) =>
              onChange({ collectionTags: event.target.value })
            }
            placeholder="Optional"
            className="h-12 rounded-none bg-white px-5"
          />
          <p className="text-sm leading-6 text-[#666]">
            Add tags to categorize different collections e.g. wedding, outdoor,
            summer.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Photo Sets</FieldLabel>
          <Input
            value={general.photoSets}
            onChange={(event) => onChange({ photoSets: event.target.value })}
            placeholder="Featured, Reception, Getting Ready"
            className="h-12 rounded-none bg-white px-5"
          />
          <p className="text-sm leading-6 text-[#666]">
            Separate photo sets by comma. e.g. Featured, Reception, Getting
            Ready
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Default Watermark</FieldLabel>
          <select
            value={general.defaultWatermark}
            onChange={(event) =>
              onChange({ defaultWatermark: event.target.value })
            }
            className="h-12 rounded-none border bg-white px-5"
          >
            <option>No watermark</option>
            {watermarkItems.map((watermark) => (
              <option key={watermark.id} value={watermark.id}>
                {watermark.name}
              </option>
            ))}
          </select>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-sm leading-6 text-[#666]">
              Choose an existing watermark, or create a new one in Settings.
            </p>
            <Link
              href={`/dashboard/${section}/settings/watermark`}
              className="inline-flex h-10 items-center gap-2 border border-[#6337d8] bg-white px-4 text-sm font-semibold text-[#6337d8] transition hover:bg-[#f5f1ff]"
            >
              <PlusCircle className="size-4" />
              Add Watermark
            </Link>
          </div>
        </Field>

        {[
          [
            "Email Registration",
            "emailRegistration",
            "Track email addresses accessing this gallery.",
          ],
          [
            "Gallery Assist",
            "galleryAssist",
            "Add walk-through cards to help visitors use the gallery.",
          ],
          [
            "Slideshow",
            "slideshow",
            "Allow visitors to view the images in their gallery as a slideshow.",
          ],
          [
            "Social Sharing",
            "socialSharing",
            "Allow gallery visitors to share your work to social media.",
          ],
        ].map(([label, key, text]) => {
          const typedKey = key as
            | "emailRegistration"
            | "galleryAssist"
            | "slideshow"
            | "socialSharing";
          return (
            <Field key={key}>
              <FieldLabel className="font-bold">{label}</FieldLabel>
              <div className="flex items-center gap-3">
                <Switch
                  checked={general[typedKey]}
                  onCheckedChange={(value) =>
                    onChange({ [typedKey]: value } as Partial<typeof general>)
                  }
                />
                <span>{general[typedKey] ? "On" : "Off"}</span>
              </div>
              <p className="text-sm leading-6 text-[#666]">{text}</p>
              {key === "slideshow" && general.slideshow && (
                <SlideshowAdditionalOptions
                  speed={general.slideshowSpeed ?? "regular"}
                  autoLoop={general.slideshowAutoLoop ?? true}
                  onChange={onChange}
                />
              )}
            </Field>
          );
        })}

        <Field>
          <FieldLabel className="font-bold">Language</FieldLabel>
          <select
            value={normalizeGalleryLanguage(general.language)}
            onChange={(event) => onChange({ language: event.target.value })}
            className="h-12 rounded-none border bg-white px-5"
          >
            {GALLERY_LANGUAGES.map((language) => (
              <option key={language}>{language}</option>
            ))}
          </select>
          <p className="text-sm leading-6 text-[#666]">
            Choose the language to display these galleries in.
          </p>
        </Field>
      </FieldGroup>
    </div>
  );
}

function PresetFavoritePanel({
  favorite,
  hidePager = false,
  onBack,
  onChange,
  onNext,
}: {
  favorite: {
    favoritePhotos: boolean;
    favoriteNotes: boolean;
    maxFavorites: string;
    description: string;
    autoShareToPrintShop: boolean;
    printShopEmail: string;
  };
  hidePager?: boolean;
  onBack: () => void;
  onChange: (value: Partial<typeof favorite>) => void;
  onNext: () => void;
}) {
  return (
    <div className="max-w-[560px]">
      <h2 className="text-2xl font-medium">Favorite</h2>
      <FieldGroup className="mt-8 gap-12">
        <Field>
          <FieldLabel className="font-bold">Favorite Photos</FieldLabel>
          <div className="flex items-center gap-3">
            <Switch
              checked={favorite.favoritePhotos}
              onCheckedChange={(value) => onChange({ favoritePhotos: value })}
            />
            <span>{favorite.favoritePhotos ? "On" : "Off"}</span>
          </div>
          <p className="text-sm leading-6 text-[#666]">
            Allow visitors to favorite photos. You can review these afterwards
            in Favorite Activity.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Favorite Notes</FieldLabel>
          <div className="flex items-center gap-3">
            <Switch
              checked={favorite.favoriteNotes}
              onCheckedChange={(value) => onChange({ favoriteNotes: value })}
            />
            <span>{favorite.favoriteNotes ? "On" : "Off"}</span>
          </div>
          <p className="text-sm leading-6 text-[#666]">
            Allow clients to add notes to photos they have favorited.
          </p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Max Favorites</FieldLabel>
          <Input
            type="number"
            min="0"
            value={favorite.maxFavorites}
            onChange={(event) => onChange({ maxFavorites: event.target.value })}
            placeholder="Unlimited"
            className="h-12 rounded-none bg-white"
          />
          <p className="text-sm leading-6 text-[#666]">Empty means no max.</p>
        </Field>
        <Field>
          <FieldLabel className="font-bold">Favorite Description</FieldLabel>
          <Textarea
            value={favorite.description}
            onChange={(event) => onChange({ description: event.target.value })}
            placeholder="Tell clients how to use this favorite list."
            className="min-h-28 rounded-none bg-white"
          />
        </Field>
        <Field className="border-t pt-8">
          <FieldLabel className="font-bold">Print Shop Handoff</FieldLabel>
          <div className="flex items-center gap-3">
            <Switch checked={favorite.autoShareToPrintShop} onCheckedChange={(value) => onChange({ autoShareToPrintShop: value })} />
            <span>{favorite.autoShareToPrintShop ? "On" : "Off"}</span>
          </div>
          <p className="text-sm leading-6 text-[#666]">When the client finishes their favorites, send the requested photo numbers and available files to the print shop automatically.</p>
          {favorite.autoShareToPrintShop && (
            <Input type="email" value={favorite.printShopEmail} onChange={(event) => onChange({ printShopEmail: event.target.value })} placeholder="printshop@example.com" className="h-12 rounded-none bg-white" />
          )}
        </Field>
      </FieldGroup>
      {!hidePager && <PresetPager onBack={onBack} onNext={onNext} />}
    </div>
  );
}

function PresetStorePanel({
  onBack,
  onChange,
  store,
}: {
  onBack: () => void;
  onChange: (value: Partial<typeof store>) => void;
  store: {
    storeStatus: boolean;
    priceSheet: string;
    productPreview: boolean;
  };
}) {
  return (
    <PlanFeatureLock feature="store" label="Store">
      <div className="max-w-[560px]">
        <h2 className="text-2xl font-medium">Store</h2>
        <div className="mt-8 bg-[#f5f1ff] p-6">
          <p className="font-bold">Activate Store</p>
          <p className="mt-4 text-sm leading-7 text-[#222]">
            Setup Gallerista Store to start selling prints, digital downloads, and
            more directly from your collections.
          </p>
          <button className="mt-3 text-sm font-semibold text-[#6337d8]">
            Get Started
          </button>
        </div>

        <FieldGroup className="mt-12 gap-12">
          <Field>
            <FieldLabel className="font-bold">Store Status</FieldLabel>
            <div className="flex items-center gap-3">
              <Switch
                checked={store.storeStatus}
                onCheckedChange={(value) => onChange({ storeStatus: value })}
              />
              <span>{store.storeStatus ? "On" : "Off"}</span>
            </div>
            <p className="text-sm leading-6 text-[#666]">
              Allow visitors to purchase products from collections.
            </p>
          </Field>

          <Field>
            <FieldLabel className="font-bold">Price Sheet</FieldLabel>
            <select
              value={store.priceSheet}
              onChange={(event) => onChange({ priceSheet: event.target.value })}
              className="h-12 rounded-none border bg-white px-5"
            >
              <option>My Price Sheet</option>
              <option>Wedding Price Sheet</option>
              <option>Portrait Price Sheet</option>
            </select>
            <p className="text-sm leading-6 text-[#666]">
              Set which products are for sale in galleries. Manage price sheets
              in <span className="text-[#6337d8]">Store</span>
            </p>
          </Field>

          <Field>
            <FieldLabel className="font-bold">
              Personalized Product Preview
            </FieldLabel>
            <div className="flex items-center gap-3">
              <Switch
                checked={store.productPreview}
                onCheckedChange={(value) => onChange({ productPreview: value })}
              />
              <span>{store.productPreview ? "On" : "Off"}</span>
            </div>
            <p className="text-sm leading-6 text-[#666]">
              This feature is only available with a lab price sheet on our next
              generation Store system. Create a new Price Sheet to gain full
              access or select existing price sheet that matches requirements.
            </p>
          </Field>
        </FieldGroup>

        <div className="mt-14">
          <button
            className="inline-flex items-center gap-2 font-semibold"
            onClick={onBack}
          >
            <ArrowLeft className="size-4" />
            Back
          </button>
        </div>
      </div>
    </PlanFeatureLock>
  );
}

function PresetPager({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <div className="mt-14 flex justify-between">
      <button
        className="inline-flex items-center gap-2 font-semibold"
        onClick={onBack}
      >
        <ArrowLeft className="size-4" />
        Back
      </button>
      <button
        className="inline-flex items-center gap-2 font-semibold"
        onClick={onNext}
      >
        Next <ArrowRight className="size-4" />
      </button>
    </div>
  );
}

const typographyOptions = [
  ["Sans", "SANS", "A neutral font"],
  ["Serif", "Serif", "A classic font"],
  ["Modern", "Modern", "A sophisticated font"],
  ["Timeless", "Timeless", "A light and airy font"],
  ["Bold", "BOLD", "A punchy font"],
  ["Subtle", "SUBTLE", "A minimal font"],
] as const;

const colorOptions = [
  ["Light", ["#ffffff", "#f7f7f7", "#303030"]],
  ["Gold", ["#fffdf8", "#f6efe6", "#a99167"]],
  ["Rose", ["#fbf7f6", "#f3eeee", "#a9807c"]],
  ["Terracotta", ["#fbf8f5", "#eee7e1", "#aa7b60"]],
  ["Sand", ["#f5f3f1", "#e8e3df", "#9f8f82"]],
  ["Olive", ["#f3f4f0", "#e9e9e3", "#96977a"]],
] as const;

const collectionPreviewThemeMap = {
  Light: ["#ffffff", "#111111", "#555555"],
  White: ["#ffffff", "#111111", "#555555"],
  Gold: ["#fffdf8", "#2a241b", "#a99167"],
  Rose: ["#fbf7f6", "#2d2020", "#a9807c"],
  Terracotta: ["#fbf8f5", "#352018", "#aa7b60"],
  Sand: ["#f5f3f1", "#2f2924", "#9f8f82"],
  Olive: ["#f3f4f0", "#24261b", "#96977a"],
} as const;

const collectionPreviewTypeMap = {
  Sans: "Arial, sans-serif",
  Serif: "Georgia, serif",
  Modern: "Helvetica, sans-serif",
  Timeless: "Times New Roman, serif",
  Bold: "Arial Black, sans-serif",
  Subtle: "Helvetica, sans-serif",
  Classic: "Georgia, serif",
} as const;

function PresetDesignPanel({
  design,
  activePanel,
  onChange,
  coverImage,
  images = [],
  coverImageLocked,
  imagesHasMore,
  imagesLoadingMore,
  onCoverImageChange,
  onCoverUpload,
  onLoadMoreImages,
}: {
  design: PresetDesignSettings;
  activePanel: "cover" | "typography" | "color" | "grid";
  onChange: (value: Partial<typeof design>) => void;
  coverImage?: string;
  images?: CollectionImageRecord[];
  coverImageLocked?: boolean;
  imagesHasMore?: boolean;
  imagesLoadingMore?: boolean;
  onCoverImageChange?: (image: CollectionImageRecord) => void;
  onCoverUpload?: (files: File[]) => Promise<CollectionImageRecord[]>;
  onLoadMoreImages?: () => void;
}) {
  type UploadedFont = { name: string; url: string; fileName: string; category?: GalleryFontCategory };
  const [fontCategory, setFontCategory] = useState<"All" | GalleryFontCategory | "My Fonts">("All");
  const [fontUploadCategory, setFontUploadCategory] = useState<GalleryFontCategory>("English");
  const [adminCoverTemplates, setAdminCoverTemplates] = useState<
    CustomCoverTemplate[]
  >([]);
  const [fontUploading, setFontUploading] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverFocalOpen, setCoverFocalOpen] = useState(false);
  const [coverPickerPage, setCoverPickerPage] = useState(0);
  const coverPickerPageSize = 20;
  const coverPickerImages = images;
  const coverPickerPageCount = Math.max(1, Math.ceil(coverPickerImages.length / coverPickerPageSize));
  const coverPickerVisible = coverPickerImages.slice(coverPickerPage * coverPickerPageSize, (coverPickerPage + 1) * coverPickerPageSize);
  const fontLibrary = useDashboardSettings<UploadedFont>("branding");
  const uploadedFonts = (fontLibrary.query.data?.data ?? []).filter((item) =>
    item.localId.startsWith("font:"),
  );
  const customCoverAccess = usePlanFeatureAccess("customCover");
  const uploadFonts = async (files: FileList | null, applyToCover = false) => {
    const valid = Array.from(files ?? []).filter((file) =>
      /\.(woff2?|ttf|otf)$/i.test(file.name),
    );
    if (!valid.length) {
      toast.error("Choose WOFF, WOFF2, TTF, or OTF fonts");
      return;
    }
    setFontUploading(true);
    try {
      let firstUploaded: { name: string; url: string } | null = null;
      for (const file of valid) {
        const url = await uploadDashboardAsset(file);
        const name = file.name.replace(/\.[^.]+$/, "");
        if (!firstUploaded) firstUploaded = { name, url };
        await fontLibrary.saveSetting.mutateAsync({
          localId: `font:${crypto.randomUUID()}`,
          name,
          data: { name, url, fileName: file.name, category: fontUploadCategory },
        });
      }
      if (applyToCover && firstUploaded) {
        onChange({ coverFontName: firstUploaded.name, coverFontDataUrl: firstUploaded.url });
      }
      toast.success(
        `${valid.length} font${valid.length === 1 ? "" : "s"} uploaded`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Font upload failed",
      );
    } finally {
      setFontUploading(false);
    }
  };

  useEffect(() => {
    const base = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
    fetch(`${base}/home-cms`)
      .then((response) => response.json())
      .then((payload: { data?: HomeCmsData }) =>
        setAdminCoverTemplates(payload.data?.coverTemplates ?? []),
      )
      .catch(() => setAdminCoverTemplates([]));
  }, []);

  const updateFocalFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === "pointermove" && event.buttons !== 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100));
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    onChange({ coverFocalX: x, coverFocalY: y });
  };

  const coverFontPicker = (
    <CoverFontSelector
      fontName={design.coverFontName}
      fontUrl={design.coverFontDataUrl}
      galleryFontName={design.customFontName || design.typography}
      uploadedFonts={uploadedFonts}
      uploadCategory={fontUploadCategory}
      onUploadCategoryChange={setFontUploadCategory}
      onFontChange={(name, url) => onChange({ coverFontName: name, coverFontDataUrl: url })}
      onFontUpload={(files) => uploadFonts(files, true)}
      uploading={fontUploading}
    />
  );

  return (
    <div className="min-w-0 border bg-white p-7">
      {design.coverFontName && design.coverFontDataUrl && (
        <style>{`@font-face{font-family:"${design.coverFontName.replace(/["\\]/g, "")}";src:url("${design.coverFontDataUrl.replace(/["\\]/g, "")}");font-display:swap;}`}</style>
      )}
      {activePanel === "cover" && (
        <>
          <h2 className="text-2xl font-medium">Cover</h2>
          {onCoverImageChange && <OptionSection title="Cover Photo">
            <div className="mb-4 flex flex-wrap gap-3">
              <Button type="button" variant="outline" className="rounded-none" disabled={coverImageLocked} onClick={() => { setCoverPickerPage(0); setCoverPickerOpen(true); }}>
                <Images data-icon="inline-start" /> Change cover photo
              </Button>
              {coverImage && design.coverMediaType !== "video" && <Button type="button" variant="outline" className="rounded-none" onClick={() => setCoverFocalOpen(true)}>Change focal point</Button>}
            </div>
            <div className="overflow-hidden border bg-muted">
              {coverImage ? (
                <CoverPreview
                  design={design}
                  image={imageSrc(coverImage)}
                  mediaType={design.coverMediaType}
                  className="aspect-video min-h-0 w-full"
                />
              ) : (
                <div className="grid aspect-video place-items-center text-sm text-muted-foreground">
                  No cover photo selected
                </div>
              )}
            </div>
            <Dialog open={coverPickerOpen} onOpenChange={setCoverPickerOpen}>
              <DialogContent className="max-h-[90dvh] overflow-hidden rounded-none sm:max-w-[920px]">
                <DialogHeader>
                  <DialogTitle>Change cover photo</DialogTitle>
                  <DialogDescription>
                    Upload or choose a photo or video. Videos play automatically as animated covers.
                  </DialogDescription>
                </DialogHeader>
                <ScrollArea className="max-h-[65dvh] pr-3">
                  {onCoverUpload && (
                    <div className="mb-5 border border-dashed border-[#cfcfcf] bg-[#fafafa] p-5 text-center">
                      <label className={cn(
                        "inline-flex h-10 cursor-pointer items-center gap-2 bg-[#6337d8] px-5 text-sm font-bold text-white hover:bg-[#542bc2]",
                        coverUploading && "pointer-events-none opacity-60",
                      )}>
                        {coverUploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                        {coverUploading ? "Uploading..." : "Upload cover media"}
                        <input
                          type="file"
                          accept="image/*,video/mp4,video/webm,video/quicktime"
                          multiple
                          className="sr-only"
                          disabled={coverUploading}
                          onChange={async (event) => {
                            const files = Array.from(event.target.files ?? []);
                            event.target.value = "";
                            if (!files.length) return;
                            setCoverUploading(true);
                            try {
                              const uploaded = await onCoverUpload(files);
                              const first = uploaded[0];
                              if (!first) throw new Error("Cover upload failed");
                              onCoverImageChange?.(first);
                              setCoverPickerOpen(false);
                              toast.success(
                                uploaded.length === 1
                                  ? "Cover media uploaded"
                                  : `${uploaded.length} media files uploaded; the first one is now the cover`,
                              );
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "Cover upload failed");
                            } finally {
                              setCoverUploading(false);
                            }
                          }}
                        />
                      </label>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {coverPickerVisible.map((image) => {
                        const selected = imageSrc(image.url) === imageSrc(coverImage || "");
                        return (
                          <button
                            key={image._id}
                            type="button"
                            aria-label={`Use ${imageDisplayName(image, "photo")} as cover`}
                            aria-pressed={selected}
                            className={cn(
                              "group relative overflow-hidden border-2 bg-muted text-left outline-none transition focus-visible:ring-2 focus-visible:ring-ring",
                              selected ? "border-[#6337d8]" : "border-transparent hover:border-foreground/30",
                            )}
                            onClick={() => {
                              onCoverImageChange(image);
                              setCoverPickerOpen(false);
                            }}
                          >
                            {image.mediaType === "video" ? (
                              <span className="relative block">
                                <video src={imageSrc(image.url)} className="aspect-square w-full object-cover" muted preload="metadata" />
                                <span className="absolute inset-0 grid place-items-center bg-black/15 text-white"><Play className="size-8 fill-current" /></span>
                              </span>
                            ) : (
                              <FallbackImage
                                src={imageSrc(image.thumbnailUrl || image.url)}
                                fallbackSrc={imageSrc(image.url)}
                                alt=""
                                className="aspect-square w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              />
                            )}
                            {selected && (
                              <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-[#6337d8] text-white shadow-md">
                                <Check className="size-4" />
                                <span className="sr-only">Current cover</span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                  <div className="flex items-center justify-between gap-3 py-5">
                    <Button type="button" variant="outline" disabled={coverPickerPage <= 0} onClick={() => setCoverPickerPage((page) => Math.max(0, page - 1))}>Previous</Button>
                    <span className="text-xs text-[#777]">Page {coverPickerPage + 1} of {coverPickerPageCount}{imagesHasMore ? "+" : ""}</span>
                    <Button type="button" variant="outline" disabled={imagesLoadingMore || (coverPickerPage >= coverPickerPageCount - 1 && !imagesHasMore)} onClick={() => { if (coverPickerPage < coverPickerPageCount - 1) setCoverPickerPage((page) => page + 1); else if (imagesHasMore) { onLoadMoreImages?.(); setCoverPickerPage((page) => page + 1); } }}>
                      {imagesLoadingMore && <Loader2 data-icon="inline-start" className="animate-spin" />}Next
                    </Button>
                  </div>
                </ScrollArea>
              </DialogContent>
            </Dialog>
          </OptionSection>}
          <OptionSection title="Cover Text Font">
            <PlanFeatureLock feature="advancedDesign" label="Advanced design">
              {coverFontPicker}
            </PlanFeatureLock>
          </OptionSection>
          <OptionSection title="Animated Cover Studio">
            <CoverAnimationStudio design={design} onChange={onChange} />
          </OptionSection>
          <OptionSection title="Motion & Logo Reveal">
            <div className="grid gap-5">
              <label className="flex items-center justify-between gap-4 border bg-[#fafafa] p-4 text-sm font-bold">
                <span><span className="block">Animated logo reveal</span><span className="mt-1 block text-xs font-normal leading-5 text-[#777]">Show your branding before the gallery appears, with reduced-motion support.</span></span>
                <Switch checked={Boolean(design.logoRevealEnabled)} onCheckedChange={(value) => onChange({ logoRevealEnabled: value })} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel className="font-bold">Reveal style</FieldLabel>
                  <select value={design.logoRevealStyle || "scale"} onChange={(event) => onChange({ logoRevealStyle: event.target.value as NonNullable<typeof design.logoRevealStyle> })} className="mt-2 h-11 w-full border bg-white px-3 text-sm">
                    <option value="fade">Soft fade</option><option value="scale">Cinematic scale</option><option value="slide">Editorial slide</option><option value="blur">Focus reveal</option><option value="shutter">Shutter reveal</option>
                  </select>
                </Field>
                <Field>
                  <FieldLabel className="font-bold">Reveal duration</FieldLabel>
                  <select value={design.logoRevealDurationMs || 1800} onChange={(event) => onChange({ logoRevealDurationMs: Number(event.target.value) })} className="mt-2 h-11 w-full border bg-white px-3 text-sm">
                    <option value={1000}>1.0 sec</option><option value={1500}>1.5 sec</option><option value={1800}>1.8 sec</option><option value={2500}>2.5 sec</option><option value={3200}>3.2 sec</option>
                  </select>
                </Field>
              </div>
              <label className="flex items-center justify-between gap-4 border p-4 text-sm font-bold">
                <span><span className="block">Only once per browser session</span><span className="mt-1 block text-xs font-normal text-[#777]">Avoid replaying the intro every time a client opens another photo.</span></span>
                <Switch checked={design.logoRevealOncePerSession !== false} onCheckedChange={(value) => onChange({ logoRevealOncePerSession: value })} />
              </label>
              <Field>
                <FieldLabel className="font-bold">Cover entrance motion</FieldLabel>
                <select value={design.coverMotion || "slow-zoom"} onChange={(event) => onChange({ coverMotion: event.target.value as NonNullable<typeof design.coverMotion> })} className="mt-2 h-11 w-full border bg-white px-3 text-sm">
                  <option value="none">None</option><option value="fade">Fade in</option><option value="slow-zoom">Slow cinematic zoom</option><option value="rise">Rise in</option>
                </select>
              </Field>
            </div>
          </OptionSection>
          <OptionSection title="Cover Text">
            <FieldGroup className="gap-5">
              {(
                [
                  ["Small Title", "coverSmallTitle", "showCoverSmallTitle"],
                  ["Title", "coverTitle", "showCoverTitle"],
                  ["Date", "coverDate", "showCoverDate"],
                  ["Button", "coverButtonText", "showCoverButton"],
                ] as const
              ).map(([label, key, toggle]) => {
                const selectedCoverDate =
                  key === "coverDate"
                    ? parseDisplayDate(design.coverDate)
                    : undefined;

                return (
                  <Field key={key}>
                    <div className="flex items-center gap-3">
                      <Checkbox
                        checked={design[toggle]}
                        onCheckedChange={(value) =>
                          onChange({ [toggle]: Boolean(value) } as Partial<
                            typeof design
                          >)
                        }
                      />
                      <FieldLabel className="font-bold">{label}</FieldLabel>
                    </div>
                    {key === "coverDate" ? (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            className={cn(
                              "mt-2 h-11 w-full justify-between rounded-none bg-white px-3 text-left font-normal",
                              !design.coverDate && "text-[#777]",
                            )}
                          >
                            {design.coverDate || "Select date"}
                            <CalendarIcon data-icon="inline-end" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          className="w-auto rounded-none p-0"
                          align="start"
                        >
                          <Calendar
                            mode="single"
                            selected={selectedCoverDate}
                            onSelect={(date) =>
                              onChange({
                                coverDate: date ? format(date, "PPP") : "",
                              })
                            }
                          />
                        </PopoverContent>
                      </Popover>
                    ) : (
                      <Input
                        value={design[key]}
                        onChange={(event) =>
                          onChange({ [key]: event.target.value } as Partial<
                            typeof design
                          >)
                        }
                        className="mt-2 h-11 rounded-none bg-white"
                      />
                    )}
                  </Field>
                );
              })}
            </FieldGroup>
          </OptionSection>
          <p className="mt-10 text-sm font-bold">Cover</p>
          <PlanFeatureNotice
            feature="customCover"
            label="Custom cover templates"
          />
          <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-8">
            {adminCoverTemplates.map((template) => (
              <button
                key={template.id}
                className={cn(
                  "relative text-center",
                  customCoverAccess.locked && "cursor-not-allowed opacity-45",
                )}
                disabled={customCoverAccess.locked}
                onClick={() =>
                  onChange({
                    cover: `custom:${template.id}`,
                    customCoverTemplate: template,
                  } as Partial<typeof design>)
                }
                type="button"
              >
                <span
                  className={cn(
                    "block border p-1",
                    design.cover === `custom:${template.id}` &&
                      "border-[#6337d8] ring-1 ring-[#6337d8]",
                  )}
                >
                  <span className="relative block aspect-[1.45] overflow-hidden bg-white">
                    <CoverPreview
                      design={{
                        ...design,
                        cover: `custom:${template.id}`,
                        customCoverTemplate: template,
                      }}
                      compact
                      className="min-h-0"
                    />
                  </span>
                </span>
                <span className="mt-3 block text-sm">{template.name}</span>
              </button>
            ))}
            {coverOptions.map(([name]) => (
              <button
                key={name}
                className="text-center"
                onClick={() => onChange({ cover: name })}
                type="button"
              >
                <span
                  className={cn(
                    "block border p-1",
                    design.cover === name &&
                      "border-[#6337d8] ring-1 ring-[#6337d8]",
                  )}
                >
                  <span className="relative block aspect-[1.45] overflow-hidden bg-white">
                    <CoverPreview
                      design={{ ...design, cover: name }}
                      compact
                      className="min-h-0"
                    />
                  </span>
                </span>
                <span className="mt-3 block text-sm">{name}</span>
              </button>
            ))}
          </div>
          <Dialog open={coverFocalOpen} onOpenChange={setCoverFocalOpen}>
            <DialogContent className="max-h-[96dvh] overflow-y-auto rounded-none sm:max-w-[1180px]">
              <DialogHeader>
                <DialogTitle>Change focal point</DialogTitle>
                <DialogDescription>Drag the focal marker on the full photo. The public collection keeps this point in focus across desktop and mobile cover sizes.</DialogDescription>
              </DialogHeader>
              <div className="flex max-h-[74dvh] w-full items-center justify-center overflow-hidden bg-black/95 p-2 sm:p-4">
                <div className="relative w-fit max-w-full cursor-crosshair touch-none select-none" onPointerDown={updateFocalFromPointer} onPointerMove={updateFocalFromPointer}>
                  {coverImage && <img src={imageSrc(coverImage)} alt="Cover focal preview" className="pointer-events-none block h-auto max-h-[68dvh] w-auto max-w-full select-none" />}
                  <span className="pointer-events-none absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/35 shadow-xl" style={{ left: `${design.coverFocalX ?? 50}%`, top: `${design.coverFocalY ?? 50}%` }}>
                    <span className="absolute left-1/2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                  </span>
                </div>
              </div>
              <DialogFooter className="gap-2 sm:justify-between">
                <Button type="button" variant="outline" onClick={() => onChange({ coverFocalX: 50, coverFocalY: 50 })}>Center focal point</Button>
                <Button type="button" onClick={() => setCoverFocalOpen(false)}>Done</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}

      {activePanel === "typography" && (
        <PlanFeatureLock feature="advancedDesign" label="Advanced design">
          <h2 className="text-2xl font-medium">Typography</h2>
          <p className="mt-3 text-sm leading-6 text-[#666]">Choose fonts by writing system. The main choice styles the whole gallery, and you can override only the cover-photo text below.</p>
          <div className="mt-6 border bg-[#fafafa] p-4">
            <h3 className="font-bold">Cover Photo Font</h3>
            <div className="mt-3">{coverFontPicker}</div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {(["All", ...GALLERY_FONT_CATEGORIES, "My Fonts"] as const).map((category) => (
              <button key={category} type="button" onClick={() => setFontCategory(category)} className={cn("h-9 border px-3 text-xs font-bold transition", fontCategory === category ? "border-[#6337d8] bg-[#f1ecff] text-[#6337d8]" : "bg-white text-[#555] hover:border-[#aaa]")}>{category}</button>
            ))}
          </div>
          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {uploadedFonts
              .filter((font) => fontCategory === "All" || fontCategory === "My Fonts" || (font.data.category ?? "English") === fontCategory)
              .map((font) => (
              <button
                key={font.localId}
                className="text-center"
                onClick={() =>
                  onChange({
                    typography: "Custom",
                    customFontName: font.data.name,
                    customFontDataUrl: font.data.url,
                  } as Partial<typeof design>)
                }
                type="button"
              >
                <span
                  className={cn(
                    "block border p-8 text-left",
                    design.customFontDataUrl === font.data.url &&
                      "border-[#6337d8] ring-1 ring-[#6337d8]",
                  )}
                >
                  <style>{`@font-face{font-family:"${font.data.name.replace(/"/g, "")}";src:url("${font.data.url}");font-display:swap;}`}</style>
                  <span
                    className="block truncate text-xl"
                    style={{
                      fontFamily: `"${font.data.name.replace(/"/g, "")}", serif`,
                    }}
                  >
                    Aa {font.data.name}
                  </span>
                  <span className="mt-3 block text-xs text-[#555]">
                    Saved font {" \u00B7 "} {font.data.category ?? "English"}
                  </span>
                </span>
                <span className="mt-3 block truncate text-sm">
                  {font.data.name}
                </span>
              </button>
            ))}
            {fontCategory !== "My Fonts" && GALLERY_FONT_OPTIONS
              .filter((font) => fontCategory === "All" || font.categories.includes(fontCategory as GalleryFontCategory))
              .map((font) => (
                <button key={`builtin-${font.name}`} className="text-center" type="button" onClick={() => onChange({ typography: "Custom", customFontName: font.name, customFontDataUrl: "" } as Partial<typeof design>)}>
                  <span className={cn("block border p-8 text-left", design.customFontName === font.name && !design.customFontDataUrl && "border-[#6337d8] ring-1 ring-[#6337d8]")}>
                    <span className="block text-xl" dir={font.categories.includes("Arabic") && (fontCategory === "Arabic" || font.categories.length === 1) ? "rtl" : "ltr"} style={{ fontFamily: resolveGalleryFontFamily(font.name, "sans-serif") }}>
                      {galleryFontSample(fontCategory === "All" ? font.categories[0] : fontCategory as GalleryFontCategory)}
                    </span>
                    <span className="mt-3 block text-xs text-[#555]">{font.categories.join(" \u00B7 ")}</span>
                  </span>
                  <span className="mt-3 block text-sm">{font.name}</span>
                </button>
              ))}
            {fontCategory === "All" && typographyOptions.map(([name, sample, desc]) => (
              <button
                key={name}
                className="text-center"
                onClick={() =>
                  onChange({
                    typography: name,
                    customFontName: "",
                    customFontDataUrl: "",
                  } as Partial<typeof design>)
                }
                type="button"
              >
                <span
                  className={cn(
                    "block border p-8 text-left",
                    design.typography === name &&
                      "border-[#6337d8] ring-1 ring-[#6337d8]",
                  )}
                >
                  <span className="block text-xl tracking-widest">
                    {sample}
                  </span>
                  <span className="mt-3 block text-sm text-[#555]">{desc}</span>
                </span>
                <span className="mt-3 block text-sm">{name}</span>
              </button>
            ))}
          </div>
          <div className="mt-8 border bg-[#fafafa] p-5">
            <p className="font-bold">Your Font Library</p>
            <p className="mt-2 text-sm text-[#666]">
              Upload many once. Choose any saved font later and keep it grouped by writing system.
            </p>
            <label className="mt-4 block max-w-[260px] text-xs font-bold uppercase tracking-[0.12em] text-[#777]">
              Font category
              <select value={fontUploadCategory} onChange={(event) => setFontUploadCategory(event.target.value as GalleryFontCategory)} className="mt-2 h-10 w-full border bg-white px-3 text-sm font-normal normal-case tracking-normal text-[#222]">
                {GALLERY_FONT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 bg-[#111] px-4 text-sm font-bold text-white">
              {fontUploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              {fontUploading ? "Uploading..." : "Upload Fonts"}
              <input
                type="file"
                multiple
                accept=".woff,.woff2,.ttf,.otf,font/*"
                className="hidden"
                disabled={fontUploading}
                onChange={(event) => {
                  void uploadFonts(event.target.files);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {design.customFontName && (
              <button
                className="ml-3 h-10 border bg-white px-4 text-sm font-bold"
                onClick={() =>
                  onChange({
                    typography: "Classic",
                    customFontName: "",
                    customFontDataUrl: "",
                  } as Partial<typeof design>)
                }
                type="button"
              >
                Remove
              </button>
            )}
          </div>
          <OptionSection title="Font Sizes & Colors">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {([
                ["Cover small title", "coverSmallTitleFontSizePx", "coverSmallTitleColor", 8, 48, 12, "#ffffff"],
                ["Cover title", "coverTitleFontSizePx", "coverTitleColor", 16, 120, 60, "#ffffff"],
                ["Cover date", "coverDateFontSizePx", "coverDateColor", 8, 48, 14, "#ffffff"],
                ["Cover button", "coverButtonFontSizePx", "coverButtonColor", 8, 32, 12, "#ffffff"],
                ["Gallery title", "galleryTitleFontSizePx", "galleryTitleColor", 10, 48, 16, "#202326"],
                ["Gallery navigation", "galleryNavigationFontSizePx", "galleryNavigationColor", 8, 32, 12, "#6b7280"],
              ] as const).map(([label, sizeKey, colorKey, min, max, fallback, fallbackColor]) => (
                <Field key={sizeKey}>
                  <FieldLabel className="font-bold">{label}</FieldLabel>
                  <div className="mt-2 grid grid-cols-[minmax(0,1fr)_54px] gap-2">
                    <div className="relative">
                      <Input type="number" min={min} max={max} value={design[sizeKey] ?? fallback}
                        onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) onChange({ [sizeKey]: value } as Partial<typeof design>); }}
                        onBlur={(event) => { const value = Number(event.target.value); onChange({ [sizeKey]: Math.min(max, Math.max(min, value || fallback)) } as Partial<typeof design>); }}
                        className="h-11 rounded-none bg-white pr-10" />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#777]">px</span>
                    </div>
                    <input type="color" value={design[colorKey] || design.textColor || fallbackColor}
                      onChange={(event) => onChange({ [colorKey]: event.target.value } as Partial<typeof design>)}
                      className="h-11 w-full cursor-pointer border bg-white p-1" aria-label={`${label} color`} title={`${label} color`} />
                  </div>
                </Field>
              ))}
            </div>
            <p className="mt-3 text-xs text-[#777]">Each color swatch controls that exact text in the editor preview and on the public collection.</p>
          </OptionSection>
        </PlanFeatureLock>
      )}

      {activePanel === "color" && (
        <PlanFeatureLock feature="advancedDesign" label="Advanced design">
          <h2 className="text-2xl font-medium">Color</h2>
          <OptionSection title="Individual Text Colors">
            <div className="grid gap-4 sm:grid-cols-2">
              {([
                ["Cover small title", "coverSmallTitleColor", "#ffffff"],
                ["Cover title", "coverTitleColor", "#ffffff"],
                ["Cover date", "coverDateColor", "#ffffff"],
                ["Cover button", "coverButtonColor", "#ffffff"],
                ["Gallery title", "galleryTitleColor", "#202326"],
                ["Gallery navigation", "galleryNavigationColor", "#6b7280"],
              ] as const).map(([label, key, fallback]) => (
                <Field key={key}>
                  <FieldLabel className="font-bold">{label}</FieldLabel>
                  <div className="mt-2 flex items-center gap-2">
                    <input type="color" value={design[key] || design.textColor || fallback}
                      onChange={(event) => onChange({ [key]: event.target.value } as Partial<typeof design>)}
                      className="h-11 w-14 cursor-pointer border bg-white p-1" aria-label={`${label} color`} />
                    <Input value={design[key] || design.textColor || fallback}
                      onChange={(event) => onChange({ [key]: event.target.value } as Partial<typeof design>)}
                      className="h-11 rounded-none bg-white font-mono" placeholder={fallback} />
                  </div>
                </Field>
              ))}
            </div>
            <p className="mt-3 text-xs text-[#777]">These are saved with the Collection design and render with the same colors on the public gallery.</p>
          </OptionSection>
          <div className="mt-8 grid grid-cols-2 gap-3">
            {colorOptions.map(([name, colors]) => (
              <button
                key={name}
                className="text-center"
                onClick={() => onChange({ color: name })}
                type="button"
              >
                <span
                  className={cn(
                    "flex h-[118px] items-center justify-center gap-2 border",
                    design.color === name &&
                      "border-[#6337d8] ring-1 ring-[#6337d8]",
                  )}
                >
                  {colors.map((color) => (
                    <span
                      key={color}
                      className="size-10 rounded-full border"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="mt-3 block text-sm">{name}</span>
              </button>
            ))}
          </div>
        </PlanFeatureLock>
      )}

      {activePanel === "grid" && (
        <PlanFeatureLock feature="layouts" label="Layouts">
          <h2 className="text-2xl font-medium">Gallery Layout</h2>
          <OptionSection title="Layout Style">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ["Vertical", "Masonry"],
                ["Horizontal", "Classic"],
                ["Art", "Fine Art"],
                ["Custom", "Custom"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onChange({ gridStyle: value })}
                  className={cn(
                    "border px-2 py-4 text-sm font-semibold transition",
                    design.gridStyle === value
                      ? "border-[#6337d8] bg-[#f5f1ff] text-[#6337d8]"
                      : "bg-white hover:border-[#999]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </OptionSection>
          <OptionSection title="Photo Size">
            <div className="grid grid-cols-3 gap-2">
              {(["Regular", "Large", "Extra Large"] as const).map((value) => (
                <button key={value} type="button" onClick={() => onChange({ thumbnailSize: value })} className={cn("border px-2 py-3 text-xs font-bold transition", design.thumbnailSize === value ? "border-[#6337d8] bg-[#f5f1ff] text-[#6337d8]" : "bg-white hover:border-[#999]")}>
                  {value}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-5 text-[#777]">Regular masonry uses up to 5 columns on desktop. Large uses up to 4 columns, and Extra Large uses 2. Custom layout lets you choose an exact desktop column count.</p>
          </OptionSection>
          {design.gridStyle === "Custom" && (
            <OptionSection title="Custom Layout Controls">
              <div className="grid gap-4">
                <Field>
                  <FieldLabel className="font-bold">Desktop columns</FieldLabel>
                  <select value={design.gridColumns ?? 4} onChange={(event) => onChange({ gridColumns: Number(event.target.value) as 2 | 3 | 4 | 5 | 6 })} className="mt-2 h-11 w-full border bg-white px-3 text-sm">
                    {[2, 3, 4, 5, 6].map((columns) => <option key={columns} value={columns}>{columns} columns</option>)}
                  </select>
                </Field>
                <Field>
                  <FieldLabel className="font-bold">Photo shape</FieldLabel>
                  <select value={design.customAspectRatio ?? "natural"} onChange={(event) => onChange({ customAspectRatio: event.target.value as "natural" | "square" | "portrait" | "landscape" })} className="mt-2 h-11 w-full border bg-white px-3 text-sm">
                    <option value="natural">Natural proportions</option><option value="square">Square</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                  </select>
                </Field>
                <Field>
                  <div className="flex items-center justify-between"><FieldLabel className="font-bold">Exact spacing</FieldLabel><span className="text-xs text-[#777]">{design.gridSpacingPx ?? 4}px</span></div>
                  <input type="range" min={0} max={40} step={1} value={design.gridSpacingPx ?? 4} onChange={(event) => onChange({ gridSpacingPx: Number(event.target.value) })} className="mt-3 w-full" />
                </Field>
              </div>
            </OptionSection>
          )}
          <OptionSection title="Grid Spacing">
            <TwoOption
              value={design.gridSpacing}
              a="Regular"
              b="Large"
              onPick={(value) =>
                onChange({ gridSpacing: value as "Regular" | "Large" })
              }
            />
          </OptionSection>
          <OptionSection title="Navigation Style">
            <TwoOption
              value={design.navigationStyle}
              a="Icon Only"
              b="Icon & Text"
              onPick={(value) =>
                onChange({
                  navigationStyle: value as "Icon Only" | "Icon & Text",
                })
              }
            />
          </OptionSection>
        </PlanFeatureLock>
      )}
    </div>
  );
}

function CollectionPreviewParallaxImage({
  src,
  fallbackSrc,
  className,
  enabled,
  strength,
  scrollRoot,
}: {
  src: string;
  fallbackSrc?: string;
  className?: string;
  enabled: boolean;
  strength: number;
  scrollRoot: { current: HTMLElement | null };
}) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const image = imageRef.current;
    const frame = frameRef.current;
    if (!image || !frame) return;
    if (!enabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      image.style.transform = "";
      image.style.willChange = "";
      return;
    }

    let raf = 0;
    const amount = Math.min(80, Math.max(12, Number(strength) || 36));
    const update = () => {
      raf = 0;
      const rect = frame.getBoundingClientRect();
      const rootRect = scrollRoot.current?.getBoundingClientRect();
      const top = rootRect?.top ?? 0;
      const height = Math.max(1, rootRect?.height ?? window.innerHeight);
      const center = top + height / 2;
      const progress = Math.min(1, Math.max(-1, (rect.top + rect.height / 2 - center) / (height * 0.55)));
      const y = -progress * amount;
      image.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(1.12)`;
    };
    const requestUpdate = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    image.style.willChange = "transform";
    image.style.transformOrigin = "center center";
    update();
    const root = scrollRoot.current;
    root?.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      root?.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      image.style.transform = "";
      image.style.willChange = "";
    };
  }, [enabled, scrollRoot, strength]);

  return (
    <span ref={frameRef} className={cn("relative block w-full", (enabled || className?.includes("h-full")) && "overflow-hidden", className?.includes("h-full") && "h-full")}>
      <FallbackImage ref={imageRef} src={src} fallbackSrc={fallbackSrc} alt="" loading="lazy" decoding="async" className={className} />
    </span>
  );
}

function CollectionDesignLivePreview({
  design,
  collectionName,
  eventDate,
  coverImage,
  images,
  sets,
  favoriteEnabled,
  storeEnabled,
  branding,
}: {
  design: PresetDesignSettings;
  collectionName: string;
  eventDate: string;
  coverImage?: string;
  images: CollectionImageRecord[];
  sets: { id: string; name: string }[];
  favoriteEnabled: boolean;
  storeEnabled: boolean;
  branding?: Partial<BrandSettings>;
}) {
  const previewImages = images.length ? images.slice(0, 12) : [];
  const firstSets = sets.slice(0, 5);
  const masonryGapPx = design.gridStyle === "Custom"
    ? Math.min(40, Math.max(0, Number(design.gridSpacingPx ?? 4)))
    : design.gridSpacing === "Large" ? 20 : 4;
  const photoGridDensity = galleryGridDensity(design.thumbnailSize);
  const masonryColumns = photoGridDensity.editorMasonryColumns;
  const customColumns = design.gridColumns === 2 ? "grid-cols-2"
    : design.gridColumns === 3 ? "grid-cols-3"
      : design.gridColumns === 5 ? "grid-cols-5"
        : design.gridColumns === 6 ? "grid-cols-6" : "grid-cols-4";
  const customAspect = design.customAspectRatio === "portrait" ? "aspect-[4/5]"
    : design.customAspectRatio === "landscape" ? "aspect-[3/2]"
      : design.customAspectRatio === "square" ? "aspect-square" : "";
  const layoutLabel =
    design.gridStyle === "Art"
      ? "Fine Art Gallery"
      : design.gridStyle === "Horizontal"
        ? "Classic Gallery"
        : design.gridStyle === "Custom" ? "Custom Gallery" : "Masonry Gallery";
  const coverMediaType = images.find(
    (image) => imageSrc(image.url) === imageSrc(coverImage),
  )?.mediaType ?? design.coverMediaType;
  const [bg, fg, accent] =
    collectionPreviewThemeMap[
      design.color as keyof typeof collectionPreviewThemeMap
    ] ?? collectionPreviewThemeMap.Rose;
  const fallbackFontFamily =
    collectionPreviewTypeMap[
      design.typography as keyof typeof collectionPreviewTypeMap
    ] ?? collectionPreviewTypeMap.Classic;
  const customFontName = design.customFontName?.trim();
  const fontFamily = resolveGalleryFontFamily(customFontName, fallbackFontFamily, Boolean(design.customFontDataUrl));
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">(
    "desktop",
  );
  const isMobilePreview = previewDevice === "mobile";
  const navigationWithText = design.navigationStyle === "Icon & Text";
  const previewScrollRef = useRef<HTMLElement | null>(null);
  const previewTiles = previewImages.length
    ? previewImages.map((image, index) => (
        <div
          key={image._id}
          className={cn(
            "w-full min-w-0 overflow-hidden bg-[#ececec]",
            design.gridStyle === "Art" && !isMobilePreview && index % 7 === 0 && "col-span-2 row-span-2",
            design.gridStyle === "Custom" && customAspect,
          )}
          style={design.gridStyle === "Vertical" ? {
            aspectRatio: Number(image.width) > 0 && Number(image.height) > 0
              ? `${image.width} / ${image.height}`
              : index % 3 === 0 ? "4 / 5" : index % 3 === 1 ? "3 / 2" : "1 / 1",
          } : undefined}
        >
          {image.mediaType === "video" ? (
            <video src={imageSrc(image.url)} className={cn("h-full w-full object-cover", design.gridStyle !== "Vertical" && "aspect-square")} muted autoPlay loop playsInline />
          ) : (
            <CollectionPreviewParallaxImage
              src={imageSrc(image.thumbnailUrl || image.url)}
              fallbackSrc={imageSrc(image.url)}
              enabled={Boolean(design.galleryParallaxEnabled)}
              strength={design.galleryParallaxStrength ?? 36}
              scrollRoot={previewScrollRef}
              className={cn(
                "block w-full object-cover",
                design.gridStyle === "Vertical"
                  ? "h-full"
                  : design.gridStyle === "Custom" && !customAspect ? "h-auto" : "h-full",
              )}
            />
          )}
        </div>
      ))
    : Array.from({ length: 12 }).map((_, index) => (
        <div
          key={index}
          className={cn("w-full min-w-0 bg-[#e8e8e8]", index % 2 ? "aspect-[1.25]" : "aspect-square")}
        />
      ));

  return (
    <aside ref={previewScrollRef} className="sticky top-0 hidden h-[calc(100dvh-2rem)] self-start overflow-y-auto bg-[#f4f4f4] px-8 py-6 xl:block">
      <div className="mb-4 flex items-center justify-center gap-4 text-[#777]">
        <button
          className={cn(
            "flex size-9 items-center justify-center",
            !isMobilePreview && "bg-white text-[#111] shadow-sm",
          )}
          onClick={() => setPreviewDevice("desktop")}
          aria-label="Desktop preview"
          type="button"
        >
          <Monitor className="size-5" />
        </button>
        <button
          className={cn(
            "flex size-9 items-center justify-center",
            isMobilePreview && "bg-white text-[#111] shadow-sm",
          )}
          onClick={() => setPreviewDevice("mobile")}
          aria-label="Mobile preview"
          type="button"
        >
          <Smartphone className="size-5" />
        </button>
      </div>
      <div
        className={cn(
          "mx-auto w-full transition-all duration-300",
          isMobilePreview ? "max-w-[320px]" : "max-w-[650px]",
        )}
      >
        {customFontName && design.customFontDataUrl && (
          <style>{`@font-face{font-family:"${customFontName.replace(/"/g, "")}";src:url("${design.customFontDataUrl}");font-display:swap;}`}</style>
        )}
        {design.coverFontName && design.coverFontDataUrl && (
          <style>{`@font-face{font-family:"${design.coverFontName.replace(/["\\]/g, "")}";src:url("${design.coverFontDataUrl.replace(/["\\]/g, "")}");font-display:swap;}`}</style>
        )}
        <div
          className={cn(
            "shadow-[0_28px_80px_rgba(0,0,0,0.18)]",
            isMobilePreview && "rounded-[28px] border-[10px] border-[#1d1d1d]",
          )}
          style={{ backgroundColor: bg, color: fg, fontFamily }}
        >
          <div
            className="overflow-hidden border border-white"
            style={{ backgroundColor: bg }}
          >
            <div
              className={cn(
                "cover-preview-container overflow-hidden aspect-video",
                isMobilePreview ? "min-h-[300px]" : "min-h-[280px]",
              )}
            >
              <CoverPreview
                design={{
                  ...design,
                  coverTitle: design.coverTitle || collectionName,
                  coverDate: design.coverDate || eventDate,
                  branding,
                }}
                image={coverImage ? imageSrc(coverImage) : undefined}
                mediaType={coverMediaType}
                className="h-full min-h-0"
              />
            </div>
            <div className="flex items-center justify-between border-b border-black/10 px-3 py-2">
              <div className="min-w-0">
                <p
                  className="text-[7px] uppercase tracking-[0.24em]"
                  style={{ color: accent }}
                >
                  {layoutLabel}
                </p>
                <p className="mt-1 truncate font-semibold" style={{ fontSize: `${design.galleryTitleFontSizePx ?? 16}px`, color: design.galleryTitleColor || undefined }}>
                  {collectionName}
                </p>
                <p
                  className="mt-1 text-[7px] uppercase tracking-[0.18em]"
                  style={{ color: accent }}
                >
                  {design.coverSmallTitle || "Studio"}
                </p>
              </div>
              <div
                className="flex items-center gap-2"
                style={{ color: accent }}
              >
                {favoriteEnabled && (
                  <span className="inline-flex items-center gap-1">
                    <Heart className="size-3" />
                    {navigationWithText && <span className="text-[7px]">Favorites</span>}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Download className="size-3" />
                  {navigationWithText && <span className="text-[7px]">Download</span>}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Share2 className="size-3" />
                  {navigationWithText && <span className="text-[7px]">Share</span>}
                </span>
                {storeEnabled && (
                  <span className="inline-flex items-center gap-1">
                    <ShoppingBag className="size-3" />
                    {navigationWithText && <span className="text-[7px]">Store</span>}
                  </span>
                )}
              </div>
            </div>
            <div
              className="flex items-center gap-5 overflow-hidden px-3 py-2"
              style={{ color: design.galleryNavigationColor || accent, fontSize: `${Math.max(7, (design.galleryNavigationFontSizePx ?? 12) * 0.6)}px` }}
            >
              {firstSets.length ? (
                firstSets.map((set) => (
                  <span key={set.id} className="shrink-0">
                    {set.name}
                  </span>
                ))
              ) : (
                <span>Featured</span>
              )}
            </div>
            {design.gridStyle === "Vertical" ? (
              <Masonry columnsCount={isMobilePreview ? 2 : masonryColumns} gutter={`${masonryGapPx}px`}>
                {previewTiles}
              </Masonry>
            ) : (
              <div
                className={cn(
                  "grid grid-cols-2",
                  design.gridStyle === "Art" && !isMobilePreview && "grid-cols-4",
                  design.gridStyle === "Horizontal" && !isMobilePreview && photoGridDensity.editorClassic,
                  design.gridStyle === "Custom" && !isMobilePreview && customColumns,
                )}
                style={{ gap: `${masonryGapPx}px` }}
              >
                {previewTiles}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

function OptionSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-14">
      <p className="mb-5 text-sm font-bold">{title}</p>
      {children}
    </section>
  );
}

function TwoOption({
  value,
  a,
  b,
  onPick,
}: {
  value: string;
  a: string;
  b: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="grid max-w-[340px] grid-cols-2 gap-2">
      {[a, b].map((item) => (
        <button key={item} className="text-center" onClick={() => onPick(item)}>
          <span
            className={cn(
              "flex h-[108px] items-center justify-center border",
              value === item && "border-[#6337d8] ring-1 ring-[#6337d8]",
            )}
          >
            <LayoutGrid className="size-7" />
          </span>
          <span className="mt-3 block text-sm">{item}</span>
        </button>
      ))}
    </div>
  );
}

function PresetDownloadPanel({
  download,
  onChange,
}: {
  download: {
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
  onChange: (value: Partial<typeof download>) => void;
}) {
  const pinAccess = usePlanFeatureAccess("pinSet");
  const limitAccess = usePlanFeatureAccess("downloadLimit");
  const [downloadOptionsOpen, setDownloadOptionsOpen] = useState(true);
  const singlePhotoDownload = download.singlePhotoDownload !== false;
  return (
    <div className="max-w-[620px]">
      <FieldGroup className="gap-12">
        <Field>
          <FieldLabel className="font-bold">Photo Download</FieldLabel>
          <div className="flex items-center gap-3">
            <Switch
              checked={download.photoDownload}
              onCheckedChange={(value) => onChange({ photoDownload: value })}
            />
            <span>{download.photoDownload ? "On" : "Off"}</span>
          </div>
          <p className="text-sm leading-6 text-[#666]">
            Allow visitors to download photos in your gallery.
          </p>
          <button
            type="button"
            className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-[#6337d8]"
            onClick={() => setDownloadOptionsOpen((value) => !value)}
            aria-expanded={downloadOptionsOpen}
          >
            Additional options
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                downloadOptionsOpen && "rotate-180",
              )}
            />
          </button>
          {downloadOptionsOpen && download.photoDownload && (
            <div className="mt-2 grid gap-4 border-l-2 border-[#e8e8e8] pl-5">
              <label className="flex cursor-pointer items-center gap-3 text-sm">
                <Checkbox
                  checked={download.galleryDownload !== false}
                  onCheckedChange={(value) =>
                    onChange({ galleryDownload: Boolean(value) })
                  }
                />
                Gallery Download
              </label>
              <label className="flex cursor-pointer items-center gap-3 text-sm">
                <Checkbox
                  checked={singlePhotoDownload}
                  onCheckedChange={(value) =>
                    onChange({ singlePhotoDownload: Boolean(value) })
                  }
                />
                Single Photo Download
              </label>
              <label
                className={cn(
                  "flex items-center gap-3 text-sm",
                  !singlePhotoDownload && "opacity-45",
                )}
              >
                <Checkbox
                  checked={download.singlePhotoDownloadEmailTracking !== false}
                  disabled={!singlePhotoDownload}
                  onCheckedChange={(value) =>
                    onChange({
                      singlePhotoDownloadEmailTracking: Boolean(value),
                    })
                  }
                />
                <span>
                  Single Photo Download Email Tracking
                  <span className="mt-1 block text-xs text-[#666]">Track an email when already provided. Open galleries never require email just for a single photo.</span>
                </span>
              </label>
              <label
                className={cn(
                  "flex items-center gap-3 text-sm",
                  !singlePhotoDownload && "opacity-45",
                )}
              >
                <Checkbox
                  checked={Boolean(download.restrictedSinglePhotoDownloadSize)}
                  disabled={!singlePhotoDownload}
                  onCheckedChange={(value) =>
                    onChange({
                      restrictedSinglePhotoDownloadSize: Boolean(value),
                    })
                  }
                />
                Restricted Single Photo Download Size
              </label>
            </div>
          )}
        </Field>

        <Field>
          <FieldLabel className="font-bold">
            Photo Downloadable Sizes
          </FieldLabel>
          <div className="flex flex-wrap gap-x-8 gap-y-4 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={download.highResolution}
                onCheckedChange={(value) =>
                  onChange({ highResolution: Boolean(value) })
                }
              />
              High Resolution
            </label>
            {(["Original", "3600px"] as const).map((size) => (
              <label key={size} className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={download.highResolutionSize === size}
                  onChange={() => onChange({ highResolutionSize: size })}
                />
                {size === "Original"
                  ? "Original - Upgrade required. Upgrade"
                  : size}
              </label>
            ))}
            <label className="flex items-center gap-2">
              <Checkbox
                checked={download.webSize}
                onCheckedChange={(value) =>
                  onChange({ webSize: Boolean(value) })
                }
              />
              Web Size
            </label>
            {(["2048px", "1024px", "640px"] as const).map((size) => (
              <label key={size} className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={download.webSizePx === size}
                  onChange={() => onChange({ webSizePx: size })}
                />
                {size}
              </label>
            ))}
          </div>
          <p className="text-sm leading-6 text-[#666]">
            Allow photos to be downloaded in select sizes.
          </p>
        </Field>

        <PlanFeatureNotice feature="pinSet" label="Download PIN" />
        {[
          [
            "Video Download",
            "videoDownload",
            "Control video download availability.",
          ],
          [
            "Download PIN",
            "downloadPin",
            "If enabled, all galleries created from this preset will have a download PIN set automatically.",
          ],
        ].map(([label, key, text]) => (
          <Field
            key={key}
            className={cn(
              key === "downloadPin" &&
                pinAccess.locked &&
                "pointer-events-none opacity-45",
            )}
          >
            <FieldLabel className="font-bold">{label}</FieldLabel>
            <div className="flex items-center gap-3">
              <Switch
                disabled={key === "downloadPin" && pinAccess.locked}
                checked={download[key as "videoDownload" | "downloadPin"]}
                onCheckedChange={(value) =>
                  onChange({ [key]: value } as Partial<typeof download>)
                }
              />
              <span>
                {download[key as "videoDownload" | "downloadPin"]
                  ? "On"
                  : "Off"}
              </span>
            </div>
            <p className="text-sm leading-6 text-[#666]">{text}</p>
            {key === "downloadPin" && download.downloadPin && (
              <Input
                value={download.downloadPinCode}
                onChange={(event) =>
                  onChange({ downloadPinCode: event.target.value })
                }
                placeholder="Set download PIN"
                className="mt-3 h-12 rounded-none bg-white px-5"
              />
            )}
          </Field>
        ))}

        <div>
          <PlanFeatureNotice feature="downloadLimit" label="Download limits" />
          <p className="mb-8 text-[11px] font-bold uppercase tracking-widest text-[#777]">
            Advanced Settings
          </p>
          <FieldGroup className="gap-12">
            {[
              [
                "Restrict Downloads to Gallery Contacts",
                "restrictDownloads",
                "Allow only assigned Gallery Contacts to download photos.",
              ],
              [
                "Limit Photo Downloads",
                "limitDownloads",
                "Set number of photos that can be downloaded in these galleries.",
              ],
            ].map(([label, key, text]) => (
              <Field
                key={key}
                className={cn(
                  limitAccess.locked && "pointer-events-none opacity-45",
                )}
              >
                <FieldLabel className="font-bold">{label}</FieldLabel>
                <div className="flex items-center gap-3">
                  <Switch
                    disabled={limitAccess.locked}
                    checked={
                      download[key as "restrictDownloads" | "limitDownloads"]
                    }
                    onCheckedChange={(value) =>
                      onChange({ [key]: value } as Partial<typeof download>)
                    }
                  />
                  <span>
                    {download[key as "restrictDownloads" | "limitDownloads"]
                      ? "On"
                      : "Off"}
                  </span>
                </div>
                <p className="text-sm leading-6 text-[#666]">{text}</p>
                {key === "limitDownloads" && download.limitDownloads && (
                  <Input
                    value={download.limitPinUsage}
                    onChange={(event) =>
                      onChange({ limitPinUsage: event.target.value })
                    }
                    placeholder="Number of downloads e.g. 5"
                    className="mt-3 h-12 rounded-none bg-white px-5"
                  />
                )}
              </Field>
            ))}
          </FieldGroup>
        </div>
      </FieldGroup>
    </div>
  );
}

function WatermarkList({ section }: { section: DashboardSection }) {
  const { addWatermarkDraft, selectWatermark, watermarkItems } =
    useDashboardStore();

  return (
    <div className="max-w-[760px]">
      <div className="flex items-center justify-between gap-6">
        <div>
          <p className="text-sm font-bold">Watermarks</p>
          <p className="mt-3 max-w-[560px] text-sm leading-6 text-[#666]">
            Create multiple watermarks, then pick one as default inside
            collection presets.
          </p>
        </div>
        <Link
          href={`/dashboard/${section}/settings/watermark/new`}
          className="inline-flex h-10 items-center rounded-none bg-[#6337d8] px-6 text-sm font-bold text-white"
          onClick={addWatermarkDraft}
        >
          Add Watermark
        </Link>
      </div>

      {watermarkItems.length ? (
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {watermarkItems.map((item) => (
            <Link
              key={item.id}
              href={`/dashboard/${section}/settings/watermark/${item.id}`}
              className="border bg-white p-5"
              onClick={() => selectWatermark(item.id)}
            >
              <div className="flex aspect-[1.5] items-center justify-center bg-[#f3f3f3]">
                {item.type === "text" ? (
                  <span
                    style={{
                      color: item.color,
                      fontFamily: item.font,
                      fontSize: `${Math.max(22, item.scale)}px`,
                      opacity: item.opacity / 100,
                    }}
                  >
                    {item.text || "Watermark"}
                  </span>
                ) : item.image ? (
                  <img
                    src={item.image}
                    alt={item.name}
                    className="max-h-[120px] max-w-[180px] object-contain"
                    style={{ opacity: item.opacity / 100 }}
                  />
                ) : (
                  <Images className="size-9 text-[#999]" />
                )}
              </div>
              <p className="mt-4 font-semibold">{item.name}</p>
              <p className="mt-1 text-sm text-[#777] capitalize">{item.type}</p>
            </Link>
          ))}
        </div>
      ) : (
        <div className="mt-10 flex min-h-[260px] flex-col items-center justify-center border bg-[#fafafa] text-center">
          <Images className="size-10 text-[#999]" />
          <p className="mt-5 font-bold">No watermarks yet</p>
          <p className="mt-2 max-w-[340px] text-sm leading-6 text-[#666]">
            Saved watermarks from your account will appear here.
          </p>
        </div>
      )}
    </div>
  );
}

async function uploadDashboardAsset(file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/mobile-gallery/assets", {
    method: "POST",
    body: form,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(customerFacingStorageMessage(payload?.message, "Upload failed"));
  const url = String(payload?.data?.url || "");
  if (!url) throw new Error("Upload failed");
  return url;
}

function WatermarkSettings({ section }: { section: DashboardSection }) {
  const previewRef = useRef<HTMLDivElement>(null);
  const [watermarkImageUploading, setWatermarkImageUploading] = useState(false);
  const {
    activeWatermarkId,
    watermarkApplyDownloads,
    watermarkColor,
    watermarkFont,
    watermarkImage,
    watermarkOpacity,
    watermarkPosition,
    watermarkSaved,
    watermarkScale,
    watermarkText,
    watermarkType,
    saveWatermarkSettings,
    setWatermarkApplyDownloads,
    setWatermarkColor,
    setWatermarkFont,
    setWatermarkImage,
    setWatermarkOpacity,
    setWatermarkPosition,
    setWatermarkScale,
    setWatermarkText,
    setWatermarkType,
  } = useDashboardStore();
  const { saveSetting } = useDashboardSettings("watermark");
  const [imagorPreviewUrl, setImagorPreviewUrl] = useState("");
  const [imagorPreviewReady, setImagorPreviewReady] = useState(false);
  const imagorPreviewRequestRef = useRef(0);

  const watermarkDraft = (position = watermarkPosition) => ({
    type: watermarkType,
    text: watermarkText || "Watermark",
    font: watermarkFont,
    color: watermarkColor,
    scale: watermarkScale,
    opacity: watermarkOpacity,
    position,
    image: watermarkImage,
  });
  const safePosition = (
    position: { x: number; y: number } = watermarkPosition,
  ) => {
    const layout = watermarkLayout(watermarkDraft(position));
    return { x: layout.x, y: layout.y };
  };
  const previewWatermarkLayout = watermarkLayout(watermarkDraft());

  useEffect(() => {
    if (
      watermarkType === "image" &&
      (!watermarkImage || watermarkImage.startsWith("blob:"))
    ) {
      setImagorPreviewUrl("");
      setImagorPreviewReady(false);
      return;
    }

    const requestId = ++imagorPreviewRequestRef.current;
    setImagorPreviewReady(false);
    const timer = window.setTimeout(async () => {
      const watermark = watermarkDraft({
        x: previewWatermarkLayout.x,
        y: previewWatermarkLayout.y,
      });
      const [response] = await PostRequestAxios<{
        data: { url: string };
      }>("/settings/watermark/preview", { watermark });

      if (requestId !== imagorPreviewRequestRef.current) return;
      setImagorPreviewUrl(String(response?.data?.url || ""));
    }, 120);

    return () => window.clearTimeout(timer);
  }, [
    watermarkType,
    watermarkText,
    watermarkFont,
    watermarkColor,
    watermarkScale,
    watermarkOpacity,
    watermarkPosition.x,
    watermarkPosition.y,
    watermarkImage,
  ]);

  const moveWatermark = (clientX: number, clientY: number) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect) return;
    const position = {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
    setImagorPreviewReady(false);
    setWatermarkPosition(safePosition(position));
  };
  const startDrag = (event: PointerEvent<HTMLElement>) => {
    event.preventDefault();
    moveWatermark(event.clientX, event.clientY);
    const onMove = (moveEvent: globalThis.PointerEvent) =>
      moveWatermark(moveEvent.clientX, moveEvent.clientY);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const uploadWatermarkFile = async (file?: File) => {
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    setWatermarkType("image");
    setWatermarkImage(previewUrl);
    setWatermarkImageUploading(true);
    try {
      const url = await uploadDashboardAsset(file);
      setWatermarkImage(url);
      toast.success("Watermark image uploaded");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Watermark upload failed",
      );
    } finally {
      setWatermarkImageUploading(false);
      URL.revokeObjectURL(previewUrl);
    }
  };
  const saveWatermarkToDb = () => {
    if (watermarkImageUploading) {
      toast.error("Wait until watermark image upload finishes");
      return;
    }
    const position = safePosition();
    const watermark = {
      id: activeWatermarkId,
      name:
        watermarkType === "text"
          ? `${watermarkText || "Untitled"} text watermark`
          : "Image watermark",
      type: watermarkType,
      text: watermarkText,
      font: watermarkFont,
      color: watermarkColor,
      scale: watermarkScale,
      opacity: watermarkOpacity,
      position,
      image: watermarkImage,
      applyDownloads: watermarkApplyDownloads,
    };

    setWatermarkPosition(position);
    saveSetting.mutate(
      {
        localId: activeWatermarkId,
        name: watermark.name,
        data: watermark,
      },
      {
        onSuccess: () => {
          saveWatermarkSettings();
          toast.success("Watermark settings saved");
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : "Watermark settings could not be saved",
          );
        },
      },
    );
  };

  return (
    <div className="grid gap-10 xl:grid-cols-[360px_1fr]">
      <div className="flex flex-col gap-8">
        <div>
          <Link
            href={`/dashboard/${section}/settings/watermark`}
            className="mb-6 inline-flex items-center gap-2 text-sm font-semibold"
          >
            <ArrowLeft className="size-4" />
            Back to Watermarks
          </Link>
          <p className="mb-4 text-sm font-bold">Watermark</p>
        </div>

        <div>
          <p className="mb-3 text-sm font-bold">Watermark Type</p>
          <div className="grid grid-cols-2 border bg-[#fafafa] p-1">
            {(["text", "image"] as const).map((type) => (
              <button
                key={type}
                className={cn(
                  "h-10 text-xs font-bold uppercase tracking-widest",
                  watermarkType === type && "bg-white shadow-sm",
                )}
                onClick={() => setWatermarkType(type)}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        {watermarkType === "text" ? (
          <FieldGroup className="gap-8">
            <Field>
              <FieldLabel className="font-bold">Watermark Text</FieldLabel>
              <Input
                value={watermarkText}
                onChange={(event) => setWatermarkText(event.target.value)}
                className="h-12 rounded-none bg-white px-5"
              />
            </Field>
            <Field>
              <FieldLabel className="font-bold">Font Style</FieldLabel>
              <select
                value={watermarkFont}
                onChange={(event) => setWatermarkFont(event.target.value)}
                className="h-12 rounded-none border bg-white px-5"
              >
                {watermarkFonts.map((font) => (
                  <option key={font} value={font}>
                    {font}
                  </option>
                ))}
              </select>
            </Field>
            <Field>
              <FieldLabel className="font-bold">Font Color</FieldLabel>
              <div className="flex gap-3">
                {["#ffffff", "#000000", "#6337d8"].map((color) => (
                  <button
                    key={color}
                    className={cn(
                      "size-10 rounded-full border",
                      watermarkColor === color &&
                        "ring-2 ring-[#6337d8] ring-offset-2",
                    )}
                    style={{ backgroundColor: color }}
                    onClick={() => setWatermarkColor(color)}
                    aria-label={`Use ${color}`}
                  />
                ))}
                <Input
                  type="color"
                  value={watermarkColor}
                  onChange={(event) => setWatermarkColor(event.target.value)}
                  className="size-10 rounded-full p-1"
                />
              </div>
            </Field>
          </FieldGroup>
        ) : (
          <Field>
            <FieldLabel className="font-bold">Watermark Image</FieldLabel>
            <Input
              type="file"
              accept="image/*"
              className="h-12 rounded-none bg-white"
              onChange={(event) => {
                const file = event.target.files?.[0];
                void uploadWatermarkFile(file);
                event.currentTarget.value = "";
              }}
            />
            {watermarkImageUploading && (
              <p className="mt-2 text-xs font-semibold text-[#6337d8]">
                Uploading watermark image...
              </p>
            )}
          </Field>
        )}

        <FieldGroup className="gap-8">
          <Field>
            <FieldLabel className="flex items-center justify-between font-bold">
              Scale <span>{watermarkScale}%</span>
            </FieldLabel>
            <Slider
              value={[watermarkScale]}
              min={10}
              max={120}
              step={1}
              onValueChange={(value) => setWatermarkScale(value[0] ?? 70)}
            />
          </Field>
          <Field>
            <FieldLabel className="flex items-center justify-between font-bold">
              Opacity <span>{watermarkOpacity}%</span>
            </FieldLabel>
            <Slider
              value={[watermarkOpacity]}
              min={5}
              max={100}
              step={1}
              onValueChange={(value) => setWatermarkOpacity(value[0] ?? 90)}
            />
          </Field>
        </FieldGroup>

        <div>
          <p className="mb-3 text-sm font-bold">Position</p>
          <div className="grid w-36 grid-cols-3 gap-2 bg-[#fafafa] p-4">
            {[15, 50, 85].flatMap((y) =>
              [15, 50, 85].map((x) => (
                <button
                  key={`${x}-${y}`}
                  className={cn(
                    "size-4 rounded-full bg-[#d8d8d8]",
                    Math.abs(watermarkPosition.x - x) < 16 &&
                      Math.abs(watermarkPosition.y - y) < 16 &&
                      "bg-[#6337d8]",
                  )}
                  onClick={() => setWatermarkPosition({ x, y })}
                  aria-label={`Set watermark ${x} ${y}`}
                />
              )),
            )}
          </div>
          <p className="mt-3 text-sm text-[#666]">
            Drag watermark on preview, or pick a position.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Switch
            checked={watermarkApplyDownloads}
            onCheckedChange={setWatermarkApplyDownloads}
          />
          <span className="text-sm font-medium">
            Apply watermark to web size downloads
          </span>
        </div>

        <div className="flex items-center gap-4">
          <Button
            className="h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={saveWatermarkToDb}
            disabled={watermarkImageUploading}
          >
            Save Settings
          </Button>
          <Link
            href={`/dashboard/${section}/settings/watermark`}
            className="text-sm font-semibold text-[#6337d8]"
          >
            Watermark List
          </Link>
          {watermarkSaved && (
            <span className="text-sm font-semibold text-[#6337d8]">Saved</span>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center justify-center gap-8">
        <div
          ref={previewRef}
          className="relative aspect-[1.5] w-full max-w-[860px] overflow-hidden bg-[#f3f3f3]"
          style={{ containerType: "inline-size" }}
        >
          <img
            src="https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1400&h=933&q=80"
            alt="Watermark preview"
            className="h-full w-full object-cover"
          />
          {imagorPreviewUrl && (
            <img
              key={imagorPreviewUrl}
              src={imagorPreviewUrl}
              alt="Watermark preview"
              className={cn(
                "pointer-events-none absolute inset-0 h-full w-full object-fill",
                imagorPreviewReady ? "opacity-100" : "opacity-0",
              )}
              onLoad={() => setImagorPreviewReady(true)}
              onError={() => setImagorPreviewReady(false)}
            />
          )}
          {!imagorPreviewReady &&
            (watermarkType === "image" && !watermarkImage ? (
              <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-white">
                Upload watermark image
              </div>
            ) : (
              <ImageWatermarkOverlay
                watermark={watermarkDraft({
                  x: previewWatermarkLayout.x,
                  y: previewWatermarkLayout.y,
                })}
              />
            ))}
          {(watermarkType === "text" || Boolean(watermarkImage)) && (
            <button
              type="button"
              aria-label="Move watermark"
              className="absolute z-30 touch-none cursor-grab -translate-x-1/2 -translate-y-1/2 bg-transparent active:cursor-grabbing"
              style={{
                left: `${previewWatermarkLayout.x}%`,
                top: `${previewWatermarkLayout.y}%`,
                width: `${previewWatermarkLayout.widthPct}%`,
                height: `${previewWatermarkLayout.heightPct}%`,
              }}
              onPointerDown={startDrag}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function DashboardPlaceholder({
  page,
  title,
}: {
  page: DashboardPage;
  title: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-6">
        <div>
          <p className="text-sm text-[#777]">Dashboard</p>
          <h1 className="mt-2 text-[28px] font-medium">{title}</h1>
        </div>
        <Button className="h-10 rounded-none bg-[#6337d8] px-6 text-sm font-bold text-white hover:bg-[#542bc2]">
          New {title}
        </Button>
      </div>
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {["Overview", "Recent Activity", "Quick Actions"].map((item) => (
          <div key={item} className="border bg-white p-6">
            <p className="text-sm font-bold text-[#222]">{item}</p>
            <p className="mt-3 text-sm leading-6 text-[#666]">
              {title} page ready at `/dashboard/[section]/{page}`.
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function HomepageSettings() {
  return <HomepageSettingsPanel />;
}

function SearchBox({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
}) {
  return (
    <Popover>
      <div className="flex h-10 items-center bg-[#fafafa]">
        <Search className="ml-4 size-5 text-[#333]" />
        <PopoverTrigger asChild>
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={"Search 'detail shots of rings'"}
            className="h-10 rounded-none border-0 bg-transparent focus-visible:ring-0"
          />
        </PopoverTrigger>
        <span className="mx-3 rounded border px-1 text-sm text-[#777]">/</span>
        <Popover>
          <PopoverTrigger asChild>
            <button className="flex h-10 w-12 items-center justify-center border-l">
              <CalendarIcon className="size-4 text-[#777]" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto rounded-none p-0" align="end">
            <Calendar mode="single" />
          </PopoverContent>
        </Popover>
      </div>
      <PopoverContent
        className="w-[calc(100vw-2rem)] max-w-[480px] rounded-none border-0 p-4 shadow-[0_18px_45px_rgba(0,0,0,0.12)] sm:p-6"
        align="start"
      >
        <div className="flex flex-col gap-6">
          {libraryFilters.map((group) => (
            <div key={group.title}>
              <p className="mb-3 text-[11px] font-bold uppercase tracking-wide text-[#777]">
                {group.title}
              </p>
              <div className="flex flex-wrap gap-2">
                {group.items.map((item) => (
                  <button
                    key={item}
                    className="rounded-full bg-[#f3f3f3] px-3 py-2 text-sm text-[#444]"
                    onClick={() => onQueryChange(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="flex items-center gap-2 text-sm text-[#777]">
            <Info className="size-4" />
            Need help searching? Use keywords, gallery names, or file info.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const productTypeLabels: Record<StoreProductType, string> = {
  "digital-download": "Digital Download",
  package: "Package",
  "self-fulfilled": "Self Fulfilled Item",
};

const orderStatuses: StoreOrderStatus[] = [
  "pending",
  "processing",
  "fulfilled",
  "shipped",
  "delivered",
  "cancelled",
];

function StoreDashboardPanel() {
  const dashboardQuery = useStoreDashboard();
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const data = dashboardQuery.data?.data;
  const recentOrders = data?.recentOrders ?? [];
  const totalStatuses = Math.max(
    1,
    Object.values(data?.statusCounts ?? {}).reduce(
      (sum, value) => sum + Number(value || 0),
      0,
    ),
  );
  const metricCards = [
    {
      label: "Total Revenue",
      value: money(data?.revenue ?? 0, currency),
      icon: CircleDollarSign,
      accent: "from-[#6d36df] to-[#8d56f0]",
    },
    {
      label: "Total Orders",
      value: String(data?.orderCount ?? 0),
      icon: Package,
      accent: "from-[#7550ec] to-[#9b7cff]",
    },
    {
      label: "Total Customers",
      value: String(data?.customerCount ?? 0),
      icon: Users,
      accent: "from-[#7a42e8] to-[#aa78f8]",
    },
    {
      label: "Pending Orders",
      value: String(data?.pending ?? 0),
      icon: Clock3,
      accent: "from-[#8c4de9] to-[#bc87f7]",
    },
    {
      label: "Products",
      value: String(data?.productCount ?? 0),
      icon: ShoppingBag,
      accent: "from-[#5c2acb] to-[#7d4be4]",
    },
  ];
  const salesChartData = recentOrders
    .slice()
    .reverse()
    .map((order, index) => ({
      label: order.createdAt
        ? new Date(order.createdAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          })
        : `Order ${index + 1}`,
      revenue: Number(order.total || 0),
    }));
  const statusChartData = orderStatuses
    .map((status, index) => ({
      status,
      count: Number(data?.statusCounts?.[status] ?? 0),
      fill: ["#5b2bc8", "#6d3bd5", "#8050df", "#9568e8", "#ad85ef", "#c8aaf6"][
        index % 6
      ],
    }))
    .filter((item) => item.count > 0);
  const salesChartConfig = {
    revenue: { label: "Revenue", color: "#6734db" },
  } satisfies ChartConfig;
  const statusChartConfig = orderStatuses.reduce((config, status, index) => {
    config[status] = {
      label: status.charAt(0).toUpperCase() + status.slice(1),
      color: ["#5b2bc8", "#6d3bd5", "#8050df", "#9568e8", "#ad85ef", "#c8aaf6"][
        index % 6
      ],
    };
    return config;
  }, {} as ChartConfig);

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 py-7 sm:px-7 lg:px-9 lg:py-9">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-.03em]">
            Store Dashboard
          </h1>
          <p className="mt-2 text-sm text-[#716c7b]">
            Overview of your store performance and key metrics.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/dashboard/store-gallery/orders"
            className="inline-flex h-11 items-center gap-2 rounded-[7px] border border-[#dfdbe9] bg-white px-4 text-sm font-semibold"
          >
            <CalendarDays className="size-4" /> View Orders
          </Link>
          <button className="inline-flex h-11 items-center gap-2 rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] px-5 text-sm font-semibold text-white shadow-[0_10px_25px_rgba(95,53,200,.2)]">
            <Download className="size-4" /> Export Report
          </button>
        </div>
      </div>

      <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-[12px] border border-[#ebe7f2] bg-white p-5 shadow-[0_10px_30px_rgba(39,25,85,.05)]"
            >
              <div className="flex items-center gap-4">
                <span
                  className={`grid size-12 place-items-center rounded-full bg-gradient-to-br ${card.accent} text-white`}
                >
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="text-xs font-medium text-[#787381]">
                    {card.label}
                  </p>
                  <p className="mt-1 text-2xl font-bold tracking-[-.03em]">
                    {card.value}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex h-10 items-end gap-1">
                {[24, 42, 30, 52, 38, 66, 45, 78, 56, 84, 62, 90].map(
                  (height, index) => (
                    <span
                      key={index}
                      className="flex-1 rounded-t bg-gradient-to-t from-[#ece4ff] to-[#6b35dd]"
                      style={{ height: `${height}%` }}
                    />
                  ),
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_.75fr]">
        <section className="overflow-hidden rounded-[12px] border border-[#ebe7f2] bg-white shadow-[0_10px_30px_rgba(39,25,85,.05)]">
          <div className="flex items-center justify-between border-b border-[#eeeaf3] px-5 py-4">
            <h2 className="font-semibold">Recent Orders</h2>
            <Link
              href="/dashboard/store-gallery/orders"
              className="rounded-[6px] border border-[#dfdbe8] px-3 py-2 text-xs font-semibold"
            >
              View All Orders
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-[#faf9fd] text-xs uppercase tracking-wide text-[#817b89]">
                <tr>
                  <th className="px-5 py-4">Order</th>
                  <th className="px-5 py-4">Customer</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Total</th>
                  <th className="px-5 py-4">Date</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.slice(0, 6).map((order) => (
                  <tr key={order._id} className="border-t border-[#f0edf4]">
                    <td className="px-5 py-4 font-semibold">
                      {order.orderNumber}
                    </td>
                    <td className="px-5 py-4">
                      {order.customer?.name ?? "Customer"}
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge value={order.status} />
                    </td>
                    <td className="px-5 py-4 font-semibold">
                      {money(order.total, currency)}
                    </td>
                    <td className="px-5 py-4 text-[#77727f]">
                      {order.createdAt
                        ? new Date(order.createdAt).toLocaleDateString()
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!recentOrders.length && (
            <div className="grid min-h-[220px] place-items-center text-sm text-[#777]">
              No orders yet.
            </div>
          )}
        </section>

        <section className="rounded-[12px] border border-[#ebe7f2] bg-white p-4 shadow-[0_10px_30px_rgba(39,25,85,.05)] sm:p-5">
          <h2 className="font-semibold">Status Breakdown</h2>
          <div className="mt-5 grid items-center gap-6 sm:grid-cols-[220px_1fr] xl:grid-cols-1 2xl:grid-cols-[220px_1fr]">
            <ChartContainer
              config={statusChartConfig}
              className="mx-auto h-[220px] w-full max-w-[240px] aspect-auto"
            >
              <PieChart>
                <ChartTooltip
                  content={<ChartTooltipContent nameKey="status" />}
                />
                <Pie
                  data={
                    statusChartData.length
                      ? statusChartData
                      : [{ status: "No orders", count: 1, fill: "#eee6ff" }]
                  }
                  dataKey="count"
                  nameKey="status"
                  innerRadius={62}
                  outerRadius={88}
                  paddingAngle={2}
                  strokeWidth={0}
                >
                  {(statusChartData.length
                    ? statusChartData
                    : [{ fill: "#eee6ff" }]
                  ).map((item, index) => (
                    <Cell key={index} fill={item.fill} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
            <div className="grid content-center gap-3">
              {orderStatuses.map((status, index) => {
                const count = data?.statusCounts?.[status] ?? 0;
                return (
                  <div
                    key={status}
                    className="flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="flex items-center gap-2 capitalize text-[#66616f]">
                      <span
                        className="size-2.5 rounded-full"
                        style={{
                          backgroundColor: [
                            "#5b2bc8",
                            "#6d3bd5",
                            "#8050df",
                            "#9568e8",
                            "#ad85ef",
                            "#c8aaf6",
                          ][index % 6],
                        }}
                      />
                      {status}
                    </span>
                    <span className="font-semibold">
                      {count}{" "}
                      <span className="text-xs font-normal text-[#999]">
                        ({Math.round((count / totalStatuses) * 100)}%)
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
        <section className="rounded-[12px] border border-[#ebe7f2] bg-white p-4 shadow-[0_10px_30px_rgba(39,25,85,.05)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Sales Overview</h2>
            <span className="rounded-[6px] border border-[#e1ddec] px-3 py-2 text-xs">
              Recent orders
            </span>
          </div>
          {salesChartData.length ? (
            <ChartContainer
              config={salesChartConfig}
              className="mt-5 h-[260px] w-full aspect-auto"
            >
              <AreaChart
                data={salesChartData}
                margin={{ left: 0, right: 12, top: 12, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id="storeRevenueFill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#6734db" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#6734db" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#eee9f7" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  minTickGap={18}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  tickFormatter={(value) => Number(value).toLocaleString()}
                />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent indicator="line" />}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#6734db"
                  strokeWidth={3}
                  fill="url(#storeRevenueFill)"
                />
              </AreaChart>
            </ChartContainer>
          ) : (
            <div className="grid h-[260px] place-items-center text-sm text-[#888]">
              Sales data will appear after orders are created.
            </div>
          )}
        </section>
        <section className="rounded-[12px] border border-[#ebe7f2] bg-white p-5 shadow-[0_10px_30px_rgba(39,25,85,.05)]">
          <h2 className="font-semibold">Store Performance</h2>
          <div className="mt-5 grid gap-4">
            {[
              [
                "Average Order Value",
                money(data?.averageOrderValue ?? 0, currency),
              ],
              ["Customers", String(data?.customerCount ?? 0)],
              ["Products", String(data?.productCount ?? 0)],
              ["Coupons", String(data?.couponCount ?? 0)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between rounded-[8px] bg-[#faf8ff] px-4 py-4"
              >
                <span className="text-sm text-[#6f6978]">{label}</span>
                <span className="font-semibold text-[#5e2fd4]">{value}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
function storeOrderOriginalSrc(
  orderId: string,
  imageId?: string,
  download = false,
) {
  if (!orderId || !imageId) return "";
  const source = `/api/store/orders/${encodeURIComponent(orderId)}/images/${encodeURIComponent(imageId)}/original`;
  return download ? `${source}?download=1` : source;
}

function storeOrderImageSrc(url?: string) {
  if (!url) return "";
  if (
    url.startsWith("data:") ||
    url.startsWith("http://") ||
    url.startsWith("https://")
  )
    return url;
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  return url.startsWith("/") ? `${base}${url}` : url;
}

function downloadStoreOrderOriginal(
  item: StoreOrderRecord["items"][number],
  orderId: string,
) {
  const source =
    storeOrderOriginalSrc(orderId, item.imageId, true) ||
    storeOrderImageSrc(item.imageUrl);
  if (!source) return;
  const link = document.createElement("a");
  link.href = source;
  if (!item.imageId) link.download = "";
  link.click();
}

async function downloadStoreOrderImage(
  item: StoreOrderRecord["items"][number],
  filename: string,
  orderId: string,
) {
  if (!item.crop) {
    downloadStoreOrderOriginal(item, orderId);
    return;
  }

  const source =
    storeOrderOriginalSrc(orderId, item.imageId) ||
    storeOrderImageSrc(item.imageUrl);
  if (!source) return;

  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = source;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Image could not be loaded"));
    });

    const [ratioW, ratioH] = String(item.crop.aspectRatio || "4:3")
      .split(":")
      .map(Number);
    const width = 1600;
    const height =
      ratioW > 0 && ratioH > 0 ? Math.round(width * (ratioH / ratioW)) : 1200;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");

    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.translate(
      width / 2 + (width * Number(item.crop.x ?? 0)) / 100,
      height / 2 + (height * Number(item.crop.y ?? 0)) / 100,
    );
    context.rotate((Number(item.crop.rotation ?? 0) * Math.PI) / 180);
    const baseScale =
      item.crop.fit === "contain"
        ? Math.min(width / image.width, height / image.height)
        : Math.max(width / image.width, height / image.height);
    const scale = baseScale * Number(item.crop.zoom ?? 1);
    context.drawImage(
      image,
      (-image.width * scale) / 2,
      (-image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${filename}-modified.png`;
    link.click();
  } catch {
    toast.error("Unable to download the modified image.");
  }
}

function storeCropRatio(value?: string) {
  const [width, height] = String(value || "4:3")
    .split(":")
    .map(Number);
  return width > 0 && height > 0 ? width / height : 4 / 3;
}

async function downloadStoreOrderImages(order: StoreOrderRecord) {
  for (const item of order.items) {
    if (item.imageId || item.imageUrl) {
      downloadStoreOrderOriginal(item, order._id);
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    }
  }
}

function StoreOrdersPanel() {
  const { ordersQuery, createOrder, updateOrder, resendPrintLabOrder, deleteOrder } =
    useStoreOrders();
  const { rulesQuery: shippingQuery } =
    useStoreRules<StoreShippingRecord>("shipping");
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const orders = ordersQuery.data?.data ?? [];
  const { collectionsQuery } = useCollections();
  const { priceSheetsQuery } = useStorePriceSheets();
  const collections = collectionsQuery.data?.data ?? [];
  const priceSheets = priceSheetsQuery.data?.data ?? [];
  const collectionName = (id?: string) => collections.find((collection) => collection._id === id)?.name || (id ? "Collection unavailable" : "Manual order");
  const sheetName = (id?: string) => priceSheets.find((sheet) => sheet._id === id)?.name || (id ? "Price sheet unavailable" : "Not assigned");
  const shippingMethods = shippingQuery.data?.data ?? [];
  const [open, setOpen] = useState(false);
  const [viewOrderId, setViewOrderId] = useState<string | null>(null);
  const viewOrder = orders.find(order => order._id === viewOrderId) ?? null;
  const [trackingDraft, setTrackingDraft] = useState({ trackingNumber: '', trackingUrl: '' });
  const [sellerNoteDraft, setSellerNoteDraft] = useState("");
  const address = viewOrder?.customer?.address;
  const deliveryAddress = address ? [
    address.line1, address.line2, [address.city, address.state, address.postalCode].filter(Boolean).join(", "), address.country,
  ].filter((line): line is string => typeof line === "string" && line.trim().length > 0) : [];
  const setViewOrder = (order: StoreOrderRecord | null) => {
    setViewOrderId(order?._id ?? null);
    setSellerNoteDraft(order?.sellerNote ?? "");
    if (order) setTrackingDraft({ trackingNumber: order.trackingNumber || '', trackingUrl: order.trackingUrl || '' });
  };
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    itemName: "",
    quantity: "1",
    unitPrice: "0",
    tax: "0",
    shipping: "0",
    shippingMethodId: "",
    shippingNote: "",
    discount: "0",
    status: "pending" as StoreOrderStatus,
    trackingNumber: "",
  });

  const addOrder = () => {
    createOrder.mutate(
      {
        customer: { name: form.name, email: form.email, phone: form.phone },
        items: [
          {
            name: form.itemName || "Manual Product",
            type: "self-fulfilled",
            quantity: Number(form.quantity) || 1,
            unitPrice: Number(form.unitPrice) || 0,
          },
        ],
        tax: Number(form.tax) || 0,
        shipping: Number(form.shipping) || 0,
        shippingMethodId: form.shippingMethodId || undefined,
        shippingMethodName:
          shippingMethods.find((method) => method._id === form.shippingMethodId)
            ?.name ?? "",
        shippingNote: form.shippingNote,
        discount: Number(form.discount) || 0,
        status: form.status,
        paymentStatus: "paid",
        trackingNumber: form.trackingNumber,
      } as any,
      {
        onSuccess: () => {
          setOpen(false);
          setForm({
            name: "",
            email: "",
            phone: "",
            itemName: "",
            quantity: "1",
            unitPrice: "0",
            tax: "0",
            shipping: "0",
            shippingMethodId: "",
            shippingNote: "",
            discount: "0",
            status: "pending",
            trackingNumber: "",
          });
        },
      },
    );
  };

  return (
    <StorePageShell
      title="Orders"
      subtitle="Track customer orders, fulfillment, shipping, and payment."
      action="Add Order"
      onAction={() => setOpen(true)}
    >
      <div className="border bg-white">
        <StoreTableHeader title={`${orders.length} Orders`} />
        <StoreTable
          columns={[
            "Order",
            "Customer",
            "Items",
            "Shipping",
            "Tracking",
            "Status",
            "Payment",
            "Total",
            "Actions",
          ]}
          rows={orders.map((order) => [
            <div key="order"><p className="font-medium">{order.orderNumber}</p><p className="mt-1 text-xs text-[#777]">{collectionName(order.collectionId)}</p>{order.createdAt && <p className="text-xs text-[#777]">{new Date(order.createdAt).toLocaleDateString()}</p>}{order.checkoutSource === "print-request" && <span className="mt-1 inline-flex bg-[#eaf8f4] px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#159d8b]">Print request</span>}</div>,
            <div key="customer">
              <p className="font-medium">{order.customer?.name}</p>
              <p className="text-xs text-[#777]">{order.customer?.email}</p>
              {order.customer?.phone && <p className="text-xs text-[#777]">{order.customer.phone}</p>}{order.customer?.address?.city && <p className="text-xs text-[#777]">{[order.customer.address.city, order.customer.address.country].filter(Boolean).join(", ")}</p>}
              {order.note && <span className="mt-1 inline-block text-xs font-semibold text-[#6337d8]">Buyer note</span>}
              {order.sellerNote && <span className="ml-2 inline-block text-xs font-semibold text-[#555]">Seller note</span>}
            </div>,
            `${order.items?.length ?? 0} item`,
            <div key="shipping">
              <p>{money(order.shipping ?? 0, currency)}</p>
              <p className="text-xs text-[#777]">
                {order.shippingMethodName || order.shippingNote || "-"}
              </p>
            </div>,
            order.trackingNumber || "-",
            <select
              key="status"
              value={order.status}
              onChange={(event) =>
                updateOrder.mutate({
                  orderId: order._id,
                  payload: { status: event.target.value as StoreOrderStatus },
                })
              }
              className="h-8 border bg-white px-2 text-xs outline-none"
            >
              {orderStatuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>,
            <div key="payment"><StatusBadge value={order.paymentStatus} />{order.paymentProvider && <p className="mt-1 text-xs capitalize text-[#777]">{order.paymentProvider}</p>}</div>,
            money(order.total, order.currency || currency),
            <div key="actions" className="flex items-center gap-3">
              <button
                className="text-[#555] hover:text-black"
                onClick={() => setViewOrder(order)}
                aria-label="View order"
              >
                <Eye className="size-4" />
              </button>
              <button
                className="text-red-600"
                onClick={() => deleteOrder.mutate(order._id)}
                aria-label="Delete order"
              >
                <Trash2 className="size-4" />
              </button>
            </div>,
          ])}
          empty="No orders yet"
        />
      </div>
      <Dialog
        open={Boolean(viewOrder)}
        onOpenChange={(next) => !next && setViewOrder(null)}
      >
        <DialogContent className="rounded-none sm:max-w-[900px]">
          <DialogHeader>
            <DialogTitle>
              {viewOrder?.orderNumber ?? "Order details"}
            </DialogTitle>
            <DialogDescription>
              {viewOrder?.customer?.name}{" "}
              {viewOrder?.customer?.email
                ? `- ${viewOrder.customer.email}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {viewOrder && (
            <div className="max-h-[70vh] overflow-y-auto pr-1">
              {viewOrder.items.some((item) => item.imageId || item.imageUrl) && (
                <button
                  className="mb-4 inline-flex h-10 items-center gap-2 border px-4 text-sm font-semibold"
                  onClick={() => void downloadStoreOrderImages(viewOrder)}
                  type="button"
                >
                  <Download className="size-4" />
                  Download all images
                </button>
              )}
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <div className="border p-3">
                  <p className="text-xs text-[#777]">Status</p>
                  <StatusBadge value={viewOrder.status} />
                </div>
                <div className="border p-3">
                  <p className="text-xs text-[#777]">Payment</p>
                  <StatusBadge value={viewOrder.paymentStatus} />
                </div>
                <div className="border p-3">
                  <p className="text-xs text-[#777]">Total</p>
                  <p className="mt-1 font-semibold">
                    {money(viewOrder.total, viewOrder.currency || currency)}
                  </p>
                </div>
              </div>
              <div className="mt-4 grid gap-3 border bg-[#fafafa] p-4 text-sm sm:grid-cols-3">
                <div><p className="text-xs text-[#777]">Collection</p><p className="mt-1 break-words font-semibold">{collectionName(viewOrder.collectionId)}</p></div>
                <div><p className="text-xs text-[#777]">Price sheet used</p><p className="mt-1 break-words font-semibold">{sheetName(viewOrder.priceSheetId)}</p></div>
                <div><p className="text-xs text-[#777]">Payment method</p><p className="mt-1 capitalize font-semibold">{viewOrder.paymentProvider || (viewOrder.paymentStatus === "not-required" ? "Free request" : "Not recorded")}</p></div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <section className="min-w-0 border p-4 text-sm">
                  <h3 className="font-semibold">Customer details</h3>
                  <dl className="mt-3 grid gap-2 break-words">
                    <div><dt className="text-xs text-[#666]">Name</dt><dd>{viewOrder.customer?.name || "Not provided"}</dd></div>
                    <div><dt className="text-xs text-[#666]">Email</dt><dd>{viewOrder.customer?.email || "Not provided"}</dd></div>
                    <div><dt className="text-xs text-[#666]">Phone</dt><dd>{viewOrder.customer?.phone || "Not provided"}</dd></div>
                    <div><dt className="text-xs text-[#666]">Delivery address</dt><dd className="whitespace-pre-line">{deliveryAddress.join("\n") || "Not provided"}</dd></div>
                    {viewOrder.professionalInfo?.company && <div><dt className="text-xs text-[#666]">Company</dt><dd>{viewOrder.professionalInfo.company}</dd></div>}
                    {viewOrder.professionalInfo?.taxId && <div><dt className="text-xs text-[#666]">Tax ID</dt><dd>{viewOrder.professionalInfo.taxId}</dd></div>}
                    {viewOrder.professionalInfo?.invoiceNote && <div><dt className="text-xs text-[#666]">Invoice note</dt><dd className="whitespace-pre-wrap">{viewOrder.professionalInfo.invoiceNote}</dd></div>}
                  </dl>
                </section>
                <section className="min-w-0 border p-4 text-sm">
                  <h3 className="font-semibold">Buyer note</h3>
                  <p className="mt-2 whitespace-pre-wrap break-words text-[#555]">{viewOrder.note || "No note from the buyer."}</p>
                  <form className="mt-4 grid gap-2 border-t pt-4" onSubmit={(event) => {
                    event.preventDefault();
                    const value = sellerNoteDraft.trim();
                    updateOrder.mutate({ orderId: viewOrder._id, payload: { sellerNote: value } }, {
                      onSuccess: () => toast.success("Seller note saved"),
                      onError: (error) => toast.error(error.message),
                    });
                  }}>
                    <label htmlFor="private-seller-note" className="font-semibold">Private seller note</label>
                    <p className="text-xs text-[#666]">Only visible in your Orders dashboard. Not sent to customers or the print lab.</p>
                    <textarea id="private-seller-note" rows={4} maxLength={1000} value={sellerNoteDraft} onChange={(event) => setSellerNoteDraft(event.target.value)} className="w-full resize-y border p-2.5" placeholder="Packing, follow-up, or fulfillment notes" />
                    <Button type="submit" variant="outline" size="sm" className="justify-self-start" disabled={updateOrder.isPending || sellerNoteDraft.trim() === (viewOrder.sellerNote ?? "")}>Save seller note</Button>
                  </form>
                </section>
              </div>
              <div className="mt-4 border p-4 text-sm">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#777]">Customer shipment tracking</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <StoreInput label="Tracking number" value={trackingDraft.trackingNumber} onChange={trackingNumber => setTrackingDraft(v => ({ ...v, trackingNumber }))} />
                  <StoreInput label="Carrier tracking URL" value={trackingDraft.trackingUrl} onChange={trackingUrl => setTrackingDraft(v => ({ ...v, trackingUrl }))} />
                </div>
                <button type="button" disabled={updateOrder.isPending} className="mt-3 inline-flex h-10 items-center gap-2 border px-4 font-semibold disabled:opacity-50" onClick={() => updateOrder.mutate({ orderId: viewOrder._id, payload: trackingDraft }, { onSuccess: () => toast.success('Tracking details saved'), onError: error => toast.error(error.message) })}>Save tracking details</button>
              </div>
              {viewOrder.customerTrackingEnabled && <div className="mt-4 border p-4 text-sm">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#777]">Customer email notifications</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {(['confirmed', 'cancelled', 'delivered'] as const).filter(event => event === 'confirmed' ? viewOrder.customerConfirmationRequested : event === 'cancelled' ? viewOrder.customerCancelledAt : viewOrder.customerDeliveredAt).map(event => {
                    const delivery = viewOrder.customerEmailDelivery?.[event];
                    const state = delivery?.state === 'failed' ? 'Retry scheduled' : delivery?.state || (event === 'confirmed' && viewOrder.paymentStatus === 'unpaid' ? 'Awaiting payment' : 'Queued');
                    return <div key={event} className="min-w-[120px] border px-3 py-2"><p className="capitalize text-xs text-[#777]">{event}</p><p className="mt-1 capitalize font-semibold">{state}</p></div>;
                  })}
                </div>
                <p className="mt-3 text-xs text-[#777]">Each customer email includes a private order-tracking link.</p>
              </div>}
              {viewOrder.printLabNotificationStatus && viewOrder.printLabNotificationStatus !== "not-requested" && (
                <div className="mt-4 border p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#777]">Print company delivery</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <StatusBadge value={viewOrder.printLabNotificationStatus} />
                        {viewOrder.printLabNotificationRecipient && <span className="text-xs text-[#666]">{viewOrder.printLabNotificationRecipient}</span>}
                      </div>
                      {viewOrder.printLabNotificationError && <p className="mt-2 text-xs text-red-600">{viewOrder.printLabNotificationError}</p>}
                    </div>
                    {viewOrder.status !== "cancelled" && ["sent", "failed"].includes(viewOrder.printLabNotificationStatus) && (
                      <button type="button" className="inline-flex h-10 items-center gap-2 border px-4 text-sm font-semibold disabled:opacity-50" disabled={resendPrintLabOrder.isPending} onClick={() => resendPrintLabOrder.mutate(viewOrder._id, { onSuccess: () => toast.success("Print company email resent"), onError: (error) => toast.error(error.message) })}>
                        <Send className="size-4" />
                        {resendPrintLabOrder.isPending ? "Sending..." : "Resend to print company"}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {viewOrder.note && (
                <div className="mt-4 border border-[#d9eee9] bg-[#f4fbf9] p-4 text-sm">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#159d8b]">Request note</p>
                  <p className="mt-2 whitespace-pre-wrap leading-6 text-[#333]">{viewOrder.note}</p>
                </div>
              )}
              <div className="mt-5 grid gap-4">
                {viewOrder.items.map((item, index) => (
                  <article
                    key={`${item.productId ?? item.name}-${index}`}
                    className="grid gap-4 border p-4 md:grid-cols-[180px_1fr]"
                  >
                    <div
                      className="relative overflow-hidden bg-[#f1f1ef]"
                      style={{
                        aspectRatio: storeCropRatio(item.crop?.aspectRatio),
                      }}
                    >
                      {item.imageId || item.imageUrl ? (
                        <img
                          src={
                            storeOrderOriginalSrc(viewOrder._id, item.imageId) ||
                            storeOrderImageSrc(item.imageUrl)
                          }
                          alt={item.name}
                          className="absolute left-1/2 top-1/2 h-full w-full max-w-none"
                          style={{
                            objectFit:
                              item.crop?.fit === "contain"
                                ? "contain"
                                : "cover",
                            transform: item.crop
                              ? `translate(calc(-50% + ${item.crop.x}%), calc(-50% + ${item.crop.y}%)) scale(${item.crop.zoom}) rotate(${item.crop.rotation}deg)`
                              : "translate(-50%, -50%)",
                          }}
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-[#888]">
                          No image
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{item.name}</h3>
                          <p className="mt-1 text-xs text-[#777]">
                            {item.variantLabel || item.type}
                          </p>
                        </div>
                        <p className="font-semibold">
                          {money(item.total, viewOrder.currency || currency)}
                        </p>
                      </div>
                      <div className="mt-4 grid gap-2 text-sm text-[#555] sm:grid-cols-3">
                        <p>Qty: {item.quantity}</p>
                        <p>Unit: {money(item.unitPrice, viewOrder.currency || currency)}</p>
                        <p>Image: {item.imageId || "-"}</p>
                      </div>
                      {item.options && Object.keys(item.options).length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                          {Object.entries(item.options).map(([label, value]) => (
                            <span key={label} className="border bg-[#fafafa] px-2.5 py-1.5 text-[#555]">
                              <strong>{label}:</strong> {value}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.crop && (
                        <p className="mt-3 text-xs text-[#777]">
                          Crop: {item.crop.aspectRatio || "custom"} / zoom{" "}
                          {Number(item.crop.zoom ?? 1).toFixed(2)}
                        </p>
                      )}
                      {(item.imageId || item.imageUrl) && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {item.imageId && (
                            <a
                              className="inline-flex h-10 items-center gap-2 border px-4 text-sm font-semibold"
                              href={storeOrderOriginalSrc(viewOrder._id, item.imageId)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Eye className="size-4" />
                              View original
                            </a>
                          )}
                          <button
                            className="inline-flex h-10 items-center gap-2 border px-4 text-sm font-semibold"
                            onClick={() =>
                              downloadStoreOrderOriginal(item, viewOrder._id)
                            }
                            type="button"
                          >
                            <Download className="size-4" />
                            Download original
                          </button>
                          {item.crop && (
                            <button
                              className="inline-flex h-10 items-center gap-2 border px-4 text-sm font-semibold"
                              onClick={() =>
                                void downloadStoreOrderImage(
                                  item,
                                  `${viewOrder.orderNumber}-${index + 1}`,
                                  viewOrder._id,
                                )
                              }
                              type="button"
                            >
                              <Download className="size-4" />
                              Download modified image
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-none sm:max-w-[760px]">
          <DialogHeader>
            <DialogTitle>Add Order</DialogTitle>
            <DialogDescription>
              Manual order entry with customer and tracking.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <StoreInput
                label="Customer Name"
                value={form.name}
                onChange={(name) => setForm((v) => ({ ...v, name }))}
              />
              <StoreInput
                label="Email"
                value={form.email}
                onChange={(email) => setForm((v) => ({ ...v, email }))}
              />
              <StoreInput
                label="Phone"
                value={form.phone}
                onChange={(phone) => setForm((v) => ({ ...v, phone }))}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <StoreInput
                label="Item"
                value={form.itemName}
                onChange={(itemName) => setForm((v) => ({ ...v, itemName }))}
              />
              <StoreInput
                label="Qty"
                value={form.quantity}
                onChange={(quantity) => setForm((v) => ({ ...v, quantity }))}
              />
              <StoreInput
                label="Unit Price"
                value={form.unitPrice}
                onChange={(unitPrice) => setForm((v) => ({ ...v, unitPrice }))}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <StoreInput
                label="Tax"
                value={form.tax}
                onChange={(tax) => setForm((v) => ({ ...v, tax }))}
              />
              <StoreInput
                label="Discount"
                value={form.discount}
                onChange={(discount) => setForm((v) => ({ ...v, discount }))}
              />
              <StoreInput
                label="Tracking"
                value={form.trackingNumber}
                onChange={(trackingNumber) =>
                  setForm((v) => ({ ...v, trackingNumber }))
                }
              />
              <StoreInput
                label="Shipping Note"
                value={form.shippingNote}
                onChange={(shippingNote) =>
                  setForm((v) => ({ ...v, shippingNote }))
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel className="font-bold">Shipping Method</FieldLabel>
                <select
                  value={form.shippingMethodId}
                  onChange={(event) => {
                    const method = shippingMethods.find(
                      (item) => item._id === event.target.value,
                    );
                    setForm((value) => ({
                      ...value,
                      shippingMethodId: event.target.value,
                      shipping: method
                        ? String(method.price ?? 0)
                        : value.shipping,
                      shippingNote: method
                        ? (method.region ?? "")
                        : value.shippingNote,
                    }));
                  }}
                  className="h-11 border bg-white px-3 text-sm outline-none"
                >
                  <option value="">Manual shipping</option>
                  {shippingMethods.map((method) => (
                    <option key={method._id} value={method._id}>
                      {method.name} - {money(method.price, currency)}
                    </option>
                  ))}
                </select>
              </Field>
              <StoreInput
                label="Shipping Charge"
                value={form.shipping}
                onChange={(shipping) => setForm((v) => ({ ...v, shipping }))}
              />
            </div>
          </FieldGroup>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={!form.email.trim()}
              onClick={addOrder}
            >
              Save Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StorePageShell>
  );
}

function StoreCustomersPanel() {
  const { customersQuery, createCustomer } = useStoreCustomers();
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const customers = customersQuery.data?.data ?? [];
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "" });

  const addCustomer = () => {
    createCustomer.mutate(form, {
      onSuccess: () => {
        setOpen(false);
        setForm({ name: "", email: "", phone: "" });
      },
    });
  };

  return (
    <StorePageShell
      title="Customers"
      subtitle="People who ordered. Repeat buyers are grouped by email."
      action="Add Customer"
      onAction={() => setOpen(true)}
    >
      <div className="border bg-white">
        <StoreTableHeader title={`${customers.length} Customers`} />
        <StoreTable
          columns={["Customer", "Phone", "Orders", "Total Spent", "Last Order"]}
          rows={customers.map((customer) => [
            <div key="name">
              <p className="font-medium">{customer.name}</p>
              <p className="text-xs text-[#777]">{customer.email}</p>
            </div>,
            customer.phone || "-",
            String(customer.orderCount ?? 0),
            money(customer.totalSpent ?? 0, currency),
            customer.lastOrderAt ? formatDate(customer.lastOrderAt) : "-",
          ])}
          empty="No customers yet"
        />
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-none sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Add Customer</DialogTitle>
            <DialogDescription>
              Customer records merge by email.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <StoreInput
              label="Name"
              value={form.name}
              onChange={(name) => setForm((v) => ({ ...v, name }))}
            />
            <StoreInput
              label="Email"
              value={form.email}
              onChange={(email) => setForm((v) => ({ ...v, email }))}
            />
            <StoreInput
              label="Phone"
              value={form.phone}
              onChange={(phone) => setForm((v) => ({ ...v, phone }))}
            />
          </FieldGroup>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={!form.email.trim()}
              onClick={addCustomer}
            >
              Save Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StorePageShell>
  );
}

function StoreCouponsPanel() {
  const { rulesQuery, saveRule, deleteRule } =
    useStoreRules<StoreCouponRecord>("coupons");
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const coupons = rulesQuery.data?.data ?? [];
  const [form, setForm] = useState({
    code: "",
    name: "",
    discountType: "percent",
    amount: "",
  });
  return (
    <StorePageShell title="Coupons" subtitle="Discount codes for checkout.">
      <StoreRuleForm
        fields={[
          ["Code", form.code, (code) => setForm((v) => ({ ...v, code }))],
          ["Name", form.name, (name) => setForm((v) => ({ ...v, name }))],
          [
            "Amount",
            form.amount,
            (amount) => setForm((v) => ({ ...v, amount })),
          ],
        ]}
        extra={
          <select
            value={form.discountType}
            onChange={(event) =>
              setForm((v) => ({ ...v, discountType: event.target.value }))
            }
            className="h-11 border bg-white px-3 text-sm outline-none"
          >
            <option value="percent">Percent</option>
            <option value="fixed">Fixed</option>
          </select>
        }
        onSave={() =>
          saveRule.mutate({
            ...form,
            amount: Number(form.amount),
          } as Partial<StoreCouponRecord>)
        }
      />
      <StoreTable
        columns={["Code", "Name", "Type", "Amount", "Used", "Status", ""]}
        rows={coupons.map((coupon) => [
          coupon.code,
          coupon.name,
          coupon.discountType,
          coupon.discountType === "percent"
            ? `${coupon.amount}%`
            : money(coupon.amount, currency),
          String(coupon.usageCount ?? 0),
          <StatusBadge key="active" value={coupon.active ? "active" : "off"} />,
          <button
            key="delete"
            className="text-red-600"
            onClick={() => deleteRule.mutate(coupon._id)}
          >
            Delete
          </button>,
        ])}
        empty="No coupons yet"
      />
    </StorePageShell>
  );
}

function StoreTaxesPanel() {
  const { rulesQuery, saveRule, deleteRule } =
    useStoreRules<StoreTaxRecord>("taxes");
  const taxes = rulesQuery.data?.data ?? [];
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    _id: "",
    region: "United States",
    rate: "0",
    applyShipping: true,
    applyDigitalDownloads: true,
  });

  const resetTaxForm = () => {
    setForm({
      _id: "",
      region: "United States",
      rate: "0",
      applyShipping: true,
      applyDigitalDownloads: true,
    });
  };

  const saveTax = () => {
    saveRule.mutate(
      {
        _id: form._id || undefined,
        name: `${form.region} Tax`,
        region: form.region,
        rate: Number(form.rate) || 0,
        applyShipping: form.applyShipping,
        applyDigitalDownloads: form.applyDigitalDownloads,
        active: true,
      } as Partial<StoreTaxRecord>,
      {
        onSuccess: () => {
          setOpen(false);
          resetTaxForm();
        },
      },
    );
  };

  return (
    <StorePageShell
      title="Taxes"
      subtitle="Country-wide sales tax rates for checkout."
      action="Add Tax Rate"
      onAction={() => {
        resetTaxForm();
        setOpen(true);
      }}
    >
      <div className="max-w-[920px]">
        <Tabs defaultValue="rates">
          <TabsList className="rounded-none border-b bg-transparent p-0">
            <TabsTrigger
              value="rates"
              className="h-14 rounded-none border border-b-0 px-5 data-[state=active]:bg-white"
            >
              Tax Rates
            </TabsTrigger>
          </TabsList>
          <TabsContent value="rates" className="mt-8">
            <StoreTable
              columns={["Country", "Tax Rate", "Apply To", "Status", ""]}
              rows={taxes.map((tax) => [
                tax.region || "United States",
                `${tax.rate}%`,
                [
                  tax.applyShipping ? "Shipping" : "",
                  tax.applyDigitalDownloads ? "Digital Downloads" : "",
                ]
                  .filter(Boolean)
                  .join(", ") || "-",
                <StatusBadge
                  key="active"
                  value={tax.active ? "active" : "off"}
                />,
                <div
                  key="actions"
                  className="flex justify-end gap-4 text-[#6337d8]"
                >
                  <button
                    aria-label="Edit tax rate"
                    onClick={() => {
                      setForm({
                        _id: tax._id,
                        region: tax.region || "United States",
                        rate: String(tax.rate ?? 0),
                        applyShipping: tax.applyShipping ?? true,
                        applyDigitalDownloads:
                          tax.applyDigitalDownloads ?? true,
                      });
                      setOpen(true);
                    }}
                  >
                    <Settings className="size-4" />
                  </button>
                  <button
                    aria-label="Delete tax rate"
                    onClick={() => deleteRule.mutate(tax._id)}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>,
              ])}
              empty="No tax rates yet"
            />
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-none p-0 sm:max-w-[700px]">
          <DialogHeader className="bg-[#f7f7f7] px-9 py-8">
            <DialogTitle className="text-base tracking-[0.18em]">
              ADD TAX RATE
            </DialogTitle>
            <DialogDescription className="sr-only">
              Create or edit tax rate.
            </DialogDescription>
          </DialogHeader>
          <div className="px-12 py-10">
            <FieldGroup className="gap-7">
              <Field>
                <FieldLabel className="font-bold">Country</FieldLabel>
                <select
                  value={form.region}
                  onChange={(event) =>
                    setForm((value) => ({
                      ...value,
                      region: event.target.value,
                    }))
                  }
                  className="h-12 w-full border bg-white px-4 text-base outline-none"
                >
                  <option>United States</option>
                  <option>Canada</option>
                  <option>United Kingdom</option>
                  <option>Bangladesh</option>
                  <option>Australia</option>
                  <option>Germany</option>
                </select>
                <p className="text-sm leading-6 text-[#7a828c]">
                  Add the country you would like to collect taxes from, then
                  enter a country-wide sales tax rate.
                </p>
              </Field>
              <Field>
                <FieldLabel className="font-bold">Tax Rate (%)</FieldLabel>
                <Input
                  value={form.rate}
                  onChange={(event) =>
                    setForm((value) => ({ ...value, rate: event.target.value }))
                  }
                  className="h-12 rounded-none text-base"
                  inputMode="decimal"
                />
              </Field>
              <label className="flex items-center gap-3 text-sm font-bold">
                <Checkbox
                  checked={form.applyShipping}
                  onCheckedChange={(checked) =>
                    setForm((value) => ({
                      ...value,
                      applyShipping: Boolean(checked),
                    }))
                  }
                />
                Apply Tax on Shipping
              </label>
              <label className="flex items-center gap-3 text-sm font-bold">
                <Checkbox
                  checked={form.applyDigitalDownloads}
                  onCheckedChange={(checked) =>
                    setForm((value) => ({
                      ...value,
                      applyDigitalDownloads: Boolean(checked),
                    }))
                  }
                />
                Apply Tax on Digital Downloads
              </label>
            </FieldGroup>
          </div>
          <DialogFooter className="px-12 pb-10">
            <Button
              variant="outline"
              className="rounded-none border-0"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] px-8 text-white"
              onClick={saveTax}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StorePageShell>
  );
}

function StoreShippingPanel() {
  const { rulesQuery, saveRule, deleteRule } =
    useStoreRules<StoreShippingRecord>("shipping");
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const rates = rulesQuery.data?.data ?? [];
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    _id: "",
    name: "",
    region: "United States",
    price: "",
    shipInternational: false,
  });

  const resetShippingForm = () => {
    setForm({
      _id: "",
      name: "",
      region: "United States",
      price: "",
      shipInternational: false,
    });
  };

  const saveShipping = () => {
    saveRule.mutate(
      {
        _id: form._id || undefined,
        name: form.name,
        region: form.shipInternational ? "International" : form.region,
        shipInternational: form.shipInternational,
        price: Number(form.price) || 0,
        active: true,
      } as Partial<StoreShippingRecord>,
      {
        onSuccess: () => {
          setOpen(false);
          resetShippingForm();
        },
      },
    );
  };

  return (
    <StorePageShell
      title="Shipping"
      subtitle="Create shipping methods for self fulfilled price sheets."
      action="Add Shipping Method"
      onAction={() => {
        resetShippingForm();
        setOpen(true);
      }}
    >
      <div className="max-w-[920px]">
        <Tabs defaultValue="self">
          <TabsList className="rounded-none border-b bg-transparent p-0">
            <TabsTrigger
              value="self"
              className="h-14 rounded-none border border-b-0 px-5 data-[state=active]:bg-white"
            >
              Self Fulfillment
            </TabsTrigger>
            <TabsTrigger
              value="auto"
              className="h-14 rounded-none px-5 text-[#6337d8]"
            >
              Automatic Fulfillment
            </TabsTrigger>
          </TabsList>
          <TabsContent value="self" className="mt-8">
            <p className="max-w-[850px] text-sm leading-6 text-[#7a828c]">
              Create shipping methods that will apply to all your Self
              fulfillment price sheets. You will need to create at least one
              shipping method for the country you'd like to sell to.
            </p>
            <div className="mt-8 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="px-2 py-4 font-bold">Shipping method</th>
                    <th className="px-2 py-4 font-bold">Fee per order</th>
                    <th className="px-2 py-4 font-bold">Ships to</th>
                    <th className="px-2 py-4 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rates.length ? (
                    rates.map((rate) => (
                      <tr key={rate._id} className="border-b">
                        <td className="px-2 py-5">{rate.name}</td>
                        <td className="px-2 py-5">
                          {money(rate.price, currency)}
                        </td>
                        <td className="px-2 py-5">
                          {rate.shipInternational
                            ? "International"
                            : rate.region || "United States"}
                        </td>
                        <td className="px-2 py-5">
                          <div className="flex justify-end gap-4 text-[#6337d8]">
                            <button
                              aria-label="Edit shipping method"
                              onClick={() => {
                                setForm({
                                  _id: rate._id,
                                  name: rate.name,
                                  region: rate.region || "United States",
                                  price: String(rate.price ?? 0),
                                  shipInternational: Boolean(
                                    rate.shipInternational,
                                  ),
                                });
                                setOpen(true);
                              }}
                            >
                              <Settings className="size-4" />
                            </button>
                            <button
                              aria-label="Delete shipping method"
                              onClick={() => deleteRule.mutate(rate._id)}
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-2 py-12 text-center text-[#777]"
                      >
                        No shipping methods yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>
          <TabsContent
            value="auto"
            className="mt-8 border bg-[#fafafa] p-8 text-sm leading-6 text-[#667085]"
          >
            Automatic fulfillment can be connected later when vendor integration
            is ready.
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-none p-0 sm:max-w-[700px]">
          <DialogHeader className="bg-[#f7f7f7] px-9 py-8">
            <DialogTitle className="text-base tracking-[0.18em]">
              ADD SHIPPING METHOD
            </DialogTitle>
            <DialogDescription className="sr-only">
              Create or edit self fulfillment shipping method.
            </DialogDescription>
          </DialogHeader>
          <div className="px-12 py-10">
            <FieldGroup className="gap-7">
              <Field>
                <FieldLabel className="font-bold">
                  Name this Shipping method
                </FieldLabel>
                <Input
                  value={form.name}
                  onChange={(event) =>
                    setForm((value) => ({ ...value, name: event.target.value }))
                  }
                  placeholder="e.g. USPS Priority Mail Express, Fedex 2Days"
                  className="h-12 rounded-none text-base"
                />
                <p className="text-sm leading-6 text-[#7a828c]">
                  You can add multiple shipping methods for each country. Each
                  order is charged a flat fee.
                </p>
              </Field>
              <Field>
                <FieldLabel className="font-bold">
                  Flat fee per order
                </FieldLabel>
                <Input
                  value={form.price}
                  onChange={(event) =>
                    setForm((value) => ({
                      ...value,
                      price: event.target.value,
                    }))
                  }
                  placeholder="0.00"
                  className="h-12 rounded-none text-base"
                  inputMode="decimal"
                />
              </Field>
              <Field>
                <FieldLabel className="font-bold">Country</FieldLabel>
                <select
                  value={form.region}
                  onChange={(event) =>
                    setForm((value) => ({
                      ...value,
                      region: event.target.value,
                    }))
                  }
                  className="h-12 w-full border bg-white px-4 text-base outline-none"
                  disabled={form.shipInternational}
                >
                  <option>United States</option>
                  <option>Canada</option>
                  <option>United Kingdom</option>
                  <option>Bangladesh</option>
                  <option>Australia</option>
                  <option>Germany</option>
                </select>
                <p className="text-sm leading-6 text-[#7a828c]">
                  Specify which country this shipping method is assigned to.
                </p>
              </Field>
              <label className="flex items-center gap-3 text-sm font-bold">
                <Checkbox
                  checked={form.shipInternational}
                  onCheckedChange={(checked) =>
                    setForm((value) => ({
                      ...value,
                      shipInternational: Boolean(checked),
                    }))
                  }
                />
                Ship to international
              </label>
            </FieldGroup>
          </div>
          <DialogFooter className="px-12 pb-10">
            <Button
              variant="outline"
              className="rounded-none border-0"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] px-8 text-white"
              disabled={!form.name.trim()}
              onClick={saveShipping}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StorePageShell>
  );
}

const defaultStoreSettings: StoreSettingsRecord = {
  globalStatus: false,
  currency: "EUR",
  orderDelay: "6 Hours",
  maintainMarkup: true,
  roundPricesUpTo: ".00",
  paymentMethods: {
    stripe: {
      enabled: false,
      accountLink: "",
      publishableKey: "",
      secretKey: "",
    },
    paypal: {
      enabled: false,
      environment: "sandbox",
      clientId: "",
      clientSecret: "",
      webhookId: "",
    },
  },
  links: [],
  giftCardSharingEmail: "",
  termsOfSale: "",
  digitalImageLicense: "",
};

function StoreSettingsPanel() {
  const { settingsQuery, saveSettings, testPayPal } = useStoreSettings();
  const [form, setForm] = useState<StoreSettingsRecord>(defaultStoreSettings);
  const paypalWebhookUrl = `${process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000"}/public/collections/store/paypal/webhook`;

  useEffect(() => {
    if (settingsQuery.data?.data) {
      const visibleSettings = { ...settingsQuery.data.data };
      delete visibleSettings.domain;
      setForm({
        ...defaultStoreSettings,
        ...visibleSettings,
        paymentMethods: {
          ...defaultStoreSettings.paymentMethods,
          ...(settingsQuery.data.data.paymentMethods ?? {}),
        },
        links: settingsQuery.data.data.links ?? [],
      });
    }
  }, [settingsQuery.data]);

  const setStripe = (value: Partial<NonNullable<StoreSettingsRecord["paymentMethods"]["stripe"]>>) => {
    setForm((current) => ({
      ...current,
      paymentMethods: {
        ...current.paymentMethods,
        stripe: { ...(current.paymentMethods.stripe ?? { enabled: false }), ...value },
      },
    }));
  };

  const setPayPal = (value: Partial<NonNullable<StoreSettingsRecord["paymentMethods"]["paypal"]>>) => {
    setForm((current) => ({
      ...current,
      paymentMethods: {
        ...current.paymentMethods,
        paypal: { ...(current.paymentMethods.paypal ?? { enabled: false }), ...value },
      },
    }));
  };

  const testPayPalConnection = async () => {
    try {
      await saveSettings.mutateAsync(form);
      const result = await testPayPal.mutateAsync();
      toast.success(result?.data?.message ?? "PayPal connection successful");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PayPal connection failed");
    }
  };

  const updateLink = (
    index: number,
    value: Partial<{ label: string; url: string }>,
  ) => {
    setForm((current) => ({
      ...current,
      links: current.links.map((link, itemIndex) =>
        itemIndex === index ? { ...link, ...value } : link,
      ),
    }));
  };

  return (
    <StorePageShell
      title="Store Settings"
      subtitle="Checkout, payment methods, terms, and digital license."
      action={saveSettings.isPending ? "Saving..." : "Save Settings"}
      onAction={() => saveSettings.mutate(form)}
    >
      <div className="max-w-[760px]">
        <section className="border bg-white p-6">
          <p className="text-sm font-bold">Store Global Status</p>
          <div className="mt-4 flex items-center gap-3">
            <Switch
              checked={form.globalStatus}
              onCheckedChange={(globalStatus) =>
                setForm((current) => ({ ...current, globalStatus }))
              }
            />
            <span className="text-sm">{form.globalStatus ? "On" : "Off"}</span>
          </div>
          <p className="mt-3 text-xs text-[#777]">
            Turn store checkout on/off globally.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-sm font-bold">Payment Methods</h2>
          <div className="mt-4 bg-[#f6f6f6] p-5">
            <div className="flex items-center justify-between gap-5">
              <div>
                <p className="text-lg font-bold">stripe</p>
                <p className="mt-2 text-sm text-[#667085]">
                  Client pays directly to this store owner's Stripe account.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={Boolean(form.paymentMethods.stripe?.enabled)}
                  onCheckedChange={(enabled) => setStripe({ enabled })}
                />
                <span className="text-xs">
                  {form.paymentMethods.stripe?.enabled ? "On" : "Off"}
                </span>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <StoreInput
                label="Publishable Key"
                value={form.paymentMethods.stripe?.publishableKey ?? ""}
                onChange={(publishableKey) => setStripe({ publishableKey })}
              />
              <Field>
                <FieldLabel className="font-bold">Secret Key</FieldLabel>
                <Input
                  type="password"
                  value={form.paymentMethods.stripe?.secretKey ?? ""}
                  onChange={(event) =>
                    setStripe({ secretKey: event.target.value })
                  }
                  placeholder="Write secret key only when changing"
                  className="h-11 rounded-none bg-white"
                />
                <p className="text-xs text-[#777]">
                  Write-only. Saved key is never shown again.
                </p>
              </Field>
              <StoreInput
                label="Stripe Account / Dashboard Link"
                value={form.paymentMethods.stripe?.accountLink ?? ""}
                onChange={(accountLink) => setStripe({ accountLink })}
              />
            </div>
          </div>

          <div className="mt-4 bg-[#f6f6f6] p-5">
            <div className="flex items-center justify-between gap-5">
              <div>
                <p className="text-lg font-bold text-[#003087]">PayPal</p>
                <p className="mt-2 text-sm text-[#667085]">
                  Accept PayPal using this store owner's own PayPal Business app credentials.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={Boolean(form.paymentMethods.paypal?.enabled)}
                  onCheckedChange={(enabled) => setPayPal({ enabled })}
                />
                <span className="text-xs">{form.paymentMethods.paypal?.enabled ? "On" : "Off"}</span>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel className="font-bold">Environment</FieldLabel>
                <select
                  value={form.paymentMethods.paypal?.environment ?? "sandbox"}
                  onChange={(event) => setPayPal({ environment: event.target.value === "live" ? "live" : "sandbox" })}
                  className="h-11 w-full rounded-none border bg-white px-3 text-sm outline-none"
                >
                  <option value="sandbox">Sandbox &mdash; test payments</option>
                  <option value="live">Live &mdash; real payments</option>
                </select>
              </Field>
              <StoreInput
                label="PayPal Client ID"
                value={form.paymentMethods.paypal?.clientId ?? ""}
                onChange={(clientId) => setPayPal({ clientId })}
              />
              <Field>
                <FieldLabel className="font-bold">PayPal Client Secret</FieldLabel>
                <Input
                  type="password"
                  value={form.paymentMethods.paypal?.clientSecret ?? ""}
                  onChange={(event) => setPayPal({ clientSecret: event.target.value })}
                  placeholder="Write secret only when changing"
                  className="h-11 rounded-none bg-white"
                />
                <p className="text-xs text-[#777]">
                  {form.paymentMethods.paypal?.hasClientSecret ? "A client secret is saved. Enter a new one only to replace it." : "Write-only. Saved secret is never shown again."}
                </p>
              </Field>
              <StoreInput
                label="PayPal Webhook ID (optional)"
                value={form.paymentMethods.paypal?.webhookId ?? ""}
                onChange={(webhookId) => setPayPal({ webhookId })}
              />
            </div>
            <div className="mt-4 border-t border-[#ddd] pt-4">
              <div className="border border-[#d8e7f3] bg-[#f7fbff] p-4 text-xs leading-5 text-[#52606d]">
                <p className="font-bold text-[#003087]">How to connect PayPal</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  <li>Open PayPal Developer Dashboard, then Apps & Credentials and create a REST API app.</li>
                  <li>Use Sandbox first. Copy the app Client ID and Secret here, save, then press Test PayPal connection.</li>
                  <li>For real payments use the Live app credentials, switch Environment to Live, save and test again.</li>
                  <li>Optional backup verification: add a webhook in the same PayPal app, use the URL below, then paste its Webhook ID here.</li>
                </ol>
                <div className="mt-3 break-all border bg-white p-3 font-mono text-[11px] text-[#334155]">{paypalWebhookUrl}</div>
                <p className="mt-2">Recommended event: PAYMENT.CAPTURE.COMPLETED. Checkout still verifies and captures through PayPal when Webhook ID is empty.</p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-[520px] text-xs leading-5 text-[#667085]">
                  Stripe and PayPal are independent. Keep either one enabled, or keep both enabled and let the client choose at checkout.
                </p>
              <div className="flex flex-wrap gap-2">
                <a href="https://developer.paypal.com/dashboard/" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center border bg-white px-4 text-xs font-bold text-[#003087] hover:bg-[#f3f9ff]">Get PayPal credentials</a>
                <Button type="button" variant="outline" onClick={() => void testPayPalConnection()} disabled={saveSettings.isPending || testPayPal.isPending} className="h-10 rounded-none border-[#0070ba] text-[#003087]">
                  {(saveSettings.isPending || testPayPal.isPending) && <Loader2 className="size-4 animate-spin" />} Test PayPal connection
                </Button>
              </div>
            </div>
          </div>
        </div>
        </section>

        <section className="mt-8 grid gap-6">
          <div>
            <p className="text-sm font-bold">Store Currency</p>
            <select
              value={form.currency}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  currency: event.target.value,
                }))
              }
              className="mt-3 h-11 w-full border bg-white px-3 text-sm outline-none"
            >
              <option value="EUR">Euro (EUR)</option>
            </select>
          </div>
          <div>
            <p className="text-sm font-bold">Order Delay</p>
            <select
              value={form.orderDelay}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  orderDelay: event.target.value,
                }))
              }
              className="mt-3 h-11 w-full border bg-white px-3 text-sm outline-none"
            >
              <option>None</option>
              <option>6 Hours</option>
              <option>12 Hours</option>
              <option>24 Hours</option>
            </select>
          </div>
          <div>
            <p className="text-sm font-bold">Maintain Markup Percentage</p>
            <div className="mt-3 flex items-center gap-3">
              <Switch
                checked={form.maintainMarkup}
                onCheckedChange={(maintainMarkup) =>
                  setForm((current) => ({ ...current, maintainMarkup }))
                }
              />
              <span className="text-sm">
                {form.maintainMarkup ? "On" : "Off"}
              </span>
            </div>
          </div>
          <div>
            <p className="text-sm font-bold">Round prices up to</p>
            <select
              value={form.roundPricesUpTo}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  roundPricesUpTo: event.target.value,
                }))
              }
              className="mt-3 h-11 w-full border bg-white px-3 text-sm outline-none"
            >
              <option>.00</option>
              <option>.50</option>
              <option>.99</option>
            </select>
          </div>
        </section>

        <section className="mt-10 border bg-white p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold">Checkout Links</h2>
            <button
              className="text-sm font-bold text-[#6337d8]"
              onClick={() =>
                setForm((current) => ({
                  ...current,
                  links: [...current.links, { label: "", url: "" }],
                }))
              }
            >
              + Add link
            </button>
          </div>
          <div className="mt-4 flex flex-col gap-3">
            {form.links.map((link, index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
              >
                <Input
                  value={link.label}
                  onChange={(event) =>
                    updateLink(index, { label: event.target.value })
                  }
                  placeholder="Label"
                  className="h-11 rounded-none"
                />
                <Input
                  value={link.url}
                  onChange={(event) =>
                    updateLink(index, { url: event.target.value })
                  }
                  placeholder="https://..."
                  className="h-11 rounded-none"
                />
                <Button
                  variant="outline"
                  className="h-11 rounded-none"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      links: current.links.filter(
                        (_, itemIndex) => itemIndex !== index,
                      ),
                    }))
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <Field>
            <FieldLabel className="font-bold">
              Gift Card Sharing Email
            </FieldLabel>
            <Input
              value={form.giftCardSharingEmail}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  giftCardSharingEmail: event.target.value,
                }))
              }
              className="mt-3 h-11 rounded-none"
              placeholder="Gift Card Sharing"
            />
          </Field>
        </section>

        <section className="mt-10">
          <Field>
            <FieldLabel className="font-bold">Terms of Sale</FieldLabel>
            <RichTextEditor
              value={form.termsOfSale}
              onChange={(termsOfSale) =>
                setForm((current) => ({ ...current, termsOfSale }))
              }
            />
          </Field>
        </section>

        <section className="mt-10">
          <Field>
            <FieldLabel className="font-bold">Digital Image License</FieldLabel>
            <RichTextEditor
              value={form.digitalImageLicense}
              onChange={(digitalImageLicense) =>
                setForm((current) => ({ ...current, digitalImageLicense }))
              }
            />
          </Field>
        </section>
      </div>
    </StorePageShell>
  );
}

function PaymentMethodRow({
  title,
  text,
  enabled,
  link,
  placeholder,
  onEnabled,
  onLink,
}: {
  title: string;
  text: string;
  enabled: boolean;
  link: string;
  placeholder: string;
  onEnabled: (value: boolean) => void;
  onLink: (value: string) => void;
}) {
  return (
    <div className="grid gap-4 bg-[#f6f6f6] p-5 md:grid-cols-[120px_1fr_110px] md:items-center">
      <p className="font-bold">{title}</p>
      <div>
        <p className="text-sm font-semibold">{text}</p>
        <Input
          value={link}
          onChange={(event) => onLink(event.target.value)}
          placeholder={placeholder}
          className="mt-3 h-10 rounded-none bg-white"
        />
      </div>
      <div className="flex items-center gap-2">
        <Switch checked={enabled} onCheckedChange={onEnabled} />
        <span className="text-xs">{enabled ? "On" : "Off"}</span>
      </div>
    </div>
  );
}

function StorePageShell({
  title,
  subtitle,
  action,
  onAction,
  children,
}: {
  title: string;
  subtitle: string;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="w-full">
      <div className="flex flex-col gap-4 border-b border-[#ece8f3] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-medium leading-none">{title}</h1>
          <p className="mt-3 max-w-[680px] text-sm leading-6 text-[#666]">
            {subtitle}
          </p>
        </div>
        {action && (
          <Button
            className="h-10 w-fit rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] px-6 text-sm font-bold text-white shadow-[0_10px_24px_rgba(99,55,216,.18)] hover:opacity-95"
            onClick={onAction}
          >
            <PlusCircle data-icon="inline-start" />
            {action}
          </Button>
        )}
      </div>
      <div className="mt-8">{children}</div>
    </div>
  );
}

function StoreTableHeader({ title }: { title: string }) {
  return (
    <div className="flex h-14 items-center justify-between border-b px-5">
      <p className="text-sm font-bold">{title}</p>
    </div>
  );
}

function StoreTable({
  columns,
  rows,
  empty,
}: {
  columns: string[];
  rows: ReactNode[][];
  empty: string;
}) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-[#e9e5f0] bg-white shadow-[0_10px_28px_rgba(39,25,85,.04)]">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead className="bg-[#fafafa] text-xs uppercase tracking-wide text-[#777]">
          <tr>
            {columns.map((column) => (
              <th key={column} className="border-b px-5 py-4 font-bold">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row, index) => (
              <tr key={index} className="border-b last:border-b-0">
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="px-5 py-4 align-middle text-[#333]"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td
                colSpan={columns.length}
                className="px-5 py-12 text-center text-[#777]"
              >
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StoreInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel className="font-bold">{label}</FieldLabel>
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-none"
      />
    </Field>
  );
}

function StoreRuleForm({
  fields,
  extra,
  onSave,
}: {
  fields: [string, string, (value: string) => void][];
  extra?: ReactNode;
  onSave: () => void;
}) {
  return (
    <div className="mb-6 border bg-[#fafafa] p-5">
      <div className="grid gap-4 md:grid-cols-4">
        {fields.map(([label, value, onChange]) => (
          <StoreInput
            key={label}
            label={label}
            value={value}
            onChange={onChange}
          />
        ))}
        {extra && (
          <Field>
            <FieldLabel className="font-bold">Type</FieldLabel>
            {extra}
          </Field>
        )}
      </div>
      <Button
        className="mt-4 h-10 rounded-none bg-[#6337d8] px-6 text-white"
        onClick={onSave}
      >
        Save
      </Button>
    </div>
  );
}

function StatusBadge({ value }: { value: string }) {
  const danger = ["cancelled", "refunded", "off"].includes(value);
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center rounded-full px-3 text-xs font-bold capitalize",
        danger ? "bg-[#fff0f0] text-red-600" : "bg-[#f0ebff] text-[#5a2fc5]",
      )}
    >
      {value === "not-required" ? "Not required" : value}
    </span>
  );
}

function money(value: number, currency = "EUR") {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
    }).format(Number(value || 0));
  } catch {
    return `\u20AC${Number(value || 0).toFixed(2)}`;
  }
}

function getPricingProductCount(
  sheet?: (StorePriceSheetRecord & { products?: StoreProductRecord[] }) | null,
) {
  return (sheet?.products ?? []).length;
}

function pickPrimaryPricingSheet(
  sheets: StorePriceSheetRecord[],
  detailedSheets: Array<
    (StorePriceSheetRecord & { products?: StoreProductRecord[] }) | null
  >,
) {
  if (!detailedSheets.length) return null;

  return detailedSheets.reduce<
    (StorePriceSheetRecord & { products?: StoreProductRecord[] }) | null
  >((best, current) => {
    if (!current) return best;
    if (!best) return current;

    const currentCount = getPricingProductCount(current);
    const bestCount = getPricingProductCount(best);

    if (currentCount > bestCount) return current;
    if (currentCount < bestCount) return best;

    if (current.isDefault && !best.isDefault) return current;
    if (!current.isDefault && best.isDefault) return best;

    const currentIndex = sheets.findIndex((sheet) => sheet._id === current._id);
    const bestIndex = sheets.findIndex((sheet) => sheet._id === best._id);
    return currentIndex !== -1 && (bestIndex === -1 || currentIndex < bestIndex)
      ? current
      : best;
  }, null);
}

const defaultFreePrintSizes = ["4 x 6", "5 x 7", "8 x 10", "8 x 12"];
const defaultFreePrintPapers = ["Glossy", "Matte"];

type FreePrintConfigForm = { sizes: string; papers: string };

function freePrintConfigForm(
  sheet?: StorePriceSheetRecord | null,
): FreePrintConfigForm {
  return {
    sizes: (sheet?.freePrintSizes?.length
      ? sheet.freePrintSizes
      : defaultFreePrintSizes
    ).join(", "),
    papers: (sheet?.freePrintPapers?.length
      ? sheet.freePrintPapers
      : defaultFreePrintPapers
    ).join(", "),
  };
}

function FreePrintConfigDialog({
  open,
  form,
  pending,
  onOpenChange,
  onFormChange,
  onSave,
}: {
  open: boolean;
  form: FreePrintConfigForm;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onFormChange: (form: FreePrintConfigForm) => void;
  onSave: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none sm:max-w-[580px]">
        <DialogHeader>
          <DialogTitle>FREE PRINT SIZE</DialogTitle>
          <DialogDescription>
            Configure size and paper choices shown in Free Print Requests. Paid
            store products stay unchanged.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-6">
          <Field>
            <FieldLabel className="font-bold">Sizes</FieldLabel>
            <Input
              value={form.sizes}
              onChange={(event) =>
                onFormChange({ ...form, sizes: event.target.value })
              }
              placeholder="4 x 6, 5 x 7, 8 x 10"
              className="h-12 rounded-none"
            />
            <p className="text-sm text-[#777]">
              Comma-separated size labels shown to visitors.
            </p>
          </Field>
          <Field>
            <FieldLabel className="font-bold">Paper</FieldLabel>
            <Input
              value={form.papers}
              onChange={(event) =>
                onFormChange({ ...form, papers: event.target.value })
              }
              placeholder="Glossy, Matte"
              className="h-12 rounded-none"
            />
            <p className="text-sm text-[#777]">
              Comma-separated paper labels shown to visitors.
            </p>
          </Field>
          <p className="border bg-[#fafafa] px-4 py-3 text-sm text-[#666]">
            Visitor chooses quantity when submitting request.
          </p>
        </FieldGroup>
        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-none"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="rounded-none bg-[#6337d8] text-white"
            disabled={pending}
            onClick={onSave}
          >
            {pending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StorePricingPanel() {
  const router = useRouter();
  const { priceSheetsQuery, createPriceSheet } = useStorePriceSheets();
  const deleteProduct = useStoreProductDelete();
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const sheets = priceSheetsQuery.data?.data ?? [];
  const priceSheetDetails = useStorePriceSheetDetails(
    sheets.map((sheet) => sheet._id),
  );
  const detailedSheets = priceSheetDetails
    .map((query) => query.data?.data ?? null)
    .filter(
      (
        sheet,
      ): sheet is StorePriceSheetRecord & { products: StoreProductRecord[] } =>
        Boolean(sheet),
    );
  const pricingSheet = pickPrimaryPricingSheet(sheets, detailedSheets);
  const { updatePriceSheet } = useStorePriceSheet(pricingSheet?._id);
  const products = detailedSheets.flatMap((sheet) => sheet.products ?? []);
  const creatingDefault = useRef(false);
  const pricingLoading = priceSheetDetails.some((query) => query.isLoading);
  const [deleteTarget, setDeleteTarget] = useState<StoreProductRecord | null>(
    null,
  );
  const [freePrintConfigOpen, setFreePrintConfigOpen] = useState(false);
  const [freePrintForm, setFreePrintForm] = useState<FreePrintConfigForm>(() =>
    freePrintConfigForm(),
  );

  useEffect(() => {
    if (
      priceSheetsQuery.isLoading ||
      sheets.length ||
      createPriceSheet.isPending ||
      creatingDefault.current
    ) {
      return;
    }
    creatingDefault.current = true;
    createPriceSheet.mutate(
      {
        name: "Default Print Store Pricing",
        isDefault: true,
        minimumOrderAmount: 0,
      },
      {
        onSettled: () => {
          creatingDefault.current = false;
        },
      },
    );
  }, [createPriceSheet, priceSheetsQuery.isLoading, sheets.length]);

  const groupedProducts = products.reduce<Record<string, StoreProductRecord[]>>(
    (groups, product) => {
      const key =
        product.type === "digital-download"
          ? "Digital Downloads"
          : product.type === "package"
            ? "Packages"
            : product.category || "Prints";
      groups[key] = [...(groups[key] ?? []), product];
      return groups;
    },
    Object.create(null),
  );
  const orderedGroups = [
    ...["Prints", "Wall Art", "Packages", "Digital Downloads"].filter(
      (category) => groupedProducts[category]?.length,
    ),
    ...Object.keys(groupedProducts).filter(
      (category) =>
        !["Prints", "Wall Art", "Packages", "Digital Downloads"].includes(
          category,
        ),
    ),
  ];

  const goAdd = (type: StoreProductType) => {
    if (!pricingSheet?._id) return;
    router.push(`/dashboard/store-gallery/pricing/new?type=${type}`);
  };

  const saveFreePrintConfig = () => {
    const sizes = parseProductOptionValues(freePrintForm.sizes);
    const papers = parseProductOptionValues(freePrintForm.papers);
    if (!sizes.length || !papers.length) {
      toast.error("Add at least one size and one paper option");
      return;
    }
    updatePriceSheet.mutate(
      { freePrintSizes: sizes, freePrintPapers: papers },
      {
        onSuccess: () => {
          setFreePrintConfigOpen(false);
          toast.success("Free print options saved");
        },
      },
    );
  };

  if (
    priceSheetsQuery.isLoading ||
    createPriceSheet.isPending ||
    pricingLoading
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#666]">
        Loading pricing...
      </div>
    );
  }

  if (!sheets.length) {
    return (
      <div className="mx-auto flex max-w-[855px] min-h-[420px] flex-col items-center justify-center border bg-[#fafafa] p-8 text-center">
        <CreditCard className="size-10 text-[#999]" />
        <p className="mt-5 font-bold">Default pricing not ready</p>
        <Button
          className="mt-6 h-10 rounded-none bg-[#6337d8] px-7 text-sm font-bold text-white"
          onClick={() =>
            createPriceSheet.mutate({
              name: "Default Print Store Pricing",
              isDefault: true,
              minimumOrderAmount: 0,
            })
          }
        >
          Create Default Pricing
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[950px] px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-5 border-b pb-5">
        <div>
          <h1 className="text-[28px] font-medium leading-none">
            Pricing Sheet
          </h1>
          <p className="mt-3 text-sm text-[#666]">
            Update digital downloads, print items, and fulfillment products used
            by public galleries.
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="h-10 rounded-none bg-[#6337d8] px-6 text-sm font-bold text-white">
              <PlusCircle data-icon="inline-start" />
              Add Product
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[calc(100vw-2rem)] max-w-[300px] rounded-none border-[#dedede] p-5 shadow-[0_18px_35px_rgba(0,0,0,0.18)]"
            align="end"
          >
            <DropdownMenuGroup className="flex flex-col gap-4">
              <DropdownMenuItem
                className="cursor-pointer items-start gap-4 rounded-none p-2"
                onClick={() => goAdd("self-fulfilled")}
              >
                <Images className="mt-1 size-5 text-[#8a949e]" />
                <span>
                  <span className="block font-bold text-[#222]">
                    Print / Wall Art Item
                  </span>
                  <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                    Add a product with image, prices, variants, and hide
                    controls.
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer items-start gap-4 rounded-none p-2"
                onClick={() => goAdd("digital-download")}
              >
                <Download className="mt-1 size-5 text-[#8a949e]" />
                <span>
                  <span className="block font-bold text-[#222]">
                    Digital Download
                  </span>
                  <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                    Sell downloadable files from the public gallery.
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer items-start gap-4 rounded-none p-2"
                onClick={() => goAdd("package")}
              >
                <Package className="mt-1 size-5 text-[#8a949e]" />
                <span>
                  <span className="block font-bold text-[#222]">Package</span>
                  <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                    Sell a group of existing products at one price.
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer items-start gap-4 rounded-none p-2"
                onClick={() => {
                  setFreePrintForm(freePrintConfigForm(pricingSheet));
                  setFreePrintConfigOpen(true);
                }}
              >
                <Printer className="mt-1 size-5 text-[#159d8b]" />
                <span>
                  <span className="block font-bold text-[#222]">
                    Free Print Request
                  </span>
                  <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                    Configure free-request paper sizes and paper types.
                  </span>
                </span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {products.length ? (
        <div className="mt-9 flex flex-col gap-12">
          {orderedGroups.map((category) => (
            <section key={category}>
              <h2 className="text-lg font-medium">{category}</h2>
              <div className="mt-5 grid gap-8 border-t pt-5 sm:grid-cols-2 md:grid-cols-4">
                {groupedProducts[category].map((product) => (
                  <ProductTile
                    key={product._id}
                    product={product}
                    currency={currency}
                    onEdit={() =>
                      router.push(
                        `/dashboard/store-gallery/pricing/${product._id}`,
                      )
                    }
                    onDelete={() => setDeleteTarget(product)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-9 flex min-h-[260px] flex-col items-center justify-center border bg-[#fafafa] p-8 text-center">
          <Package className="size-10 text-[#aaa]" />
          <p className="mt-5 font-bold">No pricing products yet</p>
          <p className="mt-2 text-sm text-[#666]">
            Add digital downloads or fulfillment products.
          </p>
        </div>
      )}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete product"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" from this pricing sheet?`
            : ""
        }
        pending={deleteProduct.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget?.priceSheetId) return;
          deleteProduct.mutate(
            {
              priceSheetId: deleteTarget.priceSheetId,
              productId: deleteTarget._id,
            },
            { onSuccess: () => setDeleteTarget(null) },
          );
        }}
      />
      <FreePrintConfigDialog
        open={freePrintConfigOpen}
        form={freePrintForm}
        pending={updatePriceSheet.isPending}
        onOpenChange={setFreePrintConfigOpen}
        onFormChange={setFreePrintForm}
        onSave={saveFreePrintConfig}
      />
    </div>
  );
}

function StorePricingRouteEditor({
  productId,
  productType,
}: {
  productId: string;
  productType?: StoreProductType;
}) {
  const router = useRouter();
  const { priceSheetsQuery, createPriceSheet } = useStorePriceSheets();
  const sheets = priceSheetsQuery.data?.data ?? [];
  const priceSheetDetails = useStorePriceSheetDetails(
    sheets.map((sheet) => sheet._id),
  );
  const detailedSheets = priceSheetDetails
    .map((query) => query.data?.data ?? null)
    .filter(
      (
        sheet,
      ): sheet is StorePriceSheetRecord & { products: StoreProductRecord[] } =>
        Boolean(sheet),
    );
  const pricingSheet = pickPrimaryPricingSheet(sheets, detailedSheets);
  const ownerSheet =
    productId === "new"
      ? pricingSheet
      : (detailedSheets.find((sheet) =>
          (sheet.products ?? []).some((item) => item._id === productId),
        ) ?? null);
  const editingProduct =
    productId === "new"
      ? null
      : (ownerSheet?.products?.find((item) => item._id === productId) ?? null);
  const type = editingProduct?.type ?? productType ?? "self-fulfilled";
  const { createProduct, updateProduct, deleteProduct } = useStorePriceSheet(
    ownerSheet?._id,
  );
  const creatingDefault = useRef(false);
  const pricingLoading = priceSheetDetails.some((query) => query.isLoading);

  useEffect(() => {
    if (
      priceSheetsQuery.isLoading ||
      sheets.length ||
      createPriceSheet.isPending ||
      creatingDefault.current
    ) {
      return;
    }
    creatingDefault.current = true;
    createPriceSheet.mutate(
      {
        name: "Default Print Store Pricing",
        isDefault: true,
        minimumOrderAmount: 0,
      },
      {
        onSettled: () => {
          creatingDefault.current = false;
        },
      },
    );
  }, [createPriceSheet, priceSheetsQuery.isLoading, sheets.length]);

  useEffect(() => {
    if (
      productId !== "new" &&
      !priceSheetsQuery.isLoading &&
      !pricingLoading &&
      !editingProduct
    ) {
      router.push("/dashboard/store-gallery/pricing");
    }
  }, [
    editingProduct,
    priceSheetsQuery.isLoading,
    pricingLoading,
    productId,
    router,
  ]);

  if (
    priceSheetsQuery.isLoading ||
    createPriceSheet.isPending ||
    pricingLoading ||
    !ownerSheet?._id
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#666]">
        Loading pricing product...
      </div>
    );
  }

  return (
    <ProductEditorDialog
      open={true}
      type={type}
      product={editingProduct}
      products={ownerSheet?.products ?? []}
      pending={createProduct.isPending || updateProduct.isPending}
      onOpenChange={(open) => {
        if (!open) router.push("/dashboard/store-gallery/pricing");
      }}
      onSave={(payload) =>
        editingProduct
          ? updateProduct.mutate(
              { productId: editingProduct._id, payload },
              {
                onSuccess: () =>
                  router.push("/dashboard/store-gallery/pricing"),
              },
            )
          : createProduct.mutate(payload, {
              onSuccess: () => router.push("/dashboard/store-gallery/pricing"),
            })
      }
      onHide={
        editingProduct
          ? () => {
              deleteProduct.mutate(editingProduct._id, {
                onSuccess: () =>
                  router.push("/dashboard/store-gallery/pricing"),
              });
            }
          : undefined
      }
      hidePending={deleteProduct.isPending}
    />
  );
}

function StoreProductsPanel() {
  const router = useRouter();
  const { priceSheetsQuery, createPriceSheet, deletePriceSheet } = useStorePriceSheets();
  const coverUpdate = usePriceSheetCoverUpdate();
  const sheets = priceSheetsQuery.data?.data ?? [];
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sheetName, setSheetName] = useState("");
  const [coverImage, setCoverImage] = useState("");
  const [coverUploading, setCoverUploading] = useState(false);
  const [minimumOrderAmount, setMinimumOrderAmount] = useState("0");
  const [fulfillment, setFulfillment] = useState<"self-fulfilled" | "auto">("auto");
  const [deleteSheet, setDeleteSheet] = useState<StorePriceSheetRecord | null>(null);
  const [assignSheet, setAssignSheet] = useState<StorePriceSheetRecord | null>(null);
  const busy = createPriceSheet.isPending || coverUploading;
  const validMinimum = minimumOrderAmount.trim() !== "" && Number.isFinite(Number(minimumOrderAmount)) && Number(minimumOrderAmount) >= 0;
  const openCreate = () => { setSheetName(""); setCoverImage(""); setMinimumOrderAmount("0"); setFulfillment("auto"); setSettingsOpen(true); };
  const addSheet = () => {
    if (busy || !sheetName.trim() || !validMinimum) return;
    createPriceSheet.mutate({ name: sheetName.trim(), coverImage, isDefault: !sheets.length, minimumOrderAmount: Number(minimumOrderAmount), fulfillment }, {
      onSuccess: response => {
        setSettingsOpen(false);
        const id = response?.data?._id;
        if (id) { toast.success("Price sheet created. Add or edit your products, then use it in galleries."); router.push("/dashboard/store-gallery/products/" + id); }
      },
      onError: error => toast.error(error.message),
    });
  };
  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div><h1 className="text-[26px] font-semibold">Price Sheets</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[#667085]">Create reusable sets of products and prices, then apply them to one or more client galleries.</p></div>
        <Button className="h-11 rounded-md bg-[#6337d8] px-5 text-white hover:bg-[#542bc2]" onClick={openCreate}><PlusCircle className="size-4" />Create Price Sheet</Button>
      </div>
      <div className="mt-5 grid gap-3 rounded-xl border border-[#e8e1fc] bg-[#faf8ff] p-4 text-sm sm:grid-cols-3">
        {["Create a price sheet", "Add products and set prices", "Use it in your galleries"].map((step, i) => <div key={step} className="flex items-center gap-2.5"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#ece5ff] font-semibold text-[#6337d8]">{i + 1}</span><span className="font-medium">{step}</span></div>)}
      </div>
      {priceSheetsQuery.isLoading ? <div className="grid min-h-40 place-items-center"><Loader2 className="size-6 animate-spin text-[#6337d8]" /></div> : priceSheetsQuery.isError ? <div className="mt-8 rounded-xl border p-6 text-center"><p>Could not load price sheets.</p><Button variant="outline" className="mt-3" onClick={() => void priceSheetsQuery.refetch()}>Try again</Button></div> : !sheets.length ? (
        <div className="mt-8 flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed bg-white p-8 text-center"><ShoppingBag className="size-10 text-[#998bb8]" /><h2 className="mt-4 text-lg font-semibold">Create your first price sheet</h2><p className="mt-2 max-w-md text-sm text-[#667085]">Set prices once and reuse them in every gallery you choose.</p><Button className="mt-5 rounded-md bg-[#6337d8] text-white" onClick={openCreate}><PlusCircle className="size-4" />Create Price Sheet</Button></div>
      ) : (
        <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {sheets.map(sheet => <article key={sheet._id} className="overflow-hidden rounded-xl border border-[#e7e3ee] bg-white shadow-sm">
            <div className="relative aspect-[1.8]">
              <PriceSheetCover url={sheet.coverImage} name={sheet.name} />
              <Button type="button" size="sm" variant="outline" className="absolute left-3 top-3 bg-white text-[#222] shadow-md" onClick={() => router.push("/dashboard/store-gallery/products/" + sheet._id)}><Pencil className="size-4" />Edit</Button>
              <PriceSheetCoverUpload label={sheet.coverImage ? "Change image" : "Upload image"} className="absolute right-3 top-3 bg-white shadow-md" onChange={async url => { await coverUpdate.mutateAsync({ sheetId: sheet._id, coverImage: url }); toast.success("Cover image saved"); }} />
              {sheet.isDefault && <span className="absolute bottom-3 left-3 rounded-md bg-white/95 px-2 py-1 text-xs font-semibold text-[#6337d8]">Default</span>}
            </div>
            <div className="p-4">
              <h2 className="break-words text-base font-semibold">{sheet.name}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#667085]"><span className="inline-flex items-center gap-1.5"><Package className="size-4" />{sheet.productCount ?? 0} {(sheet.productCount ?? 0) === 1 ? "product" : "products"}</span><span className="inline-flex items-center gap-1.5"><Images className="size-4" />{sheet.collectionCount ?? 0} {(sheet.collectionCount ?? 0) === 1 ? "gallery" : "galleries"}</span></div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
                <Button type="button" className="flex-1 rounded-md bg-[#6337d8] text-white hover:bg-[#542bc2]" onClick={() => setAssignSheet(sheet)}><Images className="size-4" />Use in Galleries</Button>
                <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:text-red-700" onClick={() => setDeleteSheet(sheet)} aria-label={"Delete " + sheet.name}><Trash2 className="size-4" />Delete</Button>
              </div>
            </div>
          </article>)}
        </div>
      )}
      <Dialog open={settingsOpen} onOpenChange={open => { if (!busy) setSettingsOpen(open); }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl" showCloseButton={!busy}>
          <DialogHeader><DialogTitle>Create a price sheet</DialogTitle><DialogDescription>Give your price sheet a name and choose how to start. You can edit the products and assign galleries afterward.</DialogDescription></DialogHeader>
          <form className="grid gap-5" onSubmit={event => { event.preventDefault(); addSheet(); }}>
            <PriceSheetCoverField name={sheetName || "Price sheet"} value={coverImage} onChange={setCoverImage} onBusyChange={setCoverUploading} disabled={createPriceSheet.isPending} />
            <label className="grid gap-2 text-sm font-semibold">Price sheet name<Input autoFocus required maxLength={150} value={sheetName} onChange={event => setSheetName(event.target.value)} placeholder="e.g. Wedding Print Store" disabled={busy} /></label>
            <div className="grid gap-2"><p className="text-sm font-semibold">Starting products</p><div className="grid gap-2 sm:grid-cols-2">
              {([["auto", "Start with products", "Include the default print and wall art products."], ["self-fulfilled", "Start from scratch", "Create an empty list and add your own products."]] as const).map(([value, title, description]) => <button type="button" key={value} disabled={busy} aria-pressed={fulfillment === value} onClick={() => setFulfillment(value)} className={cn("rounded-lg border p-3 text-left", fulfillment === value && "border-[#6337d8] bg-[#f5f1ff]")}><span className="flex items-center gap-2 font-semibold">{title}{fulfillment === value && <Check className="size-4 text-[#6337d8]" />}</span><span className="mt-1 block text-xs leading-5 text-[#667085]">{description}</span></button>)}
            </div></div>
            <label className="grid gap-2 text-sm font-semibold">Minimum order amount<Input type="number" min="0" step="0.01" value={minimumOrderAmount} onChange={event => setMinimumOrderAmount(event.target.value)} disabled={busy} /><span className="text-xs font-normal text-[#667085]">Set 0 if there is no minimum order.</span></label>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setSettingsOpen(false)} disabled={busy}>Cancel</Button><Button type="submit" className="rounded-md bg-[#6337d8] text-white" disabled={busy || !sheetName.trim() || !validMinimum}>{createPriceSheet.isPending && <Loader2 className="size-4 animate-spin" />}Create Price Sheet</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {assignSheet && <PriceSheetGalleryDialog key={assignSheet._id} sheet={assignSheet} onClose={() => setAssignSheet(null)} />}
      <DeleteConfirmDialog open={Boolean(deleteSheet)} title="Delete price sheet" description={deleteSheet ? "Delete " + deleteSheet.name + " and all products inside it? Galleries using it will fall back to their available pricing." : ""} pending={deletePriceSheet.isPending} onCancel={() => setDeleteSheet(null)} onConfirm={() => { if (deleteSheet) deletePriceSheet.mutate(deleteSheet._id, { onSuccess: () => { setDeleteSheet(null); toast.success("Price sheet deleted"); }, onError: error => toast.error(error.message) }); }} />
    </div>
  );
}

function StorePriceSheetDetail({ priceSheetId }: { priceSheetId: string }) {
  const router = useRouter();
  const { priceSheetQuery, updatePriceSheet, deleteProduct } =
    useStorePriceSheet(priceSheetId);
  const settingsQuery = useStoreSettings().settingsQuery;
  const currency = settingsQuery.data?.data?.currency ?? "EUR";
  const sheet = priceSheetQuery.data?.data;
  const products = sheet?.products ?? [];
  const [draft, setDraft] = useState<{ name: string; minimumOrderAmount: string; coverImage: string } | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const settingsForm = draft ?? { name: sheet?.name ?? "", minimumOrderAmount: String(sheet?.minimumOrderAmount ?? 0), coverImage: sheet?.coverImage ?? "" };
  const changeSettings = (patch: Partial<typeof settingsForm>) => setDraft(current => ({ ...(current ?? settingsForm), ...patch }));
  const validSettings = settingsForm.name.trim() !== "" && settingsForm.minimumOrderAmount.trim() !== "" && Number.isFinite(Number(settingsForm.minimumOrderAmount)) && Number(settingsForm.minimumOrderAmount) >= 0;
  const saving = updatePriceSheet.isPending || coverUploading;
  const dirty = Boolean(draft && (draft.name.trim() !== sheet?.name || Number(draft.minimumOrderAmount) !== Number(sheet?.minimumOrderAmount ?? 0) || draft.coverImage !== (sheet?.coverImage ?? "")));
  const [deleteTarget, setDeleteTarget] = useState<StoreProductRecord | null>(
    null,
  );
  const [freePrintConfigOpen, setFreePrintConfigOpen] = useState(false);
  const [freePrintForm, setFreePrintForm] = useState<FreePrintConfigForm>(() =>
    freePrintConfigForm(),
  );

  const groupedProducts = products.reduce<Record<string, StoreProductRecord[]>>(
    (groups, product) => {
      const key =
        product.type === "digital-download"
          ? "Digital Downloads"
          : product.type === "package"
            ? "Packages"
            : product.category || "Prints";
      groups[key] = [...(groups[key] ?? []), product];
      return groups;
    },
    Object.create(null),
  );

  const saveSettings = () => {
    if (!validSettings || saving) return;
    updatePriceSheet.mutate({ name: settingsForm.name.trim(), minimumOrderAmount: Number(settingsForm.minimumOrderAmount), coverImage: settingsForm.coverImage }, {
      onSuccess: () => { setDraft(null); toast.success("Price sheet saved. You can now use it in galleries."); },
      onError: error => toast.error(error.message),
    });
  };

  const saveFreePrintConfig = () => {
    const sizes = parseProductOptionValues(freePrintForm.sizes);
    const papers = parseProductOptionValues(freePrintForm.papers);
    if (!sizes.length || !papers.length) {
      toast.error('Add at least one size and one paper option');
      return;
    }
    updatePriceSheet.mutate({ freePrintSizes: sizes, freePrintPapers: papers }, {
      onSuccess: () => { setFreePrintConfigOpen(false); toast.success('Free print options saved'); },
    });
  };

  if (!sheet) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-[#666]">
        {priceSheetQuery.isError ? <><p>Could not load this price sheet.</p><Button variant="outline" onClick={() => void priceSheetQuery.refetch()}>Try again</Button><Button variant="ghost" onClick={() => router.push("/dashboard/store-gallery")}>Back to price sheets</Button></> : <><Loader2 className="size-5 animate-spin text-[#6337d8]" />Loading price sheet...</>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px] px-3 py-6 sm:px-5 sm:py-8">
      <button
        className="inline-flex items-center gap-2 text-sm text-[#777]"
        onClick={() => router.push("/dashboard/store-gallery")}
      >
        <ArrowLeft className="size-4" />
        All Price Sheets
      </button>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6337d8]">Edit price sheet</p>
          <h1 className="mt-1 break-words text-[26px] font-semibold">{sheet.name}</h1>
          <p className="mt-2 text-sm text-[#667085]">Manage your products, save your pricing, then choose the galleries that will use it.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" className="h-10 rounded-md" disabled={!validSettings || saving} onClick={saveSettings}>{updatePriceSheet.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Save Price Sheet</Button>
          <Button type="button" className="h-10 rounded-md bg-[#6337d8] text-white hover:bg-[#542bc2]" disabled={saving || dirty} onClick={() => setAssignOpen(true)}><Images className="size-4" />Use in Galleries</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-10 rounded-md border-[#6337d8] text-[#6337d8]">
                <PlusCircle data-icon="inline-start" />
                Add Product
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-[calc(100vw-2rem)] max-w-[300px] rounded-none border-[#dedede] p-5 shadow-[0_18px_35px_rgba(0,0,0,0.18)]"
              align="end"
            >
              <DropdownMenuGroup className="flex flex-col gap-4">
                {(
                  [
                    {
                      type: "self-fulfilled",
                      icon: Images,
                      title: "Self Fulfilled Item",
                      text: "Items to be fulfilled manually by yourself at your preferred vendor.",
                    },
                    {
                      type: "digital-download",
                      icon: Download,
                      title: "Digital Download",
                      text: "Digital files are automatically delivered via a secure link.",
                    },
                    {
                      type: "package",
                      icon: Package,
                      title: "Package",
                      text: "Sell a group of products at one price.",
                    },
                  ] as const
                ).map((item) => (
                  <DropdownMenuItem
                    key={item.type}
                    className="cursor-pointer items-start gap-4 rounded-none p-2"
                    onClick={() =>
                      router.push(
                        `/dashboard/store-gallery/products/${priceSheetId}/new?type=${item.type}`,
                      )
                    }
                  >
                    <item.icon className="mt-1 size-5 text-[#8a949e]" />
                    <span>
                      <span className="block font-bold text-[#222]">
                        {item.title}
                      </span>
                      <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                        {item.text}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem
                  className="cursor-pointer items-start gap-4 rounded-none p-2"
                  onClick={() => {
                    setFreePrintForm(freePrintConfigForm(sheet));
                    setFreePrintConfigOpen(true);
                  }}
                >
                  <Printer className="mt-1 size-5 text-[#159d8b]" />
                  <span>
                    <span className="block font-bold text-[#222]">
                      Free Print Request
                    </span>
                    <span className="mt-1 block text-sm leading-5 text-[#7a828c]">
                      Configure free-request paper sizes and paper types.
                    </span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e8e1fc] bg-[#faf8ff] p-3 text-sm">
        <p className="text-[#65557e]">{dirty ? "You have unsaved price sheet changes. Save them before assigning this sheet to galleries." : "Product changes are saved in each product editor. Use Save Price Sheet for the name, cover and minimum order."}</p>
        <span className="shrink-0 text-xs font-semibold text-[#6337d8]">{dirty ? "Unsaved changes" : "Saved"}</span>
      </div>
      <section className="mt-5 grid gap-5 rounded-xl border bg-white p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <PriceSheetCoverField name={settingsForm.name || sheet.name} value={settingsForm.coverImage} onChange={coverImage => changeSettings({ coverImage })} onBusyChange={setCoverUploading} disabled={updatePriceSheet.isPending} />
        <div className="grid content-start gap-4">
          <label className="grid gap-2 text-sm font-semibold">Price sheet name<Input value={settingsForm.name} maxLength={150} onChange={event => changeSettings({ name: event.target.value })} disabled={saving} /></label>
          <label className="grid gap-2 text-sm font-semibold">Minimum order amount<Input type="number" min="0" step="0.01" value={settingsForm.minimumOrderAmount} onChange={event => changeSettings({ minimumOrderAmount: event.target.value })} disabled={saving} /><span className="text-xs font-normal text-[#667085]">Set 0 for no minimum order ({currency}).</span></label>
          <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#f8f7fa] p-3"><DetailStat label="Products" value={String(products.length)} /><DetailStat label="Assigned galleries" value={String(sheet.collectionCount ?? 0)} /></div>
          {sheet.isDefault && <p className="text-xs font-semibold text-[#6337d8]">Default price sheet</p>}
        </div>
      </section>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold">Products and prices</h2><p className="mt-1 text-sm text-[#667085]">Edit a product to change its name, description, price, pictures or options. For a new category, choose a self-fulfilled item and select Other.</p></div></div>

      {products.length ? (
        <div className="mt-5 flex flex-col gap-8">
          {Object.entries(groupedProducts).map(([category, items]) => (
            <section key={category}>
              <h2 className="text-lg font-medium">{category}</h2>
              <div className="mt-3 grid gap-4 border-t pt-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {items.map((product) => (
                  <ProductTile
                    key={product._id}
                    product={product}
                    currency={currency}
                    onEdit={() =>
                      router.push(
                        `/dashboard/store-gallery/products/${priceSheetId}/${product._id}`,
                      )
                    }
                    onDelete={() => setDeleteTarget(product)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-9 flex min-h-[260px] flex-col items-center justify-center border bg-[#fafafa] p-8 text-center">
          <Package className="size-10 text-[#aaa]" />
          <p className="mt-5 font-bold">No products yet</p>
          <p className="mt-2 text-sm text-[#666]">
            Click Add Product above to add prints, digital downloads or packages.
          </p>
        </div>
      )}

      <FreePrintConfigDialog
        open={freePrintConfigOpen}
        form={freePrintForm}
        pending={updatePriceSheet.isPending}
        onOpenChange={setFreePrintConfigOpen}
        onFormChange={setFreePrintForm}
        onSave={saveFreePrintConfig}
      />

      {assignOpen && <PriceSheetGalleryDialog sheet={sheet} onClose={() => setAssignOpen(false)} />}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete product"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" from this pricing sheet?`
            : ""
        }
        pending={deleteProduct.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteProduct.mutate(deleteTarget._id, {
            onSuccess: () => setDeleteTarget(null),
          });
        }}
      />
    </div>
  );
}

function StoreProductRouteEditor({
  priceSheetId,
  productId,
  productType,
}: {
  priceSheetId: string;
  productId: string;
  productType?: StoreProductType;
}) {
  const router = useRouter();
  const { priceSheetQuery, createProduct, updateProduct, deleteProduct } =
    useStorePriceSheet(priceSheetId);
  const sheet = priceSheetQuery.data?.data;
  const editingProduct =
    productId === "new"
      ? null
      : ((sheet?.products ?? []).find((item) => item._id === productId) ??
        null);
  const type = editingProduct?.type ?? productType ?? "self-fulfilled";
  const listPath = `/dashboard/store-gallery/products/${priceSheetId}`;

  useEffect(() => {
    if (productId !== "new" && !priceSheetQuery.isLoading && !editingProduct) {
      router.push(listPath);
    }
  }, [editingProduct, listPath, priceSheetQuery.isLoading, productId, router]);

  if (priceSheetQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#666]">
        Loading product...
      </div>
    );
  }

  return (
    <ProductEditorDialog
      open={true}
      type={type}
      product={editingProduct}
      products={sheet?.products ?? []}
      pending={createProduct.isPending || updateProduct.isPending}
      onOpenChange={(open) => {
        if (!open) router.push(listPath);
      }}
      onSave={(payload) =>
        editingProduct
          ? updateProduct.mutate(
              { productId: editingProduct._id, payload },
              {
                onSuccess: () => router.push(listPath),
                onError: (error) => toast.error(error.message),
              },
            )
          : createProduct.mutate(payload, {
              onSuccess: () => router.push(listPath),
              onError: (error) => toast.error(error.message),
            })
      }
      onHide={
        editingProduct
          ? () => {
              deleteProduct.mutate(editingProduct._id, {
                onSuccess: () => router.push(listPath),
              });
            }
          : undefined
      }
      hidePending={deleteProduct.isPending}
    />
  );
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase">{label}</p>
      <p className="mt-3">{value}</p>
    </div>
  );
}

function DeleteConfirmDialog({
  open,
  title,
  description,
  pending,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onCancel()}>
      <DialogContent className="rounded-none sm:max-w-[430px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-none"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            className="rounded-none bg-red-600 text-white hover:bg-red-700"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "Deleting..." : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ProductTile({
  product,
  currency,
  onEdit,
  onDelete,
}: {
  product: StoreProductRecord;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const description = stripHtml(product.description);
  return (
    <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
      <div className="relative flex aspect-square items-center justify-center bg-[#f3f3f3]">
        {product.images?.[0] ? (
          <img
            src={product.images[0]}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : product.type === "digital-download" ? (
          <Download className="size-9 text-[#999]" />
        ) : (
          <Package className="size-9 text-[#999]" />
        )}
        <Button type="button" variant="outline" size="sm" className="absolute left-2 top-2 bg-white shadow-sm" onClick={onEdit}><Pencil className="size-4" />Edit</Button>
        <button type="button"
          className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-md bg-white text-red-600 shadow-sm"
          onClick={onDelete}
          aria-label="Delete product"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <button
        type="button"
        className="flex w-full items-start justify-between gap-3 p-3 text-left"
        onClick={onEdit}
      >
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold">{product.name}</p>
          <p className="mt-1 break-words text-xs leading-5 text-[#666]">
            {description || "No description added"}
          </p>
          <p className="mt-1 text-sm text-[#777]">
            From {money(productDisplayPrice(product), currency)}
          </p>
          <p className="mt-1 text-xs text-[#999]">
            {productTypeLabels[product.type]}
            {product.active === false ? " \u00B7 Hidden" : ""}
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold text-[#6337d8]">Edit</span>
      </button>
    </div>
  );
}

function productDisplayPrice(product: StoreProductRecord) {
  const visiblePrices = (product.variants ?? [])
    .filter((variant) => !variant.hidden)
    .map((variant) => Number(variant.price))
    .filter((price) => Number.isFinite(price));
  return visiblePrices.length
    ? Math.min(...visiblePrices)
    : Number(product.price || 0);
}

function RichTextEditor({
  value,
  onChange,
  labelledBy,
}: {
  value: string;
  onChange: (value: string) => void;
  labelledBy?: string;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        codeBlock: false,
        horizontalRule: false,
        link: false,
        underline: false,
      }),
      UnderlineExtension,
      LinkExtension.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
      }),
    ],
    content: value || "",
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          "min-h-36 px-4 py-3 text-sm leading-6 outline-none [&_a]:text-[#6337d8] [&_a]:underline [&_p]:mb-2",
        ...(labelledBy ? { role: "textbox", "aria-multiline": "true", "aria-labelledby": labelledBy } : {}),
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getHTML());
    },
  });

  useEffect(() => {
    if (!editor) return;
    const current = editor.getHTML();
    const next = value || "";
    if (current !== next)
      editor.commands.setContent(next, { emitUpdate: false });
  }, [editor, value]);

  const setLink = async () => {
    if (!editor) return;
    const previous = editor.getAttributes("link").href as string | undefined;
    const href = (await promptAction("URL", previous ?? "https://"));
    if (href === null) return;
    if (!href.trim()) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: href.trim() })
      .run();
  };

  const tools = [
    {
      label: "Bold",
      icon: Bold,
      active: editor?.isActive("bold") ?? false,
      action: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: Italic,
      active: editor?.isActive("italic") ?? false,
      action: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      icon: Underline,
      active: editor?.isActive("underline") ?? false,
      action: () => editor?.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Link",
      icon: Link2,
      active: editor?.isActive("link") ?? false,
      action: setLink,
    },
    {
      label: "Unlink",
      icon: Unlink,
      active: false,
      action: () => editor?.chain().focus().unsetLink().run(),
    },
  ];

  return (
    <div className="border bg-white">
      <div className="flex h-9 items-center border-b">
        {tools.map((tool) => (
          <button
            key={tool.label}
            type="button"
            className={cn(
              "flex h-9 w-10 items-center justify-center border-r text-[#1f2937]",
              tool.active && "bg-[#e8f7f4] text-[#6337d8]",
            )}
            onClick={tool.action}
            aria-label={tool.label}
          >
            <tool.icon className="size-4" />
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}

const productCategoryOptions = ["Prints", "Packages", "Digital", "Wall Art", "Cards", "Albums & Books", "Gifts"];

function ProductEditorDialog({
  open,
  type,
  product,
  products = [],
  pending,
  onOpenChange,
  onSave,
  onHide,
  hidePending = false,
}: {
  open: boolean;
  type: StoreProductType;
  product?: StoreProductRecord | null;
  products?: StoreProductRecord[];
  pending: boolean;
  onOpenChange: (value: boolean) => void;
  onSave: (payload: StoreProductPayload) => void;
  onHide?: () => void;
  hidePending?: boolean;
}) {
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    extraShipping: "0",
    category: "Prints",
    customCategory: "",
    images: [] as string[],
    downloadType: "single-photo" as "single-photo" | "all-photos",
    downloadSize: "High Resolution Original (Full res)",
    noImageRequired: false,
    exemptFromSalesTax: false,
    limitOnePerCheckout: false,
    allowBulkPurchase: false,
    options: [] as StoreProductOption[],
    variants: [] as StoreProductVariant[],
    packageItems: [] as StorePackageItem[],
    estimatedCost: "0",
    labCost: "0",
    singleImageRestriction: false,
  });

  const [optionDraft, setOptionDraft] = useState<{
    index: number | null;
    name: string;
    values: string;
    displayLayout: "radio" | "dropdown";
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setOptionDraft(null);
    if (product) {
      const category = product.category || (type === "digital-download"
        ? "Digital Downloads" : type === "package" ? "Packages" : "Prints");
      const custom = type === "self-fulfilled" && !productCategoryOptions.includes(category);
      setForm({
        name: product.name ?? "",
        description: product.description ?? "",
        price: String(product.price ?? 0),
        extraShipping: String(product.extraShipping ?? 0),
        category: custom ? "Other" : category,
        customCategory: custom && category !== "Other" ? category : "",
        images: storeProductImages(product),
        downloadType: product.downloadType ?? "single-photo",
        downloadSize:
          product.downloadSize ?? "High Resolution Original (Full res)",
        noImageRequired: Boolean(product.noImageRequired),
        exemptFromSalesTax: Boolean(product.exemptFromSalesTax),
        limitOnePerCheckout: Boolean(product.limitOnePerCheckout),
        allowBulkPurchase: Boolean(product.allowBulkPurchase),
        options: product.options ?? [],
        variants: product.variants ?? [],
        packageItems: product.packageItems ?? [],
        estimatedCost: String(product.estimatedCost ?? 0),
        labCost: String(product.labCost ?? 0),
        singleImageRestriction: Boolean(product.singleImageRestriction),
      });
      return;
    }
    setForm({
      name:
        type === "digital-download"
          ? "Single Photo Download (High Resolution)"
          : "",
      description: "",
      price: "",
      extraShipping: "0",
      category:
        type === "digital-download"
          ? "Digital Downloads"
          : type === "package"
            ? "Packages"
            : "Prints",
      customCategory: "",
      images: [],
      downloadType: "single-photo",
      downloadSize: "High Resolution Original (Full res)",
      noImageRequired: false,
      exemptFromSalesTax: false,
      limitOnePerCheckout: false,
      allowBulkPurchase: false,
      options: [],
      variants: [],
      packageItems: [],
      estimatedCost: "0",
      labCost: "0",
      singleImageRestriction: false,
    });
  }, [open, product, type]);

  const inspectedOption = optionDraft ? {
    name: optionDraft.name.trim(),
    values: parseProductOptionValues(optionDraft.values),
    displayLayout: optionDraft.displayLayout,
  } : undefined;
  const optionError = inspectedOption
    ? productOptionError(inspectedOption, form.options.filter((_, index) => index !== optionDraft?.index))
    : "";

  const applyOption = () => {
    if (!optionDraft || !inspectedOption || optionError) return;
    setForm((current) => {
      const index = optionDraft.index;
      const oldName = index !== null ? current.options[index]?.name : undefined;
      const options = index === null
        ? [...current.options, inspectedOption]
        : current.options.map((option, itemIndex) => itemIndex === index ? inspectedOption : option);
      const existing = oldName && oldName !== inspectedOption.name
        ? current.variants.map((variant) => ({
            ...variant,
            options: Object.fromEntries(Object.entries(variant.options ?? {}).map(([name, value]) =>
              [name === oldName ? inspectedOption.name : name, value],
            )),
          }))
        : current.variants;
      return {
        ...current,
        options,
        variants: buildProductVariants(options, existing, Number(current.price) || 0),
      };
    });
    setOptionDraft(null);
  };

  const removeOption = (index: number) => {
    setForm((current) => {
      const options = current.options.filter((_, itemIndex) => index !== itemIndex);
      return {
        ...current,
        options,
        variants: buildProductVariants(options, current.variants, Number(current.price) || 0),
      };
    });
  };

  const usesCustomCategory = type === "self-fulfilled" && form.category === "Other";
  const category = usesCustomCategory
    ? form.customCategory.trim() || (product?.category === "Other" ? "Other" : "")
    : form.category;
  const canSave = Boolean(form.name.trim() && category);
  const save = () => {
    const name = form.name.trim();
    if (!canSave) return;
    onSave({
      type,
      name,
      description: stripHtml(form.description) ? form.description.trim() : "",
      price: Number(form.price) || 0,
      extraShipping: Number(form.extraShipping) || 0,
      category,
      images: form.images,
      downloadType: type === "digital-download" ? form.downloadType : undefined,
      downloadSize: type === "digital-download" ? form.downloadSize : undefined,
      options: form.options,
      variants: form.variants,
      noImageRequired: form.noImageRequired,
      exemptFromSalesTax: form.exemptFromSalesTax,
      limitOnePerCheckout: form.limitOnePerCheckout,
      allowBulkPurchase: type === "package" ? false : form.allowBulkPurchase,
      packageItems: type === "package" ? form.packageItems : [],
      estimatedCost: type === "package" ? Number(form.estimatedCost) || 0 : 0,
      labCost: type === "package" ? Number(form.labCost) || 0 : 0,
      singleImageRestriction:
        type === "package" ? form.singleImageRestriction : false,
    });
  };
  const packageSourceProducts = products
    .filter((item) => item._id !== product?._id && item.type !== "package")
    .sort((left, right) => {
      const leftGroup =
        left.type === "digital-download"
          ? "Digital Downloads"
          : left.category || "Prints";
      const rightGroup =
        right.type === "digital-download"
          ? "Digital Downloads"
          : right.category || "Prints";
      return (
        leftGroup.localeCompare(rightGroup) ||
        left.name.localeCompare(right.name)
      );
    });
  const pickImages = async (files: FileList | null) => {
    if (!files?.length) return;
    const images = await Promise.all(
      Array.from(files).map(
        (file) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          }),
      ),
    );
    setForm((current) => ({
      ...current,
      images: [...current.images, ...images],
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-none sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle>
            {product
              ? "Edit Product"
              : type === "digital-download"
                ? "Add Digital Download"
                : type === "package"
                  ? "Add Package"
                  : "Add Product"}
          </DialogTitle>
          <DialogDescription>{productTypeLabels[type]}</DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-7">
          {type === "digital-download" && (
            <Field>
              <FieldLabel className="font-bold">Download Type</FieldLabel>
              <div className="flex gap-4">
                {(
                  [
                    ["single-photo", Images, "Single Photo"],
                    ["all-photos", LayoutGrid, "All Photos"],
                  ] as const
                ).map(([value, Icon, label]) => (
                  <button
                    key={value}
                    className={cn(
                      "flex size-24 flex-col items-center justify-center border text-xs",
                      form.downloadType === value && "border-[#6337d8]",
                    )}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        downloadType: value,
                      }))
                    }
                  >
                    <Icon className="mb-3 size-6" />
                    {label}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {type === "digital-download" && (
            <Field>
              <FieldLabel className="font-bold">Download Size</FieldLabel>
              <select
                value={form.downloadSize}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    downloadSize: event.target.value,
                  }))
                }
                className="h-12 w-full border bg-white px-3 text-sm outline-none"
              >
                <option>High Resolution Original (Full res)</option>
                <option>High Resolution 3600px</option>
                <option>Web Size 2048px</option>
              </select>
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="store-product-name" className="font-bold">Product Name</FieldLabel>
            <Input
              id="store-product-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder='e.g. 4x6" Print, 8x10" Print Metallic, 16x20" Canvas'
              className="h-12 rounded-none"
            />
          </Field>

          <Field>
            <FieldLabel id="store-product-description-label" className="font-bold">Product Description</FieldLabel>
            <RichTextEditor
              value={form.description}
              labelledBy="store-product-description-label"
              onChange={(description) =>
                setForm((current) => ({ ...current, description }))
              }
            />
            <p className="text-xs text-[#666]">Describe what buyers receive. This appears in the gallery store.</p>
          </Field>

          <Field>
            <FieldLabel className="font-bold">Product Images</FieldLabel>
            <label className="flex min-h-[150px] cursor-pointer flex-col items-center justify-center border border-dashed bg-white text-center">
              <FileUp className="size-8 text-[#6337d8]" />
              <span className="mt-3 text-sm font-bold">
                Upload product photo
              </span>
              <span className="mt-1 text-xs text-[#777]">
                Shown in store product cards.
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  pickImages(event.target.files);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {form.images.length > 0 && (
              <div className="mt-3 grid grid-cols-4 gap-3">
                {form.images.map((image, index) => (
                  <div
                    key={`${image.slice(0, 24)}-${index}`}
                    className="group relative aspect-square bg-[#f3f3f3]"
                  >
                    <img
                      src={image}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      className="absolute right-1 top-1 hidden size-7 items-center justify-center bg-white text-red-600 shadow-sm group-hover:flex"
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          images: current.images.filter(
                            (_, itemIndex) => itemIndex !== index,
                          ),
                        }))
                      }
                      aria-label="Remove product image"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field>
              <FieldLabel className="font-bold">
                {type === "package" ? "Package Price" : "Price"}
              </FieldLabel>
              <Input
                value={form.price}
                onChange={(event) => {
                  const price = event.target.value;
                  setForm((current) => {
                    const previousPrice = Number(current.price) || 0;
                    const nextPrice = Number(price) || 0;
                    return {
                      ...current,
                      price,
                      variants: current.variants.map((variant) =>
                        variant.price === previousPrice ? { ...variant, price: nextPrice } : variant,
                      ),
                    };
                  });
                }}
                placeholder="e.g. 0.00"
                className="h-12 rounded-none"
              />
            </Field>
            {type === "self-fulfilled" && (
              <Field>
                <FieldLabel className="font-bold">Extra shipping</FieldLabel>
                <Input
                  value={form.extraShipping}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      extraShipping: event.target.value,
                    }))
                  }
                  className="h-12 rounded-none"
                />
              </Field>
            )}
          </div>

          {type === "package" && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel className="font-bold">Est. Cost</FieldLabel>
                <Input
                  value={form.estimatedCost}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      estimatedCost: event.target.value,
                    }))
                  }
                  className="h-12 rounded-none"
                />
              </Field>
              <Field>
                <FieldLabel className="font-bold">Lab Cost</FieldLabel>
                <Input
                  value={form.labCost}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      labCost: event.target.value,
                    }))
                  }
                  className="h-12 rounded-none"
                />
              </Field>
            </div>
          )}

          {type === "self-fulfilled" && (
            <Field>
              <FieldLabel htmlFor="store-product-category" className="font-bold">Category</FieldLabel>
              <select
                id="store-product-category"
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    category: event.target.value,
                  }))
                }
                className="h-12 w-full border bg-white px-3 text-sm outline-none"
              >
                {productCategoryOptions.map((option) => <option key={option}>{option}</option>)}
                <option>Other</option>
              </select>
              {usesCustomCategory && (
                <Field>
                  <FieldLabel htmlFor="store-product-custom-category" className="font-bold">Custom category name</FieldLabel>
                  <Input
                    id="store-product-custom-category"
                    className="h-12 rounded-none"
                    maxLength={100}
                    placeholder="e.g. Keepsakes"
                    aria-required={product?.category !== "Other"}
                    value={form.customCategory}
                    onChange={(event) => setForm((current) => ({ ...current, customCategory: event.target.value }))}
                  />
                </Field>
              )}
            </Field>
          )}

          {type === "package" && (
            <div className="grid gap-5">
              <div>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-base font-bold">
                      Package Items ({form.packageItems.length} Items)
                    </p>
                    <p className="mt-1 text-sm text-[#777]">
                      Add existing products and sell them together at one price.
                    </p>
                  </div>
                  <select
                    className="h-11 min-w-[240px] border bg-white px-3 text-sm outline-none"
                    value=""
                    onChange={(event) => {
                      const selected = packageSourceProducts.find(
                        (item) => item._id === event.target.value,
                      );
                      if (!selected) return;
                      setForm((current) => ({
                        ...current,
                        packageItems: [
                          ...current.packageItems,
                          {
                            productId: selected._id,
                            name: selected.name,
                            quantity: 1,
                            unitPrice: productDisplayPrice(selected),
                          },
                        ],
                      }));
                    }}
                  >
                    <option value="">+ Add Product</option>
                    {packageSourceProducts.map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.type === "digital-download"
                          ? "Digital"
                          : item.category || "Prints"}{" "}
                        - {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-3 border bg-white">
                  {form.packageItems.map((item, index) => (
                    <div
                      key={`${item.productId ?? item.name}-${index}`}
                      className="grid grid-cols-[1fr_96px_42px] items-center gap-3 border-b px-4 py-3 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {item.name}
                        </p>
                        {item.unitPrice !== undefined && (
                          <p className="mt-1 text-xs text-[#777]">
                            Base {Number(item.unitPrice).toFixed(2)}
                          </p>
                        )}
                      </div>
                      <Input
                        value={String(item.quantity ?? 1)}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            packageItems: current.packageItems.map(
                              (packageItem, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...packageItem,
                                      quantity: Math.max(
                                        1,
                                        Number(event.target.value) || 1,
                                      ),
                                    }
                                  : packageItem,
                            ),
                          }))
                        }
                        className="h-9 rounded-none text-center"
                      />
                      <button
                        type="button"
                        className="flex size-9 items-center justify-center text-red-600"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            packageItems: current.packageItems.filter(
                              (_, itemIndex) => itemIndex !== index,
                            ),
                          }))
                        }
                        aria-label="Remove package item"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  ))}
                  {!form.packageItems.length && (
                    <p className="px-4 py-6 text-sm text-[#777]">
                      No products in this package yet.
                    </p>
                  )}
                </div>
              </div>
              <div className="grid gap-5">
                {(
                  [
                    ["limitOnePerCheckout", "Limit One Per Checkout"],
                    ["singleImageRestriction", "Single Image Restriction"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-5 text-sm font-bold"
                  >
                    {label}
                    <Switch
                      checked={form[key]}
                      onCheckedChange={(value) =>
                        setForm((current) => ({ ...current, [key]: value }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-5">
              <div>
                <p className="text-base font-bold">Product Options</p>
                <p className="mt-1 text-sm text-[#777]">
                  Add only the choices this product needs. For example: frame, card fold, cover or page count.
                </p>
                <div className="mt-3 grid gap-2">
                  {form.options.map((option, index) => (
                    <div key={`${option.name}-${index}`} className="flex items-start gap-2 rounded-md border p-3">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold">{option.name}</p>
                        <p className="break-words text-xs text-[#666]">{option.values.join(", ")}</p>
                        <p className="mt-1 text-xs text-[#666]">{option.displayLayout === "dropdown" ? "Dropdown" : "Radio buttons"}</p>
                      </div>
                      <button type="button" className="inline-flex size-9 items-center justify-center rounded-md hover:bg-[#eff8f6]"
                        aria-label={`Edit option ${option.name}`}
                        onClick={() => setOptionDraft({ index, name: option.name, values: option.values.join(", "), displayLayout: option.displayLayout ?? "radio" })}>
                        <Pencil className="size-4" />
                      </button>
                      <button type="button" className="inline-flex size-9 items-center justify-center rounded-md text-red-600 hover:bg-red-50"
                        aria-label={`Remove option ${option.name}`} onClick={() => removeOption(index)}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <button type="button" className="mt-3 text-sm font-bold text-[#087d70] hover:underline"
                  onClick={() => setOptionDraft({ index: null, name: "", values: "", displayLayout: "radio" })}>
                  + Add product option
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between gap-4">
                  <p className="text-base font-bold">Pricing</p>
                  <p className="text-xs font-semibold text-[#777]">
                    Hide variants clients should not order.
                  </p>
                </div>
                <div className="mt-3 max-h-[360px] overflow-y-auto border bg-white">
                  <div className="grid grid-cols-[minmax(0,1fr)_72px_40px] sm:grid-cols-[minmax(0,1fr)_120px_64px] border-b bg-[#fafafa] px-4 py-3 text-xs font-bold uppercase text-[#777]">
                    <span>Variation</span>
                    <span>Price</span>
                    <span className="text-center">Hide</span>
                  </div>
                  {form.variants.map((variant) => (
                    <div
                      key={variant.id}
                      className="grid grid-cols-[minmax(0,1fr)_72px_40px] sm:grid-cols-[minmax(0,1fr)_120px_64px] items-center gap-3 border-b px-4 py-2 last:border-b-0"
                    >
                      <span
                        className={cn(
                          "text-sm",
                          variant.hidden && "text-[#aaa] line-through",
                        )}
                      >
                        {variant.label}
                      </span>
                      <Input
                        value={String(variant.price)}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            variants: current.variants.map((item) =>
                              item.id === variant.id
                                ? {
                                    ...item,
                                    price: Number(event.target.value) || 0,
                                  }
                                : item,
                            ),
                          }))
                        }
                        className="h-9 rounded-none bg-white text-right"
                      />
                      <button
                        type="button"
                        className="flex h-9 items-center justify-center text-[#777]"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            variants: current.variants.map((item) =>
                              item.id === variant.id
                                ? { ...item, hidden: !item.hidden }
                                : item,
                            ),
                          }))
                        }
                        aria-label={
                          variant.hidden ? "Show variation" : "Hide variation"
                        }
                      >
                        <Eye
                          className={cn(
                            "size-4",
                            variant.hidden && "opacity-35",
                          )}
                        />
                      </button>
                    </div>
                  ))}
                  {!form.variants.length && (
                    <p className="px-4 py-6 text-sm text-[#777]">
                      Add options to create variations.
                    </p>
                  )}
                </div>
              </div>
          </div>

          {type === "self-fulfilled" && (
            <div className="grid gap-5">
              {(
                [
                  ["noImageRequired", "No Image Required"],
                  ["exemptFromSalesTax", "Exempt From Sales Tax"],
                  ["limitOnePerCheckout", "Limit One Per Checkout"],
                  ["allowBulkPurchase", "Allow Bulk Purchase"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-5 text-sm font-bold"
                >
                  {label}
                  <Switch
                    checked={form[key]}
                    onCheckedChange={(value) =>
                      setForm((current) => ({ ...current, [key]: value }))
                    }
                  />
                </label>
              ))}
            </div>
          )}
        </FieldGroup>

        <DialogFooter>
          {product && onHide && (
            <Button
              variant="outline"
              className="rounded-none text-red-600"
              disabled={hidePending}
              onClick={onHide}
            >
              {hidePending ? "Deleting..." : "Delete"}
            </Button>
          )}
          <Button
            variant="outline"
            className="rounded-none"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="rounded-none bg-[#6337d8] text-white"
            disabled={pending || !canSave}
            onClick={save}
          >
            {pending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
        <Dialog open={!!optionDraft} onOpenChange={(next) => { if (!next) setOptionDraft(null); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle className="uppercase">{optionDraft?.index === null ? "Add Product Option" : "Edit Product Option"}</DialogTitle>
              <DialogDescription>Choose what customers can select and how it appears in the store.</DialogDescription>
            </DialogHeader>
            {optionDraft && (
              <form className="grid gap-5" onSubmit={(event) => { event.preventDefault(); applyOption(); }}>
                <Field>
                  <FieldLabel htmlFor="product-option-name">Name</FieldLabel>
                  <Input id="product-option-name" placeholder="e.g. Frame, Mat, Cover" autoFocus
                    value={optionDraft.name} maxLength={80}
                    onChange={(event) => setOptionDraft({ ...optionDraft, name: event.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="product-option-values">Values</FieldLabel>
                  <textarea id="product-option-values" placeholder="e.g. Black, Natural Oak, White"
                    className="min-h-20 w-full rounded-md border bg-white px-3 py-2 text-sm"
                    value={optionDraft.values} maxLength={3700}
                    onChange={(event) => setOptionDraft({ ...optionDraft, values: event.target.value })} />
                  <p className="text-xs text-[#666]">Separate choices with a comma or a new line.</p>
                </Field>
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-semibold">Display Layout</legend>
                  {([["radio", "Radio buttons"], ["dropdown", "Dropdown"]] as const).map(([value, label]) => (
                    <label key={value} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                      <input type="radio" name="product-option-layout" value={value} className="accent-[#087d70]"
                        checked={optionDraft.displayLayout === value}
                        onChange={() => setOptionDraft({ ...optionDraft, displayLayout: value })} />
                      {label}
                    </label>
                  ))}
                </fieldset>
                {!!optionDraft.name && !!optionDraft.values && optionError && <p role="alert" className="text-xs text-red-600">{optionError}</p>}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOptionDraft(null)}>Cancel</Button>
                  <Button type="submit" className="bg-[#087d70] text-white hover:bg-[#066f64]" disabled={!!optionError}>Apply</Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

function CollectionsPanel({ section }: { section: DashboardSection }) {
  const {
    collectionsQuery,
    updateCollection,
    deleteCollection,
    duplicateCollection,
  } = useCollections();
  const homepage = useHomepageSettings().query;
  const router = useRouter();
  const collections = collectionsQuery.data?.data ?? [];
  const [quickEdit, setQuickEdit] = useState<CollectionRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CollectionRecord | null>(
    null,
  );
  const [quickForm, setQuickForm] = useState({
    name: "",
    eventDate: "",
    status: "draft" as "draft" | "published",
  });
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [publishConfirmCollection, setPublishConfirmCollection] =
    useState<CollectionRecord | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [eventDateFilter, setEventDateFilter] = useState("all");
  const [expiryDateFilter, setExpiryDateFilter] = useState("all");
  const [starredFilter, setStarredFilter] = useState("all");
  const [sortFilter, setSortFilter] = useState("newest");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const statuses = useMemo(
    () =>
      [
        ...new Set(
          collections
            .map((item) => item.status)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort(),
    [collections],
  );
  const tags = useMemo(
    () => [...new Set(collections.flatMap((item) => item.tags ?? []))].sort(),
    [collections],
  );

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearchTerm(searchTerm),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [searchTerm]);
  useEffect(() => {
    if (!quickEdit) return;
    setQuickForm({
      name: quickEdit.name,
      eventDate: quickEdit.eventDate ? quickEdit.eventDate.slice(0, 10) : "",
      status: quickEdit.status === "published" ? "published" : "draft",
    });
  }, [quickEdit]);

  const filteredCollections = useMemo(() => {
    const query = debouncedSearchTerm.trim().toLowerCase();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const matches = collections.filter((collection) => {
      const searchable = [
        collection.name,
        collection.status,
        ...(collection.tags ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (query && !searchable.includes(query)) return false;
      if (statusFilter !== "all" && collection.status !== statusFilter)
        return false;
      if (tagFilter !== "all" && !(collection.tags ?? []).includes(tagFilter))
        return false;

      const event = collection.eventDate
        ? new Date(collection.eventDate)
        : null;
      if (eventDateFilter === "upcoming" && (!event || event < today))
        return false;
      if (eventDateFilter === "past" && (!event || event >= today))
        return false;
      if (eventDateFilter === "none" && event) return false;

      const expiry = collection.expiresAt
        ? new Date(collection.expiresAt)
        : null;
      if (expiryDateFilter === "active" && (!expiry || expiry < now))
        return false;
      if (expiryDateFilter === "expired" && (!expiry || expiry >= now))
        return false;
      if (expiryDateFilter === "none" && expiry) return false;

      const isStarred = collection.settings?.starred === true;
      if (starredFilter === "yes" && !isStarred) return false;
      if (starredFilter === "no" && isStarred) return false;
      return true;
    });

    return [...matches].sort((left, right) => {
      if (sortFilter === "name-asc") return left.name.localeCompare(right.name);
      if (sortFilter === "name-desc")
        return right.name.localeCompare(left.name);
      const leftTime = new Date(
        left.createdAt ?? left.eventDate ?? 0,
      ).getTime();
      const rightTime = new Date(
        right.createdAt ?? right.eventDate ?? 0,
      ).getTime();
      return sortFilter === "oldest"
        ? leftTime - rightTime
        : rightTime - leftTime;
    });
  }, [
    collections,
    debouncedSearchTerm,
    eventDateFilter,
    expiryDateFilter,
    sortFilter,
    starredFilter,
    statusFilter,
    tagFilter,
  ]);
  const filtersActive = Boolean(
    searchTerm ||
    statusFilter !== "all" ||
    tagFilter !== "all" ||
    eventDateFilter !== "all" ||
    expiryDateFilter !== "all" ||
    starredFilter !== "all" ||
    sortFilter !== "newest",
  );
  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setTagFilter("all");
    setEventDateFilter("all");
    setExpiryDateFilter("all");
    setStarredFilter("all");
    setSortFilter("newest");
  };
  const openCollectionPreview = (collection: CollectionRecord) => {
    const siteSlug = homepage.data?.data?.slug;
    if (!siteSlug)
      return toast.error(
        "Homepage address is still loading. Try Preview again.",
      );
    const previewUrl = `${window.location.origin}/collection/${encodeURIComponent(siteSlug)}/${encodeURIComponent(collection.slug ?? collection._id)}?preview=${encodeURIComponent(collection._id)}`;
    if (collection.status === "published") {
      window.open(previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPublishConfirmCollection(collection);
    setPublishConfirmOpen(true);
  };
  const confirmPublishPreview = () => {
    const collection = publishConfirmCollection;
    if (!collection) return;
    const siteSlug = homepage.data?.data?.slug;
    const previewUrl = `${window.location.origin}/collection/${encodeURIComponent(siteSlug!)}/${encodeURIComponent(collection.slug ?? collection._id)}?preview=${encodeURIComponent(collection._id)}`;
    setPublishConfirmOpen(false);
    setPublishConfirmCollection(null);
    const previewTab = window.open("about:blank", "_blank");
    updateCollection.mutate(
      { collectionId: collection._id, payload: { status: "published" } },
      {
        onSuccess: () => {
          if (previewTab) previewTab.location.href = previewUrl;
          else window.location.assign(previewUrl);
        },
        onError: (error) => {
          previewTab?.close();
          toast.error(error.message);
        },
      },
    );
  };
  const shareCollection = async (collection: CollectionRecord) => {
    if (collection.status !== "published") {
      toast.error("Publish this gallery before sharing it.");
      return;
    }
    const siteSlug = collectionShareSiteSlug(homepage.data?.data, collection.homepageSiteIds);
    if (!siteSlug) return toast.error("No public subdomain is available for this gallery.");
    const url = publicCollectionUrl(
      siteSlug,
      collection.slug ?? collection._id,
      window.location.origin,
    );
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Gallery link copied");
    } catch {
      toast.error(url);
    }
  };
  const duplicate = (collection: CollectionRecord) => {
    duplicateCollection.mutate(collection._id, {
      onSuccess: () => toast.success("Gallery duplicated"),
      onError: (error) => toast.error(error.message),
    });
  };
  const saveQuickEdit = () => {
    if (!quickEdit) return;
    updateCollection.mutate(
      {
        collectionId: quickEdit._id,
        payload: {
          name: quickForm.name.trim(),
          eventDate: quickForm.eventDate || undefined,
          status: quickForm.status,
        },
      },
      {
        onSuccess: () => {
          toast.success("Gallery updated");
          setQuickEdit(null);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };
  const toggleCollectionStar = (collection: CollectionRecord) => {
    const isStarred = collection.settings?.starred === true;
    updateCollection.mutate({
      collectionId: collection._id,
      payload: {
        settings: {
          ...(collection.settings ?? {}),
          starred: !isStarred,
        },
      },
    });
  };
  const removeCollection = (collection: CollectionRecord) => {
    setDeleteTarget(collection);
  };
  const confirmRemoveCollection = () => {
    if (!deleteTarget) return;
    deleteCollection.mutate(deleteTarget._id, {
      onSuccess: () => {
        toast.success("Gallery deleted");
        setDeleteTarget(null);
      },
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <div className="min-h-full bg-transparent">
      <Dialog
        open={Boolean(quickEdit)}
        onOpenChange={(open) => !open && setQuickEdit(null)}
      >
        <DialogContent className="rounded-none sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Quick edit</DialogTitle>
            <DialogDescription>
              Rename the gallery and choose Draft or Published.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="quick-collection-name">
                Gallery Name
              </FieldLabel>
              <Input
                id="quick-collection-name"
                value={quickForm.name}
                onChange={(event) =>
                  setQuickForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                className="rounded-none"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="quick-event-date">Event Date</FieldLabel>
              <Input
                id="quick-event-date"
                type="date"
                value={quickForm.eventDate}
                onChange={(event) =>
                  setQuickForm((current) => ({
                    ...current,
                    eventDate: event.target.value,
                  }))
                }
                className="rounded-none"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="quick-status">Gallery Status</FieldLabel>
              <select
                id="quick-status"
                value={quickForm.status}
                onChange={(event) =>
                  setQuickForm((current) => ({
                    ...current,
                    status: event.target.value as "draft" | "published",
                  }))
                }
                className="h-11 w-full border bg-white px-3 text-sm outline-none"
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
              <p className="text-xs leading-5 text-[#777]">
                Only Published galleries appear on your public homepage.
              </p>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setQuickEdit(null)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white hover:bg-[#542bc2]"
              disabled={updateCollection.isPending || !quickForm.name.trim()}
              onClick={saveQuickEdit}
            >
              {updateCollection.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete gallery"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}"? This cannot be undone.`
            : ""
        }
        pending={deleteCollection.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmRemoveCollection}
      />
      <AlertDialog
        open={publishConfirmOpen}
        onOpenChange={setPublishConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish gallery?</AlertDialogTitle>
            <AlertDialogDescription>
              This gallery is a Draft. Publish it and open Preview?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmPublishPreview}>
              Continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-8">
          <h1 className="text-[28px] font-medium leading-none tracking-normal">
            {section === "client-gallery" ? "Galleries" : "Products"}
          </h1>
          <label className="flex h-10 w-full min-w-0 items-center gap-3 text-[#8a8f98] sm:min-w-[240px] sm:w-auto">
            <Search className="size-5" />
            <Input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search"
              className="h-10 rounded-none border-0 bg-transparent px-0 text-sm focus-visible:ring-0"
            />
          </label>
          <p className="hidden">
            Manage your collections - create, view, and organize your
            photos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <button
            className="text-sm font-semibold text-[#333]"
            onClick={() =>
              router.push(`/dashboard/${section}/settings/presets`)
            }
            type="button"
          >
            View Presets
          </button>
          <Button
            className="h-10 rounded-[6px] bg-gradient-to-r from-[#5527c9] to-[#7135dc] px-5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(99,55,216,.18)] hover:opacity-95"
            onClick={() => router.push(`/dashboard/${section}/collection-new`)}
          >
            <PlusCircle className="mr-2 size-4" />
            New Gallery
            <ChevronDown className="ml-2 size-3.5 border-l border-white/30 pl-2" />
          </Button>
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <CollectionFilterSelect
            value={statusFilter}
            onValueChange={setStatusFilter}
            placeholder="Status: All"
          >
            <SelectItem value="all">Status: All</SelectItem>
            {statuses.map((value) => (
              <SelectItem key={value} value={value}>
                Status: {titleCase(value)}
              </SelectItem>
            ))}
          </CollectionFilterSelect>
          <CollectionFilterSelect
            value={tagFilter}
            onValueChange={setTagFilter}
            placeholder="Category Tag: All"
          >
            <SelectItem value="all">Category Tag: All</SelectItem>
            {tags.map((value) => (
              <SelectItem key={value} value={value}>
                Category Tag: {value}
              </SelectItem>
            ))}
          </CollectionFilterSelect>
          <CollectionFilterSelect
            value={eventDateFilter}
            onValueChange={setEventDateFilter}
            placeholder="Event Date: All"
          >
            <SelectItem value="all">Event Date: All</SelectItem>
            <SelectItem value="upcoming">Event Date: Upcoming</SelectItem>
            <SelectItem value="past">Event Date: Past</SelectItem>
            <SelectItem value="none">Event Date: None</SelectItem>
          </CollectionFilterSelect>
          <CollectionFilterSelect
            value={expiryDateFilter}
            onValueChange={setExpiryDateFilter}
            placeholder="Expiry Date: All"
          >
            <SelectItem value="all">Expiry Date: All</SelectItem>
            <SelectItem value="active">Expiry Date: Not expired</SelectItem>
            <SelectItem value="expired">Expiry Date: Expired</SelectItem>
            <SelectItem value="none">Expiry Date: None</SelectItem>
          </CollectionFilterSelect>
          <CollectionFilterSelect
            value={starredFilter}
            onValueChange={setStarredFilter}
            placeholder="Starred: All"
          >
            <SelectItem value="all">Starred: All</SelectItem>
            <SelectItem value="yes">Starred: Yes</SelectItem>
            <SelectItem value="no">Starred: No</SelectItem>
          </CollectionFilterSelect>
          <CollectionFilterSelect
            value={sortFilter}
            onValueChange={setSortFilter}
            placeholder="Sort: Newest"
          >
            <SelectItem value="newest">Sort: Newest</SelectItem>
            <SelectItem value="oldest">Sort: Oldest</SelectItem>
            <SelectItem value="name-asc">Sort: Name A-Z</SelectItem>
            <SelectItem value="name-desc">Sort: Name Z-A</SelectItem>
          </CollectionFilterSelect>
          {filtersActive && (
            <button
              className="h-9 px-3 text-xs font-semibold text-[#6F57D9]"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="flex items-center gap-4 text-[#777]">
          <button
            className={cn(
              "flex size-9 items-center justify-center border",
              viewMode === "grid" && "border-[#222] bg-[#222] text-white",
            )}
            onClick={() => setViewMode("grid")}
            aria-label="Grid view"
            type="button"
          >
            <LayoutGrid className="size-4" />
          </button>
          <button
            className={cn(
              "flex size-9 items-center justify-center border",
              viewMode === "list" && "border-[#222] bg-[#222] text-white",
            )}
            onClick={() => setViewMode("list")}
            aria-label="List view"
            type="button"
          >
            <Menu className="size-4" />
          </button>
        </div>
      </div>
      <p className="mt-6 text-xs text-[#777]">
        Showing {filteredCollections.length} of {collections.length} galleries
      </p>

      {collectionsQuery.isLoading ? (
        <p className="mt-10 py-8 text-sm text-[#666]">Loading galleries...</p>
      ) : !filteredCollections.length ? (
        <div className="mt-10 flex min-h-[360px] flex-col items-center justify-center border border-[#E8E5E1] bg-[#FFFFFF] p-8 text-center shadow-[0_18px_50px_rgba(21,21,21,0.04)]">
          <Images className="size-10 text-[#999]" />
          <p className="mt-5 font-bold">
            {collections.length ? "No matching galleries" : "No galleries yet"}
          </p>
          <p className="mt-2 text-sm leading-6 text-[#666]">
            {collections.length
              ? "Try another search or filter."
              : "Create your first gallery to get started."}
          </p>
          <Button
            className="mt-6 h-10 rounded-none bg-[#1C1C1C] px-7 text-sm font-bold text-white hover:bg-[#2E2E2E]"
            onClick={() => router.push(`/dashboard/${section}/collection-new`)}
          >
            Create Gallery
          </Button>
        </div>
      ) : viewMode === "grid" ? (
        <div className="mt-10 grid gap-x-10 gap-y-12 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filteredCollections.map((collection) => (
            <article key={collection._id} className="group relative text-left">
              <button
                className="absolute left-3 top-3 z-10 flex size-10 items-center justify-center rounded-full bg-white/92 text-[#666] shadow-sm transition hover:text-[#6F57D9]"
                onClick={() => toggleCollectionStar(collection)}
                type="button"
                aria-label="Star collection"
              >
                <Star
                  className={cn(
                    "size-4",
                    collection.settings?.starred === true &&
                      "fill-[#6F57D9] text-[#6F57D9]",
                  )}
                />
              </button>
              <CollectionActionMenu
                collection={collection}
                className="absolute right-3 top-3 z-10"
                onQuickEdit={setQuickEdit}
                onPreview={openCollectionPreview}
                onShare={shareCollection}
                onDuplicate={duplicate}
                onDelete={removeCollection}
                pending={
                  duplicateCollection.isPending || deleteCollection.isPending
                }
              />
              <button
                className="block w-full overflow-hidden bg-[#F3F0EA] text-left shadow-[0_16px_44px_rgba(21,21,21,0.05)]"
                onClick={() =>
                  router.push(
                    `/dashboard/${section}/collections/${collection._id}`,
                  )
                }
                type="button"
              >
                {collection.coverImage ? (
                  <img
                    src={imageSrc(collection.coverThumbnailUrl || collection.coverImage)}
                    loading="lazy"
                    decoding="async"
                    alt=""
                    className="aspect-[1.33] w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <span className="flex aspect-[1.33] w-full items-center justify-center">
                    <Images className="size-10 text-[#ccc]" />
                  </span>
                )}
              </button>
              <div className="pt-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    className="min-w-0 flex-1 truncate text-left text-lg font-semibold leading-tight text-[#333]"
                    onClick={() =>
                      router.push(
                        `/dashboard/${section}/collections/${collection._id}`,
                      )
                    }
                    type="button"
                  >
                    {collection.name}
                  </button>
                </div>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-[#777]">
                  <span className="size-2 rounded-full bg-[#6F57D9]" />
                  <span>{collection.imageCount ?? 0} items</span>
                  {collection.status && (
                    <>
                      <span className="text-[#bbb]">&bull;</span>
                      <span>{titleCase(collection.status)}</span>
                    </>
                  )}
                  {collection.eventDate && (
                    <>
                      <span className="text-[#bbb]">&bull;</span>
                      <span>{formatDate(collection.eventDate)}</span>
                    </>
                  )}
                </p>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-10 divide-y border border-[#E8E5E1] bg-white shadow-[0_18px_50px_rgba(21,21,21,0.04)]">
          {filteredCollections.map((collection) => (
            <article
              key={collection._id}
              className="grid items-center gap-5 p-5 lg:grid-cols-[220px_1fr_auto]"
            >
              <button
                className="overflow-hidden bg-[#f2f2f2] text-left"
                onClick={() =>
                  router.push(
                    `/dashboard/${section}/collections/${collection._id}`,
                  )
                }
                type="button"
              >
                {collection.coverImage ? (
                  <img
                    src={imageSrc(collection.coverThumbnailUrl || collection.coverImage)}
                    loading="lazy"
                    decoding="async"
                    alt=""
                    className="aspect-[1.35] w-full object-cover"
                  />
                ) : (
                  <span className="flex aspect-[1.35] items-center justify-center">
                    <Images className="size-10 text-[#ccc]" />
                  </span>
                )}
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <button
                    className="flex size-9 items-center justify-center rounded-full bg-[#f5f5f5] text-[#666] hover:text-[#6337d8]"
                    onClick={() => toggleCollectionStar(collection)}
                    type="button"
                    aria-label="Star collection"
                  >
                    <Star
                      className={cn(
                        "size-4",
                        collection.settings?.starred === true &&
                          "fill-[#6337d8] text-[#6337d8]",
                      )}
                    />
                  </button>
                  <button
                    className="truncate text-left text-xl font-semibold"
                    onClick={() =>
                      router.push(
                        `/dashboard/${section}/collections/${collection._id}`,
                      )
                    }
                    type="button"
                  >
                    {collection.name}
                  </button>
                </div>
                <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#777]">
                  <span>{collection.imageCount ?? 0} items</span>
                  {collection.status && (
                    <>
                      <span>&bull;</span>
                      <span>{titleCase(collection.status)}</span>
                    </>
                  )}
                  {collection.eventDate && (
                    <>
                      <span>&bull;</span>
                      <span>{formatDate(collection.eventDate)}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button
                  className="text-sm font-bold text-[#6337d8]"
                  onClick={() => openCollectionPreview(collection)}
                  type="button"
                >
                  Preview
                </button>
                <CollectionActionMenu
                  collection={collection}
                  onQuickEdit={setQuickEdit}
                  onPreview={openCollectionPreview}
                  onShare={shareCollection}
                  onDuplicate={duplicate}
                  onDelete={removeCollection}
                  pending={
                    duplicateCollection.isPending || deleteCollection.isPending
                  }
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function CollectionActionMenu({
  collection,
  className,
  onQuickEdit,
  onPreview,
  onShare,
  onDuplicate,
  onDelete,
  pending,
}: {
  collection: CollectionRecord;
  className?: string;
  onQuickEdit: (collection: CollectionRecord) => void;
  onPreview: (collection: CollectionRecord) => void;
  onShare: (collection: CollectionRecord) => void;
  onDuplicate: (collection: CollectionRecord) => void;
  onDelete: (collection: CollectionRecord) => void;
  pending?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex size-10 items-center justify-center rounded-full bg-white/95 text-[#555] shadow-sm transition hover:text-[#6337d8]",
            className,
          )}
          aria-label="Gallery actions"
        >
          <MoreHorizontal className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 rounded-xl p-1">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onQuickEdit(collection)}>
            <Wrench />
            Quick edit
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPreview(collection)}>
            <Eye />
            Preview
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void onShare(collection)}>
            <Share2 />
            Share
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            disabled={pending}
            onSelect={() => onDuplicate(collection)}
          >
            <Copy />
            Duplicate
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            disabled={pending}
            onSelect={() => onDelete(collection)}
          >
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CollectionFilterSelect({
  value,
  onValueChange,
  placeholder,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  children: ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger className="h-9 rounded-full border-0 bg-[#f5f5f5] px-4 text-xs font-medium text-[#222]">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align="start">{children}</SelectContent>
    </Select>
  );
}

function CollectionNewPanel({ section }: { section: DashboardSection }) {
  const router = useRouter();
  const presetSettings = useDashboardSettings("preset").query;
  const preferenceSettings =
    useDashboardSettings<PreferenceSettings>("preference").query;
  const brandingSettings = useDashboardSettings<BrandSettings>("branding").query;
  const homepageSettings = useHomepageSettings().query;
  const studioName =
    (brandingSettings.data?.data?.[0]?.data as BrandSettings | undefined)?.brandText?.trim() ||
    homepageSettings.data?.data?.brandName?.trim() ||
    "Your Studio";
  const { hydrateDashboardSettings, presetItems } = useDashboardStore();
  const { createCollection } = useCollections();
  const [form, setForm] = useState({
    name: "",
    eventDate: "",
    presetId: "",
    galleryCategory: "Wedding",
    customCategoryLabel: "",
    clientEmails: "",
    status: "draft" as "draft" | "published",
  });

  useEffect(() => {
    const settings = presetSettings.data?.data ?? [];
    if (settings.length) hydrateDashboardSettings(settings);
  }, [hydrateDashboardSettings, presetSettings.data]);

  const handleCreate = () => {
    const name = form.name.trim();
    if (!name) return;
    const preset = presetItems.find((item) => item.id === form.presetId);
    const eventLabel = form.eventDate
      ? format(parseISO(form.eventDate), "PPP")
      : "";
    const galleryCategory = form.galleryCategory === "Custom label"
      ? form.customCategoryLabel.trim()
      : form.galleryCategory;
    if (!galleryCategory) return toast.error("Enter a custom gallery category label");
    const clientEmails = [...new Set(form.clientEmails
      .split(/[\s,;]+/)
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.includes("@")))];
    const design = {
      ...(preset?.design ?? collectionDefaultDesign),
      coverSmallTitle: resolveCoverSmallTitle(preset?.design.coverSmallTitle, studioName),
      coverTitle: coverTextOrDefault(preset?.design.coverTitle, name),
      coverDate: coverTextOrDefault(preset?.design.coverDate, eventLabel),
      coverButtonText: coverTextOrDefault(
        preset?.design.coverButtonText,
        "View Gallery",
      ),
    };
    const savedPreferences =
      (preferenceSettings.data?.data?.[0]?.data as
        PreferenceSettings | undefined) ?? defaultPreferenceSettings;
    const generalSettings = {
      ...(preset?.general ?? {
        ...collectionDefaultGeneral,
        language: savedPreferences.defaultLanguage,
      }),
      language: normalizeGalleryLanguage(
        preset?.general.language ?? savedPreferences.defaultLanguage,
      ),
      collectionTags: galleryCategory,
    };

    createCollection.mutate(
      {
        name,
        eventDate: form.eventDate || undefined,
        presetId: form.presetId || undefined,
        tags: [galleryCategory],
        clientEmails,
        status: form.status,
        design,
        settings: {
          general: generalSettings,
          download: preset?.download ?? collectionDefaultDownload,
          favorite: preset?.favorite ?? collectionDefaultFavorite,
          store: preset?.store ?? collectionDefaultStore,
          preferences: savedPreferences,
        },
      },
      {
        onSuccess: () => {
          router.push(`/dashboard/${section}/collections`);
        },
      },
    );
  };

  return (
    <div className="mx-auto max-w-[686px]">
      <button
        className="mb-8 inline-flex items-center gap-2 text-sm text-[#666] hover:text-[#222]"
        onClick={() => router.push(`/dashboard/${section}/collections`)}
      >
        <ArrowLeft className="size-4" />
        Back to Galleries
      </button>
      <h1 className="text-[28px] font-medium leading-none tracking-normal">
        Create Gallery
      </h1>
      <p className="mt-3 text-sm leading-6 text-[#666]">
        Set up a new gallery with a name, date, and optional preset.
      </p>
      <div className="mt-8 bg-[#fafafa] p-8">
        <FieldGroup className="gap-8">
          <Field>
            <FieldLabel htmlFor="new-collection-name" className="font-bold">
              Gallery Name
            </FieldLabel>
            <Input
              id="new-collection-name"
              value={form.name}
              onChange={(event) =>
                setForm((value) => ({ ...value, name: event.target.value }))
              }
              placeholder="e.g. Jessie & Ryan"
              className="mt-2 h-12 rounded-none bg-white px-5"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-gallery-category" className="font-bold">Gallery Category</FieldLabel>
            <select id="new-gallery-category" value={form.galleryCategory} onChange={(event) => setForm((value) => ({ ...value, galleryCategory: event.target.value }))} className="mt-2 h-12 w-full border bg-white px-4 text-sm outline-none">
              {CLIENT_GALLERY_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
            </select>
            {form.galleryCategory === "Custom label" && (
              <Input value={form.customCategoryLabel} onChange={(event) => setForm((value) => ({ ...value, customCategoryLabel: event.target.value }))} placeholder="e.g. Newborn, Corporate Gala" className="mt-3 h-12 rounded-none bg-white px-5" />
            )}
            <p className="mt-2 text-xs leading-5 text-[#777]">This category is used on your public homepage filters and for category-specific email templates.</p>
          </Field>
          <Field>
            <FieldLabel className="font-bold">Publish Recipients & Email Access</FieldLabel>
            <PublishRecipientsField value={form.clientEmails} onChange={(clientEmails) => setForm((value) => ({ ...value, clientEmails }))} />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-event-date" className="font-bold">
              Event Date
            </FieldLabel>
            <Input
              id="new-event-date"
              type="date"
              value={form.eventDate}
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  eventDate: event.target.value,
                }))
              }
              className="mt-2 h-12 rounded-none bg-white px-5"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-status" className="font-bold">
              Gallery Status
            </FieldLabel>
            <select
              id="new-status"
              value={form.status}
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  status: event.target.value as "draft" | "published",
                }))
              }
              className="mt-2 h-12 w-full border bg-white px-3 text-sm outline-none"
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>
            <p className="mt-2 text-xs leading-5 text-[#777]">
              Published galleries are listed on your unique homepage URL.
            </p>
          </Field>
          <Field>
            <FieldLabel htmlFor="new-preset" className="font-bold">
              Preset
            </FieldLabel>
            <select
              id="new-preset"
              value={form.presetId}
              onChange={(event) =>
                setForm((value) => ({ ...value, presetId: event.target.value }))
              }
              className="mt-2 h-12 w-full border bg-white px-3 text-sm outline-none"
            >
              <option value="">No preset</option>
              {presetItems.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-[#777]">
                {presetItems.length
                  ? `${presetItems.length} preset${presetItems.length === 1 ? "" : "s"} available`
                  : "No presets created yet."}
              </span>
              <Link
                href={`/dashboard/${section}/settings/presets`}
                className="font-bold text-[#6337d8]"
              >
                {presetItems.length ? "Manage presets" : "Create a preset"}
              </Link>
            </div>
          </Field>
        </FieldGroup>
      </div>
      <div className="mt-6 flex gap-3">
        <Button
          variant="outline"
          className="h-12 rounded-none px-8"
          onClick={() => router.push(`/dashboard/${section}`)}
        >
          Cancel
        </Button>
        <Button
          className="h-12 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
          disabled={createCollection.isPending || !form.name.trim()}
          onClick={handleCreate}
        >
          {createCollection.isPending ? "Creating..." : "Create Gallery"}
        </Button>
      </div>
    </div>
  );
}

function uniqueCollectionSets(
  sets?: Array<{
    id: string;
    name: string;
    watermarkId?: string;
    createdAt?: string;
  }>,
) {
  const seen = new Set<string>();
  const unique = (sets ?? []).filter((set) => {
    const id = String(set?.id ?? "").trim();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return unique.length ? unique : [{ id: "highlights", name: "Featured" }];
}

function collectionImageDirectKey(image?: CollectionImageRecord) {
  return String(image?.metadata?.directUploadObjectKey ?? "").trim();
}

function isLocalUploadImage(image?: CollectionImageRecord) {
  return image?.metadata?.localUploadPreview === true;
}

function dedupeCollectionImages(items: CollectionImageRecord[]) {
  const seenIds = new Set<string>();
  const seenDirectKeys = new Set<string>();
  return items.filter((image) => {
    const id = String(image?._id ?? "");
    const directKey = collectionImageDirectKey(image);
    if (directKey && seenDirectKeys.has(directKey)) return false;
    if (id && seenIds.has(id)) return false;
    if (directKey) seenDirectKeys.add(directKey);
    if (id) seenIds.add(id);
    return true;
  });
}

type CollectionUploadProgressState = {
  active: boolean;
  total: number;
  uploaded: number;
  currentName: string;
  currentPercent: number;
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  megabitsPerSecond: number;
  phase:
    | "preparing"
    | "authorizing"
    | "uploading"
    | "retrying"
    | "finalizing"
    | "queued";
};

function emptyCollectionUploadProgress(): CollectionUploadProgressState {
  return {
    active: false,
    total: 0,
    uploaded: 0,
    currentName: "",
    currentPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
    megabitsPerSecond: 0,
    phase: "preparing",
  };
}

function collectionUploadSessionKey(collectionId: string, setId: string) {
  return `${collectionId}::${setId || "highlights"}`;
}

function collectionFormWithUniqueSets(
  collection?: CollectionRecord,
  globalPreferences?: Partial<PreferenceSettings>,
  studioName = "Your Studio",
) {
  const next = collectionForm(collection, globalPreferences, studioName);
  return { ...next, sets: uniqueCollectionSets(next.sets) };
}

function CollectionDetailView({
  section,
  collectionId,
}: {
  section: DashboardSection;
  collectionId: string;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<
    "photos" | "design" | "settings" | "download"
  >("photos");
  const [activeDesignPanel, setActiveDesignPanel] = useState<
    "cover" | "typography" | "color" | "grid"
  >("cover");
  const [activityPage, setActivityPage] = useState<
    "download" | "favorite" | "orders" | "email" | "contacts" | "private"
  >("favorite");
  const [activeSettingsPanel, setActiveSettingsPanel] = useState<
    "general" | "marketing" | "privacy" | "email-access" | "pin-access" | "download" | "favorite" | "store"
  >("general");
  const activityEnabled = activeTab === "download" || (activeTab === "settings" && activeSettingsPanel === "email-access");
  const storeSettingsEnabled = activeTab === "settings" && activeSettingsPanel === "store";
  const coverImageAccess = usePlanFeatureAccess("coverImage");
  const advancedFaceSearchAccess = usePlanFeatureAccess("advancedFaceSearch");
  const presetSettings = useDashboardSettings("preset").query;
  const preferenceSettings =
    useDashboardSettings<PreferenceSettings>("preference").query;
  const watermarkSettings = useDashboardSettings("watermark").query;
  const brandingSettings =
    useDashboardSettings<BrandSettings>("branding").query;
  const emailTemplateSettings = useDashboardSettings<EmailTemplateItem>("email-template").query;
  const storeEmailTemplates = useDashboardStore(
    (state) => state.emailTemplates,
  );
  const storePresetItems = useDashboardStore((state) => state.presetItems);
  const storeWatermarkItems = useDashboardStore(
    (state) => state.watermarkItems,
  );
  const { starImage } = useImageActions();
  const { collectionsQuery, duplicateCollection, deleteCollection } =
    useCollections();
  const homepageQuery = useHomepageSettings().query;
  const { ordersQuery } = useStoreOrders({ enabled: activeTab === "download" && activityPage === "orders", collectionId });
  const {
    collectionQuery,
    processingStatusQuery,
    faceReindexStatusQuery,
    updateCollection,
    addSet,
    renameCollectionSet,
    reorderCollectionSets,
    deleteCollectionSet,
    uploadImages,
    deleteImage,
    deleteImages,
    reorderImages,
    updateImage,
    moveImages,
    copyMoveImage,
    reindexFaces,
  } = useCollectionDetail(collectionId, true);
  const activityQuery = useCollectionActivity(collectionId, activityEnabled);
  const activityActions = useCollectionActivityActions(collectionId);
  const collections = collectionsQuery.data?.data ?? [];
  const collection =
    collectionQuery.data?.data ??
    collections.find((item) => item._id === collectionId);
  const studioCoverName =
    (brandingSettings.data?.data?.[0]?.data as BrandSettings | undefined)?.brandText?.trim() ||
    homepageQuery.data?.data?.brandName?.trim() ||
    "Your Studio";
  const homepageSites = homepageQuery.data?.data?.sites?.length
    ? homepageQuery.data.data.sites
    : [{
        id: "main",
        name: homepageQuery.data?.data?.brandName || "Main",
        slug: homepageQuery.data?.data?.slug || "",
        enabled: true,
        isMain: true,
      }];
  const backgroundProcessing = processingStatusQuery.data?.data;
  const faceReindexInfo = faceReindexStatusQuery.data?.data;
  const faceReindexStatus = faceReindexInfo?.status ?? collection?.faceReindexStatus ?? "";
  const faceReindexNextAllowedAtMs = faceReindexInfo?.nextAllowedAt
    ? new Date(faceReindexInfo.nextAllowedAt).getTime() : 0;
  const [faceReindexClock, setFaceReindexClock] = useState(Date.now);
  useEffect(() => {
    setFaceReindexClock(Date.now());
    if (faceReindexNextAllowedAtMs <= Date.now()) return;
    const timer = window.setTimeout(() => setFaceReindexClock(Date.now()), Math.min(2147483647, faceReindexNextAllowedAtMs - Date.now() + 100));
    return () => window.clearTimeout(timer);
  }, [faceReindexNextAllowedAtMs]);
  const faceReindexOnCooldown = faceReindexNextAllowedAtMs > faceReindexClock;
  const cooldownMinutes = faceReindexInfo?.cooldownMinutes;
  const faceReindexCooldownLabel = cooldownMinutes === undefined ? "" :
    cooldownMinutes === 0 ? "No request cooldown" :
    cooldownMinutes >= 60 && cooldownMinutes % 60 === 0 ? String(cooldownMinutes / 60) + " hour" + (cooldownMinutes === 60 ? "" : "s") :
    String(cooldownMinutes) + " minute" + (cooldownMinutes === 1 ? "" : "s");
  const faceReindexActive = ["preparing", "queued", "processing"].includes(faceReindexStatus);
  const savedPreferences = collectionPreferencesFromGlobal(
    preferenceSettings.data?.data?.[0]?.data as
      Partial<PreferenceSettings> | undefined,
  );
  const detail = collectionQuery.data?.data;
  const imagesLoading = collectionQuery.isLoading && !detail;
  const [loadedImages, setLoadedImages] = useState<CollectionImageRecord[]>([]);
  const [imagesHasMore, setImagesHasMore] = useState(false);
  const [imagesLoadingMore, setImagesLoadingMore] = useState(false);
  const [setHasMoreById, setSetHasMoreById] = useState<Record<string, boolean>>({});
  const [loadingImageSetIds, setLoadingImageSetIds] = useState<string[]>([]);
  const imagesLoaderRef = useRef<HTMLDivElement | null>(null);
  const serverImageOffsetRef = useRef(0);
  const imageSetLoadInFlightRef = useRef(new Set<string>());
  const deletedImageIdsRef = useRef(new Set<string>());
  const collectionIdRef = useRef(collectionId);
  const localObjectUrlsRef = useRef(new Map<string, string>());
  collectionIdRef.current = collectionId;
  useEffect(() => {
    setLoadedImages((current) => {
      const serverImages = (detail?.images ?? []).filter(
        (image) => !deletedImageIdsRef.current.has(image._id),
      );
      const serverDirectKeys = new Set(
        serverImages.map(collectionImageDirectKey).filter(Boolean),
      );
      const uploadSessionImages = current.filter(
        (image) =>
          (isLocalUploadImage(image) ||
            image.metadata?.recentUploadPreview === true) &&
          !serverDirectKeys.has(collectionImageDirectKey(image)),
      );
      return dedupeCollectionImages([...uploadSessionImages, ...serverImages]);
    });
    serverImageOffsetRef.current = Math.max(
      serverImageOffsetRef.current,
      detail?.images?.length ?? 0,
    );
    setImagesHasMore(Boolean(detail?.imagesPage?.hasMore));
  }, [detail?.images, detail?.imagesPage?.hasMore]);
  useEffect(() => {
    serverImageOffsetRef.current = detail?.images?.length ?? 0;
    imageSetLoadInFlightRef.current.clear();
    deletedImageIdsRef.current.clear();
    setLoadedImages(detail?.images ?? []);
    setImagesHasMore(Boolean(detail?.imagesPage?.hasMore));
    setSetHasMoreById({});
    setLoadingImageSetIds([]);
    setSetSelection(null);
    setActiveImageId("");
    setImagePage(1);
    setSelectedImageIds([]);
  }, [collectionId]);
  const images = useMemo(
    () => dedupeCollectionImages(loadedImages),
    [loadedImages],
  );
  useEffect(() => {
    const completed = backgroundProcessing?.completedImages ?? [];
    if (!completed.length) return;
    const completedByKey = new Map(
      completed
        .map((image) => [collectionImageDirectKey(image), image] as const)
        .filter(([key]) => Boolean(key)),
    );
    if (!completedByKey.size) return;

    setLoadedImages((current) =>
      dedupeCollectionImages(
        current.map((image) => {
          const key = collectionImageDirectKey(image);
          const processed = key ? completedByKey.get(key) : undefined;
          if (!processed) return image;
          if (isLocalUploadImage(image)) {
            const localUrl = localObjectUrlsRef.current.get(image._id);
            if (localUrl) URL.revokeObjectURL(localUrl);
            localObjectUrlsRef.current.delete(image._id);
          }
          return {
            ...processed,
            metadata: {
              ...(processed.metadata ?? {}),
              recentUploadPreview: true,
            },
          };
        }),
      ),
    );
  }, [backgroundProcessing?.completedImages, processingStatusQuery.dataUpdatedAt]);
  const sets = useMemo(
    () => uniqueCollectionSets(detail?.sets),
    [detail?.sets],
  );
  const [activeImageId, setActiveImageId] = useState("");
  const [marketingTemplateOpen, setMarketingTemplateOpen] = useState(false);
  const [setSelection, setSetSelection] = useState<CollectionSetSelection | null>(null);
  // Follow the saved set order as soon as collection data arrives. Do not
  // promote a temporary Featured fallback into a persistent selection.
  const activeSetId = resolveCollectionSetSelection(collectionId, collection?.sets, setSelection);
  const setActiveSetId = (setId: string) => setSetSelection({ collectionId, setId });
  const [detailCollapsed, setDetailCollapsed] = useState(false);
  const [addSetOpen, setAddSetOpen] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [addMediaOpen, setAddMediaOpen] = useState(false);
  const [replaceImageId, setReplaceImageId] = useState("");
  const [deleteCollectionConfirmOpen, setDeleteCollectionConfirmOpen] =
    useState(false);
  const [shareTemplateSearch, setShareTemplateSearch] = useState("");
  const [selectedShareTemplateId, setSelectedShareTemplateId] = useState("");
  const [shareRecipient, setShareRecipient] = useState("");
  const [shareSubject, setShareSubject] = useState("");
  const [shareHeading, setShareHeading] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const [shareButtonText, setShareButtonText] = useState("View Gallery");
  const [shareFooterText, setShareFooterText] = useState("");
  const [shareShowBranding, setShareShowBranding] = useState(true);
  const [shareShowImage, setShareShowImage] = useState(true);
  const [shareSending, setShareSending] = useState(false);
  const [galleryPinDraft, setGalleryPinDraft] = useState(
    String((collection?.settings?.access as CollectionAccessSettings | undefined)?.pinCode ?? ""),
  );
  const [photoSort, setPhotoSort] = useState<
    | "uploaded-new-old"
    | "uploaded-old-new"
    | "taken-new-old"
    | "taken-old-new"
    | "name-az"
    | "name-za"
    | "random"
  >("uploaded-new-old");
  const [collectionGridSize, setCollectionGridSize] = useState<
    "small" | "large"
  >("small");
  const [showCollectionFilenames, setShowCollectionFilenames] = useState(true);
  const randomPhotoRanksRef = useRef(new Map<string, number>());
  const [imagePage, setImagePage] = useState(1);
  const [newSetName, setNewSetName] = useState("");
  const [editingSetId, setEditingSetId] = useState("");
  const [editingSetName, setEditingSetName] = useState("");
  const [deleteSetTarget, setDeleteSetTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const setSortDragActiveRef = useRef(false);
  const pendingSetOrderRef =
    useRef<NonNullable<CollectionRecord["sets"]> | null>(null);
  const imageSortDragActiveRef = useRef(false);
  const pendingImageOrderRef = useRef<CollectionImageRecord[] | null>(null);
  const imageCrossSetDropRef = useRef(false);
  const [pageOrigin, setPageOrigin] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<CollectionUploadProgressState>(() => emptyCollectionUploadProgress());
  const uploadProgressBySessionRef = useRef(
    new Map<string, CollectionUploadProgressState>(),
  );
  const uploadNetworkActivityBySessionRef = useRef(new Map<string, number>());
  const activeUploadSessionKeysRef = useRef(new Set<string>());
  const [activeUploadSessionKeys, setActiveUploadSessionKeys] = useState<
    string[]
  >([]);
  const currentUploadSessionKey = collectionUploadSessionKey(
    collectionId,
    activeSetId,
  );
  const currentUploadSessionKeyRef = useRef(currentUploadSessionKey);
  currentUploadSessionKeyRef.current = currentUploadSessionKey;
  const [slowUploadNetwork, setSlowUploadNetwork] = useState(false);
  const [draggingUpload, setDraggingUpload] = useState(false);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const selectionAnchorImageIdRef = useRef("");
  const [draggingGalleryImageId, setDraggingGalleryImageId] = useState("");
  const [imageDropTargetSetId, setImageDropTargetSetId] = useState("");
  const movingImageIdsRef = useRef(new Set<string>());
  const [movingImageIds, setMovingImageIds] = useState<string[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [orderedImageIds, setOrderedImageIds] = useState<string[]>([]);
  const [imageRenameOpen, setImageRenameOpen] = useState(false);
  const [imageMoveOpen, setImageMoveOpen] = useState(false);
  const [imageWatermarkOpen, setImageWatermarkOpen] = useState(false);
  const [imageShareOpen, setImageShareOpen] = useState(false);
  const [imageRenameValue, setImageRenameValue] = useState("");
  const [imageMoveMode, setImageMoveMode] = useState<"copy" | "move">("copy");
  const [imageTargetCollectionId, setImageTargetCollectionId] = useState("");
  const [imageTargetSetId, setImageTargetSetId] = useState("");
  const [imageWatermarkId, setImageWatermarkId] = useState("");
  const [imageShareAllowDownload, setImageShareAllowDownload] = useState(false);
  const [imageMenuId, setImageMenuId] = useState("");
  const [form, setForm] = useState(() =>
    collectionFormWithUniqueSets(collection, savedPreferences, studioCoverName),
  );
  const [collectionStatus, setCollectionStatus] = useState<
    "draft" | "published"
  >(collection?.status === "published" ? "published" : "draft");
  const syncedCollectionFormKeyRef = useRef(collectionFormKey(form));

  const updateUploadProgressForSession = (
    sessionKey: string,
    updater: (
      current: CollectionUploadProgressState,
    ) => CollectionUploadProgressState,
  ) => {
    const current =
      uploadProgressBySessionRef.current.get(sessionKey) ??
      emptyCollectionUploadProgress();
    const next = updater(current);
    uploadProgressBySessionRef.current.set(sessionKey, next);
    if (currentUploadSessionKeyRef.current === sessionKey) {
      setUploadProgress(next);
    }
  };

  const startUploadSession = (
    sessionKey: string,
    progress: CollectionUploadProgressState,
  ) => {
    activeUploadSessionKeysRef.current.add(sessionKey);
    uploadProgressBySessionRef.current.set(sessionKey, progress);
    uploadNetworkActivityBySessionRef.current.set(sessionKey, Date.now());
    setActiveUploadSessionKeys([...activeUploadSessionKeysRef.current]);
    if (currentUploadSessionKeyRef.current === sessionKey) {
      setUploadProgress(progress);
      setSlowUploadNetwork(false);
    }
  };

  const finishUploadSession = (sessionKey: string) => {
    activeUploadSessionKeysRef.current.delete(sessionKey);
    uploadProgressBySessionRef.current.delete(sessionKey);
    uploadNetworkActivityBySessionRef.current.delete(sessionKey);
    setActiveUploadSessionKeys([...activeUploadSessionKeysRef.current]);
    if (currentUploadSessionKeyRef.current === sessionKey) {
      setUploadProgress(emptyCollectionUploadProgress());
      setSlowUploadNetwork(false);
    }
  };

  useEffect(() => {
    setUploadProgress(
      uploadProgressBySessionRef.current.get(currentUploadSessionKey) ??
        emptyCollectionUploadProgress(),
    );
    setSlowUploadNetwork(false);
  }, [currentUploadSessionKey]);

  useEffect(
    () => () => {
      for (const url of localObjectUrlsRef.current.values())
        URL.revokeObjectURL(url);
      localObjectUrlsRef.current.clear();
    },
    [],
  );

  const emailTemplates = useMemo(() => {
    const local = Array.isArray(storeEmailTemplates) ? storeEmailTemplates : [];
    if (!Array.isArray(emailTemplateSettings.data?.data)) return local;
    return [...savedEmailTemplates(emailTemplateSettings.data.data), ...local.filter((item) => item.source !== "user")];
  }, [emailTemplateSettings.data?.data, storeEmailTemplates]);
  const presetItems = useMemo(() => {
    const remote = Array.isArray(presetSettings.data?.data)
      ? presetSettings.data.data.map((setting) => setting.data as PresetItem)
      : [];
    const local = Array.isArray(storePresetItems) ? storePresetItems : [];
    return remote.length ? remote : local;
  }, [presetSettings.data?.data, storePresetItems]);
  const watermarkItems = useMemo(() => {
    const remote = Array.isArray(watermarkSettings.data?.data)
      ? watermarkSettings.data.data.map(
          (setting) => setting.data as WatermarkItem,
        )
      : [];
    const local = Array.isArray(storeWatermarkItems) ? storeWatermarkItems : [];
    return remote.length ? remote : local;
  }, [storeWatermarkItems, watermarkSettings.data?.data]);
  const branding =
    (brandingSettings.data?.data?.[0]?.data as BrandSettings | undefined) ??
    defaultBrandSettings;
  const activeImage =
    images.find((image) => image._id === activeImageId) ??
    images.find((image) => (image.setId || "highlights") === activeSetId) ??
    images[0];
  const orderedImages = useMemo(() => {
    if (!orderedImageIds.length) return images;
    const rank = new Map(orderedImageIds.map((id, index) => [id, index]));
    return [...images].sort(
      (a, b) =>
        (rank.get(a._id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b._id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [images, orderedImageIds]);
  const collectionOrders = useMemo(
    () =>
      (ordersQuery.data?.data ?? []).filter(
        (order) => order.collectionId === collectionId,
      ),
    [collectionId, ordersQuery.data?.data],
  );
  const collectionStoreAdmin = useCollectionStoreAdmin(collectionId, storeSettingsEnabled);
  const { priceSheetsQuery: collectionStorePriceSheetsQuery } =
    useStorePriceSheets(undefined, storeSettingsEnabled);
  const activeSetImages = useMemo(
    () =>
      orderedImages.filter(
        (image) => (image.setId || "highlights") === activeSetId,
      ),
    [activeSetId, orderedImages],
  );
  const activeSetServerLoadedCount = activeSetImages.filter(
    (image) => !isLocalUploadImage(image),
  ).length;
  const activeSetAuthoritativeCounts =
    backgroundProcessing?.setImageCounts ?? collection?.setImageCounts;
  const activeSetExpectedCount =
    activeSetAuthoritativeCounts &&
    Object.prototype.hasOwnProperty.call(
      activeSetAuthoritativeCounts,
      activeSetId,
    )
      ? Math.max(
          0,
          Number(activeSetAuthoritativeCounts[activeSetId] ?? 0),
        )
      : undefined;
  const activeSetImagesHasMore =
    activeSetExpectedCount !== undefined
      ? activeSetServerLoadedCount < activeSetExpectedCount
      : (setHasMoreById[activeSetId] ?? imagesHasMore);
  const activeSetImagesLoadingMore =
    loadingImageSetIds.includes(activeSetId);
  const displayedSetImages = useMemo(() => {
    const next = [...activeSetImages];
    const uploadedTime = (image: CollectionImageRecord) => {
      const time = image.createdAt ? new Date(image.createdAt).getTime() : 0;
      return Number.isFinite(time) ? time : 0;
    };
    const takenTime = (image: CollectionImageRecord) => {
      const raw =
        image.metadata?.dateTaken ??
        image.metadata?.takenAt ??
        image.metadata?.DateTimeOriginal ??
        image.metadata?.createdAt;
      const time = raw ? new Date(String(raw)).getTime() : uploadedTime(image);
      return Number.isFinite(time) ? time : uploadedTime(image);
    };
    const name = (image: CollectionImageRecord) =>
      imageDisplayName(image, "").toLowerCase();

    if (photoSort === "uploaded-new-old") return next;
    if (photoSort === "uploaded-old-new") return next.reverse();
    if (photoSort === "taken-new-old")
      return next.sort((left, right) => takenTime(right) - takenTime(left));
    if (photoSort === "taken-old-new")
      return next.sort((left, right) => takenTime(left) - takenTime(right));
    if (photoSort === "name-az")
      return next.sort((left, right) => name(left).localeCompare(name(right)));
    if (photoSort === "name-za")
      return next.sort((left, right) => name(right).localeCompare(name(left)));
    next.forEach((image) => {
      if (!randomPhotoRanksRef.current.has(image._id))
        randomPhotoRanksRef.current.set(image._id, Math.random());
    });
    return next.sort(
      (left, right) =>
        (randomPhotoRanksRef.current.get(left._id) ?? 0) -
        (randomPhotoRanksRef.current.get(right._id) ?? 0),
    );
  }, [activeSetImages, photoSort]);
  const imagePageSize = 24;
  const totalImagePages = Math.max(
    1,
    Math.ceil(displayedSetImages.length / imagePageSize),
  );
  const visibleSetImages = displayedSetImages.slice(
    (imagePage - 1) * imagePageSize,
    imagePage * imagePageSize,
  );
  const activeSet =
    form.sets.find((set) => set.id === activeSetId) ?? form.sets[0];
  useEffect(() => {
    if (!collection || setSelection?.collectionId !== collectionId) return;
    if (form.sets.some((set) => set.id === setSelection.setId)) return;
    setSetSelection(null);
    setImagePage(1);
  }, [collection, collectionId, setSelection, form.sets]);
  const filteredShareTemplates = emailTemplates.filter((template) =>
    [template.name, template.subject, template.previewText]
      .join(" ")
      .toLowerCase()
      .includes(shareTemplateSearch.toLowerCase()),
  );
  const selectedShareTemplate =
    emailTemplates.find(
      (template) => template.id === selectedShareTemplateId,
    ) ?? emailTemplates[0];
  const uploadWatermarkId =
    activeSet?.watermarkId ||
    (form.general.defaultWatermark === "No watermark"
      ? undefined
      : form.general.defaultWatermark);
  const activeWatermark = watermarkItems.find(
    (watermark) =>
      watermark.id === uploadWatermarkId ||
      watermark.name === uploadWatermarkId,
  );
  const collectionSlug = collection?.slug ?? collectionId;
  const homepageSlug = collectionShareSiteSlug(homepageQuery.data?.data, collection?.homepageSiteIds);
  const publicLink = collection && homepageSlug && pageOrigin
    ? publicCollectionUrl(homepageSlug, collectionSlug, pageOrigin)
    : "";
  const previewSite = homepageSlug || homepageQuery.data?.data?.slug || collection?.name || collectionId;
  const ownerPreviewLink = `${pageOrigin}/collection/${encodeURIComponent(previewSite)}/${encodeURIComponent(collectionSlug)}?preview=${encodeURIComponent(collectionId)}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(publicLink)}`;
  const selectedTargetCollection = collections.find(
    (item) => item._id === imageTargetCollectionId,
  );
  const selectedTargetSets =
    imageTargetCollectionId === collectionId
      ? form.sets
      : selectedTargetCollection?.sets?.length
        ? selectedTargetCollection.sets
        : [{ id: "highlights", name: "Featured" }];
  const imageQuickShareLink = activeImage && publicLink
    ? `${publicLink}?photo=${encodeURIComponent(activeImage._id)}&download=${imageShareAllowDownload ? "1" : "0"}`
    : publicLink;
  const imageWatermarkFor = (image: CollectionImageRecord) => {
    const id = String(image.metadata?.watermarkId ?? "");
    if (!id || id === "No watermark") return activeWatermark;
    return (
      watermarkItems.find(
        (watermark) => watermark.id === id || watermark.name === id,
      ) ?? activeWatermark
    );
  };
  const openRenameImage = (image: CollectionImageRecord) => {
    setActiveImageId(image._id);
    setImageRenameValue(
      image.originalName || String(image.metadata?.filename ?? ""),
    );
    setImageRenameOpen(true);
  };
  const openMoveImage = (
    image: CollectionImageRecord,
    mode: "copy" | "move" = "copy",
  ) => {
    const target =
      collections.find((item) => item._id !== image.collectionId) ?? collection;
    setActiveImageId(image._id);
    setImageMoveMode(mode);
    setImageTargetCollectionId(target?._id ?? "");
    setImageTargetSetId(target?.sets?.[0]?.id ?? "highlights");
    setImageMoveOpen(true);
  };
  const openWatermarkImage = (image: CollectionImageRecord) => {
    setActiveImageId(image._id);
    setImageWatermarkId(
      String(image.metadata?.watermarkId ?? uploadWatermarkId ?? ""),
    );
    setImageWatermarkOpen(true);
  };
  const openQuickShareImage = (image: CollectionImageRecord) => {
    setActiveImageId(image._id);
    setImageShareAllowDownload(false);
    setImageShareOpen(true);
  };
  const saveImageRename = () => {
    if (!activeImage) return;
    updateImage.mutate(
      {
        imageId: activeImage._id,
        payload: { originalName: imageRenameValue },
      },
      {
        onSuccess: () => {
          toast.success("Filename updated");
          setImageRenameOpen(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };
  const saveImageMove = () => {
    if (!activeImage || !imageTargetCollectionId) return;
    copyMoveImage.mutate(
      {
        imageId: activeImage._id,
        mode: imageMoveMode,
        targetCollectionId: imageTargetCollectionId,
        targetSetId: imageTargetSetId,
      },
      {
        onSuccess: () => {
          toast.success(
            imageMoveMode === "move" ? "Photo moved" : "Photo copied",
          );
          setImageMoveOpen(false);
          void collectionQuery.refetch();
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };
  const saveImageWatermark = () => {
    if (!activeImage) return;
    updateImage.mutate(
      {
        imageId: activeImage._id,
        payload: { watermarkId: imageWatermarkId || "No watermark" },
      },
      {
        onSuccess: () => {
          toast.success("Watermark updated");
          setImageWatermarkOpen(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };
  const copyImageQuickShare = async () => {
    if (!imageQuickShareLink) return toast.error("No public subdomain is available for this gallery.");
    await navigator.clipboard.writeText(imageQuickShareLink);
    toast.success("Quick share link copied");
    setImageShareOpen(false);
  };
  const setCollectionCoverImage = (image: CollectionImageRecord) => {
    if (coverImageAccess.locked || image.mediaType === "video") return;
    setForm((value) => ({ ...value, coverImage: image.url }));
    updateCollection.mutate(
      { coverImage: image.url },
      {
        onSuccess: () => toast.success("Cover photo updated"),
        onError: (error) =>
          toast.error(
            error instanceof Error ? error.message : "Cover update failed",
          ),
      },
    );
  };
  const copyImageFilename = async (image: CollectionImageRecord) => {
    await navigator.clipboard.writeText(
      image.originalName || String(image.metadata?.filename ?? ""),
    );
    toast.success("Filename copied");
  };
  const downloadImageFile = (image: CollectionImageRecord) => {
    void downloadOwnerOriginal(collectionId, image._id).catch((error) =>
      toast.error(error instanceof Error ? error.message : "Original download failed"),
    );
  };
  const loadMoreCollectionImages = async () => {
    if (!collectionId || imagesLoadingMore || !imagesHasMore) return;
    setImagesLoadingMore(true);
    try {
      const page = (
        await fetchCollectionImagesPage(
          collectionId,
          serverImageOffsetRef.current,
          60,
        )
      ).data;
      serverImageOffsetRef.current += page.items.length;
      setLoadedImages((current) => {
        const seen = new Set(current.map((image) => image._id));
        return [
          ...current,
          ...page.items.filter(
            (image) =>
              !seen.has(image._id) &&
              !deletedImageIdsRef.current.has(image._id),
          ),
        ];
      });
      setImagesHasMore(page.hasMore);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load images",
      );
    } finally {
      setImagesLoadingMore(false);
    }
  };
  const loadMoreActiveSetImages = async (setId = activeSetId) => {
    if (!collectionId || !setId) return;
    const requestKey = `${collectionId}:${setId}`;
    if (imageSetLoadInFlightRef.current.has(requestKey)) return;

    const loadedForSet = loadedImages.filter(
      (image) =>
        !isLocalUploadImage(image) &&
        (image.setId || "highlights") === setId,
    ).length;
    const authoritativeCounts =
      backgroundProcessing?.setImageCounts ?? collection?.setImageCounts;
    const expectedCount =
      authoritativeCounts &&
      Object.prototype.hasOwnProperty.call(authoritativeCounts, setId)
        ? Math.max(0, Number(authoritativeCounts[setId] ?? 0))
        : undefined;
    if (expectedCount !== undefined && loadedForSet >= expectedCount) {
      setSetHasMoreById((current) => ({ ...current, [setId]: false }));
      return;
    }

    imageSetLoadInFlightRef.current.add(requestKey);
    setLoadingImageSetIds((current) =>
      current.includes(setId) ? current : [...current, setId],
    );
    try {
      const page = (
        await fetchCollectionImagesPage(
          collectionId,
          loadedForSet,
          60,
          setId,
        )
      ).data;
      if (collectionIdRef.current !== collectionId) return;

      setLoadedImages((current) =>
        dedupeCollectionImages([
          ...current,
          ...page.items.filter(
            (image) => !deletedImageIdsRef.current.has(image._id),
          ),
        ]),
      );
      setSetHasMoreById((current) => ({
        ...current,
        [setId]: page.hasMore,
      }));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load this collection",
      );
    } finally {
      imageSetLoadInFlightRef.current.delete(requestKey);
      setLoadingImageSetIds((current) =>
        current.filter((id) => id !== setId),
      );
    }
  };
  useEffect(() => {
    if (!activeSetImagesHasMore) return;
    const target = imagesLoaderRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          void loadMoreActiveSetImages(activeSetId);
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
    activeSetId,
    activeSetImagesHasMore,
    activeSetImagesLoadingMore,
    activeSetServerLoadedCount,
    loadedImages.length,
  ]);
  useEffect(() => {
    if (
      imagesLoading ||
      !activeSetId ||
      !activeSetImagesHasMore ||
      activeSetServerLoadedCount > 0
    )
      return;
    void loadMoreActiveSetImages(activeSetId);
  }, [
    activeSetId,
    activeSetImagesHasMore,
    activeSetImagesLoadingMore,
    activeSetServerLoadedCount,
    collectionId,
    imagesLoading,
  ]);
  useEffect(() => {
    setPageOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!collection || updateCollection.isPending) return;
    const nextForm = collectionFormWithUniqueSets(collection, savedPreferences, studioCoverName);
    const nextFormKey = collectionFormKey(nextForm);
    if (syncedCollectionFormKeyRef.current === nextFormKey) return;
    syncedCollectionFormKeyRef.current = nextFormKey;
    setForm(nextForm);
    setCollectionStatus(
      collection.status === "published" ? "published" : "draft",
    );
  }, [
    collection,
    savedPreferences.defaultLanguage,
    savedPreferences.filenameDisplay,
    savedPreferences.searchEngineVisibility,
    savedPreferences.sharpeningLevel,
    savedPreferences.rawPhotoSupport,
    savedPreferences.termsOfService,
    savedPreferences.privacyPolicy,
    studioCoverName,
    updateCollection.isPending,
  ]);

  useEffect(() => {
    if (imagePage > totalImagePages) setImagePage(totalImagePages);
  }, [imagePage, totalImagePages]);

  useEffect(() => {
    setOrderedImageIds((current) => {
      const imageIds = images.map((image) => image._id);
      if (
        current.length === imageIds.length &&
        current.every((id, index) => id === imageIds[index])
      )
        return current;
      return imageIds;
    });
  }, [images]);

  const presetName = (id?: string) =>
    presetItems.find((preset) => preset.id === id)?.name ?? "No preset";
  const saveCollection = () => {
    if (!collection) return;

    const tags = form.general.collectionTags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const clientEmails = [...new Set(
      form.clientEmails
        .split(/[\s,;]+/)
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email.includes("@")),
    )];
    const watermarkId =
      form.general.defaultWatermark === "No watermark"
        ? ""
        : form.general.defaultWatermark;
    const existingSettings = { ...(collection.settings ?? {}) };
    delete existingSettings.store;
    const nextSettings = {
      ...existingSettings,
      general: {
        ...((collection.settings?.general as Record<string, unknown> | undefined) ?? {}),
        ...form.general,
        // Set names/order are managed only by explicit set actions.
        photoSets: form.sets.map((set) => set.name).join(", "),
      },
      download: form.download,
      favorite: form.favorite,
      preferences: form.preferences,
      access: collection.settings?.access,
    };

    // Patch only fields the user actually changed in this editor. Sending the
    // whole stale form could overwrite a newer collection name/set state from
    // another tab or a recent server refresh.
    const payload: Partial<CollectionRecord> = {};
    const nextName = form.name.trim() || collection.name;
    if (nextName !== collection.name) payload.name = nextName;
    const nextSlug = form.slug.trim();
    if (nextSlug && nextSlug !== (collection.slug ?? ""))
      payload.slug = nextSlug;
    if (form.presetId !== (collection.presetId ?? ""))
      payload.presetId = form.presetId;
    if (form.coverImage !== (collection.coverImage ?? ""))
      payload.coverImage = form.coverImage;
    if (JSON.stringify(tags) !== JSON.stringify(collection.tags ?? []))
      payload.tags = tags;
    if (
      JSON.stringify(clientEmails) !==
      JSON.stringify(collection.clientEmails ?? [])
    )
      payload.clientEmails = clientEmails;
    if (watermarkId !== (collection.watermarkId ?? ""))
      payload.watermarkId = watermarkId;
    const currentExpiry = collection.expiresAt?.slice(0, 10) ?? "";
    if (form.expiresAt && form.expiresAt !== currentExpiry)
      payload.expiresAt = form.expiresAt;
    if (collectionStatus !== collection.status)
      payload.status = collectionStatus;
    if (form.showOnHomepage !== (collection.showOnHomepage !== false))
      payload.showOnHomepage = form.showOnHomepage;
    const currentHomepageSiteIds = collection.homepageSiteIds?.length
      ? collection.homepageSiteIds
      : ["main"];
    const nextHomepageSiteIds = form.homepageSiteIds.length
      ? form.homepageSiteIds
      : ["main"];
    if (JSON.stringify(nextHomepageSiteIds) !== JSON.stringify(currentHomepageSiteIds))
      payload.homepageSiteIds = nextHomepageSiteIds;
    if (JSON.stringify(form.design) !== JSON.stringify(collection.design ?? {}))
      payload.design = form.design;
    // The store tab saves its own fields. A general gallery edit must not
    // resend an outdated price sheet or change whether visitors can shop.
    if (JSON.stringify(nextSettings) !== JSON.stringify(existingSettings))
      payload.settings = nextSettings;

    if (!Object.keys(payload).length) {
      syncedCollectionFormKeyRef.current = collectionFormKey(form);
      toast.success("Gallery is already up to date");
      return;
    }

    updateCollection.mutate(payload, {
      onSuccess: (response) => {
        if (response?.data) {
          const nextForm = collectionFormWithUniqueSets(
            response.data,
            savedPreferences,
            studioCoverName,
          );
          syncedCollectionFormKeyRef.current = collectionFormKey(nextForm);
          setForm(nextForm);
        }
        toast.success("Gallery settings saved");
      },
      onError: (error) => {
        toast.error(
          error instanceof Error ? error.message : "Gallery save failed",
        );
      },
    });
  };
  const createSet = () => {
    const name = newSetName.trim();
    if (!name || addSet.isPending) return;
    addSet.mutate(name, {
      onSuccess: (response) => {
        const nextSet = response?.data;
        if (nextSet) {
          setForm((value) => {
            const nextSets = uniqueCollectionSets([...value.sets, nextSet]);
            const nextForm = {
              ...value,
              sets: nextSets,
              general: {
                ...value.general,
                photoSets: nextSets.map((set) => set.name).join(", "),
              },
            };
            syncedCollectionFormKeyRef.current = collectionFormKey(nextForm);
            return nextForm;
          });
          setActiveSetId(nextSet.id);
        }
        setNewSetName("");
        setAddSetOpen(false);
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : "Set save failed");
      },
    });
  };
  const deleteSet = (setId: string) => {
    if (form.sets.length <= 1 || deleteCollectionSet.isPending) return;

    const previousForm = form;
    const previousImages = loadedImages;
    const previousActiveSetId = activeSetId;
    const nextSets = form.sets.filter((set) => set.id !== setId);
    const optimisticForm = {
      ...form,
      sets: nextSets,
      general: {
        ...form.general,
        photoSets: nextSets.map((set) => set.name).join(", "),
      },
    };
    const fallbackSetId = nextSets[0]?.id ?? "highlights";

    // Remove the collection and its media from the UI immediately. Object
    // cleanup continues on the server in the background after confirmation.
    syncedCollectionFormKeyRef.current = collectionFormKey(optimisticForm);
    setForm(optimisticForm);
    setLoadedImages((current) =>
      current.filter((image) => (image.setId || "highlights") !== setId),
    );
    setSelectedImageIds((current) =>
      current.filter((imageId) => {
        const image = images.find((item) => item._id === imageId);
        return (image?.setId || "highlights") !== setId;
      }),
    );
    if (activeSetId === setId) {
      setActiveSetId(fallbackSetId);
      setImagePage(1);
    }
    setDeleteSetTarget(null);

    deleteCollectionSet.mutate(setId, {
      onSuccess: (response) => {
        if (response?.data) {
          const nextForm = collectionFormWithUniqueSets(
            response.data,
            savedPreferences,
            studioCoverName,
          );
          syncedCollectionFormKeyRef.current = collectionFormKey(nextForm);
          setForm(nextForm);
        }
        toast.success("Collection and its images deleted");
      },
      onError: (error) => {
        syncedCollectionFormKeyRef.current = collectionFormKey(previousForm);
        setForm(previousForm);
        setLoadedImages(previousImages);
        setActiveSetId(previousActiveSetId);
        toast.error(
          error instanceof Error ? error.message : "Set delete failed",
        );
        void collectionQuery.refetch();
      },
    });
  };
  const renameSet = () => {
    const name = editingSetName.trim();
    const setId = editingSetId;
    if (!setId || !name || renameCollectionSet.isPending) return;
    const currentSet = form.sets.find((set) => set.id === setId);
    if (!currentSet || currentSet.name === name) {
      setEditingSetId("");
      setEditingSetName("");
      return;
    }
    renameCollectionSet.mutate(
      { setId, name },
      {
        onSuccess: (response) => {
          if (response?.data) {
            const nextForm = collectionFormWithUniqueSets(
              response.data,
              savedPreferences,
              studioCoverName,
            );
            syncedCollectionFormKeyRef.current = collectionFormKey(nextForm);
            setForm(nextForm);
          }
          setEditingSetId("");
          setEditingSetName("");
        },
        onError: (error) =>
          toast.error(
            error instanceof Error ? error.message : "Set rename failed",
          ),
      },
    );
  };
  const reorderSets = (nextSets: typeof form.sets) => {
    const currentServerSets = collection?.sets ?? [];
    if (
      nextSets.length === currentServerSets.length &&
      nextSets.every((set, index) => set.id === currentServerSets[index]?.id)
    ) {
      return;
    }
    reorderCollectionSets.mutate(
      nextSets.map((set) => set.id),
      {
        onSuccess: (response) => {
          if (response?.data) {
            const nextForm = collectionFormWithUniqueSets(
              response.data,
              savedPreferences,
              studioCoverName,
            );
            syncedCollectionFormKeyRef.current = collectionFormKey(nextForm);
            setForm(nextForm);
          }
        },
        onError: (error) => {
          toast.error(
            error instanceof Error ? error.message : "Set reorder failed",
          );
          void collectionQuery.refetch();
        },
      },
    );
  };
  const beginSetSort = () => {
    setSortDragActiveRef.current = true;
    pendingSetOrderRef.current = null;
  };
  const stageSetSort = (nextSets: typeof form.sets) => {
    if (!setSortDragActiveRef.current) return;
    pendingSetOrderRef.current = nextSets;
    setForm((value) => ({
      ...value,
      sets: nextSets,
      general: {
        ...value.general,
        photoSets: nextSets.map((set) => set.name).join(", "),
      },
    }));
  };
  const finishSetSort = () => {
    // react-sortablejs may deliver its final setList callback immediately after
    // Sortable's onEnd callback. Defer one tick so we persist the final user order.
    window.setTimeout(() => {
      const nextSets = pendingSetOrderRef.current;
      setSortDragActiveRef.current = false;
      pendingSetOrderRef.current = null;
      if (nextSets) reorderSets(nextSets);
    }, 0);
  };
  const copyPublicLink = async () => {
    if (!publicLink) return toast.error("No public subdomain is available for this gallery.");
    try {
      await navigator.clipboard.writeText(publicLink);
      toast.success("Direct link copied");
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1600);
    } catch {
      toast.error("Could not copy the gallery link");
    }
  };
  const cleanTemplateText = (value?: string) =>
    String(value ?? "")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+\n/g, "\n")
      .replace(/\n\s+/g, "\n")
      .trim();
  const applyShareTemplate = (template?: EmailTemplateItem) => {
    setSelectedShareTemplateId(template?.id ?? "");
    setShareSubject(
      template?.subject?.trim() ||
        `Photos for ${collection?.name ?? "your gallery"} are ready`,
    );
    setShareHeading(
      template?.title?.trim() || (collection?.name ?? "Your photos are ready"),
    );
    setShareMessage(
      cleanTemplateText(template?.message) ||
        "Your photos are ready. Use the button below to view the gallery.",
    );
    setShareButtonText(template?.buttonText?.trim() || "View Gallery");
    setShareFooterText(
      template?.footerText?.trim() || resolveTemplateStudioName(template, branding.brandText),
    );
    setShareShowBranding(template?.showBranding !== false);
    setShareShowImage(template?.showImage !== false);
  };
  const openShareComposer = () => {
    router.push(`/dashboard/${section}/collections/${collectionId}/share`);
  };
  const sendShareEmail = async () => {
    if (!publicLink) return toast.error("No public subdomain is available for this gallery.");
    const recipients = shareRecipient
      .split(/[;,\n]/)
      .map((email) => email.trim())
      .filter((email) => /^\S+@\S+\.\S+$/.test(email));
    if (!recipients.length) {
      toast.error("Enter at least one valid email address");
      return;
    }
    if (!shareSubject.trim()) {
      toast.error("Email subject is required");
      return;
    }
    const heroImage =
      selectedShareTemplate?.image ||
      form.coverImage ||
      images.find((image) => image.mediaType !== "video")?.url ||
      "";
    const logo = branding.logoUrl || branding.brandImageUrl || "";
    const logoUrl = imageSrc(logo);
    const coverImageUrl = imageSrc(heroImage);
    const inlineLogo = Boolean(logoUrl && canInlineEmailAsset(logoUrl));
    const inlineCover = Boolean(
      coverImageUrl && canInlineEmailAsset(coverImageUrl),
    );
    const accent =
      shareShowBranding && selectedShareTemplate?.useBrandColor !== false
        ? branding.accentColor || selectedShareTemplate?.buttonColor || "#444444"
        : selectedShareTemplate?.buttonColor || "#444444";
    const html = buildGalleryEmailHtml({
      previewText: selectedShareTemplate?.previewText,
      eyebrowText:
        selectedShareTemplate?.eyebrowText ||
        selectedShareTemplate?.galleryCategory ||
        "Client Gallery",
      title: shareHeading || collection?.name || "Your photos",
      message: shareMessage,
      buttonText: shareButtonText || "View Gallery",
      buttonLink: publicLink,
      buttonColor: accent,
      footerText: shareFooterText,
      logoUrl: inlineLogo ? "cid:gallery-logo" : logoUrl,
      brandText: resolveTemplateStudioName(selectedShareTemplate, branding.brandText),
      imageUrl: inlineCover ? "cid:gallery-cover" : coverImageUrl,
      showBranding: shareShowBranding,
      showImage: shareShowImage,
      blockOrder: selectedShareTemplate?.blockOrder?.length
        ? selectedShareTemplate.blockOrder
        : branding.blockOrder,
    });
    setShareSending(true);
    try {
      await sendUniversalEmail({
        to: recipients,
        subject: shareSubject.trim(),
        text: `${shareMessage.trim()}\n\n${publicLink}`,
        html,
        senderName: resolveTemplateStudioName(selectedShareTemplate, branding.brandText) || undefined,
        inlineImages: [
          ...(shareShowBranding && inlineLogo
            ? [{ url: logoUrl, cid: "gallery-logo", filename: "brand-logo" }]
            : []),
          ...(shareShowImage && inlineCover
            ? [
                {
                  url: coverImageUrl,
                  cid: "gallery-cover",
                  filename: "gallery-cover",
                },
              ]
            : []),
        ],
      });
      await recordEmailUsage(recipients.length).then(value => { window.dispatchEvent(new Event("gallerista-billing-changed")); return value; }).catch(() => null);
      toast.success(
        `Gallery shared with ${recipients.length} recipient${recipients.length === 1 ? "" : "s"}`,
      );
      setShareOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Email could not be sent",
      );
    } finally {
      setShareSending(false);
    }
  };

  const shareHeroImage =
    selectedShareTemplate?.image ||
    form.coverImage ||
    images.find((image) => image.mediaType !== "video")?.url ||
    "";
  const shareLogo = branding.logoUrl || branding.brandImageUrl || "";
  const sharePreviewHtml = buildGalleryEmailHtml({
    previewText: selectedShareTemplate?.previewText,
    eyebrowText:
      selectedShareTemplate?.eyebrowText ||
      selectedShareTemplate?.galleryCategory ||
      "Client Gallery",
    title: shareHeading || collection?.name || "Your photos",
    message: shareMessage,
    buttonText: shareButtonText || "View Gallery",
    buttonLink: publicLink,
    buttonColor:
      shareShowBranding && selectedShareTemplate?.useBrandColor !== false
        ? branding.accentColor || selectedShareTemplate?.buttonColor || "#444444"
        : selectedShareTemplate?.buttonColor || "#444444",
    footerText: shareFooterText,
    logoUrl: imageSrc(shareLogo),
    brandText: resolveTemplateStudioName(selectedShareTemplate, branding.brandText),
    imageUrl: imageSrc(shareHeroImage),
    showBranding: shareShowBranding,
    showImage: shareShowImage,
    blockOrder: selectedShareTemplate?.blockOrder?.length
      ? selectedShareTemplate.blockOrder
      : branding.blockOrder,
  });

  useEffect(() => {
    if (!uploadProgress.active || uploadProgress.phase !== "uploading") return;
    const sessionKey = currentUploadSessionKey;
    const timer = window.setInterval(() => {
      const lastActivity =
        uploadNetworkActivityBySessionRef.current.get(sessionKey) ?? Date.now();
      setSlowUploadNetwork(Date.now() - lastActivity >= 12_000);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [
    currentUploadSessionKey,
    uploadProgress.active,
    uploadProgress.phase,
  ]);

  const isFileDrag = (event: DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer.types).includes("Files");
  const droppedMediaFiles = (files: FileList) =>
    Array.from(files).filter(
      (file) =>
        file.type.startsWith("image/") || file.type.startsWith("video/"),
    );
  const handleImageUpload = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    if (!collection || String(collection._id) !== collectionId) {
      toast.error("Wait for the collection to load before uploading.");
      return;
    }

    const targetCollectionId = collectionId;
    const targetSetId = activeSetId;
    const targetSessionKey = collectionUploadSessionKey(
      targetCollectionId,
      targetSetId,
    );
    if (activeUploadSessionKeysRef.current.has(targetSessionKey)) {
      toast.error(
        "This collection already has an upload running. You can upload to another collection while it continues.",
      );
      return;
    }

    const selectedFiles = replaceImageId
      ? Array.from(files).slice(0, 1)
      : Array.from(files);
    const targetReplaceImageId = replaceImageId || undefined;
    const targetWatermarkId = uploadWatermarkId;
    const uploadSessionId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const localPreviewIds = selectedFiles.map(
      (_, index) => `${uploadSessionId}-${index}`,
    );
    const localPreviews: CollectionImageRecord[] = selectedFiles.map(
      (file, index) => {
        const id = localPreviewIds[index];
        const localUrl = URL.createObjectURL(file);
        localObjectUrlsRef.current.set(id, localUrl);
        return {
          _id: id,
          collectionId: targetCollectionId,
          setId: targetSetId,
          url: localUrl,
          thumbnailUrl: localUrl,
          originalName: file.name,
          mimetype: file.type,
          mediaType: file.type.startsWith("video/") ? "video" : "image",
          createdAt: new Date(Date.now() + index).toISOString(),
          metadata: {
            filename: file.name,
            localUploadPreview: true,
            uploadSessionId,
          },
        };
      },
    );
    setLoadedImages((current) =>
      dedupeCollectionImages([...localPreviews, ...current]),
    );
    startUploadSession(targetSessionKey, {
      active: true,
      total: selectedFiles.length,
      uploaded: 0,
      currentName:
        selectedFiles.length === 1
          ? selectedFiles[0]?.name ?? ""
          : `${selectedFiles.length} files selected`,
      currentPercent: 0,
      transferredBytes: 0,
      totalBytes: selectedFiles.reduce((sum, file) => sum + file.size, 0),
      bytesPerSecond: 0,
      megabitsPerSecond: 0,
      phase: "preparing",
    });
    try {
      const response = await uploadImages.mutateAsync({
        files: selectedFiles,
        targetCollectionId,
        setId: targetSetId,
        watermarkId: targetWatermarkId,
        replaceImageId: targetReplaceImageId,
        onRawUploaded: (uploads) => {
          if (collectionIdRef.current !== targetCollectionId) return;
          setLoadedImages((current) =>
            current.map((image) => {
              const localIndex = localPreviewIds.indexOf(image._id);
              if (localIndex < 0) return image;
              const objectKey = uploads[localIndex]?.objectKey;
              if (!objectKey) return image;
              return {
                ...image,
                metadata: {
                  ...(image.metadata ?? {}),
                  directUploadObjectKey: objectKey,
                },
              };
            }),
          );
        },
        onRawTransferComplete: () => {
          finishUploadSession(targetSessionKey);
        },
        onProgress: (percent) => {
          updateUploadProgressForSession(targetSessionKey, (current) => ({
            ...current,
            currentPercent: percent,
            ...(current.phase === "retrying" && percent > current.currentPercent
              ? {
                  phase: "uploading" as const,
                  currentName:
                    "Connection resumed. Upload is moving again.",
                }
              : {}),
          }));
        },
        onNetworkActivity: () => {
          uploadNetworkActivityBySessionRef.current.set(
            targetSessionKey,
            Date.now(),
          );
        },
        onStats: (stats) => {
          updateUploadProgressForSession(targetSessionKey, (current) => ({
            ...current,
            currentPercent: stats.percent,
            transferredBytes: stats.transferredBytes,
            totalBytes: stats.totalBytes,
            bytesPerSecond: stats.bytesPerSecond,
            megabitsPerSecond: stats.megabitsPerSecond,
          }));
        },
        onActivity: (activity) => {
          updateUploadProgressForSession(targetSessionKey, (current) => ({
            ...current,
            phase: activity.stage,
            currentName: customerFacingStorageMessage(activity.message, "Uploading to Gallerista server"),
            ...(!["uploading", "retrying"].includes(activity.stage)
              ? { bytesPerSecond: 0, megabitsPerSecond: 0 }
              : {}),
          }));
        },
      });
      const uploadedImages = Array.isArray(response?.data)
        ? response.data
        : [];
      if (
        uploadedImages.length &&
        collectionIdRef.current === targetCollectionId
      ) {
        const uploadedByKey = new Map(
          uploadedImages
            .map((image) => [collectionImageDirectKey(image), image] as const)
            .filter(([key]) => Boolean(key)),
        );
        setLoadedImages((current) =>
          dedupeCollectionImages(
            current.map((image) => {
              const key = collectionImageDirectKey(image);
              const serverImage = key ? uploadedByKey.get(key) : undefined;
              if (!serverImage) return image;
              if (isLocalUploadImage(image)) {
                const localUrl = localObjectUrlsRef.current.get(image._id);
                if (localUrl) URL.revokeObjectURL(localUrl);
                localObjectUrlsRef.current.delete(image._id);
              }
              return {
                ...serverImage,
                metadata: {
                  ...(serverImage.metadata ?? {}),
                  recentUploadPreview: true,
                },
              };
            }),
          ),
        );
      }
      updateUploadProgressForSession(targetSessionKey, (current) => ({
        ...current,
        uploaded: selectedFiles.length,
        currentPercent: 100,
        phase: "queued",
        currentName:
          "Upload complete. Original saved to Gallerista server.",
      }));
      toast.success(
        targetReplaceImageId
          ? "Photo replaced"
          : `Upload finished: ${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"}`,
      );
    } catch (error) {
      for (const id of localPreviewIds) {
        const localUrl = localObjectUrlsRef.current.get(id);
        if (localUrl) URL.revokeObjectURL(localUrl);
        localObjectUrlsRef.current.delete(id);
      }
      if (collectionIdRef.current === targetCollectionId) {
        setLoadedImages((current) =>
          current.filter((image) => !localPreviewIds.includes(image._id)),
        );
        toast.error(customerFacingStorageMessage(error instanceof Error ? error.message : "", "Upload failed. Please try again."));
      }
    } finally {
      if (collectionIdRef.current !== targetCollectionId) {
        for (const id of localPreviewIds) {
          const localUrl = localObjectUrlsRef.current.get(id);
          if (localUrl) URL.revokeObjectURL(localUrl);
          localObjectUrlsRef.current.delete(id);
        }
      }
      finishUploadSession(targetSessionKey);
      if (currentUploadSessionKeyRef.current === targetSessionKey) {
        setReplaceImageId("");
      }
    }
  };
  const handleUploadDragOver = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event) || uploading) return;
    event.preventDefault();
    setDraggingUpload(true);
  };
  const handleUploadDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      setDraggingUpload(false);
  };
  const handleUploadDrop = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    setDraggingUpload(false);
    const mediaFiles = droppedMediaFiles(event.dataTransfer.files);
    if (!mediaFiles.length) {
      toast.error("Drop image or video files only");
      return;
    }
    void handleImageUpload(mediaFiles);
  };
  const uploading = activeUploadSessionKeys.includes(
    currentUploadSessionKey,
  );
  const uploadPercent = uploadProgress.currentPercent;
  const uploadTransferredMb = uploadProgress.transferredBytes / (1024 * 1024);
  const uploadTotalMb = uploadProgress.totalBytes / (1024 * 1024);
  const uploadSpeedMb = uploadProgress.bytesPerSecond / (1024 * 1024);
  const uploadSpeedMbps = uploadProgress.megabitsPerSecond;
  const deletingImages =
    deleteImage.isPending || deleteImages.isPending || bulkDeleting;
  const setImagesMovePending = (imageIds: string[], pending: boolean) => {
    for (const imageId of imageIds) {
      if (pending) movingImageIdsRef.current.add(imageId);
      else movingImageIdsRef.current.delete(imageId);
    }
    setMovingImageIds([...movingImageIdsRef.current]);
  };
  const selectImage = useCallback((
    imageId: string,
    modifiers: {
      shiftKey?: boolean;
      ctrlKey?: boolean;
      metaKey?: boolean;
    } = {},
  ) => {
    if (deletingImages || movingImageIdsRef.current.has(imageId)) return;

    const selectableIds = displayedSetImages
      .filter((image) => !isLocalUploadImage(image))
      .map((image) => image._id);
    if (!selectableIds.includes(imageId)) return;

    const anchorId = selectionAnchorImageIdRef.current;
    const anchorIndex = selectableIds.indexOf(anchorId);
    const targetIndex = selectableIds.indexOf(imageId);
    const additive = Boolean(modifiers.ctrlKey || modifiers.metaKey);

    if (modifiers.shiftKey && anchorIndex >= 0 && targetIndex >= 0) {
      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      const range = selectableIds.slice(start, end + 1);
      setSelectedImageIds((current) =>
        additive ? [...new Set([...current, ...range])] : range,
      );
      return;
    }

    selectionAnchorImageIdRef.current = imageId;
    setSelectedImageIds((current) =>
      current.includes(imageId)
        ? current.filter((id) => id !== imageId)
        : [...current, imageId],
    );
  }, [deletingImages, displayedSetImages]);
  const clearSelection = useCallback(() => {
    if (deletingImages) return;
    selectionAnchorImageIdRef.current = "";
    setSelectedImageIds([]);
  }, [deletingImages]);
  const moveImagesOptimistically = (
    requestedImageIds: string[],
    targetCollectionId: string,
    targetSetId: string,
  ) => {
    const uniqueIds = [...new Set(requestedImageIds)].filter(
      (imageId) =>
        !movingImageIdsRef.current.has(imageId) &&
        images.some(
          (image) => image._id === imageId && !isLocalUploadImage(image),
        ),
    );
    if (!uniqueIds.length || !targetCollectionId || !targetSetId) return false;

    const selectedImagesForMove = images.filter((image) =>
      uniqueIds.includes(image._id),
    );
    const movingWithinCurrentGallery = targetCollectionId === collectionId;
    if (
      movingWithinCurrentGallery &&
      selectedImagesForMove.every(
        (image) => (image.setId || "highlights") === targetSetId,
      )
    ) {
      toast.error("Those selected photos are already in this collection.");
      return false;
    }

    const previousSetById = new Map(
      selectedImagesForMove.map((image) => [
        image._id,
        image.setId || "highlights",
      ]),
    );
    const selectedIdSet = new Set(uniqueIds);
    const targetGallery = collections.find(
      (item) => item._id === targetCollectionId,
    );
    const targetSet = targetGallery?.sets?.find(
      (set) => set.id === targetSetId,
    );
    const targetLabel = targetSet?.name ?? targetGallery?.name ?? "destination";

    setImagesMovePending(uniqueIds, true);

    // Optimistic bulk move: the UI updates first, then one backend operation
    // persists every selected image together.
    setLoadedImages((current) =>
      movingWithinCurrentGallery
        ? current.map((item) =>
            selectedIdSet.has(item._id)
              ? { ...item, setId: targetSetId }
              : item,
          )
        : current.filter((item) => !selectedIdSet.has(item._id)),
    );
    setSelectedImageIds((current) =>
      current.filter((imageId) => !selectedIdSet.has(imageId)),
    );
    selectionAnchorImageIdRef.current = "";
    if (activeImageId && selectedIdSet.has(activeImageId))
      setActiveImageId("");
    setBulkMoveOpen(false);

    toast.success(
      `${uniqueIds.length} photo${uniqueIds.length === 1 ? "" : "s"} moved to ${targetLabel} · syncing in background`,
    );

    void moveImages
      .mutateAsync({
        imageIds: uniqueIds,
        targetCollectionId,
        targetSetId,
      })
      .catch((error) => {
        if (movingWithinCurrentGallery) {
          setLoadedImages((current) =>
            current.map((item) =>
              selectedIdSet.has(item._id)
                ? {
                    ...item,
                    setId: previousSetById.get(item._id) || "highlights",
                  }
                : item,
            ),
          );
        } else {
          setLoadedImages((current) =>
            dedupeCollectionImages([...current, ...selectedImagesForMove]),
          );
        }
        toast.error(
          error instanceof Error
            ? `Move failed: ${error.message}`
            : "Move failed. The selected photos were restored.",
        );
      })
      .finally(() => {
        setImagesMovePending(uniqueIds, false);
        if (movingImageIdsRef.current.size === 0) {
          void collectionQuery.refetch();
        }
      });

    return true;
  };

  const openBulkMoveSelected = () => {
    const movableIds = selectedImageIds.filter(
      (imageId) => !movingImageIdsRef.current.has(imageId),
    );
    if (!movableIds.length) return;

    const alternateSet = form.sets.find((set) => set.id !== activeSetId);
    if (alternateSet) {
      setImageTargetCollectionId(collectionId);
      setImageTargetSetId(alternateSet.id);
    } else {
      const otherGallery = collections.find(
        (item) => item._id !== collectionId,
      );
      const targetGallery = otherGallery ?? collection;
      setImageTargetCollectionId(targetGallery?._id ?? collectionId);
      setImageTargetSetId(
        targetGallery?.sets?.[0]?.id ?? activeSetId ?? "highlights",
      );
    }
    setBulkMoveOpen(true);
  };

  const beginGalleryImageDrag = (
    event: DragEvent<HTMLDivElement>,
    image: CollectionImageRecord,
  ) => {
    if (
      isLocalUploadImage(image) ||
      deletingImages ||
      movingImageIdsRef.current.has(image._id)
    ) {
      event.preventDefault();
      return;
    }
    setDraggingGalleryImageId(image._id);
    setImageDropTargetSetId("");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-gallery-image-id", image._id);
    event.dataTransfer.setData("text/plain", image._id);
  };
  const finishGalleryImageDrag = () => {
    setDraggingGalleryImageId("");
    setImageDropTargetSetId("");
  };
  const dropImageIntoSet = (
    event: DragEvent<HTMLDivElement>,
    targetSetId: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const imageId =
      draggingGalleryImageId ||
      event.dataTransfer.getData("application/x-gallery-image-id") ||
      event.dataTransfer.getData("text/plain");
    const image = images.find((item) => item._id === imageId);
    if (!image || isLocalUploadImage(image) || !targetSetId) {
      finishGalleryImageDrag();
      return;
    }

    const selectedDragIds =
      selectedImageIds.includes(imageId) && selectedImageIds.length > 1
        ? selectedImageIds
        : [imageId];

    imageCrossSetDropRef.current = true;
    const moved = moveImagesOptimistically(
      selectedDragIds,
      collectionId,
      targetSetId,
    );
    finishGalleryImageDrag();
    if (!moved) imageCrossSetDropRef.current = false;
  };
  const deleteSingleImage = (image: CollectionImageRecord) => {
    if (deletingImages) return;
    deletedImageIdsRef.current.add(image._id);

    if (form.coverImage === image.url) {
      setForm((value) => ({ ...value, coverImage: "" }));
    }

    setLoadedImages((current) =>
      current.filter((item) => item._id !== image._id),
    );
    setSelectedImageIds((ids) => ids.filter((id) => id !== image._id));
    if (activeImageId === image._id) {
      setActiveImageId("");
      setPreviewOpen(false);
    }

    deleteImage.mutate(image._id, {
      onSuccess: () => {
        toast.success("Image removed. Storage cleanup is running in background.");
      },
      onError: () => {
        deletedImageIdsRef.current.delete(image._id);
        toast.error("Delete could not be confirmed. Refreshing the gallery.");
        void collectionQuery.refetch();
      },
    });
  };
  const deleteSelectedImages = async () => {
    if (!selectedImageIds.length || deletingImages) return;

    const idsToDelete = [...selectedImageIds];
    const selectedIdSet = new Set(idsToDelete);
    idsToDelete.forEach((imageId) => deletedImageIdsRef.current.add(imageId));
    const selectedImages = images.filter((image) =>
      selectedIdSet.has(image._id),
    );

    if (selectedImages.some((image) => image.url === form.coverImage)) {
      setForm((value) => ({ ...value, coverImage: "" }));
    }

    setLoadedImages((current) =>
      current.filter((image) => !selectedIdSet.has(image._id)),
    );
    setSelectedImageIds([]);
    if (selectedIdSet.has(activeImageId)) {
      setActiveImageId("");
      setPreviewOpen(false);
    }
    setBulkDeleting(true);

    try {
      const response = await deleteImages.mutateAsync(idsToDelete);
      const deleted = Math.max(0, Number(response?.data?.deleted ?? 0));
      toast.success(
        `${deleted || idsToDelete.length} image${(deleted || idsToDelete.length) === 1 ? "" : "s"} removed. Storage cleanup continues in the background.`,
      );
    } catch {
      idsToDelete.forEach((imageId) => deletedImageIdsRef.current.delete(imageId));
      toast.error("Bulk delete could not be confirmed. Refreshing the gallery.");
      await collectionQuery.refetch();
    } finally {
      setBulkDeleting(false);
    }
  };
  useEffect(() => {
    if (activeTab !== "photos") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        shortcutsOpen ||
        previewOpen ||
        metadataOpen ||
        bulkDeleteConfirmOpen ||
        bulkMoveOpen ||
        imageMoveOpen
      )
        return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }

      const selectableIds = displayedSetImages
        .filter(
          (image) =>
            !isLocalUploadImage(image) &&
            !movingImageIdsRef.current.has(image._id),
        )
        .map((image) => image._id);
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (modifier && !event.shiftKey && key === "a") {
        event.preventDefault();
        selectionAnchorImageIdRef.current = selectableIds[0] ?? "";
        setSelectedImageIds(selectableIds);
        toast.success(`${selectableIds.length} images selected`);
        return;
      }

      if (event.key === "Escape") {
        if (!selectedImageIds.length) return;
        event.preventDefault();
        clearSelection();
        return;
      }

      const deleteShortcut =
        event.key === "Delete" ||
        (event.metaKey && event.key === "Backspace");
      if (deleteShortcut && selectedImageIds.length && !deletingImages) {
        event.preventDefault();
        setBulkDeleteConfirmOpen(true);
        return;
      }

      if (key === "?" || (event.shiftKey && event.key === "/")) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (!selectableIds.length) return;
      const fallbackId = selectableIds[0];
      const currentId =
        activeImageId && selectableIds.includes(activeImageId)
          ? activeImageId
          : fallbackId;
      const currentIndex = Math.max(0, selectableIds.indexOf(currentId));

      const focusImageAt = (nextIndex: number, extendSelection: boolean) => {
        const clampedIndex = Math.min(
          selectableIds.length - 1,
          Math.max(0, nextIndex),
        );
        const nextId = selectableIds[clampedIndex];
        if (!nextId) return;
        if (extendSelection) {
          if (!selectionAnchorImageIdRef.current)
            selectionAnchorImageIdRef.current = currentId;
          selectImage(nextId, {
            shiftKey: true,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
          });
        } else {
          selectionAnchorImageIdRef.current = nextId;
        }
        setActiveImageId(nextId);
      };

      if (event.key === "ArrowRight" || key === "j") {
        event.preventDefault();
        focusImageAt(currentIndex + 1, event.shiftKey);
        return;
      }
      if (event.key === "ArrowLeft" || key === "k") {
        event.preventDefault();
        focusImageAt(currentIndex - 1, event.shiftKey);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        focusImageAt(0, event.shiftKey);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        focusImageAt(selectableIds.length - 1, event.shiftKey);
        return;
      }
      if (event.key === " " || key === "x") {
        event.preventDefault();
        selectImage(currentId, {
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
        });
        setActiveImageId(currentId);
        return;
      }
      if (event.key === "Enter" || key === "o") {
        event.preventDefault();
        setActiveImageId(currentId);
        setPreviewOpen(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeImageId,
    activeTab,
    bulkDeleteConfirmOpen,
    bulkMoveOpen,
    deletingImages,
    displayedSetImages,
    imageMoveOpen,
    metadataOpen,
    previewOpen,
    selectedImageIds,
    shortcutsOpen,
    clearSelection,
    selectImage,
  ]);
  const reorderSetImages = (nextSetImages: CollectionImageRecord[]) => {
    const nextSetIds = nextSetImages.map((image) => image._id);
    if (
      nextSetIds.length === activeSetImages.length &&
      nextSetIds.every((id, index) => id === activeSetImages[index]?._id)
    ) {
      return;
    }
    const activeSetIdSet = new Set(activeSetImages.map((image) => image._id));
    const queuedSetIds = [...nextSetIds];
    const nextAllIds = orderedImages.map((image) =>
      activeSetIdSet.has(image._id)
        ? (queuedSetIds.shift() ?? image._id)
        : image._id,
    );
    setOrderedImageIds(nextAllIds);
    reorderImages.mutate(nextAllIds, {
      onError: (error) => {
        toast.error(
          error instanceof Error ? error.message : "Image reorder failed",
        );
        void collectionQuery.refetch();
      },
    });
  };
  const beginImageSort = () => {
    imageSortDragActiveRef.current = true;
    pendingImageOrderRef.current = null;
    imageCrossSetDropRef.current = false;
  };
  const stageImageSort = (nextImages: CollectionImageRecord[]) => {
    if (!imageSortDragActiveRef.current) return;
    if (nextImages.some(isLocalUploadImage)) return;
    pendingImageOrderRef.current = nextImages;
  };
  const finishImageSort = () => {
    window.setTimeout(() => {
      const nextImages = pendingImageOrderRef.current;
      const movedToAnotherSet = imageCrossSetDropRef.current;
      imageSortDragActiveRef.current = false;
      pendingImageOrderRef.current = null;
      imageCrossSetDropRef.current = false;
      if (!movedToAnotherSet && nextImages) reorderSetImages(nextImages);
    }, 0);
  };
  const changeCollectionStatus = (nextStatus: "draft" | "published") => {
    if (
      !collection ||
      nextStatus === collectionStatus ||
      updateCollection.isPending
    )
      return;
    setCollectionStatus(nextStatus);
    updateCollection.mutate(
      { status: nextStatus },
      {
        onSuccess: () =>
          toast.success(
            nextStatus === "published" ? "Gallery published" : "Gallery hidden",
          ),
        onError: (error) => {
          setCollectionStatus(
            collection.status === "published" ? "published" : "draft",
          );
          toast.error(
            error instanceof Error ? error.message : "Status update failed",
          );
        },
      },
    );
  };
  const duplicateCurrentCollection = () => {
    if (!collection || duplicateCollection.isPending) return;
    duplicateCollection.mutate(collection._id, {
      onSuccess: (response) => {
        toast.success("Gallery duplicated");
        const duplicatedId = response?.data?.collection?._id;
        if (duplicatedId)
          router.push(`/dashboard/${section}/collections/${duplicatedId}`);
      },
      onError: (error) =>
        toast.error(
          error instanceof Error ? error.message : "Duplicate failed",
        ),
    });
  };
  const deleteCurrentCollection = () => {
    if (!collection || deleteCollection.isPending) return;
    deleteCollection.mutate(collection._id, {
      onSuccess: () => {
        setDeleteCollectionConfirmOpen(false);
        toast.success("Gallery deleted");
        router.push(`/dashboard/${section}`);
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : "Delete failed"),
    });
  };
  const hasUnsavedChanges =
    collectionFormKey(form) !== syncedCollectionFormKeyRef.current;

  if (!collection) {
    return <CollectionDetailSkeleton />;
  }

  return (
    <div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden bg-white">
      <header className="flex min-h-[90px] shrink-0 flex-col items-stretch justify-center gap-3 border-b border-[#e8e8e8] bg-white px-4 py-3 sm:px-5 md:h-[90px] md:flex-row md:items-center md:justify-between md:gap-6 md:px-7 md:py-0">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3 md:gap-5">
          <Link
            href={`/dashboard/${section}`}
            className="flex size-8 shrink-0 items-center justify-center text-[#8a8a8a] hover:text-[#222]"
            aria-label="Back to collections"
            title="Back to collections"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <button
            className="flex size-8 shrink-0 items-center justify-center text-[#8a8a8a] hover:bg-[#f4f4f4] hover:text-[#222]"
            onClick={() => router.push(`/dashboard/${section}`)}
            aria-label="Go to dashboard home"
            title="Home"
            type="button"
          >
            <Home className="size-5" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-5">
              <h1 className="truncate text-[18px] font-medium leading-none text-[#111]">
                {collection.name}
              </h1>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-2 rounded-full bg-[#e8f7f3] px-4 text-[10px] font-bold uppercase tracking-[0.12em] text-[#009786]"
                  >
                    {collectionStatus === "published" ? "Published" : "Hidden"}
                    <ChevronDown className="size-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-52 rounded-none p-2"
                >
                  <DropdownMenuItem
                    className="h-11 rounded-none"
                    onSelect={() => changeCollectionStatus("published")}
                  >
                    <span className="flex-1">Published</span>
                    {collectionStatus === "published" && (
                      <Check className="size-4" />
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="h-11 rounded-none"
                    onSelect={() => changeCollectionStatus("draft")}
                  >
                    <span className="flex-1">Hidden</span>
                    {collectionStatus === "draft" && (
                      <Check className="size-4" />
                    )}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <p className="mt-2 text-sm text-[#777]">
              {formatDate(collection.eventDate)}
            </p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 text-sm md:w-auto md:shrink-0 md:flex-nowrap md:gap-5 lg:gap-8">
          <PageHelp content={dashboardHelpForPath("/dashboard/client-gallery/collections/detail")} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="inline-flex items-center gap-2 font-medium text-[#222]"
                type="button"
              >
                More
                <ChevronDown className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 rounded-none p-2">
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={() => void copyPublicLink()}
              >
                <Link2 className="size-4" />
                Get direct link
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={() => router.push(`/dashboard/client-gallery/album-design?collectionId=${encodeURIComponent(collection._id)}`)}
              >
                <BookOpen className="size-4" />
                Design album from gallery
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={() => {
                  setActiveTab("settings");
                  setActiveSettingsPanel("email-access");
                }}
              >
                <RefreshCw className="size-4" />
                View email history
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={() =>
                  router.push(`/dashboard/${section}/settings/presets`)
                }
              >
                <Settings className="size-4" />
                Manage presets
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                disabled={duplicateCollection.isPending}
                onSelect={duplicateCurrentCollection}
              >
                <Copy className="size-4" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="h-11 rounded-none text-red-600 focus:text-red-600"
                onSelect={() => setDeleteCollectionConfirmOpen(true)}
              >
                <Trash2 className="size-4" />
                Delete gallery
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            className="inline-flex min-h-10 items-center px-1 font-medium text-[#222]"
            onClick={() =>
              window.open(ownerPreviewLink, "_blank", "noopener,noreferrer")
            }
            type="button"
          >
            Preview
          </button>
          <Button
            className="h-10 px-3 sm:px-5"
            disabled={updateCollection.isPending || !hasUnsavedChanges}
            onClick={saveCollection}
            type="button"
            variant={hasUnsavedChanges ? "default" : "outline"}
          >
            {updateCollection.isPending ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <Save data-icon="inline-start" />
            )}
            {updateCollection.isPending
              ? "Saving..."
              : hasUnsavedChanges
                ? "Save changes"
                : "Saved"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="inline-flex h-10 items-center bg-[#6337d8] font-bold text-white hover:bg-[#542bc2]"
                type="button"
              >
                <span className="px-4 sm:px-5 md:px-7">Share</span>
                <span className="flex h-6 items-center border-l border-white/30 px-3 sm:px-4">
                  <ChevronDown className="size-4" />
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-none p-2">
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={openShareComposer}
              >
                <Mail className="size-4" />
                Share by email
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                onSelect={() => void copyPublicLink()}
              >
                <Link2 className="size-4" />
                Get direct link
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-11 rounded-none"
                disabled={!publicLink}
                onSelect={() => setQrOpen(true)}
              >
                <QrCode className="size-4" />
                Get QR code
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="h-[94vh] w-[96vw] max-w-none overflow-hidden rounded-none border-0 p-0 sm:max-w-[96vw]">
          <div className="flex h-full min-h-0 flex-col bg-white">
            <header className="flex h-16 shrink-0 items-center justify-between border-b px-7">
              <div className="flex items-center gap-5">
                <button
                  type="button"
                  onClick={() => setShareOpen(false)}
                  aria-label="Close email composer"
                >
                  <X className="size-5 text-[#777]" />
                </button>
                <h2 className="font-medium">Share Gallery</h2>
              </div>
              <div className="flex items-center gap-8 text-sm font-medium">
                <button
                  type="button"
                  onClick={() => void copyPublicLink()}
                >
                  Get direct link
                </button>
              </div>
            </header>
            <div className="grid min-h-0 flex-1 lg:grid-cols-[1.05fr_1fr]">
              <section className="flex min-h-0 flex-col border-r bg-white">
                <div className="min-h-0 flex-1 overflow-y-auto px-7 py-7">
                  <FieldGroup className="gap-6">
                    <Field>
                      <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                        To
                      </FieldLabel>
                      <Input
                        type="text"
                        value={shareRecipient}
                        onChange={(event) =>
                          setShareRecipient(event.target.value)
                        }
                        placeholder="guest@email.com"
                        className="h-11 rounded-none border-x-0 border-t-0 px-0 focus-visible:ring-0"
                      />
                      <p className="text-xs text-[#888]">
                        Separate multiple email addresses with commas.
                      </p>
                    </Field>
                    <Field>
                      <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                        Subject
                      </FieldLabel>
                      <Input
                        value={shareSubject}
                        onChange={(event) =>
                          setShareSubject(event.target.value)
                        }
                        placeholder={`Photos for ${collection.name} are ready`}
                        className="h-11 rounded-none"
                      />
                    </Field>
                    <Field>
                      <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                        Email heading
                      </FieldLabel>
                      <Input
                        value={shareHeading}
                        onChange={(event) =>
                          setShareHeading(event.target.value)
                        }
                        className="h-11 rounded-none"
                      />
                    </Field>
                    <Field>
                      <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                        Description
                      </FieldLabel>
                      <Textarea
                        value={shareMessage}
                        onChange={(event) =>
                          setShareMessage(event.target.value)
                        }
                        placeholder="Enter your text here"
                        className="min-h-40 rounded-none resize-y"
                      />
                    </Field>
                    <div className="grid gap-5 md:grid-cols-2">
                      <Field>
                        <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                          Button text
                        </FieldLabel>
                        <Input
                          value={shareButtonText}
                          onChange={(event) =>
                            setShareButtonText(event.target.value)
                          }
                          className="h-11 rounded-none"
                        />
                      </Field>
                      <Field>
                        <FieldLabel className="text-xs font-bold uppercase tracking-wide text-[#777]">
                          Footer
                        </FieldLabel>
                        <Input
                          value={shareFooterText}
                          onChange={(event) =>
                            setShareFooterText(event.target.value)
                          }
                          className="h-11 rounded-none"
                        />
                      </Field>
                    </div>
                  </FieldGroup>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="mt-8 inline-flex items-center gap-2 text-sm font-bold text-[#6337d8]"
                      >
                        <FileUp className="size-4" />
                        Insert Email Template
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-[340px] rounded-none p-3"
                    >
                      <div className="mb-3 flex h-10 items-center gap-2 border px-3">
                        <Search className="size-4 text-[#888]" />
                        <Input
                          value={shareTemplateSearch}
                          onChange={(event) =>
                            setShareTemplateSearch(event.target.value)
                          }
                          placeholder="Find template"
                          className="h-9 rounded-none border-0 px-0 focus-visible:ring-0"
                          onKeyDown={(event) => event.stopPropagation()}
                        />
                      </div>
                      <div className="max-h-64 overflow-y-auto">
                        {filteredShareTemplates.map((template) => (
                          <DropdownMenuItem
                            key={template.id}
                            className="block h-auto rounded-none px-3 py-3"
                            onSelect={() => applyShareTemplate(template)}
                          >
                            <span className="block truncate font-bold">
                              {template.name || "Untitled Template"}
                            </span>
                            <span className="mt-1 block truncate text-xs text-[#777]">
                              {template.subject || "No subject"}
                            </span>
                          </DropdownMenuItem>
                        ))}
                        {!filteredShareTemplates.length && (
                          <p className="px-3 py-7 text-center text-sm text-[#777]">
                            No templates found.
                          </p>
                        )}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <footer className="flex shrink-0 items-center justify-end border-t px-7 py-4">
                  <Button
                    className="h-11 min-w-32 rounded-none bg-[#6337d8] text-white hover:bg-[#542bc2]"
                    disabled={
                      shareSending ||
                      !shareRecipient.trim() ||
                      !shareSubject.trim()
                    }
                    onClick={() => void sendShareEmail()}
                  >
                    {shareSending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                    {shareSending ? "Sending..." : "Send"}
                  </Button>
                </footer>
              </section>
              <aside className="min-h-0 overflow-y-auto bg-[#f5f5f5] p-6 lg:p-10">
                <div
                  className="mx-auto max-w-[760px] overflow-hidden rounded-sm shadow-[0_24px_70px_rgba(40,35,25,0.12)]"
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("a")) {
                      event.preventDefault();
                    }
                  }}
                  dangerouslySetInnerHTML={{ __html: sharePreviewHtml }}
                />
              </aside>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="rounded-none p-0 sm:max-w-[520px]">
          <div className="p-10">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-base font-bold uppercase tracking-[0.16em]">
                QR Code
              </DialogTitle>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                aria-label="Close QR code"
              >
                <X className="size-5 text-[#777]" />
              </button>
            </div>
            <div className="mt-9 flex justify-center">
              <img
                src={qrCodeUrl}
                alt={`QR code for ${collection.name}`}
                className="size-[250px]"
              />
            </div>
            <p className="mt-8 break-all text-center text-xs text-[#777]">
              {publicLink}
            </p>
            <div className="mt-9 flex items-center justify-end gap-5">
              <Button
                variant="ghost"
                className="rounded-none"
                onClick={() => setQrOpen(false)}
              >
                Cancel
              </Button>
              <a
                href={qrCodeUrl}
                download={`${collection.slug || collection._id}-qr-code.png`}
                className="inline-flex h-11 items-center justify-center bg-[#6337d8] px-7 text-sm font-bold text-white"
              >
                Download
              </a>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={addMediaOpen}
        onOpenChange={(open) => {
          setAddMediaOpen(open);
          if (!open && !uploading) setReplaceImageId("");
        }}
      >
        <DialogContent className="rounded-none p-0 sm:max-w-[720px]">
          <div className="p-8 sm:p-12">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-base font-bold uppercase tracking-[0.13em]">
                {replaceImageId ? "Replace Photo" : "Add Media"}
              </DialogTitle>
              <button
                type="button"
                onClick={() => setAddMediaOpen(false)}
                aria-label="Close media uploader"
              >
                <X className="size-5 text-[#777]" />
              </button>
            </div>
            <div className="mt-8 border-b">
              <span className="inline-flex border-b-2 border-[#6337d8] pb-3 text-sm font-bold">
                Upload
              </span>
            </div>
            <label
              className={cn(
                "mt-5 flex min-h-[360px] cursor-pointer flex-col items-center justify-center border border-dashed bg-white p-8 text-center",
                draggingUpload && "border-[#6337d8] bg-[#f2fffd]",
                uploading && "pointer-events-none opacity-70",
              )}
              onDragOver={handleUploadDragOver}
              onDragEnter={handleUploadDragOver}
              onDragLeave={handleUploadDragLeave}
              onDrop={(event) => {
                if (!isFileDrag(event)) return;
                event.preventDefault();
                setDraggingUpload(false);
                const mediaFiles = droppedMediaFiles(event.dataTransfer.files);
                if (!mediaFiles.length) {
                  toast.error("Drop image or video files only");
                  return;
                }
                setAddMediaOpen(false);
                void handleImageUpload(mediaFiles);
              }}
            >
              {uploading ? (
                <Loader2 className="size-12 animate-spin text-[#6337d8]" />
              ) : (
                <Upload className="size-12 text-[#c7c7c7]" />
              )}
              <p className="mt-6 text-lg font-bold">
                {uploading
                  ? uploadProgress.phase === "retrying"
                    ? "Retrying automatically — upload will continue"
                    : uploadProgress.phase === "authorizing"
                      ? "Getting secure upload permission"
                      : uploadProgress.phase === "finalizing"
                        ? "Confirming uploads on Gallerista server"
                        : uploadProgress.phase === "queued"
                          ? "Raw upload complete"
                          : uploadProgress.phase === "preparing"
                            ? "Preparing files"
                            : `Uploading to Gallerista server · ${uploadProgress.total} file${uploadProgress.total === 1 ? "" : "s"} · ${uploadProgress.currentPercent}%`
                  : replaceImageId
                    ? "Drag one replacement photo here"
                    : "Drag photos and videos here to upload"}
              </p>
              <p className="mt-5 text-sm text-[#555]">or upload files from:</p>
              <span className="mt-5 inline-flex h-11 min-w-44 items-center justify-center gap-2 bg-[#f2f2f2] px-6 text-sm font-bold">
                <Monitor className="size-4" />
                My Computer
              </span>
              <input
                type="file"
                accept="image/*,video/*"
                multiple={!replaceImageId}
                disabled={uploading}
                className="hidden"
                onChange={(event) => {
                  const files = event.target.files;
                  setAddMediaOpen(false);
                  void handleImageUpload(files);
                  event.currentTarget.value = "";
                }}
              />
            </label>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={imageRenameOpen} onOpenChange={setImageRenameOpen}>
        <DialogContent className="max-w-md rounded-none">
          <DialogHeader>
            <DialogTitle>Rename Photo</DialogTitle>
            <DialogDescription>
              Update photo filename shown in this gallery.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={imageRenameValue}
            onChange={(event) => setImageRenameValue(event.target.value)}
            className="h-12 rounded-none"
            placeholder="Filename"
          />
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setImageRenameOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={updateImage.isPending}
              onClick={saveImageRename}
            >
              {updateImage.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={imageMoveOpen} onOpenChange={setImageMoveOpen}>
        <DialogContent className="max-w-lg rounded-none">
          <DialogHeader>
            <DialogTitle>Move / Copy Photo</DialogTitle>
            <DialogDescription>
              Send this photo to another gallery or set.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-5">
            <Field>
              <FieldLabel className="font-bold">Action</FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                {(["copy", "move"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={cn(
                      "h-11 border text-sm font-bold capitalize",
                      imageMoveMode === mode &&
                        "border-[#6337d8] bg-[#eefaf8] text-[#5a2fc5]",
                    )}
                    onClick={() => setImageMoveMode(mode)}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </Field>
            <Field>
              <FieldLabel className="font-bold">Gallery</FieldLabel>
              <select
                value={imageTargetCollectionId}
                onChange={(event) => {
                  const nextCollection = collections.find(
                    (item) => item._id === event.target.value,
                  );
                  setImageTargetCollectionId(event.target.value);
                  setImageTargetSetId(
                    nextCollection?.sets?.[0]?.id ?? "highlights",
                  );
                }}
                className="h-12 w-full rounded-none border bg-white px-4"
              >
                {collections.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field>
              <FieldLabel className="font-bold">Set</FieldLabel>
              <select
                value={imageTargetSetId}
                onChange={(event) => setImageTargetSetId(event.target.value)}
                className="h-12 w-full rounded-none border bg-white px-4"
              >
                {selectedTargetSets.map((set) => (
                  <option key={set.id} value={set.id}>
                    {set.name}
                  </option>
                ))}
              </select>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setImageMoveOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={copyMoveImage.isPending || !imageTargetCollectionId}
              onClick={saveImageMove}
            >
              {copyMoveImage.isPending
                ? "Working..."
                : imageMoveMode === "move"
                  ? "Move Photo"
                  : "Copy Photo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={imageWatermarkOpen} onOpenChange={setImageWatermarkOpen}>
        <DialogContent className="max-w-md rounded-none">
          <DialogHeader>
            <DialogTitle>Photo Watermark</DialogTitle>
            <DialogDescription>
              Choose watermark overlay for this photo.
            </DialogDescription>
          </DialogHeader>
          <select
            value={imageWatermarkId}
            onChange={(event) => setImageWatermarkId(event.target.value)}
            className="h-12 w-full rounded-none border bg-white px-4"
          >
            <option value="">Use set/default watermark</option>
            <option value="No watermark">No watermark</option>
            {watermarkItems.map((watermark) => (
              <option key={watermark.id} value={watermark.id}>
                {watermark.name}
              </option>
            ))}
          </select>
          <Link
            href={`/dashboard/${section}/settings/watermark`}
            onClick={() => setImageWatermarkOpen(false)}
            className="inline-flex h-10 w-fit items-center gap-2 text-sm font-semibold text-[#6337d8] hover:underline"
          >
            <PlusCircle className="size-4" />
            Add Watermark in Settings
          </Link>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setImageWatermarkOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={updateImage.isPending}
              onClick={saveImageWatermark}
            >
              {updateImage.isPending ? "Saving..." : "Save Watermark"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={imageShareOpen} onOpenChange={setImageShareOpen}>
        <DialogContent className="max-w-lg rounded-none">
          <DialogHeader>
            <DialogTitle>Quick Share Link</DialogTitle>
            <DialogDescription>
              Copy one-photo share link with download preference.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="flex items-center justify-between border bg-[#fafafa] px-4 py-3">
              <div>
                <p className="text-sm font-bold">Allow download</p>
                <p className="mt-1 text-xs text-[#666]">
                  Marks this link as download allowed.
                </p>
              </div>
              <Switch
                checked={imageShareAllowDownload}
                onCheckedChange={setImageShareAllowDownload}
              />
            </div>
            <Input
              value={imageQuickShareLink}
              readOnly
              className="h-12 rounded-none bg-white"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setImageShareOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              onClick={() => void copyImageQuickShare()}
            >
              Copy Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={deleteCollectionConfirmOpen}
        title="Delete gallery"
        description={`Delete "${collection.name}" and all of its media? This action cannot be undone.`}
        pending={deleteCollection.isPending}
        onCancel={() => setDeleteCollectionConfirmOpen(false)}
        onConfirm={deleteCurrentCollection}
      />

      {uploading && (
        <div className="mt-4 flex items-start gap-4 border border-[#bdeee8] bg-[#f2fffd] px-4 py-3 text-sm text-[#096f64]">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-[#d9fbf6]">
            <Loader2 className="size-5 animate-spin" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                {uploadProgress.phase === "preparing"
                  ? "Preparing files"
                  : uploadProgress.phase === "authorizing"
                    ? "Getting secure upload permission"
                    : uploadProgress.phase === "retrying"
                      ? "Retrying automatically"
                      : uploadProgress.phase === "finalizing"
                        ? "Confirming uploads on Gallerista server"
                        : uploadProgress.phase === "queued"
                          ? "Raw upload complete"
                          : `Uploading to Gallerista server · ${uploadProgress.total} file${uploadProgress.total === 1 ? "" : "s"} · ${uploadProgress.currentPercent}%`}
              </p>
              <span className="text-xs font-bold tabular-nums text-[#096f64]">
                {uploadProgress.currentPercent}%
              </span>
            </div>
            <p className="mt-1 break-words text-xs font-semibold text-[#3f8179]">
              {slowUploadNetwork && uploadProgress.phase === "uploading"
                ? "Connection is slow, but bytes are still moving. The uploader will retry automatically if a request truly stalls."
                : customerFacingStorageMessage(uploadProgress.currentName, "Uploading to Gallerista server")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-bold">
              <span className="rounded-full bg-white/80 px-2 py-1">Browser → Gallerista server</span>
              <span className="rounded-full bg-white/80 px-2 py-1">
                {uploadTransferredMb.toFixed(1)} / {uploadTotalMb.toFixed(1)} MB
              </span>
              <span className="rounded-full bg-white/80 px-2 py-1">
                Upload speed: {uploadSpeedMb.toFixed(2)} MB/s
              </span>
              <span className="rounded-full bg-white/80 px-2 py-1">
                {uploadSpeedMbps.toFixed(1)} Mbps
              </span>
              <span className="rounded-full bg-white/80 px-2 py-1">Auto retry on</span>
              <span className="rounded-full bg-white/80 px-2 py-1">Original quality</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden bg-[#d3f2ee]">
              <div
                className="h-full bg-[#6337d8] transition-all duration-300"
                style={{ width: `${uploadPercent}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] font-semibold text-[#3f8179]">
              Keep this tab open until your originals finish uploading to Gallerista
              server. Your gallery is ready to use after upload, and Gallerista delivers
              optimized photos automatically without an extra processing wait.
            </p>
          </div>
        </div>
      )}
      {!uploading && activeUploadSessionKeys.length > 0 && (
        <div className="mt-4 flex items-center gap-3 border border-[#bdeee8] bg-[#f2fffd] px-4 py-3 text-sm text-[#096f64]">
          <Loader2 className="size-4 shrink-0 animate-spin" />
          <p className="font-semibold">
            {activeUploadSessionKeys.length} upload
            {activeUploadSessionKeys.length === 1 ? "" : "s"} still sending to
            Gallerista server in the background. Keep working normally; the upload continues
            while you move around the app.
          </p>
        </div>
      )}
      {uploadImages.error && (
        <p className="mt-4 text-sm font-semibold text-red-600">
          {customerFacingStorageMessage(uploadImages.error.message, "Upload failed. Please try again.")}
        </p>
      )}

      <div
        className={cn(
          "grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden transition-[grid-template-columns] duration-300 ease-out md:grid-rows-1",
          detailCollapsed
            ? "md:grid-cols-[88px_minmax(0,1fr)]"
            : "md:grid-cols-[320px_minmax(0,1fr)]",
        )}
      >
        <aside className="flex max-h-[300px] min-h-0 flex-col overflow-hidden border-b bg-[#fafafa] transition-colors duration-300 md:max-h-none md:border-b-0 md:border-r">
          {!detailCollapsed && (
            <div className="hidden h-[208px] shrink-0 bg-[#e8e8e8] md:block">
              {form.coverImage ||
              images.find((image) => image.mediaType !== "video")?.url ? (
                <FallbackImage
                  src={imageSrc(
                    form.coverImage ||
                      images.find((image) => image.mediaType !== "video")
                        ?.url ||
                      "",
                  )}
                  fallbackSrc={imageSrc(
                    images.find((image) => image.mediaType !== "video")
                      ?.url || "",
                  )}
                  alt=""
                  className="h-full w-full object-cover"
                  decoding="async"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs font-bold uppercase tracking-wide text-[#888]">
                  Cover Image
                </div>
              )}
            </div>
          )}
          <div
            className={cn(
              "grid shrink-0 border-b bg-white",
              detailCollapsed ? "grid-cols-1" : "grid-cols-4",
            )}
          >
            {(
              [
                ["photos", Images],
                ["design", Palette],
                ["settings", Settings],
                ["download", Download],
              ] as const
            ).map(([tab, Icon]) => (
              <button
                key={String(tab)}
                className={cn(
                  "flex h-14 items-center justify-center border-b-2 border-transparent",
                  activeTab === tab && "border-[#6337d8] text-[#6337d8]",
                )}
                onClick={() => setActiveTab(tab as typeof activeTab)}
                aria-label={String(tab)}
              >
                <Icon className="size-5" />
              </button>
            ))}
          </div>
          {activeTab === "photos" && !detailCollapsed && (
            <div className="min-h-0 overflow-y-auto p-4">
              <div className="mb-4 flex items-center justify-between px-1">
                <p className="text-xs font-bold uppercase tracking-wide text-[#777]">
                  Photos
                </p>
                <button
                  className="inline-flex items-center gap-1 text-sm font-bold text-[#6337d8]"
                  onClick={() => setAddSetOpen(true)}
                >
                  <PlusCircle className="size-4" />
                  Add Collection
                </button>
              </div>
              <ReactSortable
                list={form.sets.map((set) => ({ ...set, id: set.id }))}
                setList={stageSetSort}
                onStart={beginSetSort}
                onEnd={finishSetSort}
                disabled={Boolean(draggingGalleryImageId)}
                animation={180}
                delayOnTouchOnly
                ghostClass="sortable-image-ghost"
                chosenClass="sortable-image-chosen"
                dragClass="sortable-image-drag"
                className="flex flex-col gap-1"
              >
                {form.sets.map((set) => {
                  const setImages = images.filter(
                    (image) => (image.setId || "highlights") === set.id,
                  );
                  const localCount = setImages.filter(isLocalUploadImage).length;
                  const serverLoadedCount = setImages.length - localCount;
                  const authoritativeCounts =
                    backgroundProcessing?.setImageCounts ??
                    collection?.setImageCounts;
                  const count = authoritativeCounts
                    ? Math.max(
                        0,
                        Number(authoritativeCounts[set.id] ?? 0),
                      ) + localCount
                    : serverLoadedCount + localCount;
                  const setUploading = activeUploadSessionKeys.includes(
                    collectionUploadSessionKey(collectionId, set.id),
                  );
                  return (
                    <div
                      key={set.id}
                      className={cn(
                        "group flex h-12 cursor-grab items-center justify-between gap-2 px-3 text-left text-sm transition-colors active:cursor-grabbing",
                        activeSetId === set.id && "bg-white font-bold",
                        draggingGalleryImageId &&
                          set.id !== activeSetId &&
                          "outline outline-1 outline-[#d7ccf7]",
                        imageDropTargetSetId === set.id &&
                          set.id !== activeSetId &&
                          "bg-[#eee8ff] outline-2 outline-[#6337d8]",
                      )}
                      onDragOver={(event) => {
                        if (
                          !draggingGalleryImageId ||
                          set.id === activeSetId
                        )
                          return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                        setImageDropTargetSetId(set.id);
                      }}
                      onDragEnter={(event) => {
                        if (
                          !draggingGalleryImageId ||
                          set.id === activeSetId
                        )
                          return;
                        event.preventDefault();
                        setImageDropTargetSetId(set.id);
                      }}
                      onDragLeave={() => {
                        if (imageDropTargetSetId === set.id)
                          setImageDropTargetSetId("");
                      }}
                      onDrop={(event) => void dropImageIntoSet(event, set.id)}
                    >
                      <button
                        type="button"
                        className="text-[#999]"
                        aria-label="Drag set"
                      >
                        <GripVertical className="size-4" />
                      </button>
                      {editingSetId === set.id ? (
                        <Input
                          value={editingSetName}
                          onChange={(event) =>
                            setEditingSetName(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") renameSet();
                            if (event.key === "Escape") setEditingSetId("");
                          }}
                          onBlur={renameSet}
                          className="h-8 rounded-none bg-white"
                          autoFocus
                        />
                      ) : (
                        <button
                          className="min-w-0 flex-1 truncate text-left"
                          onClick={() => {
                            setActiveSetId(set.id);
                            setImagePage(1);
                          }}
                          onDoubleClick={() => {
                            setEditingSetId(set.id);
                            setEditingSetName(set.name);
                          }}
                        >
                          {set.name}
                        </button>
                      )}
                      <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-[#777]">
                        {setUploading && (
                          <Loader2
                            className="size-3 animate-spin text-[#6337d8]"
                            aria-label="Uploading to this collection"
                          />
                        )}
                        {count}
                      </span>
                      <button
                        type="button"
                        className="pointer-events-none inline-flex size-8 items-center justify-center text-[#777] opacity-0 transition-all hover:bg-[#f3efff] hover:text-[#6337d8] focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 disabled:text-[#bbb]"
                        disabled={renameCollectionSet.isPending}
                        onClick={() => {
                          setEditingSetId(set.id);
                          setEditingSetName(set.name);
                        }}
                        aria-label={`Rename ${set.name}`}
                        title="Rename collection"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="pointer-events-none inline-flex size-8 items-center justify-center text-[#888] opacity-0 transition-all hover:bg-red-50 hover:text-red-600 focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 disabled:text-[#ccc]"
                        disabled={form.sets.length <= 1 || deleteCollectionSet.isPending}
                        onClick={() =>
                          setDeleteSetTarget({ id: set.id, name: set.name })
                        }
                        aria-label={`Delete ${set.name}`}
                        title="Delete collection"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  );
                })}
              </ReactSortable>

              <AlertDialog
                open={Boolean(deleteSetTarget)}
                onOpenChange={(open) => {
                  if (!open && !deleteCollectionSet.isPending)
                    setDeleteSetTarget(null);
                }}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete collection?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Are you sure you want to delete{" "}
                      <span className="font-semibold text-[#222]">
                        {deleteSetTarget?.name}
                      </span>
                      ? This action cannot be undone. Every photo and video
                      inside this collection will also be permanently deleted.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel
                      disabled={deleteCollectionSet.isPending}
                    >
                      Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 text-white hover:bg-red-700"
                      disabled={
                        !deleteSetTarget || deleteCollectionSet.isPending
                      }
                      onClick={(event) => {
                        event.preventDefault();
                        if (deleteSetTarget)
                          deleteSet(deleteSetTarget.id);
                      }}
                    >
                      {deleteCollectionSet.isPending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Deleting...
                        </>
                      ) : (
                        "Yes, delete"
                      )}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <Dialog
                open={addSetOpen}
                onOpenChange={(open) => {
                  if (addSet.isPending) return;
                  setAddSetOpen(open);
                }}
              >
                <DialogContent className="rounded-none sm:max-w-[420px]">
                  <DialogHeader>
                    <DialogTitle>Add Collection</DialogTitle>
                    <DialogDescription>
                      Create a named collection inside this gallery.
                    </DialogDescription>
                  </DialogHeader>
                  <FieldGroup>
                    <Field>
                      <FieldLabel>Collection Name</FieldLabel>
                      <Input
                        value={newSetName}
                        onChange={(event) => setNewSetName(event.target.value)}
                        placeholder="e.g. Reception"
                        className="h-11 rounded-none"
                        disabled={addSet.isPending}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") createSet();
                        }}
                      />
                    </Field>
                  </FieldGroup>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      className="rounded-none"
                      disabled={addSet.isPending}
                      onClick={() => setAddSetOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      className="rounded-none bg-[#6337d8] text-white"
                      disabled={!newSetName.trim() || addSet.isPending}
                      onClick={createSet}
                    >
                      {addSet.isPending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Creating...
                        </>
                      ) : (
                        "Create"
                      )}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}
          {activeTab === "design" && !detailCollapsed && (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#fafafa]">
              <p className="px-5 py-3 text-xs font-bold uppercase tracking-wide text-[#777]">
                Design
              </p>
              {(
                [
                  ["cover", PanelTop, "Cover"],
                  ["typography", Bold, "Typography"],
                  ["color", Palette, "Color"],
                  ["grid", LayoutGrid, "Grid"],
                ] as const
              ).map(([panel, Icon, label]) => (
                <button
                  key={panel}
                  className={cn(
                    "flex h-12 w-full items-center gap-4 px-5 text-left",
                    activeDesignPanel === panel && "bg-white font-semibold",
                  )}
                  onClick={() => setActiveDesignPanel(panel)}
                  type="button"
                >
                  <Icon className="size-5" />
                  {label}
                </button>
              ))}
            </div>
          )}
          {activeTab === "settings" && !detailCollapsed && (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#fafafa] py-4">
              <p className="px-5 pb-4 pt-1 text-xs font-bold uppercase tracking-wide text-[#777]">
                Settings
              </p>
              {(
                [
                  ["general", Wrench, "General", ""],
                  ["marketing", Megaphone, "Marketing", ""],
                  ["privacy", Lock, "Privacy", ""],
                  ["email-access", Mail, "Email Access", form.general.emailRegistration ? "On" : "Off"],
                  ["pin-access", Lock, "PIN Access", (collection.settings?.access as CollectionAccessSettings | undefined)?.pinEnabled ? "On" : "Off"],
                  [
                    "download",
                    Download,
                    "Download",
                    form.download.photoDownload ? "On" : "Off",
                  ],
                  [
                    "favorite",
                    Heart,
                    "Favorite",
                    form.favorite.favoritePhotos ? "On" : "Off",
                  ],
                  [
                    "store",
                    ShoppingCart,
                    "Store",
                    form.store.storeStatus ? "On" : "Off",
                  ],
                ] as const
              ).map(([panel, Icon, label, status]) => (
                <button
                  key={panel}
                  className={cn(
                    "flex h-14 w-full items-center gap-3 px-5 text-left",
                    activeSettingsPanel === panel && "bg-white font-bold",
                  )}
                  onClick={() => setActiveSettingsPanel(panel)}
                  type="button"
                >
                  <Icon className="size-4" />
                  <span className="min-w-0 flex-1">{label}</span>
                  {status && (
                    <span className="rounded-full bg-[#e4f7f3] px-3 py-1 text-[10px] font-bold uppercase text-[#008f7f]">
                      {status}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {activeTab === "download" && !detailCollapsed && (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#fafafa] py-4">
              <p className="px-5 pb-4 pt-1 text-xs font-bold uppercase tracking-wide text-[#777]">
                Activities
              </p>
              <button
                className={cn(
                  "flex h-14 w-full items-center gap-3 px-5 text-left",
                  activityPage === "download" && "bg-[#f3f3f3] font-medium",
                )}
                onClick={() => setActivityPage("download")}
                type="button"
              >
                <Download className="size-4" />
                Download Activity
              </button>
              <button
                className={cn(
                  "flex h-14 w-full items-center gap-3 px-5 text-left",
                  activityPage === "favorite" && "bg-[#f3f3f3] font-medium",
                )}
                onClick={() => setActivityPage("favorite")}
                type="button"
              >
                <Star className="size-4" />
                Favorite Activity
              </button>
              <button
                className={cn(
                  "flex h-14 w-full items-center gap-3 px-5 text-left",
                  activityPage === "orders" && "bg-[#f3f3f3] font-medium",
                )}
                onClick={() => setActivityPage("orders")}
                type="button"
              >
                <ShoppingCart className="size-4" />
                Store Orders
              </button>
              <button
                className={cn(
                  "flex h-14 w-full items-center gap-3 px-5 text-left",
                  activityPage === "contacts" && "bg-[#f3f3f3] font-medium",
                )}
                onClick={() => setActivityPage("contacts")}
                type="button"
              >
                <Megaphone className="size-4" />
                Marketing Contacts
              </button>
              <button
                className={cn(
                  "flex h-14 w-full items-center gap-3 px-5 text-left",
                  activityPage === "private" && "bg-[#f3f3f3] font-medium",
                )}
                onClick={() => setActivityPage("private")}
                type="button"
              >
                <EyeOff className="size-4" />
                Private Photos
              </button>
            </div>
          )}
          <button
            className="mt-auto hidden h-12 shrink-0 items-center justify-center border-t text-[#333] md:flex"
            onClick={() => setDetailCollapsed((value) => !value)}
            aria-label="Toggle gallery sidebar"
          >
            <ChevronsLeft
              className={cn("size-5", detailCollapsed && "rotate-180")}
            />
          </button>
        </aside>

        <div className="min-w-0 overflow-y-auto bg-white px-4 py-5 sm:px-6 md:px-8 md:py-7">
          {activeTab === "photos" && (
            <div className="mb-6 flex flex-col items-stretch gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-5 md:mb-7">
              <h2 className="text-[22px] font-medium text-[#111]">
                {activeSet?.name ?? "Photos"}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[#777] sm:gap-4 md:gap-5">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex size-9 items-center justify-center hover:bg-[#f3f3f3]"
                      aria-label="Sort photos"
                    >
                      <ListFilter className="size-5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-64 rounded-none p-3"
                  >
                    <p className="px-3 pb-2 pt-1 text-xs font-medium text-[#888]">
                      Sort by
                    </p>
                    {(
                      [
                        ["uploaded-new-old", "Uploaded: New \u2192 Old"],
                        ["uploaded-old-new", "Uploaded: Old \u2192 New"],
                        ["taken-new-old", "Date Taken: New \u2192 Old"],
                        ["taken-old-new", "Date Taken: Old \u2192 New"],
                        ["name-az", "Name: A-Z"],
                        ["name-za", "Name: Z-A"],
                        ["random", "Random"],
                      ] as const
                    ).map(([value, label]) => (
                      <DropdownMenuItem
                        key={value}
                        className="h-11 rounded-none"
                        onSelect={() => setPhotoSort(value)}
                      >
                        <span className="flex-1">{label}</span>
                        {photoSort === value && <Check className="size-4" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex size-9 items-center justify-center hover:bg-[#f3f3f3]"
                      aria-label="Grid options"
                    >
                      <LayoutGrid className="size-5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-52 rounded-none p-3"
                  >
                    <p className="px-3 pb-2 pt-1 text-xs font-medium text-[#888]">
                      Grid Size
                    </p>
                    <DropdownMenuItem
                      className="h-11 rounded-none"
                      onSelect={() => setCollectionGridSize("small")}
                    >
                      <span className="flex-1">Small</span>
                      {collectionGridSize === "small" && (
                        <Check className="size-4" />
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="h-11 rounded-none"
                      onSelect={() => setCollectionGridSize("large")}
                    >
                      <span className="flex-1">Large</span>
                      {collectionGridSize === "large" && (
                        <Check className="size-4" />
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <div className="flex items-center justify-between px-3 py-3">
                      <div>
                        <p className="text-xs text-[#888]">Show</p>
                        <p className="mt-2 text-sm font-medium text-[#222]">
                          Filename
                        </p>
                      </div>
                      <Switch
                        checked={showCollectionFilenames}
                        onCheckedChange={setShowCollectionFilenames}
                      />
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
                <span className="h-7 w-px bg-[#e5e5e5]" />
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-2 text-sm font-bold text-[#6337d8]",
                    uploading && "pointer-events-none opacity-60",
                  )}
                  onClick={() => setAddMediaOpen(true)}
                >
                  {uploading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <PlusCircle className="size-4" />
                  )}
                  {uploading
                    ? `${uploadProgress.currentPercent}%`
                    : "Add Media"}
                </button>
              </div>
            </div>
          )}
          {activeTab === "photos" &&
            (imagesLoading ||
            (activeSetImagesLoadingMore && !activeSetImages.length) ? (
              <CollectionImagesSkeleton />
            ) : !activeSetImages.length &&
              !activeSetImagesHasMore &&
              !activeSetImagesLoadingMore ? (
              <label
                className={cn(
                  "flex min-h-[420px] cursor-pointer flex-col items-center justify-center border border-dashed bg-white p-8 text-center transition",
                  draggingUpload && "border-[#6337d8] bg-[#f2fffd]",
                  uploading && "pointer-events-none opacity-75",
                )}
                onDragOver={handleUploadDragOver}
                onDragEnter={handleUploadDragOver}
                onDragLeave={handleUploadDragLeave}
                onDrop={handleUploadDrop}
              >
                {uploading ? (
                  <Loader2 className="size-10 animate-spin text-[#6337d8]" />
                ) : (
                  <Upload className="size-10 text-[#bbb]" />
                )}
                <p className="mt-5 font-bold">
                  {uploading
                    ?   uploadProgress.phase === "retrying"
                      ? "Retrying automatically — upload will continue"
                      : uploadProgress.phase === "authorizing"
                        ? "Getting secure upload permission"
                        : uploadProgress.phase === "finalizing"
                          ? "Confirming uploads on Gallerista server"
                          : uploadProgress.phase === "queued"
                            ? "Raw upload complete"
                            : uploadProgress.phase === "preparing"
                              ? "Preparing files"
                              : `Uploading to Gallerista server · ${uploadProgress.total} file${uploadProgress.total === 1 ? "" : "s"} · ${uploadProgress.currentPercent}%`
                    : "Drag photos and videos here to upload"}
                </p>
                <p className="mt-3 text-sm text-[#6337d8]">
                  {uploading
                    ? customerFacingStorageMessage(uploadProgress.currentName, "Uploading to Gallerista server")
                    : "or Browse files"}
                </p>
                {uploading && uploadProgress.totalBytes > 0 && (
                  <p className="mt-2 text-xs font-bold tabular-nums text-[#3f8179]">
                    {uploadTransferredMb.toFixed(1)} / {uploadTotalMb.toFixed(1)} MB · Upload speed: {uploadSpeedMb.toFixed(2)} MB/s · {uploadSpeedMbps.toFixed(1)} Mbps
                  </p>
                )}
                {uploading && (
                  <div className="mt-5 h-2 w-full max-w-sm overflow-hidden bg-[#d3f2ee]">
                    <div
                      className="h-full bg-[#6337d8] transition-all duration-300"
                      style={{ width: `${uploadPercent}%` }}
                    />
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  disabled={uploading}
                  className="hidden"
                  onChange={(event) => {
                    void handleImageUpload(event.target.files);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
            ) : (
              <div
                className={cn(
                  "relative min-h-[420px] transition",
                  draggingUpload &&
                    "outline outline-2 outline-[#6337d8] outline-offset-4",
                )}
                onDragOver={handleUploadDragOver}
                onDragEnter={handleUploadDragOver}
                onDragLeave={handleUploadDragLeave}
                onDrop={handleUploadDrop}
              >
                {draggingUpload && (
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border border-dashed border-[#6337d8] bg-white/80 text-sm font-bold text-[#6337d8]">
                    Drop media to upload
                  </div>
                )}
                <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <p className="break-words text-xs font-bold uppercase tracking-wide text-[#777]">
                    {collection.name} / {activeSet?.name ?? "Set"} / Images
                  </p>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                    {selectedImageIds.length > 0 && (
                      <>
                        <span className="text-xs font-bold text-[#777]">
                          {selectedImageIds.length} selected
                        </span>
                        <Button
                          variant="outline"
                          className="h-9 rounded-none"
                          disabled={deletingImages}
                          onClick={clearSelection}
                        >
                          Clear
                        </Button>
                        <Button
                          variant="outline"
                          className="h-9 rounded-none border-[#6337d8] text-[#6337d8]"
                          disabled={deletingImages}
                          onClick={openBulkMoveSelected}
                        >
                          <ArrowRight className="size-4" />
                          Move Selected
                        </Button>
                        <Button
                          className="h-9 rounded-none bg-red-600 text-white hover:bg-red-700"
                          disabled={deletingImages}
                          onClick={() => setBulkDeleteConfirmOpen(true)}
                        >
                          {deletingImages ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Trash2 className="size-4" />
                          )}
                          Delete Selected
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      className="h-9 rounded-none"
                      disabled={deletingImages}
                      onClick={() => setMetadataOpen(true)}
                    >
                      Show Metadata
                    </Button>
                  </div>
                </div>
                <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#999]">
                  <span>
                    Windows: Shift + click range · Ctrl + click toggle · Ctrl +
                    A all · Delete remove
                  </span>
                  <span className="hidden sm:inline">·</span>
                  <span>
                    macOS: Shift + click range · Cmd (⌘) + click toggle · Cmd (⌘) +
                    A all · Cmd (⌘) + Backspace remove
                  </span>
                  <span className="font-semibold text-[#6337d8]">
                    Tip: drag any selected photo onto another collection to move
                    the whole selection at once.
                  </span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-bold text-[#6337d8] hover:underline"
                    onClick={() => setShortcutsOpen(true)}
                  >
                    <Info className="size-3.5" />
                    All shortcuts (?)
                  </button>
                </div>
                {deletingImages && (
                  <div className="mb-4 flex items-center gap-3 border border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                    <Loader2 className="size-4 animate-spin" />
                    Deleting images...
                  </div>
                )}
                <ReactSortable
                  list={displayedSetImages.map((image) => ({
                    ...image,
                    id: image._id,
                  }))}
                  setList={stageImageSort}
                  onStart={beginImageSort}
                  onEnd={finishImageSort}
                  disabled={
                    displayedSetImages.some(isLocalUploadImage) ||
                    displayedSetImages.some((image) =>
                      movingImageIds.includes(image._id),
                    ) ||
                    photoSort !== "uploaded-new-old"
                  }
                  animation={180}
                  delayOnTouchOnly
                  ghostClass="sortable-image-ghost"
                  chosenClass="sortable-image-chosen"
                  dragClass="sortable-image-drag"
                  className={cn(
                    "grid gap-3 sm:gap-5 lg:gap-8",
                    collectionGridSize === "small"
                      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-8"
                      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4",
                  )}
                >
                  {displayedSetImages.map((image) => (
                    <div
                      key={image._id}
                      data-image-id={image._id}
                      draggable={
                        !isLocalUploadImage(image) &&
                        !deletingImages &&
                        !movingImageIds.includes(image._id)
                      }
                      onDragStart={(event) =>
                        beginGalleryImageDrag(event, image)
                      }
                      onDragEnd={finishGalleryImageDrag}
                      className={cn(
                        "group relative animate-in fade-in zoom-in-95 bg-[#fafafa] p-2 text-left transition-all duration-300 ease-out",
                        activeImage?._id === image._id &&
                          "outline outline-2 outline-[#6337d8]",
                        selectedImageIds.includes(image._id) &&
                          "outline outline-2 outline-red-500",
                        draggingGalleryImageId === image._id &&
                          "opacity-50 outline outline-2 outline-[#6337d8]",
                        deletingImages && "pointer-events-none opacity-55",
                        movingImageIds.includes(image._id) &&
                          "opacity-80 outline outline-1 outline-[#6337d8]/50",
                      )}
                    >
                      <button
                        className="relative block w-full overflow-hidden bg-[#f2f2f2]"
                        disabled={
                          deletingImages || movingImageIds.includes(image._id)
                        }
                        onClick={(event) => {
                          if (
                            event.shiftKey ||
                            event.ctrlKey ||
                            event.metaKey
                          ) {
                            event.preventDefault();
                            selectImage(image._id, event);
                            return;
                          }
                          selectionAnchorImageIdRef.current = image._id;
                          setActiveImageId(image._id);
                        }}
                      >
                        {image.mediaType === "video" ? (
                          <video
                            src={imageSrc(image.url)}
                            className={cn(
                              "aspect-[1.35] w-full object-contain transition-transform duration-500 ease-out group-hover:scale-[1.02]",
                            )}
                            preload="metadata"
                            muted
                          />
                        ) : (
                          <DashboardImageWithSkeleton
                            src={imageSrc(image.thumbnailUrl || image.url)}
                            fallbackSrc={imageSrc(
                              image.fallbackThumbnailUrl ||
                                image.fallbackUrl ||
                                image.url,
                            )}
                            srcSet={collectionImageSrcSet(image)}
                            sizes={
                              collectionGridSize === "small"
                                ? "(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 12vw"
                                : "(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                            }
                            alt={collectionImageCaption(image)}
                            placeholder={image.blurDataUrl}
                            watermark={image.watermark}
                            fallbackWatermarked={image.fallbackWatermarked}
                            className={cn(
                              "aspect-[1.35] w-full object-contain transition-transform duration-500 ease-out group-hover:scale-[1.02]",
                            )}
                          />
                        )}
                      </button>
                      {movingImageIds.includes(image._id) && (
                        <span className="pointer-events-none absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 bg-white/95 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#6337d8] shadow-sm">
                          <Loader2 className="size-3 animate-spin" />
                          Syncing
                        </span>
                      )}
                      <button
                        className={cn(
                          "absolute left-2 top-2 flex size-8 items-center justify-center border bg-white/95 shadow-sm transition-all duration-200 hover:scale-105",
                          selectedImageIds.includes(image._id)
                            ? "border-red-500 text-red-600"
                            : "border-white text-[#777]",
                        )}
                        disabled={
                          deletingImages ||
                          movingImageIds.includes(image._id) ||
                          isLocalUploadImage(image)
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          selectImage(image._id, event);
                        }}
                        aria-label="Select image"
                      >
                        <Check
                          className={cn(
                            "size-4",
                            !selectedImageIds.includes(image._id) &&
                              "opacity-0",
                          )}
                        />
                      </button>
                      <button
                        className="absolute right-2 top-12 hidden size-9 items-center justify-center bg-white/90 text-[#333] shadow-sm transition-all duration-200 hover:scale-105 hover:text-red-600 group-hover:flex"
                        disabled={deletingImages || isLocalUploadImage(image)}
                        onClick={() => deleteSingleImage(image)}
                        aria-label="Delete image"
                      >
                        {deletingImages ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Trash2 className="size-4" />
                        )}
                      </button>
                      <button
                        className="absolute right-12 top-2 hidden size-9 items-center justify-center bg-white/90 text-[#333] shadow-sm transition-all duration-200 hover:scale-105 hover:text-[#6337d8] group-hover:flex"
                        disabled={deletingImages || isLocalUploadImage(image)}
                        onClick={() =>
                          starImage.mutate({
                            collectionId: image.collectionId,
                            imageId: image._id,
                            starred: image.metadata?.starred !== true,
                          })
                        }
                        aria-label="Star image"
                      >
                        <Star
                          className={cn(
                            "size-4",
                            image.metadata?.starred === true &&
                              "fill-[#6337d8] text-[#6337d8]",
                          )}
                        />
                      </button>
                      <button
                        className={cn(
                          "absolute right-2 top-2 size-9 items-center justify-center bg-white/95 text-[#333] shadow-sm transition-all duration-200 hover:scale-105 hover:text-[#6337d8]",
                          imageMenuId === image._id
                            ? "flex"
                            : "hidden group-hover:flex",
                        )}
                        disabled={deletingImages || isLocalUploadImage(image)}
                        aria-label="Photo options"
                        type="button"
                        onClick={() =>
                          setImageMenuId((current) =>
                            current === image._id ? "" : image._id,
                          )
                        }
                      >
                        <MoreHorizontal className="size-4" />
                      </button>
                      {imageMenuId === image._id && (
                        <div className="absolute right-2 top-12 z-40 w-56 border bg-white p-2 text-sm shadow-[0_18px_45px_rgba(0,0,0,0.16)]">
                          <PhotoMenuItem
                            icon={Eye}
                            label="Open"
                            onClick={() => {
                              setImageMenuId("");
                              setActiveImageId(image._id);
                              setPreviewOpen(true);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Link2}
                            label="Quick share"
                            onClick={() => {
                              setImageMenuId("");
                              openQuickShareImage(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Download}
                            label="Download"
                            onClick={() => {
                              setImageMenuId("");
                              downloadImageFile(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={ArrowRight}
                            label="Move/Copy"
                            onClick={() => {
                              setImageMenuId("");
                              openMoveImage(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Copy}
                            label="Copy filename"
                            onClick={() => {
                              setImageMenuId("");
                              void copyImageFilename(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Images}
                            label="Make cover photo"
                            disabled={
                              coverImageAccess.locked ||
                              image.mediaType === "video"
                            }
                            onClick={() => {
                              setImageMenuId("");
                              setCollectionCoverImage(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Pencil}
                            label="Rename"
                            onClick={() => {
                              setImageMenuId("");
                              openRenameImage(image);
                            }}
                          />
                          <PhotoMenuItem
                            icon={RefreshCw}
                            label="Replace photo"
                            onClick={() => {
                              setImageMenuId("");
                              setReplaceImageId(image._id);
                              setAddMediaOpen(true);
                            }}
                          />
                          <PhotoMenuItem
                            icon={Palette}
                            label="Watermark"
                            onClick={() => {
                              setImageMenuId("");
                              openWatermarkImage(image);
                            }}
                          />
                          <div className="my-2 border-t" />
                          <button
                            type="button"
                            className="flex h-10 w-full items-center gap-3 px-3 text-left text-red-600 hover:bg-red-50"
                            onClick={() => {
                              setImageMenuId("");
                              deleteSingleImage(image);
                            }}
                          >
                            <Trash2 className="size-4" />
                            Delete
                          </button>
                        </div>
                      )}
                      <button
                        className={cn(
                          "absolute bottom-2 left-2 hidden bg-white/90 px-3 py-2 text-xs font-bold text-[#333] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:text-[#6337d8] group-hover:block",
                          coverImageAccess.locked &&
                            "cursor-not-allowed opacity-60",
                        )}
                        disabled={
                          deletingImages ||
                          coverImageAccess.locked ||
                          image.mediaType === "video"
                        }
                        title={
                          image.mediaType === "video"
                            ? "Videos cannot be gallery covers"
                            : coverImageAccess.locked
                              ? "Cover image is not included in your current plan"
                              : "Make gallery cover"
                        }
                        onClick={() => setCollectionCoverImage(image)}
                      >
                        Make Cover
                      </button>
                      {showCollectionFilenames && (
                        <p
                          className="mt-2 truncate px-1 text-xs text-[#777]"
                          title={imageDisplayName(image, "Untitled")}
                        >
                          {imageDisplayName(image, "Untitled")}
                        </p>
                      )}
                    </div>
                  ))}
                </ReactSortable>
                {(activeSetImagesHasMore || activeSetImagesLoadingMore) && (
                  <div
                    ref={imagesLoaderRef}
                    className="flex h-20 items-center justify-center text-sm text-[#777]"
                  >
                    {activeSetImagesLoadingMore && (
                      <Loader2 className="size-5 animate-spin" />
                    )}
                  </div>
                )}
                {false && totalImagePages > 1 && (
                  <div className="mt-5 flex items-center justify-end gap-3 text-sm">
                    <Button
                      variant="outline"
                      className="h-9 rounded-none"
                      disabled={imagePage <= 1}
                      onClick={() =>
                        setImagePage((page) => Math.max(1, page - 1))
                      }
                    >
                      <ArrowLeft data-icon="inline-start" />
                      Prev
                    </Button>
                    <span className="text-[#666]">
                      {imagePage} / {totalImagePages}
                    </span>
                    <Button
                      variant="outline"
                      className="h-9 rounded-none"
                      disabled={imagePage >= totalImagePages}
                      onClick={() =>
                        setImagePage((page) =>
                          Math.min(totalImagePages, page + 1),
                        )
                      }
                    >
                      Next
                      <ArrowRight data-icon="inline-end" />
                    </Button>
                  </div>
                )}
                <DeleteConfirmDialog
                  open={bulkDeleteConfirmOpen}
                  title="Delete selected media"
                  description={`Delete ${selectedImageIds.length} selected item${selectedImageIds.length === 1 ? "" : "s"}? This cannot be undone.`}
                  pending={deletingImages}
                  onCancel={() => setBulkDeleteConfirmOpen(false)}
                  onConfirm={() => {
                    setBulkDeleteConfirmOpen(false);
                    void deleteSelectedImages();
                  }}
                />
                <Dialog open={bulkMoveOpen} onOpenChange={setBulkMoveOpen}>
                  <DialogContent className="max-w-lg rounded-none">
                    <DialogHeader>
                      <DialogTitle>
                        Move {selectedImageIds.length} Selected Photo
                        {selectedImageIds.length === 1 ? "" : "s"}
                      </DialogTitle>
                      <DialogDescription>
                        Choose the destination. The photos move instantly in the
                        UI while the server saves the whole selection in one
                        background operation.
                      </DialogDescription>
                    </DialogHeader>
                    <FieldGroup className="gap-5">
                      <Field>
                        <FieldLabel className="font-bold">Gallery</FieldLabel>
                        <select
                          value={imageTargetCollectionId}
                          onChange={(event) => {
                            const nextCollection = collections.find(
                              (item) => item._id === event.target.value,
                            );
                            setImageTargetCollectionId(event.target.value);
                            setImageTargetSetId(
                              nextCollection?.sets?.[0]?.id ?? "highlights",
                            );
                          }}
                          className="h-12 w-full rounded-none border bg-white px-4"
                        >
                          {collections.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field>
                        <FieldLabel className="font-bold">
                          Collection / Set
                        </FieldLabel>
                        <select
                          value={imageTargetSetId}
                          onChange={(event) =>
                            setImageTargetSetId(event.target.value)
                          }
                          className="h-12 w-full rounded-none border bg-white px-4"
                        >
                          {selectedTargetSets.map((set) => (
                            <option key={set.id} value={set.id}>
                              {set.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </FieldGroup>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        className="rounded-none"
                        onClick={() => setBulkMoveOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        className="rounded-none bg-[#6337d8] text-white"
                        disabled={
                          !selectedImageIds.length ||
                          !imageTargetCollectionId ||
                          !imageTargetSetId
                        }
                        onClick={() =>
                          moveImagesOptimistically(
                            selectedImageIds,
                            imageTargetCollectionId,
                            imageTargetSetId,
                          )
                        }
                      >
                        <ArrowRight className="size-4" />
                        Move {selectedImageIds.length} Photo
                        {selectedImageIds.length === 1 ? "" : "s"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
                  <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-none sm:max-w-[760px]">
                    <DialogHeader>
                      <DialogTitle>Photo keyboard shortcuts</DialogTitle>
                      <DialogDescription>
                        Windows and macOS use the same gallery workflow. Ctrl on
                        Windows maps to Command on macOS.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-2 text-sm">
                      {[
                        ["Select a range", "Shift + click", "Shift + click"],
                        ["Toggle one photo", "Ctrl + click", "Cmd (⌘) + click"],
                        ["Select all", "Ctrl + A", "Cmd (⌘) + A"],
                        ["Delete selected", "Delete", "Cmd (⌘) + Backspace"],
                        ["Next photo", "Right Arrow or J", "Right Arrow or J"],
                        [
                          "Previous photo",
                          "Left Arrow or K",
                          "Left Arrow or K",
                        ],
                        [
                          "Extend selection",
                          "Shift + Left/Right",
                          "Shift + Left/Right",
                        ],
                        ["First photo", "Home", "Home / Fn + Left"],
                        ["Last photo", "End", "End / Fn + Right"],
                        ["Toggle active photo", "Space or X", "Space or X"],
                        ["Open preview", "Enter or O", "Enter or O"],
                        ["Clear selection", "Esc", "Esc"],
                        ["Show shortcuts", "?", "?"],
                      ].map(([action, windows, mac]) => (
                        <div
                          key={action}
                          className="grid gap-2 border-b border-[#eee] py-3 sm:grid-cols-[1.2fr_1fr_1fr] sm:items-center"
                        >
                          <span className="font-semibold text-[#222]">
                            {action}
                          </span>
                          <span className="text-[#666]">
                            <span className="mr-2 text-[10px] font-bold uppercase tracking-wide text-[#999]">
                              Windows
                            </span>
                            <kbd className="border bg-[#fafafa] px-2 py-1 font-mono text-xs">
                              {windows}
                            </kbd>
                          </span>
                          <span className="text-[#666]">
                            <span className="mr-2 text-[10px] font-bold uppercase tracking-wide text-[#999]">
                              macOS
                            </span>
                            <kbd className="border bg-[#fafafa] px-2 py-1 font-mono text-xs">
                              {mac}
                            </kbd>
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs leading-5 text-[#777]">
                      Drag-and-drop moves are optimistic: the photo changes
                      collection immediately while the server saves the move in
                      the background. A small Syncing badge appears until that
                      save finishes.
                    </p>
                  </DialogContent>
                </Dialog>
                <Dialog open={metadataOpen} onOpenChange={setMetadataOpen}>
                  <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-none sm:max-w-[760px]">
                    <DialogHeader>
                      <DialogTitle>Image Metadata</DialogTitle>
                      <DialogDescription>
                        View reference, camera, location, and AI-enriched metadata for the selected image.
                      </DialogDescription>
                    </DialogHeader>
                    <MetadataPanel image={activeImage} />
                  </DialogContent>
                </Dialog>
                <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                  <DialogContent data-photo-viewer className="max-h-[92dvh] overflow-y-auto rounded-none sm:max-w-[92vw]">
                    <DialogHeader>
                      <DialogTitle>View Image</DialogTitle>
                      <DialogDescription>
                        Preview the selected image and its pixel size.
                      </DialogDescription>
                    </DialogHeader>
                    {activeImage && (
                      <div className="flex flex-col gap-4">
                        <div className="flex items-center justify-between gap-4 text-sm text-[#666]">
                          <span className="truncate">
                            {imageDisplayName(activeImage, "Image")}
                          </span>
                          {imagePixelSize(activeImage) && (
                            <span className="shrink-0">{imagePixelSize(activeImage)}</span>
                          )}
                        </div>
                        <div className="relative flex h-[58dvh] min-h-64 items-center justify-center overflow-hidden bg-[#f3f3f3] sm:h-[68dvh] sm:min-h-80">
                          <PhotoViewerArrows
                            key={activeSetId}
                            items={displayedSetImages}
                            activeId={activeImage._id}
                            onSelect={(image) => setActiveImageId(image._id)}
                            hasMore={activeSetImagesHasMore}
                            loadingMore={activeSetImagesLoadingMore}
                            loadMore={() => loadMoreActiveSetImages(activeSetId)}
                          />
                          {activeImage.mediaType === "video" ? (
                            <video key={activeImage._id} src={imageSrc(activeImage.url)} className="max-h-full max-w-full object-contain" controls autoPlay />
                          ) : (
                          <ProgressivePhotoPreview
                            key={activeImage._id}
                            src={imageSrc(activeImage.url)}
                            previewSrc={imageSrc(activeImage.thumbnailUrl || activeImage.responsive?.small || activeImage.fallbackThumbnailUrl)}
                            fallbackSrc={imageSrc(activeImage.fallbackUrl || activeImage.fallbackThumbnailUrl || activeImage.thumbnailUrl || "")}
                            srcSet={collectionImageSrcSet(activeImage)}
                            sizes="90vw"
                            alt={collectionImageCaption(activeImage)}
                            width={activeImage.width}
                            height={activeImage.height}
                            placeholder={activeImage.blurDataUrl}
                            watermark={activeImage.watermark}
                            previewWatermarked={activeImage.thumbnailUrl || activeImage.responsive?.small ? activeImage.watermarked : activeImage.fallbackWatermarked}
                            fallbackWatermarked={activeImage.fallbackWatermarked}
                            theme="light"
                            className="h-full w-full"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </DialogContent>
                </Dialog>
              </div>
            ))}

          {activeTab === "design" && (
            <div className="grid min-h-full gap-8 xl:grid-cols-[minmax(440px,700px)_minmax(520px,1fr)]">
              <div className="min-w-0">
                <div className="mb-8 flex items-center gap-3">
                  <select
                    value={form.presetId}
                    onChange={(event) => {
                      const preset = presetItems.find(
                        (item) => item.id === event.target.value,
                      );
                      const eventLabel = collection?.eventDate
                        ? formatDate(collection.eventDate)
                        : "";
                      setForm((value) => ({
                        ...value,
                        presetId: event.target.value,
                        design: preset
                          ? {
                              ...preset.design,
                              coverSmallTitle: resolveCoverSmallTitle(
                                preset.design.coverSmallTitle,
                                studioCoverName,
                              ),
                              coverTitle: coverTextOrDefault(
                                preset.design.coverTitle,
                                value.name || collection?.name || "",
                              ),
                              coverDate: coverTextOrDefault(
                                preset.design.coverDate,
                                eventLabel,
                              ),
                              coverButtonText: coverTextOrDefault(
                                preset.design.coverButtonText,
                                "View Gallery",
                              ),
                            }
                          : value.design,
                        general: preset?.general ?? value.general,
                        download: preset?.download ?? value.download,
                        favorite: preset?.favorite ?? value.favorite,
                        store: preset?.store ?? value.store,
                      }));
                    }}
                    className="h-11 w-full border bg-white px-3 text-sm outline-none"
                  >
                    <option value="">Custom design</option>
                    {presetItems.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                </div>
                <PresetDesignPanel
                  design={form.design}
                  activePanel={activeDesignPanel}
                  coverImage={
                    form.coverImage ||
                    images.find((image) => image.mediaType !== "video")?.url
                  }
                  images={images}
                  coverImageLocked={coverImageAccess.locked}
                  imagesHasMore={imagesHasMore}
                  imagesLoadingMore={imagesLoadingMore}
                  onLoadMoreImages={() => void loadMoreCollectionImages()}
                  onCoverUpload={async (files) => {
                    const response = await uploadImages.mutateAsync({
                      files,
                      setId: activeSetId,
                    });
                    const uploaded = Array.isArray(response.data) ? response.data : [];
                    if (uploaded.length) {
                      setLoadedImages((current) => {
                        const seen = new Set(current.map((item) => item._id));
                        return [...current, ...uploaded.filter((item) => !seen.has(item._id))];
                      });
                    }
                    return uploaded;
                  }}
                  onCoverImageChange={(image) =>
                    setForm((current) => ({
                      ...current,
                      coverImage: image.url,
                      presetId: "",
                      design: {
                        ...current.design,
                        coverMediaType:
                          image.mediaType === "video" ? "video" : "image",
                        coverFocalX: 50,
                        coverFocalY: 50,
                      },
                    }))
                  }
                  onChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      presetId: "",
                      design: { ...current.design, ...value },
                    }))
                  }
                />
              </div>
              <CollectionDesignLivePreview
                design={form.design}
                collectionName={form.name || collection.name}
                eventDate={
                  collection.eventDate
                    ? formatDate(collection.eventDate)
                    : form.design.coverDate
                }
                coverImage={
                  form.coverImage ||
                  images.find((image) => image.mediaType !== "video")?.url
                }
                images={images}
                sets={form.sets}
                favoriteEnabled={form.favorite.favoritePhotos !== false}
                storeEnabled={Boolean(form.store.storeStatus)}
                branding={branding}
              />
            </div>
          )}

          {activeTab === "settings" && activeSettingsPanel === "marketing" && (
            <section className="max-w-[760px]">
              <div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-medium">Marketing</h2><PageHelp content={collectionMarketingHelp()} /></div>
              <div className="mt-6 rounded-xl border bg-white p-5 sm:p-6">
                <span className="grid size-12 place-items-center rounded-lg bg-[#f0eaff] text-[#6337d8]"><Mail className="size-6" /></span>
                <h3 className="mt-4 text-lg font-semibold">Send Email</h3>
                <p className="mt-2 text-sm leading-6 text-[#777]">Choose a saved or pre-built template. The link to this collection is already filled in. Select registered visitors, assigned clients or opted-in marketing subscribers before sending.</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button className="bg-[#6337d8] text-white hover:bg-[#542bc2]" disabled={!publicLink || !pageOrigin || emailTemplateSettings.isLoading} onClick={() => setMarketingTemplateOpen(true)}><Send className="size-4" /> Send Email</Button>
                  <Button asChild variant="outline"><Link href="/dashboard/client-gallery/email-templates">Manage templates</Link></Button>
                </div>
              </div>
              <CollectionMarketingTemplateDialog open={marketingTemplateOpen} onOpenChange={setMarketingTemplateOpen} templates={emailTemplates} onSelect={(template) => {
                const access = (collection.settings?.access as CollectionAccessSettings | undefined) ?? {};
                const scope: CollectionCampaignScope = { collectionId: collection._id, name: collection.name, publicLink, allowedEmails: access.allowedEmails ?? [], clientEmails: collection.clientEmails ?? [] };
                const state = useDashboardStore.getState();
                state.hydrateUserEmailTemplates(emailTemplates.filter((item) => item.source === "user"));
                setMarketingTemplateOpen(false);
                state.startCampaignBuilder(template.id, publicLink, scope);
              }} />
            </section>
          )}

          {activeTab === "settings" && activeSettingsPanel !== "email-access" && activeSettingsPanel !== "marketing" && (
            <div className="max-w-[760px]">
              {activeSettingsPanel === "general" && (
                <>
                  <h2 className="text-2xl font-medium">General Settings</h2>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4"><div><p className="font-semibold">Marketing</p><p className="mt-1 text-xs text-[#777]">Send an email about this collection.</p></div><Button variant="outline" onClick={() => setActiveSettingsPanel("marketing")}><Mail className="size-4" /> Send Email</Button></div>
                  <FieldGroup className="mt-8 gap-7">
                    <Field>
                      <FieldLabel className="font-bold">
                        Gallery Name
                      </FieldLabel>
                      <Input
                        value={form.name}
                        onChange={(event) =>
                          setForm((value) => ({
                            ...value,
                            name: event.target.value,
                          }))
                        }
                        className="h-12 rounded-none bg-white"
                      />
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Gallery URL</FieldLabel>
                      <Input
                        value={form.slug}
                        onChange={(event) =>
                          setForm((value) => ({
                            ...value,
                            slug: event.target.value,
                          }))
                        }
                        className="h-12 rounded-none bg-white"
                      />
                      <p className="text-sm leading-6 text-[#666]">
                        Choose a unique URL slug for visitors to access your
                        gallery.
                      </p>
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Gallery Category</FieldLabel>
                      <select
                        value={(CLIENT_GALLERY_CATEGORIES as readonly string[]).includes(form.general.collectionTags) ? form.general.collectionTags : "Custom label"}
                        onChange={(event) => setForm((value) => ({ ...value, general: { ...value.general, collectionTags: event.target.value === "Custom label" ? "" : event.target.value } }))}
                        className="h-12 w-full rounded-none border bg-white px-5 text-sm"
                      >
                        {CLIENT_GALLERY_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                      </select>
                      {!(CLIENT_GALLERY_CATEGORIES as readonly string[]).includes(form.general.collectionTags) && (
                        <Input
                          value={form.general.collectionTags}
                          onChange={(event) => setForm((value) => ({ ...value, general: { ...value.general, collectionTags: event.target.value } }))}
                          placeholder="Enter your custom category label"
                          className="mt-3 h-12 rounded-none bg-white"
                        />
                      )}
                      <p className="text-sm leading-6 text-[#666]">Used for homepage category filters and matching email templates.</p>
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Publish Recipients & Email Access</FieldLabel>
                      <PublishRecipientsField compact value={form.clientEmails} onChange={(clientEmails) => setForm((value) => ({ ...value, clientEmails }))} />
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">
                        Default Watermark
                      </FieldLabel>
                      <select
                        value={form.general.defaultWatermark}
                        onChange={(event) =>
                          setForm((value) => ({
                            ...value,
                            general: {
                              ...value.general,
                              defaultWatermark: event.target.value,
                            },
                          }))
                        }
                        className="h-12 w-full rounded-none border bg-white px-5"
                      >
                        <option>No watermark</option>
                        {watermarkItems.map((watermark) => (
                          <option key={watermark.id} value={watermark.id}>
                            {watermark.name}
                          </option>
                        ))}
                      </select>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs leading-5 text-[#777]">
                          Create a watermark in Settings, then select it for this gallery.
                        </p>
                        <Link
                          href={`/dashboard/${section}/settings/watermark`}
                          className="inline-flex h-10 items-center gap-2 border border-[#6337d8] bg-white px-4 text-sm font-semibold text-[#6337d8] transition hover:bg-[#f5f1ff]"
                        >
                          <PlusCircle className="size-4" />
                          Add Watermark
                        </Link>
                      </div>
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Face Search Index</FieldLabel>
                      <div className="border bg-white p-4">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-[#222]">
                                Background face indexing
                              </p>
                              {faceReindexStatus &&
                                faceReindexStatus !== "completed" && (
                                  <span className="rounded-full bg-[#f1ebff] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#6337d8]">
                                    {faceReindexStatus}
                                  </span>
                                )}
                              {faceReindexStatus === "completed" && (
                                <span className="rounded-full bg-[#e8f8f3] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#087f6c]">
                                  Indexed
                                </span>
                              )}
                            </div>
                            <p className="mt-2 max-w-xl text-sm leading-6 text-[#666]">
                              Re-scan every photo in this gallery. Manual re-index jobs are prioritized and run in bounded batches to keep the server responsive.
                            </p>
                            <p className="mt-2 text-xs font-medium text-[#888]">
                              {faceReindexCooldownLabel ? "Request cooldown: " + faceReindexCooldownLabel + "." : "Loading server cooldown settings..."}
                              {faceReindexOnCooldown && faceReindexNextAllowedAtMs > 0
                                ? ` Available again ${format(new Date(faceReindexNextAllowedAtMs), "PPp")}.`
                                : ""}
                              {faceReindexStatusQuery.isError && <button type="button" className="ml-2 underline" onClick={() => void faceReindexStatusQuery.refetch()}>Retry status</button>}
                            </p>
                            {faceReindexInfo ? <div className="mt-4">
                              <FaceIndexProgressBar progress={faceReindexInfo} stale={faceReindexStatusQuery.isError} />
                            </div> : <p className="mt-3 text-xs text-[#777]">{faceReindexStatusQuery.isError ? "Progress unavailable. Retrying..." : "Loading indexing progress..."}</p>}
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11 shrink-0 rounded-none px-4"
                            disabled={
                              reindexFaces.isPending ||
                              faceReindexStatusQuery.isLoading ||
                              !faceReindexInfo ||
                              faceReindexOnCooldown ||
                              advancedFaceSearchAccess.locked
                            }
                            onClick={async () => {
                              if (faceReindexActive && !(await confirmAction("Restart this gallery's face re-index? The current job will be cancelled and this gallery's old face index cleared before scanning from the beginning. Original photos will not be deleted."))) return;
                              try {
                                const response = await reindexFaces.mutateAsync();
                                void faceReindexStatusQuery.refetch();
                                toast.success(
                                  response?.message ??
                                    "Face re-index queued in the background.",
                                );
                              } catch (error) {
                                toast.error(
                                  error instanceof Error
                                    ? error.message
                                    : "Could not queue face re-index.",
                                );
                              }
                            }}
                          >
                            <RefreshCw
                              className={cn(
                                "size-4",
                                reindexFaces.isPending && "animate-spin",
                              )}
                            />
                            {reindexFaces.isPending
                              ? "Queuing..."
                              : faceReindexOnCooldown
                                ? "Re-index locked"
                                : faceReindexActive ? "Restart Re-index" : "Re-index Faces"}
                          </Button>
                        </div>
                        {advancedFaceSearchAccess.locked && (
                          <p className="mt-3 text-xs font-semibold text-amber-700">
                            Advanced Face Search is not enabled on the current plan.
                          </p>
                        )}
                      </div>
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Photo optimization</FieldLabel>
                      <div className="border bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#222]">
                              {collection?.imageCacheStatus === "ready"
                                ? "Optimized image delivery ready"
                                : "Preparing optimized image delivery"}
                            </p>
                            <p className="mt-1 max-w-xl text-xs leading-5 text-[#777]">
                              Gallerista prepares optimized versions of your images in the background. Your gallery stays available while this finishes and automatically switches to the faster versions once they are ready.
                            </p>
                          </div>
                          <span className={cn(
                            "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[.08em]",
                            collection?.imageCacheStatus === "ready"
                              ? "bg-[#e8f8f3] text-[#087f6c]"
                              : "bg-[#f1ebff] text-[#6337d8]",
                          )}>
                            {collection?.imageCacheStatus === "ready" ? "Ready" : "Warming"}
                          </span>
                        </div>
                        {collection?.imageCacheReadyAt && collection.imageCacheStatus === "ready" && (
                          <p className="mt-2 text-[11px] text-[#999]">Completed {format(new Date(collection.imageCacheReadyAt), "PPp")}</p>
                        )}
                      </div>
                    </Field>
                    <Field>
                      <FieldLabel className="font-bold">Auto Expiry</FieldLabel>
                      <Input
                        type="date"
                        value={form.expiresAt}
                        onChange={(event) =>
                          setForm((value) => ({
                            ...value,
                            expiresAt: event.target.value,
                          }))
                        }
                        className="h-12 rounded-none bg-white"
                      />
                    </Field>
                    <SettingSwitch
                      label="Show on Homepage"
                      checked={form.showOnHomepage}
                      onCheckedChange={(showOnHomepage) =>
                        setForm((current) => ({
                          ...current,
                          showOnHomepage,
                        }))
                      }
                      text="Show this published gallery on your public subdomain homepage. Turn this off to hide it from the homepage while keeping its direct gallery link available."
                    />
                    {form.showOnHomepage && (
                      <Field>
                        <FieldLabel className="font-bold">Show this gallery on</FieldLabel>
                        <div className="grid gap-2">
                          {homepageSites.filter((site) => site.enabled !== false).map((site) => {
                            const checked = form.homepageSiteIds.includes(site.id);
                            return (
                              <label
                                key={site.id}
                                className={cn(
                                  "flex cursor-pointer items-center justify-between gap-4 border px-4 py-3 transition",
                                  checked ? "border-[#6F57D9] bg-[#F8F6FF]" : "border-[#E8E5E1] bg-white hover:border-[#CFC9E8]",
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-3">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setForm((current) => {
                                        if (checked && current.homepageSiteIds.length === 1) {
                                          toast.error("Choose at least one subdomain for this gallery");
                                          return current;
                                        }
                                        return {
                                          ...current,
                                          homepageSiteIds: checked
                                            ? current.homepageSiteIds.filter((id) => id !== site.id)
                                            : [...current.homepageSiteIds, site.id],
                                        };
                                      });
                                    }}
                                    className="size-4 shrink-0 accent-[#6F57D9]"
                                  />
                                  <span className="min-w-0">
                                    <span className="flex items-center gap-2 text-sm font-semibold">
                                      <span className="truncate">{site.name || site.slug || "Main"}</span>
                                      {site.isMain && <span className="bg-[#EEE9FF] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#6F57D9]">Main</span>}
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs text-[#888]">
                                      {site.slug ? `${site.slug}.${(process.env.NEXT_PUBLIC_ROOT_DOMAIN || "gallerista.app").replace(/^https?:\/\//, "").replace(/\/$/, "")}` : "Main subdomain"}
                                    </span>
                                  </span>
                                </span>
                                {checked && <Check className="size-4 shrink-0 text-[#6F57D9]" />}
                              </label>
                            );
                          })}
                        </div>
                        <p className="text-xs leading-5 text-[#777]">
                          New and existing galleries use the main subdomain by default. Select one or more subdomains where this gallery should appear.
                        </p>
                      </Field>
                    )}
                    <SettingSwitch
                      label="Slideshow"
                      checked={form.general.slideshow}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          general: { ...current.general, slideshow: value },
                        }))
                      }
                      text="Allow visitors to view images as a slideshow."
                    />
                    {form.general.slideshow && (
                      <SlideshowAdditionalOptions
                        speed={form.general.slideshowSpeed ?? "regular"}
                        autoLoop={form.general.slideshowAutoLoop ?? true}
                        onChange={(patch) =>
                          setForm((current) => ({
                            ...current,
                            general: { ...current.general, ...patch },
                          }))
                        }
                      />
                    )}
                    <SettingSwitch
                      label="Social Sharing"
                      checked={form.general.socialSharing}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          general: { ...current.general, socialSharing: value },
                        }))
                      }
                      text="Allow visitors to share your gallery."
                    />
                    <Field>
                      <FieldLabel className="font-bold">Language</FieldLabel>
                      <select
                        value={normalizeGalleryLanguage(form.general.language)}
                        onChange={(event) =>
                          setForm((value) => ({
                            ...value,
                            general: {
                              ...value.general,
                              language: event.target.value,
                            },
                          }))
                        }
                        className="h-12 w-full rounded-none border bg-white px-5"
                      >
                        {GALLERY_LANGUAGES.map((language) => (
                          <option key={language}>{language}</option>
                        ))}
                      </select>
                    </Field>
                  </FieldGroup>
                </>
              )}

              {activeSettingsPanel === "privacy" && (
                <>
                  <h2 className="text-2xl font-medium">Privacy Settings</h2>
                  <FieldGroup className="mt-8 gap-10">
                    <Field>
                      <FieldLabel
                        htmlFor="collection-status"
                        className="font-bold"
                      >
                        Gallery Status
                      </FieldLabel>
                      <select
                        id="collection-status"
                        value={collectionStatus}
                        onChange={(event) =>
                          setCollectionStatus(
                            event.target.value as "draft" | "published",
                          )
                        }
                        className="h-12 w-full border bg-white px-3 text-sm outline-none"
                      >
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                      </select>
                      <p className="text-sm leading-6 text-[#666]">
                        Only published galleries are visible on public URLs.
                      </p>
                    </Field>
                    <SettingSwitch
                      label="Email Registration"
                      checked={form.general.emailRegistration}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          general: {
                            ...current.general,
                            emailRegistration: value,
                          },
                        }))
                      }
                      text="Require visitors to enter email before viewing photos."
                    />
                    <div className="border bg-[#fafafa] p-5">
                      <div className="flex items-start justify-between gap-5">
                        <div>
                          <p className="font-bold">Marketing Subscription</p>
                          <p className="mt-2 max-w-xl text-sm leading-6 text-[#666]">
                            Show the optional subscription checkbox in Email
                            Registration and allow the marketing subscription
                            pop-up for this gallery.
                          </p>
                        </div>
                        <Switch
                          checked={form.general.marketingSubscription !== false}
                          onCheckedChange={(value) =>
                            setForm((current) => ({
                              ...current,
                              general: {
                                ...current.general,
                                marketingSubscription: value,
                              },
                            }))
                          }
                        />
                      </div>
                      <Link
                        href="/dashboard/client-gallery/marketing/settings"
                        className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#6337d8]"
                      >
                        Configure subscription form and opt-in locations
                        <ArrowRight className="size-4" />
                      </Link>
                    </div>
                    <SettingSwitch
                      label="Gallery Assist"
                      checked={form.general.galleryAssist}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          general: { ...current.general, galleryAssist: value },
                        }))
                      }
                      text="Show walk-through cards for visitors."
                    />
                    <div className="border-t pt-8">
                      <h3 className="text-lg font-bold">Gallery Preferences</h3>
                      <p className="mt-2 text-sm leading-6 text-[#666]">
                        Defaults come from Preferences. Changes here stay with
                        this gallery.
                      </p>
                      <FieldGroup className="mt-6 gap-7">
                        <Field>
                          <FieldLabel className="font-bold">
                            Filename Display
                          </FieldLabel>
                          <select
                            value={form.preferences.filenameDisplay}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                preferences: {
                                  ...current.preferences,
                                  filenameDisplay: event.target
                                    .value as PreferenceSettings["filenameDisplay"],
                                },
                              }))
                            }
                            className="h-12 w-full rounded-none border bg-white px-5"
                          >
                            <option value="show">Show</option>
                            <option value="hide">Hide</option>
                          </select>
                        </Field>
                        <Field>
                          <FieldLabel className="font-bold">
                            Search Engine Visibility
                          </FieldLabel>
                          <select
                            value={form.preferences.searchEngineVisibility}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                preferences: {
                                  ...current.preferences,
                                  searchEngineVisibility: event.target
                                    .value as PreferenceSettings["searchEngineVisibility"],
                                },
                              }))
                            }
                            className="h-12 w-full rounded-none border bg-white px-5"
                          >
                            <option value="homepage">Homepage Only</option>
                            <option value="all">All Public Pages</option>
                            <option value="hidden">Hidden</option>
                          </select>
                        </Field>
                        <Field>
                          <FieldLabel className="font-bold">
                            Sharpening Level
                          </FieldLabel>
                          <select
                            value={form.preferences.sharpeningLevel}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                preferences: {
                                  ...current.preferences,
                                  sharpeningLevel: event.target
                                    .value as PreferenceSettings["sharpeningLevel"],
                                },
                              }))
                            }
                            className="h-12 w-full rounded-none border bg-white px-5"
                          >
                            <option value="optimal">Optimal</option>
                            <option value="low">Low</option>
                            <option value="high">High</option>
                          </select>
                        </Field>
                        <SettingSwitch
                          label="RAW Photo Support"
                          checked={form.preferences.rawPhotoSupport}
                          onCheckedChange={(value) =>
                            setForm((current) => ({
                              ...current,
                              preferences: {
                                ...current.preferences,
                                rawPhotoSupport: value,
                              },
                            }))
                          }
                          text="Allow RAW files inside this gallery."
                        />
                        <Field>
                          <FieldLabel className="font-bold">
                            Terms of Service
                          </FieldLabel>
                          <Textarea
                            value={form.preferences.termsOfService}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                preferences: {
                                  ...current.preferences,
                                  termsOfService: event.target.value,
                                },
                              }))
                            }
                            className="min-h-32 rounded-none bg-white"
                          />
                        </Field>
                        <Field>
                          <FieldLabel className="font-bold">
                            Privacy Policy
                          </FieldLabel>
                          <Textarea
                            value={form.preferences.privacyPolicy}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                preferences: {
                                  ...current.preferences,
                                  privacyPolicy: event.target.value,
                                },
                              }))
                            }
                            className="min-h-32 rounded-none bg-white"
                          />
                        </Field>
                      </FieldGroup>
                    </div>
                  </FieldGroup>
                </>
              )}

              {activeSettingsPanel === "download" && (
                <PlanFeatureLock feature="downloads" label="Downloads">
                  <PresetDownloadPanel
                    download={form.download}
                    onChange={(download) =>
                      setForm((value) => ({
                        ...value,
                        download: { ...value.download, ...download },
                      }))
                    }
                  />
                </PlanFeatureLock>
              )}

              {activeSettingsPanel === "favorite" && (
                <PresetFavoritePanel
                  favorite={form.favorite}
                  hidePager
                  onBack={() => undefined}
                  onNext={() => undefined}
                  onChange={(favorite) =>
                    setForm((value) => ({
                      ...value,
                      favorite: { ...value.favorite, ...favorite },
                    }))
                  }
                />
              )}

              {activeSettingsPanel === "store" && (
                <CollectionStoreSettingsPanel
                  form={collectionStoreAdmin.form}
                  busy={collectionStoreAdmin.busy}
                  priceSheets={collectionStorePriceSheetsQuery.data?.data ?? []}
                  onChange={collectionStoreAdmin.patchForm}
                  onSave={collectionStoreAdmin.saveSettings}
                />
              )}

              {activeSettingsPanel !== "store" && (
                <Button
                  className="mt-8 h-11 rounded-none bg-[#6337d8] px-8 text-white"
                  disabled={updateCollection.isPending}
                  onClick={saveCollection}
                >
                  {updateCollection.isPending ? "Saving..." : "Save Settings"}
                </Button>
              )}
            </div>
          )}

          {activeTab === "settings" && activeSettingsPanel === "pin-access" && (
            <section className="min-w-0 p-6">
              <div className="mx-auto max-w-[760px] border bg-white p-6">
                <h2 className="text-2xl font-medium">PIN Access</h2>
                <p className="mt-2 text-sm text-[#666]">Require one gallery PIN before visitors can see this collection. PIN Access and Email Access cannot be enabled together.</p>
                <label className="mt-6 flex items-center justify-between border p-4">
                  <span><span className="block font-bold">Enable PIN Access</span><span className="mt-1 block text-sm text-[#777]">Visitors must enter the PIN before gallery content loads.</span></span>
                  <Switch checked={Boolean((collection.settings?.access as CollectionAccessSettings | undefined)?.pinEnabled)} onCheckedChange={async (pinEnabled) => {
                    const access = { ...((collection.settings?.access as CollectionAccessSettings | undefined) ?? {}), pinEnabled, pinCode: galleryPinDraft.trim() };
                    const general = { ...form.general, emailRegistration: pinEnabled ? false : form.general.emailRegistration };
                    setForm((value) => ({ ...value, general }));
                    await updateCollection.mutateAsync({ settings: { ...(collection.settings ?? {}), general, access } });
                    await collectionQuery.refetch();
                  }} />
                </label>
                <Field className="mt-6"><FieldLabel>Gallery PIN</FieldLabel><Input value={galleryPinDraft} onChange={(event) => setGalleryPinDraft(event.target.value.replace(/\s/g, "").slice(0, 32))} placeholder="Enter PIN" className="mt-2 h-11 rounded-none" /></Field>
                <Button className="mt-5 rounded-none bg-[#6337d8] text-white" disabled={!galleryPinDraft.trim() || updateCollection.isPending} onClick={async () => {
                  const access = { ...((collection.settings?.access as CollectionAccessSettings | undefined) ?? {}), pinEnabled: true, pinCode: galleryPinDraft.trim() };
                  const general = { ...form.general, emailRegistration: false };
                  setForm((value) => ({ ...value, general }));
                  await updateCollection.mutateAsync({ settings: { ...(collection.settings ?? {}), general, access } });
                  await collectionQuery.refetch(); toast.success("PIN access saved");
                }}>Save PIN</Button>
              </div>
            </section>
          )}

          {(activeTab === "download" ||
            (activeTab === "settings" && activeSettingsPanel === "email-access")) && (
            <CollectionActivityPanel
              loading={activityQuery.isLoading}
              favoriteLists={
                Array.isArray(activityQuery.data?.data?.favoriteLists)
                  ? activityQuery.data.data.favoriteLists
                  : []
              }
              downloads={
                Array.isArray(activityQuery.data?.data?.downloads)
                  ? activityQuery.data.data.downloads
                  : []
              }
              emailRegistrations={
                Array.isArray(activityQuery.data?.data?.emailRegistrations)
                  ? activityQuery.data.data.emailRegistrations
                  : []
              }
              privatePhotos={
                Array.isArray(activityQuery.data?.data?.privatePhotos)
                  ? activityQuery.data.data.privatePhotos
                  : []
              }
              orders={collectionOrders}
              collectionId={collection._id}
              collectionName={collection.name}
              collectionImages={images}
              publicLink={publicLink}
              activityPage={activeTab === "settings" ? "email" : activityPage}
              emailTemplates={emailTemplates}
              favoriteSettings={form.favorite}
              mailBranding={branding}
              accessSettings={
                (collection.settings?.access as
                  CollectionAccessSettings | undefined) ?? {}
              }
              emailAccessEnabled={Boolean(form.general.emailRegistration)}
              setEmailAccessEnabled={async (enabled) => {
                const general = { ...form.general, emailRegistration: enabled };
                const access = { ...((collection.settings?.access as CollectionAccessSettings | undefined) ?? {}), pinEnabled: enabled ? false : Boolean((collection.settings?.access as CollectionAccessSettings | undefined)?.pinEnabled) };
                setForm((value) => ({ ...value, general }));
                await updateCollection.mutateAsync({ settings: { ...(collection.settings ?? {}), general, access } });
                await collectionQuery.refetch();
              }}
              saveFavoriteSettings={async (favorite) => {
                const nextFavorite = { ...form.favorite, ...favorite };
                setForm((value) => ({ ...value, favorite: nextFavorite }));
                await updateCollection.mutateAsync({
                  settings: {
                    ...(collection.settings ?? {}),
                    general: form.general,
                    download: form.download,
                    favorite: nextFavorite,
                  },
                });
              }}
              saveAccessSettings={async (access) => {
                await updateCollection.mutateAsync({
                  settings: {
                    ...(collection.settings ?? {}),
                    general: form.general,
                    download: form.download,
                    favorite: form.favorite,
                    access,
                  },
                });
                await collectionQuery.refetch();
              }}
              deleteFavoriteInfo={
                activityActions.deleteFavoriteInfo.mutateAsync
              }
              deleteFavoriteImageInfo={
                activityActions.deleteFavoriteImageInfo.mutateAsync
              }
              updatePrivatePhotoRequest={
                activityActions.updatePrivatePhotoRequest.mutateAsync
              }
              deletePrivatePhotoRequest={
                activityActions.deletePrivatePhotoRequest.mutateAsync
              }
              copyFavoriteListToSet={(payload) => {
                if (!activityActions.copyFavoriteListToSet)
                  throw new Error("Copy to set is not available");
                return activityActions.copyFavoriteListToSet.mutateAsync(
                  payload,
                );
              }}
              copyFavoriteListToCollection={(payload) => {
                if (!activityActions.copyFavoriteListToCollection)
                  throw new Error("Copy to gallery is not available");
                return activityActions.copyFavoriteListToCollection.mutateAsync(
                  payload,
                );
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function CollectionDetailSkeleton() {
  return (
    <div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden px-4 py-5 md:px-6">
      <Skeleton className="mb-4 h-5 w-40 rounded-none" />
      <div className="flex flex-col gap-4 border-b pb-5 md:flex-row md:items-center md:justify-between">
        <div className="w-full max-w-[520px]">
          <Skeleton className="h-8 w-64 rounded-none" />
          <Skeleton className="mt-3 h-4 w-80 rounded-none" />
          <Skeleton className="mt-3 h-4 w-full rounded-none" />
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-10 w-24 rounded-none" />
          <Skeleton className="h-10 w-24 rounded-none" />
          <Skeleton className="h-10 w-32 rounded-none" />
        </div>
      </div>
      <div className="mt-6 grid min-h-0 flex-1 overflow-hidden border md:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="border-r bg-[#fafafa]">
          <Skeleton className="aspect-[1.45] w-full rounded-none" />
          <div className="grid grid-cols-3 border-b bg-white">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="m-4 h-6 rounded-none" />
            ))}
          </div>
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-10 rounded-none" />
            ))}
          </div>
        </aside>
        <section className="overflow-hidden p-5 md:p-6">
          <div className="mb-4 flex items-center justify-between">
            <Skeleton className="h-4 w-56 rounded-none" />
            <Skeleton className="h-9 w-32 rounded-none" />
          </div>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 24 }).map((_, index) => (
              <Skeleton
                key={index}
                className="aspect-square rounded-none bg-[#eeeeec]"
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function CollectionActivityPanel({
  loading,
  favoriteLists = [],
  downloads = [],
  emailRegistrations = [],
  privatePhotos = [],
  orders = [],
  collectionId,
  collectionName,
  collectionImages = [],
  publicLink,
  activityPage,
  emailTemplates = [],
  favoriteSettings,
  mailBranding,
  accessSettings = {},
  emailAccessEnabled,
  setEmailAccessEnabled,
  saveFavoriteSettings,
  saveAccessSettings,
  deleteFavoriteInfo,
  deleteFavoriteImageInfo,
  updatePrivatePhotoRequest,
  deletePrivatePhotoRequest,
  copyFavoriteListToSet,
  copyFavoriteListToCollection,
}: {
  loading: boolean;
  favoriteLists: CollectionFavoriteActivityRecord[];
  downloads: CollectionDownloadActivityRecord[];
  emailRegistrations: CollectionEmailRegistrationRecord[];
  privatePhotos: CollectionPrivatePhotoActivityRecord[];
  orders: StoreOrderRecord[];
  collectionId: string;
  collectionName: string;
  collectionImages: CollectionImageRecord[];
  publicLink: string;
  activityPage:
    "download" | "favorite" | "orders" | "email" | "contacts" | "private";
  emailTemplates: EmailTemplateItem[];
  favoriteSettings: PresetFavoriteSettings;
  mailBranding: BrandSettings;
  accessSettings: CollectionAccessSettings;
  emailAccessEnabled: boolean;
  setEmailAccessEnabled: (enabled: boolean) => Promise<void>;
  saveFavoriteSettings: (
    favorite: Partial<PresetFavoriteSettings>,
  ) => Promise<void>;
  saveAccessSettings: (access: CollectionAccessSettings) => Promise<void>;
  deleteFavoriteInfo: (favoriteUserId: string) => Promise<unknown>;
  deleteFavoriteImageInfo: (payload: {
    favoriteUserId: string;
    imageId: string;
  }) => Promise<unknown>;
  updatePrivatePhotoRequest: (payload: {
    privatePhotoId: string;
    status: "pending" | "approved" | "declined";
  }) => Promise<unknown>;
  deletePrivatePhotoRequest: (privatePhotoId: string) => Promise<unknown>;
  copyFavoriteListToSet: (payload: {
    favoriteUserId: string;
    name?: string;
  }) => Promise<unknown>;
  copyFavoriteListToCollection: (payload: {
    favoriteUserId: string;
    name?: string;
  }) => Promise<unknown>;
}) {
  const activityRouter = useRouter();
  const [editingList, setEditingList] =
    useState<CollectionFavoriteActivityRecord | null>(null);
  const [mailList, setMailList] =
    useState<CollectionFavoriteActivityRecord | null>(null);
  const [selectedMailTemplateId, setSelectedMailTemplateId] = useState("");
  const [exportJob, setExportJob] = useState<{
    title: string;
    percent: number;
    list?: CollectionFavoriteActivityRecord;
  } | null>(null);
  const [copyingListId, setCopyingListId] = useState("");
  const [favoriteLimitDraft, setFavoriteLimitDraft] = useState(
    favoriteSettings.maxFavorites,
  );
  const [favoriteDescriptionDraft, setFavoriteDescriptionDraft] = useState(
    favoriteSettings.description,
  );
  const [allowedEmailDraft, setAllowedEmailDraft] = useState(
    (accessSettings.allowedEmails ?? []).join("\n"),
  );
  const [emailEntryDraft, setEmailEntryDraft] = useState("");
  const [accessFilter, setAccessFilter] = useState<
    "all" | "allowed" | "requests"
  >("all");
  const accessRequests = accessSettings.requests ?? [];
  const downloadFavoritesCsv = (list?: CollectionFavoriteActivityRecord) => {
    const imageById = new Map(
      collectionImages.map((image) => [image._id, image] as const),
    );
    const sections = (list ? [list] : favoriteLists).map((item) => {
      const images = item.images?.length
        ? item.images
        : item.filenames.map((name) => ({ imageId: "", name, url: "" }));

      return [
        [
          `Collection: ${collectionName}`,
          `Favorite: ${item.name}`,
          `Email ${item.email}`,
        ]
          .map(csvCell)
          .join(",") + ",",
        'Name,Note,"Photo Set","Created at"',
        ...images.map((favoriteImage) => {
          const galleryImage = imageById.get(favoriteImage.imageId);
          return [
            csvCellWhenNeeded(favoriteImage.name),
            "",
            csvCell(galleryImage?.setName ?? ""),
            csvCellWhenNeeded(
              formatCsvDate(galleryImage?.createdAt ?? item.createdAt),
            ),
          ].join(",");
        }),
      ].join("\r\n");
    });

    downloadCsvContent(
      `${safeCsvName(collectionName)}-favorite-activity.csv`,
      sections.join("\r\n\r\n"),
    );
  };
  const downloadActivityCsv = () => {
    downloadCsv(
      `${safeCsvName(collectionName)}-download-activity.csv`,
      downloads.map((item) => ({
        email: item.email,
        filename: item.imageName || item.imageId || "Gallery download",
        downloadType: item.downloadType,
        count: item.count,
        dateCreated: formatActivityDate(item.createdAt),
        dateUpdated: formatActivityDate(item.updatedAt),
      })),
    );
  };
  const exportFavoriteList = (list?: CollectionFavoriteActivityRecord) => {
    const title = list ? `${list.name} export` : "Favorite export";
    setExportJob({ title, percent: 8, list });
    let percent = 8;
    const timer = window.setInterval(() => {
      percent = Math.min(100, percent + 14);
      setExportJob((job) => (job ? { ...job, percent } : null));
      if (percent >= 100) {
        window.clearInterval(timer);
        window.setTimeout(() => {
          downloadFavoritesCsv(list);
          setExportJob(null);
        }, 450);
      }
    }, 180);
  };
  const openDownloadPage = async (list?: CollectionFavoriteActivityRecord) => {
    const imageById = new Map(
      collectionImages.map((image) => [image._id, image] as const),
    );
    const imageByName = new Map(
      collectionImages
        .filter((image) => image.originalName)
        .map((image) => [image.originalName!.toLowerCase(), image] as const),
    );
    const favoriteEntries = list
      ? list.images?.length
        ? list.images
        : list.filenames.map((name) => ({ imageId: "", name, url: "" }))
      : [];
    const images = list
      ? favoriteEntries
          .map((favorite, index) => {
            const galleryImage =
              (favorite.imageId ? imageById.get(favorite.imageId) : undefined) ??
              imageByName.get(favorite.name.toLowerCase());
            const url = favorite.url || galleryImage?.url || "";
            if (!url) return null;
            return {
              url,
              name:
                favorite.name ||
                galleryImage?.originalName ||
                `favorite-${index + 1}`,
            };
          })
          .filter(
            (image): image is { url: string; name: string } => Boolean(image),
          )
      : collectionImages
          .filter((image) => image.url)
          .map((image, index) => ({
            url: image.url,
            name: image.originalName || `photo-${index + 1}`,
          }));
    if (!images.length) {
      toast.error(
        list ? "No favorite images to download" : "No gallery images to download",
      );
      return;
    }
    sessionStore.setItem(
      "gallerista-favorite-download",
      JSON.stringify({
        collectionName,
        listName: list?.name || "All photos",
        email: list?.email || "",
        images,
      }),
    );
    await flushBrowserStorage();
    activityRouter.push(`${window.location.pathname}/download`);
  };
  const copyFilenames = async (list: CollectionFavoriteActivityRecord) => {
    const lines = (
      list.images?.length
        ? list.images
        : list.filenames.map((name) => ({ name, imageId: "", url: "" }))
    ).map((image) => `${collectionName} - ${image.name || image.imageId}`);
    await navigator.clipboard.writeText(lines.join("\n"));
    toast.success("Filenames copied");
  };
  const openMailSender = (list: CollectionFavoriteActivityRecord) => {
    setMailList(list);
    setSelectedMailTemplateId(
      (current) => current || emailTemplates[0]?.id || "",
    );
  };
  const sendAsDownload = async () => {
    if (!mailList) return;
    const template =
      emailTemplates.find((item) => item.id === selectedMailTemplateId) ??
      emailTemplates[0];
    if (!template) return;
    const body = [
      template.message,
      "",
      `${template.buttonText || "Open Gallery"}: ${publicLink}`,
      "",
      template.footerText,
    ]
      .filter(Boolean)
      .join("\n");
    const logoUrl = imageSrc(
      mailBranding.logoUrl || mailBranding.brandImageUrl || "",
    );
    const logoAsset = emailInlineAsset(logoUrl, "gallery-logo");
    const coverAsset = emailInlineAsset(template.image || "", "gallery-cover");
    const useBrandColor = template.useBrandColor !== false;
    const html = buildGalleryEmailHtml({
      previewText: template.previewText,
      eyebrowText: template.eyebrowText || "Client Gallery",
      title: template.title || collectionName,
      message: template.message || "",
      buttonText: template.buttonText || "Open Gallery",
      buttonLink: publicLink,
      buttonColor: useBrandColor
        ? mailBranding.accentColor || template.buttonColor || "#1f2937"
        : template.buttonColor || "#1f2937",
      footerText: template.footerText || "",
      logoUrl: logoAsset.src,
      brandText: resolveTemplateStudioName(template, mailBranding.brandText),
      showBranding: template.showBranding !== false,
      showImage: template.showImage !== false,
      imageUrl: coverAsset.src,
      blockOrder: template.blockOrder?.length
        ? template.blockOrder
        : mailBranding.blockOrder,
      brandingPosition: mailBranding.brandingPosition,
    });
    await recordEmailUsage(1).then(value => { window.dispatchEvent(new Event("gallerista-billing-changed")); return value; });
    const result = await sendUniversalEmail({
      to: mailList.email,
      subject: template.subject || collectionName,
      text: body,
      html,
      senderName: resolveTemplateStudioName(template, mailBranding.brandText) || undefined,
      inlineImages: [logoAsset.inline, coverAsset.inline].filter(
        (item): item is NonNullable<typeof logoAsset.inline> => Boolean(item),
      ),
    }).catch(() => null);
    if (result?.sent) toast.success("Email sent by universal SMTP");
    sessionStore.setItem(
      "gallerista-mail-preview",
      JSON.stringify({
        to: mailList.email,
        collectionName,
        publicLink,
        template: { ...template, buttonLink: publicLink },
      }),
    );
    await flushBrowserStorage();
    activityRouter.push(`${window.location.pathname}/mail-preview`);
    setMailList(null);
  };
  useEffect(() => {
    setFavoriteLimitDraft(favoriteSettings.maxFavorites);
    setFavoriteDescriptionDraft(favoriteSettings.description);
  }, [favoriteSettings.description, favoriteSettings.maxFavorites]);
  useEffect(() => {
    setAllowedEmailDraft((accessSettings.allowedEmails ?? []).join("\n"));
  }, [accessSettings.allowedEmails]);
  const parseAccessEmails = (value: string) => [
    ...new Set(
      value
        .split(/[\s,;]+/)
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.includes("@")),
    ),
  ];
  const saveAllowedEmails = async (
    emails = parseAccessEmails(allowedEmailDraft),
  ) => {
    await saveAccessSettings({
      ...accessSettings,
      allowedEmails: emails,
      requests: accessRequests,
    });
    setAllowedEmailDraft(emails.join("\n"));
    toast.success("Email access saved");
  };
  const addAllowedEmails = async () => {
    const added = parseAccessEmails(emailEntryDraft);
    if (!added.length) {
      toast.error("Enter at least one valid email");
      return;
    }
    await saveAllowedEmails([
      ...new Set([...parseAccessEmails(allowedEmailDraft), ...added]),
    ]);
    setEmailEntryDraft("");
  };
  const importAccessFile = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const emails = [
      ...new Set([
        ...parseAccessEmails(allowedEmailDraft),
        ...parseAccessEmails(text),
      ]),
    ];
    await saveAllowedEmails(emails);
  };
  const updateAccessRequest = async (
    request: CollectionAccessRequest,
    status: "approved" | "declined",
  ) => {
    const email = request.email.trim().toLowerCase();
    const allowed =
      status === "approved"
        ? [...new Set([...parseAccessEmails(allowedEmailDraft), email])]
        : parseAccessEmails(allowedEmailDraft).filter((item) => item !== email);
    const requests = accessRequests.map((item) =>
      item.email === request.email
        ? { ...item, status, updatedAt: new Date().toISOString() }
        : item,
    );
    await saveAccessSettings({
      ...accessSettings,
      allowedEmails: allowed,
      requests,
    });
    setAllowedEmailDraft(allowed.join("\n"));
    toast.success(
      status === "approved" ? "Access approved" : "Access declined",
    );
  };
  const removeAllowedEmail = async (email: string) => {
    await saveAllowedEmails(
      parseAccessEmails(allowedEmailDraft).filter((item) => item !== email),
    );
  };
  const accessRows = useMemo(() => {
    const rows = new Map<
      string,
      { email: string; request?: CollectionAccessRequest }
    >();
    parseAccessEmails(allowedEmailDraft).forEach((email) =>
      rows.set(email, { email }),
    );
    accessRequests.forEach((request) => {
      const email = request.email.trim().toLowerCase();
      rows.set(email, { email, request });
    });
    return [...rows.values()].filter((row) => {
      if (accessFilter === "allowed")
        return parseAccessEmails(allowedEmailDraft).includes(row.email);
      if (accessFilter === "requests") return Boolean(row.request);
      return true;
    });
  }, [accessFilter, accessRequests, allowedEmailDraft]);
  const saveFavoriteListRules = async () => {
    try {
      await saveFavoriteSettings({
        maxFavorites: favoriteLimitDraft,
        description: favoriteDescriptionDraft,
      });
      toast.success("Favorite settings saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    }
  };
  const copyToSet = async (list: CollectionFavoriteActivityRecord) => {
    const name =
      (await promptAction("New set name", `${list.name} - ${list.email}`)) || "";
    if (!name.trim()) return;
    setCopyingListId(list.id);
    try {
      await copyFavoriteListToSet({ favoriteUserId: list.id, name });
      toast.success("Copied to new set");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Copy failed");
    } finally {
      setCopyingListId("");
    }
  };
  const copyToCollection = async (list: CollectionFavoriteActivityRecord) => {
    const name =
      (await promptAction("New gallery name", `${collectionName} - ${list.name}`)) ||
      "";
    if (!name.trim()) return;
    setCopyingListId(list.id);
    try {
      await copyFavoriteListToCollection({ favoriteUserId: list.id, name });
      toast.success("Copied to new gallery");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Copy failed");
    } finally {
      setCopyingListId("");
    }
  };
  const deleteFavoriteList = async (list: CollectionFavoriteActivityRecord) => {
    await deleteFavoriteInfo(list.id);
    setEditingList(null);
    toast.success("Favorite info deleted");
  };
  const deleteFavoriteImage = async (
    list: CollectionFavoriteActivityRecord,
    imageId: string,
  ) => {
    await deleteFavoriteImageInfo({ favoriteUserId: list.id, imageId });
    setEditingList((current) =>
      current
        ? {
            ...current,
            images: current.images?.filter(
              (image) => image.imageId !== imageId,
            ),
            filenames: current.filenames.filter(
              (_, index) => current.images?.[index]?.imageId !== imageId,
            ),
            photos: Math.max(0, current.photos - 1),
          }
        : current,
    );
    toast.success("Photo removed");
  };

  if (loading) {
    return (
      <div className="grid gap-8">
        <Skeleton className="h-8 w-56 rounded-none" />
        <Skeleton className="h-40 rounded-none" />
        <Skeleton className="h-40 rounded-none" />
      </div>
    );
  }

  if (exportJob) {
    return (
      <section className="flex min-h-[70dvh] items-center justify-center bg-[#f7fbfa] p-6">
        <div className="w-full max-w-[620px] border bg-white p-8 text-center shadow-[0_24px_80px_rgba(0,0,0,0.08)]">
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#6337d8]">
            Preparing export
          </p>
          <h2 className="mt-4 text-3xl font-medium">{collectionName}</h2>
          <p className="mt-2 text-sm text-[#666]">{exportJob.title}</p>
          <div className="mx-auto mt-10 flex size-40 items-center justify-center rounded-full border border-[#d9f4ef] bg-[#eefdfa]">
            <div className="flex size-28 animate-pulse items-center justify-center rounded-full bg-[#6337d8] text-3xl font-bold text-white">
              {exportJob.percent}%
            </div>
          </div>
          <div className="mt-10 h-3 overflow-hidden bg-[#e4f4f1]">
            <div
              className="h-full bg-[#6337d8] transition-all duration-300"
              style={{ width: `${exportJob.percent}%` }}
            />
          </div>
          <p className="mt-4 text-sm font-semibold text-[#667]">
            CSV will download when ready.
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="min-w-0">
        {activityPage === "email" ? (
          <div className="max-h-[calc(100dvh-220px)] min-h-[560px] overflow-y-auto pr-1">
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-white/95 py-3 backdrop-blur">
              <div>
                <h2 className="text-2xl font-medium">Email Access</h2>
                <p className="mt-2 text-sm text-[#666]">
                  Only listed or approved emails can open this gallery when Email Access is on. PIN Access will be turned off automatically.
                </p>
                <label className="mt-3 inline-flex items-center gap-3 text-sm font-bold">
                  <Switch checked={emailAccessEnabled} onCheckedChange={(enabled) => void setEmailAccessEnabled(enabled)} />
                  {emailAccessEnabled ? "Email Access On" : "Email Access Off"}
                </label>
              </div>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 border bg-white px-3 text-sm font-bold">
                <FileUp className="size-4" />
                Upload CSV/TXT
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="hidden"
                  onChange={(event) => {
                    void importAccessFile(event.target.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
            <section className="mt-5 border bg-white">
              <div className="border-b p-5">
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="access-emails">Add emails</FieldLabel>
                    <Textarea
                      id="access-emails"
                      value={emailEntryDraft}
                      onChange={(event) =>
                        setEmailEntryDraft(event.target.value)
                      }
                      className="min-h-24 rounded-none"
                      placeholder="client@example.com, family@example.com"
                    />
                  </Field>
                </FieldGroup>
                <div className="mt-3 flex justify-end">
                  <Button
                    className="h-10 rounded-none bg-[#6337d8] text-white"
                    onClick={() => void addAllowedEmails()}
                  >
                    Add emails
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
                <p className="text-sm font-bold">{accessRows.length} emails</p>
                <div className="flex gap-1" aria-label="Filter email access">
                  {(["all", "allowed", "requests"] as const).map((filter) => (
                    <Button
                      key={filter}
                      type="button"
                      size="sm"
                      variant={accessFilter === filter ? "default" : "ghost"}
                      className="rounded-none capitalize"
                      onClick={() => setAccessFilter(filter)}
                    >
                      {filter === "requests" ? "Access requests" : filter}
                    </Button>
                  ))}
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-5">Email</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Request note</TableHead>
                    <TableHead className="px-5 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accessRows.map(({ email, request }) => {
                    const isAllowed =
                      parseAccessEmails(allowedEmailDraft).includes(email);
                    return (
                      <TableRow key={email}>
                        <TableCell className="px-5 font-semibold">
                          {email}
                        </TableCell>
                        <TableCell className="capitalize">
                          {request?.status ||
                            (isAllowed ? "allowed" : "pending")}
                        </TableCell>
                        <TableCell className="max-w-80 whitespace-normal text-[#666]">
                          {request?.reason || "-"}
                        </TableCell>
                        <TableCell className="px-5">
                          <div className="flex justify-end gap-2">
                            {request && request.status !== "approved" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="rounded-none"
                                onClick={() =>
                                  void updateAccessRequest(request, "approved")
                                }
                              >
                                Approve
                              </Button>
                            )}
                            {request && request.status !== "declined" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="rounded-none text-red-600"
                                onClick={() =>
                                  void updateAccessRequest(request, "declined")
                                }
                              >
                                Decline
                              </Button>
                            )}
                            {isAllowed && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="rounded-none text-red-600"
                                onClick={() => void removeAllowedEmail(email)}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!accessRows.length && (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="h-28 text-center text-[#777]"
                      >
                        No emails in this view.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </section>
          </div>
        ) : activityPage === "contacts" ? (
          <CollectionRegistrationActivity
            mode="contacts"
            registrations={emailRegistrations}
            privatePhotos={privatePhotos}
            collectionName={collectionName}
          />
        ) : activityPage === "private" ? (
          <CollectionRegistrationActivity
            mode="private"
            registrations={emailRegistrations}
            privatePhotos={privatePhotos}
            collectionName={collectionName}
            updatePrivatePhotoRequest={updatePrivatePhotoRequest}
            deletePrivatePhotoRequest={deletePrivatePhotoRequest}
          />
        ) : activityPage === "download" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-medium">Download Activity</h2>
              <Button
                variant="outline"
                className="h-9 rounded-none"
                disabled={!downloads.length}
                onClick={downloadActivityCsv}
              >
                <Download data-icon="inline-start" />
                Download all CSV
              </Button>
            </div>
            <div className="mt-7 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b text-xs font-bold uppercase text-[#777]">
                  <tr>
                    <th className="px-1 py-3">Email</th>
                    <th className="px-1 py-3">File</th>
                    <th className="px-1 py-3">Type</th>
                    <th className="px-1 py-3">Count</th>
                    <th className="px-1 py-3">Date Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {downloads.map((item) => (
                    <tr key={item._id} className="border-b">
                      <td className="px-1 py-5 font-semibold">{item.email}</td>
                      <td className="px-1 py-5">
                        {item.imageName || item.imageId || "Gallery download"}
                      </td>
                      <td className="px-1 py-5 capitalize">
                        {item.downloadType}
                      </td>
                      <td className="px-1 py-5">{item.count}</td>
                      <td className="px-1 py-5">
                        {formatActivityDate(item.updatedAt)}
                      </td>
                    </tr>
                  ))}
                  {!downloads.length && (
                    <tr>
                      <td
                        className="px-1 py-10 text-center text-[#777]"
                        colSpan={5}
                      >
                        No downloads yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : activityPage === "orders" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-medium">Store Orders</h2>
              <p className="text-sm text-[#666]">
                {orders.length} order{orders.length === 1 ? "" : "s"} for this
                collection
              </p>
            </div>
            <div className="mt-7 overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b text-xs font-bold uppercase text-[#777]">
                  <tr>
                    <th className="px-1 py-3">Order</th>
                    <th className="px-1 py-3">Customer</th>
                    <th className="px-1 py-3">Items</th>
                    <th className="px-1 py-3">Total</th>
                    <th className="px-1 py-3">Status</th>
                    <th className="px-1 py-3">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order._id} className="border-b">
                      <td className="px-1 py-5 font-semibold">
                        {order.orderNumber}
                      </td>
                      <td className="px-1 py-5">
                        {order.customer?.name || order.customer?.email || "-"}
                      </td>
                      <td className="px-1 py-5">{order.items?.length ?? 0}</td>
                      <td className="px-1 py-5">{money(order.total, "EUR")}</td>
                      <td className="px-1 py-5 capitalize">{order.status}</td>
                      <td className="px-1 py-5">
                        {formatActivityDate(order.createdAt)}
                      </td>
                    </tr>
                  ))}
                  {!orders.length && (
                    <tr>
                      <td
                        className="px-1 py-10 text-center text-[#777]"
                        colSpan={6}
                      >
                        No store orders yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-medium">Favorite Activity</h2>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  className="inline-flex h-9 items-center gap-2 border bg-white px-3 text-sm font-bold text-[#111] disabled:opacity-50"
                  type="button"
                  onClick={() => openDownloadPage()}
                  disabled={!collectionImages.length}
                >
                  <Download className="size-4" />
                  Download all
                </button>
                <button
                  className="inline-flex h-9 items-center gap-2 border bg-white px-3 text-sm font-bold text-[#6337d8] disabled:opacity-50"
                  type="button"
                  onClick={() => exportFavoriteList()}
                  disabled={!favoriteLists.length}
                >
                  <FileUp className="size-4" />
                  Export CSV
                </button>
                <button
                  className="inline-flex h-9 items-center gap-2 text-sm font-bold text-[#777]"
                  type="button"
                >
                  <ListFilter className="size-4" />
                  Sort by email
                </button>
                <span className="h-5 w-px bg-[#ddd]" />
                <button
                  className="inline-flex items-center gap-2 text-sm font-bold text-[#6337d8]"
                  type="button"
                >
                  <PlusCircle className="size-4" />
                  New Favorite List
                </button>
              </div>
            </div>
            <div className="mt-7 overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b text-xs font-bold uppercase text-[#777]">
                  <tr>
                    <th className="px-1 py-3">Email</th>
                    <th className="px-1 py-3">Favorite List</th>
                    <th className="px-1 py-3">Photos</th>
                    <th className="px-1 py-3">Date Created</th>
                    <th className="px-1 py-3">Date Updated</th>
                    <th className="px-1 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {favoriteLists.map((item) => (
                    <tr key={item.id} className="border-b">
                      <td className="px-1 py-5 font-semibold">{item.email}</td>
                      <td className="px-1 py-5">
                        <span className="inline-flex items-center gap-3">
                          <span className="flex size-12 items-center justify-center bg-[#f3f3f3] text-[#888]">
                            <Images className="size-4" />
                          </span>
                          <span className="font-bold">{item.name}</span>
                        </span>
                      </td>
                      <td className="px-1 py-5">{item.photos}</td>
                      <td className="px-1 py-5">
                        {formatActivityDate(item.createdAt)}
                      </td>
                      <td className="px-1 py-5">
                        {formatActivityDate(item.updatedAt)}
                      </td>
                      <td className="px-1 py-5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            className="h-8 rounded-none px-2 text-xs"
                            onClick={() => setEditingList(item)}
                          >
                            Edit List
                          </Button>
                          <Button asChild variant="outline" className="h-8 rounded-none px-2 text-xs text-[#6337d8]">
                            <Link href={`/dashboard/client-gallery/album-design?collectionId=${encodeURIComponent(collectionId)}&favoriteUserId=${encodeURIComponent(item.id)}`}>
                              <BookOpen className="size-3.5" /> Design album
                            </Link>
                          </Button>
                          <Button
                            variant="outline"
                            className="h-8 rounded-none px-2 text-xs"
                            onClick={() => openDownloadPage(item)}
                          >
                            Download favorites
                          </Button>
                          <Button
                            variant="outline"
                            className="h-8 rounded-none px-2 text-xs"
                            onClick={() => openMailSender(item)}
                          >
                            Send
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                className="h-8 rounded-none px-2"
                                aria-label="Favorite list actions"
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="w-60 rounded-none p-3 shadow-[0_18px_35px_rgba(0,0,0,0.12)]"
                            >
                              <DropdownMenuGroup>
                                <DropdownMenuItem
                                  onClick={() => void copyFilenames(item)}
                                >
                                  <Copy className="size-4" /> Copy filenames
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => void copyToSet(item)}
                                  disabled={copyingListId === item.id}
                                >
                                  <Images className="size-4" /> Copy to new set
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => void copyToCollection(item)}
                                  disabled={copyingListId === item.id}
                                >
                                  <Package className="size-4" /> Copy to new
                                  collection
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => setEditingList(item)}
                                >
                                  <Wrench className="size-4" /> Edit List
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() =>
                                    window.open(
                                      publicLink,
                                      "_blank",
                                      "noopener,noreferrer",
                                    )
                                  }
                                >
                                  <Eye className="size-4" /> View in Gallery
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => openDownloadPage(item)}
                                >
                                  <Download className="size-4" /> Download favorites
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => exportFavoriteList(item)}
                                >
                                  <FileUp className="size-4" /> Export CSV
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => openMailSender(item)}
                                >
                                  <Mail className="size-4" /> Send as download
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => void deleteFavoriteList(item)}
                                >
                                  <Trash2 className="size-4" /> Delete info
                                </DropdownMenuItem>
                              </DropdownMenuGroup>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!favoriteLists.length && (
                    <tr>
                      <td
                        className="px-1 py-10 text-center text-[#777]"
                        colSpan={6}
                      >
                        No favorites yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <Dialog
        open={Boolean(editingList)}
        onOpenChange={(open) => !open && setEditingList(null)}
      >
        <DialogContent className="rounded-none sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>Edit Favorite List</DialogTitle>
            <DialogDescription>
              Remove favorite files or delete this visitor info.
            </DialogDescription>
          </DialogHeader>
          {editingList && (
            <div className="grid gap-5">
              <div className="grid gap-1 text-sm">
                <span className="font-bold">{editingList.email}</span>
                <span className="text-[#777]">
                  {editingList.photos} photos in {editingList.name}
                </span>
              </div>
              <div className="grid gap-4 border bg-[#fafafa] p-4">
                <Field>
                  <FieldLabel>Max Favorites</FieldLabel>
                  <Input
                    type="number"
                    min="0"
                    value={favoriteLimitDraft}
                    onChange={(event) =>
                      setFavoriteLimitDraft(event.target.value)
                    }
                    placeholder="Unlimited"
                    className="h-11 rounded-none bg-white"
                  />
                </Field>
                <Field>
                  <FieldLabel>Description</FieldLabel>
                  <Textarea
                    value={favoriteDescriptionDraft}
                    onChange={(event) =>
                      setFavoriteDescriptionDraft(event.target.value)
                    }
                    className="min-h-24 rounded-none bg-white"
                    placeholder="Shown on public gallery favorite area."
                  />
                </Field>
                <Button
                  className="h-10 w-fit rounded-none bg-[#6337d8] text-white"
                  onClick={() => void saveFavoriteListRules()}
                >
                  Save Favorite Rules
                </Button>
              </div>
              <div className="max-h-[320px] overflow-y-auto border">
                {(editingList.images?.length
                  ? editingList.images
                  : editingList.filenames.map((name) => ({
                      imageId: name,
                      name,
                      url: "",
                    }))
                ).map((image) => (
                  <div
                    key={image.imageId || image.name}
                    className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0"
                  >
                    <span className="min-w-0 truncate text-sm">
                      {collectionName} - {image.name}
                    </span>
                    {image.imageId.match(/^[a-f\d]{24}$/i) && (
                      <Button
                        variant="outline"
                        className="h-8 rounded-none px-3 text-xs"
                        onClick={() =>
                          void deleteFavoriteImage(editingList, image.imageId)
                        }
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                ))}
                {!editingList.filenames.length && (
                  <p className="px-4 py-8 text-center text-sm text-[#777]">
                    No favorite files.
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  className="rounded-none"
                  onClick={() => setEditingList(null)}
                >
                  Close
                </Button>
                <Button
                  className="rounded-none bg-red-600 text-white hover:bg-red-700"
                  onClick={() => void deleteFavoriteList(editingList)}
                >
                  Delete info
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(mailList)}
        onOpenChange={(open) => !open && setMailList(null)}
      >
        <DialogContent className="rounded-none sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>Send as download</DialogTitle>
            <DialogDescription>
              Choose a saved template. Button URL becomes this gallery link.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>To</FieldLabel>
              <Input
                value={mailList?.email ?? ""}
                readOnly
                className="h-11 rounded-none bg-white"
              />
            </Field>
            <Field>
              <FieldLabel>Email Template</FieldLabel>
              <select
                value={selectedMailTemplateId}
                onChange={(event) =>
                  setSelectedMailTemplateId(event.target.value)
                }
                className="h-11 rounded-none border bg-white px-3 text-sm"
              >
                {emailTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name || template.subject || "Untitled Template"}
                  </option>
                ))}
                {!emailTemplates.length && (
                  <option value="">No templates</option>
                )}
              </select>
            </Field>
            <Field>
              <FieldLabel>Button URL</FieldLabel>
              <Input
                value={publicLink}
                readOnly
                className="h-11 rounded-none bg-white"
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-none"
              onClick={() => setMailList(null)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-none bg-[#6337d8] text-white"
              disabled={!emailTemplates.length}
              onClick={() => void sendAsDownload()}
            >
              Use Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CollectionImagesSkeleton() {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-4">
        <Skeleton className="h-4 w-64 rounded-none" />
        <Skeleton className="h-9 w-32 rounded-none" />
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 24 }).map((_, index) => (
          <Skeleton
            key={index}
            className="aspect-square rounded-none bg-[#eeeeec]"
          />
        ))}
      </div>
    </div>
  );
}

function DashboardImageWithSkeleton({
  src,
  fallbackSrc,
  srcSet,
  sizes,
  alt,
  className,
  placeholder,
  watermark,
  fallbackWatermarked = false,
  priority = false,
}: {
  src: string;
  fallbackSrc?: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  className?: string;
  placeholder?: string;
  watermark?: CollectionImageRecord["watermark"];
  fallbackWatermarked?: boolean;
  priority?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [currentSrc, setCurrentSrc] = useState(src);
  const [useSrcSet, setUseSrcSet] = useState(Boolean(srcSet));
  const [fallbackActive, setFallbackActive] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setLoaded(false);
    setCurrentSrc(src);
    setUseSrcSet(Boolean(srcSet));
    setFallbackActive(false);
  }, [src, srcSet]);

  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
  }, [currentSrc, useSrcSet]);

  useEffect(() => {
    if (
      !priority ||
      loaded ||
      fallbackActive ||
      !fallbackSrc ||
      currentSrc === fallbackSrc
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
  }, [currentSrc, fallbackActive, fallbackSrc, loaded, priority]);

  return (
    <span
      className="relative block h-full w-full overflow-hidden bg-[#f3f3f1]"
      aria-busy={!loaded}
    >
      {placeholder && !loaded && (
        <img
          src={placeholder}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl"
        />
      )}
      {!placeholder && !loaded && (
        <Skeleton
          className="absolute inset-0 h-full w-full rounded-none bg-[#e8e8e5]"
          aria-hidden="true"
        />
      )}
      <img
        ref={imageRef}
        key={`${currentSrc}|${useSrcSet ? "responsive" : "single"}`}
        src={currentSrc}
        srcSet={useSrcSet ? srcSet : undefined}
        sizes={useSrcSet ? sizes : undefined}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          if (useSrcSet && srcSet) {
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
          "block transition-[opacity,transform] duration-300 ease-out",
          loaded ? "scale-100 opacity-100" : "scale-[1.015] opacity-0",
        )}
      />
      {fallbackActive && loaded && watermark && !fallbackWatermarked && (
        <ImageWatermarkOverlay watermark={watermark} />
      )}
    </span>
  );
}

const collectionDefaultDesign: PresetDesignSettings = {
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

const collectionDefaultGeneral: PresetGeneralSettings = {
  collectionTags: "",
  photoSets: "Featured",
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

function collectionPreferencesFromGlobal(
  preferences?: Partial<PreferenceSettings>,
): PreferenceSettings {
  return {
    ...defaultPreferenceSettings,
    ...(preferences ?? {}),
    defaultLanguage: normalizeGalleryLanguage(preferences?.defaultLanguage),
  };
}

const collectionDefaultDownload: PresetDownloadSettings = {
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

const collectionDefaultFavorite: PresetFavoriteSettings = {
  favoritePhotos: true,
  favoriteNotes: true,
  maxFavorites: "",
  description: "",
  autoShareToPrintShop: false,
  printShopEmail: "",
};

const collectionDefaultStore: PresetStoreSettings = {
  storeStatus: false,
  priceSheet: "",
  productPreview: false,
};

type CollectionAccessRequest = {
  id?: string;
  email: string;
  reason?: string;
  status?: "pending" | "approved" | "declined";
  createdAt?: string;
  updatedAt?: string;
};

type CollectionAccessSettings = {
  allowedEmails?: string[];
  requests?: CollectionAccessRequest[];
  pinEnabled?: boolean;
  pinCode?: string;
};

type CollectionFormState = {
  name: string;
  slug: string;
  presetId: string;
  coverImage: string;
  expiresAt: string;
  clientEmails: string;
  showOnHomepage: boolean;
  homepageSiteIds: string[];
  sets: NonNullable<CollectionRecord["sets"]>;
  design: PresetDesignSettings;
  general: PresetGeneralSettings;
  download: PresetDownloadSettings;
  favorite: PresetFavoriteSettings;
  store: PresetStoreSettings;
  preferences: PreferenceSettings;
};

function coverTextOrDefault(value: string | undefined, fallback: string) {
  return value &&
    ![
      "Avery Studio",
      "Sarah & Daniel",
      "June 14, 2026",
      "View Gallery",
    ].includes(value)
    ? value
    : fallback;
}

function collectionForm(
  collection?: CollectionRecord,
  globalPreferences?: Partial<PreferenceSettings>,
  studioName = "Your Studio",
): CollectionFormState {
  const preferenceDefaults = collectionPreferencesFromGlobal(globalPreferences);
  const savedDesign = (collection?.design ??
    {}) as Partial<PresetDesignSettings>;
  const eventLabel = collection?.eventDate
    ? formatDate(collection.eventDate)
    : "";
  const design = {
    ...collectionDefaultDesign,
    ...savedDesign,
    coverSmallTitle: resolveCoverSmallTitle(savedDesign.coverSmallTitle, studioName),
    coverTitle: coverTextOrDefault(
      savedDesign.coverTitle,
      collection?.name ?? collectionDefaultDesign.coverTitle,
    ),
    coverDate: coverTextOrDefault(
      savedDesign.coverDate,
      eventLabel || collectionDefaultDesign.coverDate,
    ),
    coverButtonText: coverTextOrDefault(
      savedDesign.coverButtonText,
      "View Gallery",
    ),
  } as PresetDesignSettings;

  return {
    name: collection?.name ?? "",
    slug: collection?.slug ?? "",
    presetId: collection?.presetId ?? "",
    coverImage: collection?.coverImage ?? "",
    expiresAt: collection?.expiresAt ? collection.expiresAt.slice(0, 10) : "",
    clientEmails: (collection?.clientEmails ?? []).join(", "),
    showOnHomepage: collection?.showOnHomepage !== false,
    homepageSiteIds: collection?.homepageSiteIds?.length
      ? collection.homepageSiteIds
      : ["main"],
    sets: collection?.sets?.length
      ? collection.sets
      : [{ id: "highlights", name: "Featured" }],
    design,
    general: {
      ...collectionDefaultGeneral,
      collectionTags:
        collection?.tags?.join(", ") ?? collectionDefaultGeneral.collectionTags,
      defaultWatermark:
        collection?.watermarkId ?? collectionDefaultGeneral.defaultWatermark,
      ...((collection?.settings?.general as
        Partial<PresetGeneralSettings> | undefined) ?? {}),
      // Sets are authoritative. Never let an old duplicated photoSets string
      // silently rename or reorder them when unrelated gallery settings are saved.
      photoSets: (collection?.sets?.length
        ? collection.sets
        : [{ id: "highlights", name: "Featured" }]
      )
        .map((set) => set.name)
        .join(", "),
      language: normalizeGalleryLanguage(
        collection?.settings?.general?.language ??
          preferenceDefaults.defaultLanguage,
      ),
    },
    download: {
      ...collectionDefaultDownload,
      ...((collection?.settings?.download as
        Partial<PresetDownloadSettings> | undefined) ?? {}),
    },
    favorite: {
      ...collectionDefaultFavorite,
      ...((collection?.settings?.favorite as
        Partial<PresetFavoriteSettings> | undefined) ?? {}),
    },
    store: {
      ...collectionDefaultStore,
      ...((collection?.settings?.store as
        Partial<PresetStoreSettings> | undefined) ?? {}),
    },
    preferences: {
      ...preferenceDefaults,
      ...((collection?.settings?.preferences as
        Partial<PreferenceSettings> | undefined) ?? {}),
    },
  };
}

function collectionFormKey(form: CollectionFormState) {
  return JSON.stringify(form);
}

const metadataGroups = [
  {
    title: "Reference",
    items: [
      ["itemNumber", "Item Number"],
      ["date", "Uploaded Date"],
      ["eventDate", "Event Date"],
      ["genre", "Genre"],
      ["credit", "Credit"],
      ["photographer", "Photographer"],
      ["source", "Source"],
      ["copyright", "Copyright"],
      ["cityCountry", "City, Country"],
      ["size", "Size"],
      ["transmissionRef", "Transmission Ref."],
    ],
  },
  {
    title: "Title & Description",
    items: [
      ["fileTitle", "File Title"],
      ["title", "Title"],
      ["objectName", "Object Name"],
      ["headline", "Headline"],
      ["caption", "AI Caption"],
      ["keywords", "Keywords"],
    ],
  },
  {
    title: "Location",
    items: [
      ["city", "City"],
      ["state", "State / Province"],
      ["country", "Country"],
      ["countryCode", "Country Code"],
      ["location", "Location"],
      ["gps", "GPS"],
    ],
  },
  {
    title: "Camera Settings",
    items: [
      ["camera", "Camera"],
      ["make", "Make"],
      ["model", "Model"],
      ["lens", "Lens"],
      ["focalLength", "Focal Length"],
      ["focalLength35mm", "35mm Focal Length"],
      ["shutterSpeed", "Shutter Speed"],
      ["aperture", "Aperture"],
      ["iso", "ISO"],
      ["flash", "Flash"],
      ["meteringMode", "Metering Mode"],
      ["exposureMode", "Exposure Mode"],
      ["exposureProgram", "Exposure Program"],
      ["whiteBalance", "White Balance"],
    ],
  },
  {
    title: "File Metadata",
    items: [
      ["filename", "Filename"],
      ["dateTaken", "Date Taken"],
      ["artist", "Artist"],
      ["software", "Software"],
      ["orientation", "Orientation"],
      ["width", "Width"],
      ["height", "Height"],
      ["format", "Format"],
      ["colorSpace", "Color Space"],
      ["rating", "Rating"],
      ["colorLabel", "Color Label"],
    ],
  },
] as const;

function MetadataPanel({ image }: { image?: CollectionImageRecord }) {
  const metadataQuery = useImageMetadata(image?.collectionId, image?._id);
  const currentImage = metadataQuery.data?.data ?? image;
  const metadata = currentImage?.metadata ?? {};
  const aiStatus = String(metadata.ai?.status ?? "");
  const aiPending = aiStatus === "queued" || aiStatus === "processing";
  const aiFailed = aiStatus === "failed";
  const aiSkipped = aiStatus === "skipped";
  const aiReason = String(metadata.ai?.reason ?? "");
  const aiSkipMessage =
    aiReason === "limit_reached"
      ? "Monthly AI metadata allowance reached for the current plan."
      : aiReason === "not_in_plan"
        ? "AI image metadata is not enabled on the current plan."
        : "AI metadata was skipped for this image.";

  return (
    <aside className="overflow-hidden border bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b bg-[#fbfbfb] px-5 py-4">
        <div>
          <p className="text-sm font-bold">Image Metadata</p>
          <p className="mt-1 text-xs text-[#777]">
            EXIF, IPTC/XMP, account defaults, and AI-enriched fields.
          </p>
        </div>
        {aiStatus && (
          <span
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold capitalize",
              aiPending
                ? "bg-[#f3efff] text-[#6337d8]"
                : aiFailed
                  ? "bg-red-50 text-red-700"
                  : aiSkipped
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700",
            )}
          >
            {aiPending && <Loader2 className="size-3.5 animate-spin" />}
            AI {aiStatus}
          </span>
        )}
      </div>

      {aiPending && (
        <div className="border-b border-[#e8e1fb] bg-[#f8f5ff] px-5 py-3 text-xs leading-5 text-[#5f45a6]">
          Title and caption are being generated slowly in the background.
          This modal refreshes only while it is open, so the rest of the dashboard stays quiet.
        </div>
      )}
      {aiFailed && (
        <div className="border-b border-red-100 bg-red-50 px-5 py-3 text-xs leading-5 text-red-700">
          AI enrichment could not finish, but all embedded and account metadata below is still available.
        </div>
      )}
      {aiSkipped && (
        <div className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-xs leading-5 text-amber-800">
          {aiSkipMessage}
        </div>
      )}

      <div className="divide-y">
        {metadataGroups.map((group) => {
          const relevantItems = group.items.filter(([key]) =>
            Boolean(formatMetadataValue(key, metadata[key])),
          );
          if (!relevantItems.length) return null;
          return (
            <section key={group.title} className="px-5 py-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#777]">
                {group.title}
              </p>
              <div className="mt-3 divide-y border-y border-[#ececec]">
                {relevantItems.map(([key, label]) => {
                  const value = formatMetadataValue(key, metadata[key]);
                  return (
                    <div
                      key={key}
                      className="grid gap-1 py-3 text-sm sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-5"
                    >
                      <span className="font-semibold text-[#666]">{label}</span>
                      <span className="break-words text-[#222]" title={value || label}>
                        {value}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {!metadataGroups.some((group) =>
        group.items.some(([key]) => Boolean(formatMetadataValue(key, metadata[key]))),
      ) && (
        <p className="px-5 py-8 text-sm text-[#777]">
          Metadata has not been populated for this image yet.
        </p>
      )}
    </aside>
  );
}

function PhotoMenuItem({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: typeof Eye;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="flex h-10 w-full items-center gap-3 px-3 text-left text-[#222] hover:bg-[#f6f6f6] disabled:cursor-not-allowed disabled:opacity-45"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-4" />
      {label}
    </button>
  );
}

function formatMetadataValue(key: string, value: unknown) {
  const raw = formatMetaValue(value);
  if (!raw) return "";
  if (["date", "eventDate", "dateTaken"].includes(key)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: key === "date" ? "short" : undefined,
      }).format(parsed);
    }
  }
  return raw;
}

function formatMetaValue(value: unknown) {
  if (value === undefined || value === null || value === "") return "";
  if (Array.isArray(value)) return value.filter(Boolean).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (object.latitude !== undefined && object.longitude !== undefined) {
      const altitude = object.altitude !== undefined ? `, ${object.altitude} m` : "";
      return `${object.latitude}, ${object.longitude}${altitude}`;
    }
    return JSON.stringify(value);
  }
  return String(value);
}

function imagePixelSize(image: CollectionImageRecord) {
  const width = Number(image.width ?? image.metadata?.width);
  const height = Number(image.height ?? image.metadata?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return "";
  }
  return `${Math.round(width)} × ${Math.round(height)} px`;
}

function titleCase(value: string) {
  return value
    .replaceAll("-", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value?: string) {
  if (!value) return "No date";
  try {
    return format(parseISO(value), "PPP");
  } catch {
    return value;
  }
}

function parseDisplayDate(value?: string) {
  if (!value) return undefined;
  const formats = [
    "PPP",
    "MMMM do, yyyy",
    "MMMM d, yyyy",
    "MMM d, yyyy",
    "yyyy-MM-dd",
  ];
  for (const pattern of formats) {
    const date =
      pattern === "yyyy-MM-dd"
        ? parseISO(value)
        : parse(value, pattern, new Date());
    if (isValid(date)) return date;
  }
  return undefined;
}

function formatActivityDate(value?: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatCsvDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
}

function publicCollectionPath(collection: CollectionRecord) {
  return `/collection/${encodeURIComponent(collection.name)}/${encodeURIComponent(collection.slug ?? collection._id)}`;
}

function safeCsvName(value: string) {
  return (
    value
      .replace(/[^a-z0-9-_]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "collection"
  );
}

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  const headers = rows[0] ? Object.keys(rows[0]) : ["email"];
  const csv = [
    headers.join(","),
    ...rows.map((row) =>
      headers.map((header) => csvCell(row[header])).join(","),
    ),
  ].join("\n");
  downloadCsvContent(filename, csv);
}

function downloadCsvContent(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function csvCellWhenNeeded(value: unknown) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? csvCell(text) : text;
}

function collectionImageCaption(image?: CollectionImageRecord | null) {
  return (
    image?.metadata?.caption ||
    image?.metadata?.description ||
    image?.metadata?.title ||
    image?.originalName ||
    image?.metadata?.filename ||
    "Photo"
  );
}

function imageSrc(url?: string) {
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  return url.startsWith("/") ? `${baseUrl}${url}` : url;
}

function warmImageCache(url?: string) {
  if (typeof window === "undefined") return;
  const src = imageSrc(url);
  if (!src) return;
  const image = new Image();
  image.decoding = "async";
  image.fetchPriority = "high";
  image.src = src;
}

function collectionImageSrcSet(image?: CollectionImageRecord | null) {
  if (!image?.responsive) return undefined;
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

function GetStartedPanel({
  active,
  onStart,
}: {
  active: (typeof dashboardCopy)[DashboardSection];
  onStart: () => void;
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <p className="text-sm text-[#777]">{active.eyebrow}</p>
      <h1 className="mt-4 max-w-[760px] text-3xl font-medium leading-tight tracking-normal md:text-[28px]">
        {active.heading}
      </h1>
      <Button
        className="mt-6 h-10 rounded-none bg-[#6337d8] px-7 text-sm font-bold text-white hover:bg-[#542bc2]"
        onClick={onStart}
      >
        {active.cta}
      </Button>

      <div
        className={cn(
          "mt-8 w-full max-w-[686px] p-4 sm:p-8 md:mt-8 md:p-12",
          active.bg,
        )}
      >
        <GalleryPreview active={active} />
      </div>
    </div>
  );
}

function GalleryPreview({
  active,
}: {
  active: (typeof dashboardCopy)[DashboardSection];
}) {
  return (
    <div className="relative mx-auto aspect-[1.18] max-w-[555px]">
      <div className="absolute left-0 top-10 h-[78%] w-[82%] bg-white/45 shadow-sm" />
      <div className="absolute left-3 top-6 h-[86%] w-[90%] bg-white/65 shadow-sm sm:left-5" />
      <div className="absolute inset-x-3 top-0 overflow-hidden bg-white shadow-[0_8px_18px_rgba(0,0,0,0.08)] sm:inset-x-10">
        <div className="flex h-3 items-center gap-1 bg-[#f5f5f5] px-3">
          <span className="size-1 rounded-full bg-[#d8d8d8]" />
          <span className="size-1 rounded-full bg-[#d8d8d8]" />
          <span className="size-1 rounded-full bg-[#d8d8d8]" />
        </div>
        <div className="relative h-[190px] sm:h-[270px] md:h-[280px]">
          <img
            src={active.image}
            alt={active.hero}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/10 text-white">
            <p className="text-xl font-bold tracking-wide">{active.hero}</p>
            <span className="mt-3 h-7 w-24 border border-white/85" />
          </div>
        </div>
        <div className="p-3 text-left">
          <p className="text-[9px] font-bold">{active.hero}</p>
          <p className="text-[7px] tracking-wide text-[#777]">
            AVERY WOODWARD PHOTOGRAPHY
          </p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {[
              "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=300&q=80",
              "https://images.unsplash.com/photo-1508808787069-421e7986016e?auto=format&fit=crop&w=300&q=80",
              "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=300&q=80",
              active.image,
            ].map((src) => (
              <img
                key={src}
                src={src}
                alt=""
                className="aspect-square w-full object-cover"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CollectionWizard() {
  const {
    wizardStep,
    collectionName,
    eventDate,
    photos,
    coverDesign,
    setWizardStep,
    setCollectionName,
    setEventDate,
    addSamplePhotos,
    setCoverDesign,
    resetWizard,
  } = useDashboardStore();
  const selectedEventDate = eventDate ? parseISO(eventDate) : undefined;

  if (wizardStep === 1) {
    return (
      <div className="mx-auto max-w-[686px]">
        <p className="text-sm text-[#777]">Step 1 of 3</p>
        <h1 className="mt-4 text-[28px] font-medium">Pick a name and date</h1>
        <div className="mt-8 bg-[#fafafa] p-5 sm:p-8 md:p-12">
          <FieldGroup className="gap-12">
            <Field>
              <FieldLabel htmlFor="collection-name" className="font-bold">
                Gallery Name
              </FieldLabel>
              <Input
                id="collection-name"
                value={collectionName}
                onChange={(event) => setCollectionName(event.target.value)}
                placeholder="e.g. Jessie & Ryan"
                className="h-12 rounded-none bg-white px-5"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-date" className="font-bold">
                Event Date
              </FieldLabel>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    id="event-date"
                    variant="outline"
                    className={cn(
                      "h-12 justify-between rounded-none bg-white px-5 text-left font-normal",
                      !eventDate && "text-[#777]",
                    )}
                  >
                    {selectedEventDate
                      ? format(selectedEventDate, "PPP")
                      : "Select a date (optional)"}
                    <CalendarIcon data-icon="inline-end" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-auto rounded-none p-0"
                  align="start"
                >
                  <Calendar
                    mode="single"
                    selected={selectedEventDate}
                    onSelect={(date) =>
                      setEventDate(date ? format(date, "yyyy-MM-dd") : "")
                    }
                  />
                </PopoverContent>
              </Popover>
            </Field>
          </FieldGroup>
        </div>
        <Button
          className="mt-6 h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
          onClick={() => setWizardStep(2)}
        >
          Next
        </Button>
      </div>
    );
  }

  if (wizardStep === 2) {
    return (
      <div className="mx-auto max-w-[686px]">
        <p className="text-sm text-[#777]">Step 2 of 3</p>
        <h1 className="mt-4 text-[28px] font-medium">Add your photos</h1>
        <div className="mt-8 bg-[#fafafa] p-5 sm:p-8 md:p-12">
          <button
            className="flex min-h-[250px] w-full flex-col items-center justify-center border border-dashed border-[#cfcfcf] bg-white text-center"
            onClick={addSamplePhotos}
          >
            <Upload className="size-9 text-[#6337d8]" />
            <span className="mt-5 text-base font-semibold">
              Upload sample photos
            </span>
            <span className="mt-2 text-sm text-[#777]">
              Click to add photos for now
            </span>
          </button>
          {photos.length > 0 && (
            <div className="mt-6 grid grid-cols-3 gap-3">
              {photos.map((photo) => (
                <img
                  key={photo}
                  src={photo}
                  alt=""
                  className="aspect-square w-full object-cover"
                />
              ))}
            </div>
          )}
        </div>
        <div className="mt-6 flex gap-3">
          <Button
            variant="outline"
            className="h-10 rounded-none px-8"
            onClick={() => setWizardStep(1)}
          >
            Back
          </Button>
          <Button
            className="h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
            onClick={() => {
              if (!photos.length) addSamplePhotos();
              setWizardStep(3);
            }}
          >
            Next
          </Button>
        </div>
      </div>
    );
  }

  const designs = coverOptions.map(([name, image]) => ({ name, image }));
  const coverImage =
    designs.find((design) => design.name === coverDesign)?.image ??
    designs[0].image;

  return (
    <div className="mx-auto max-w-[686px]">
      <p className="text-sm text-[#777]">Step 3 of 3</p>
      <h1 className="mt-4 text-[28px] font-medium">
        Choose a cover photo design
      </h1>
      <div className="mt-8 bg-[#fafafa] p-5 sm:p-8">
        <div className="relative h-[240px] bg-[#ddd] sm:h-[322px]">
          <CoverPreview
            design={{
              ...collectionDefaultDesign,
              cover: coverDesign,
              coverTitle: collectionName || "My Sample Gallery",
              coverDate: eventDate
                ? format(parseISO(eventDate), "PPP")
                : "June 14, 2026",
            }}
            image={coverImage}
            className="min-h-0"
          />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-6">
          {designs.map((design) => (
            <button
              key={design.name}
              className="text-center"
              onClick={() => setCoverDesign(design.name)}
            >
              <span
                className={cn(
                  "relative block border p-1",
                  coverDesign === design.name &&
                    "border-[#6337d8] ring-2 ring-[#6337d8]",
                )}
              >
                <img
                  src={design.image}
                  alt={design.name}
                  className="aspect-[1.6] w-full object-cover"
                />
                {coverDesign === design.name && (
                  <Check className="absolute right-2 top-2 size-4 bg-[#6337d8] text-white" />
                )}
              </span>
              <span className="mt-3 block text-sm text-[#555]">
                {design.name}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6 flex gap-3">
        <Button
          variant="outline"
          className="h-10 rounded-none px-8"
          onClick={() => setWizardStep(2)}
        >
          Back
        </Button>
        <Button
          className="h-10 rounded-none bg-[#6337d8] px-8 text-sm font-bold text-white hover:bg-[#542bc2]"
          onClick={resetWizard}
        >
          Create Gallery
        </Button>
      </div>
    </div>
  );
}
