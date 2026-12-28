"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ExpiryReminderSettings, ExpiryReminderOverview } from "@/lib/expiry-reminders";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";
import { mergeHomeCms, type HomeCmsData } from "@/lib/home-cms";
import { apiBaseUrl } from "@/lib/api-base-url";
import { BackendRequestError, fetchBackendJson } from "@/lib/backend-request";

export type AdminUser = {
  customerId?: number;
  studioPlanId?: string;
  studioPlanName?: string;
  studioPlanExpiresAt?: string;
  _id: string;
  name: string;
  email?: string;
  phoneNumber: string;
  role: "admin" | "editor" | "user";
  gender?: string;
  username?: string;
  businessName?: string;
  firstName?: string;
  lastName?: string;
  website?: string;
  businessAddress?: string;
  biography?: string;
  avatar?: string;
  collectionCount?: number;
  imageCount?: number;
  orderCount?: number;
  planId?: string;
  planName?: string;
  storageLimitGb?: number;
  storageUsedBytes?: number;
  galleryLimit?: number;
  subdomainLimit?: number;
  aiImageMetadataLimit?: number;
  aiImageMetadataUsed?: number;
  monthlyEmailLimit?: number;
  monthlyEmailsUsed?: number;
  videoUploadLimitMinutes?: number;
  videoUploadQuality?: "hd" | "4k";
  planActivatedAt?: string;
  planExpiresAt?: string;
  planBillingInterval?: "month" | "year";
  createdAt?: string;
  collections?: AdminCollection[];
};

export type AdminLoginAccess = {
  email: string;
  pin: string;
  link: string;
  expiresAt: string;
  expiresInHours: number;
  validity: string;
  subject: string;
  message: string;
  sent: boolean;
  skipped?: boolean;
  reason?: string;
};

export type AdminCollection = {
  _id: string;
  userId: string;
  name: string;
  slug?: string;
  imageCount?: number;
  status?: string;
  createdAt?: string;
  user?: Pick<AdminUser, "_id" | "name" | "email" | "phoneNumber"> | null;
};

export type AdminPlan = {
  studioOfferPlanId?: string;
  studioDiscountPercent?: number;
  productType?: 'client-gallery'|'studio-manager';
  studioContactLimit?:number;
  studioProjectLimit?:number;
  studioProductLimit?:number;
  studioQuestionnaireLimit?:number;
  studioQuoteLimit?:number;
  studioMonthlyEmails?:number;
  _id: string;
  name: string;
  storageGb: number;
  galleryLimit?: number;
  subdomainLimit?: number;
  aiImageMetadataLimit?: number;
  monthlyEmails: number;
  videoMinutes?: number;
  videoQuality?: "hd" | "4k";
  priceMonthly?: number;
  yearlyEnabled?: boolean;
  priceYearly?: number;
  features?: Record<string, boolean>;
  recommended?: boolean;
  sortOrder?: number;
  active: boolean;
  createdAt?: string;
};

export type AdminDefaultStoreVariant = {
  id: string;
  label: string;
  options?: Record<string, string>;
  price: number;
  extraShipping?: number;
  hidden?: boolean;
  sortOrder?: number;
  isDefault?: boolean;
};

export type AdminDefaultStoreProduct = {
  _id: string;
  slug: string;
  type: "digital-download" | "self-fulfilled";
  name: string;
  category: string;
  active: boolean;
  sortOrder: number;
  description?: string;
  productInfo?: string;
  productionNote?: string;
  price: number;
  extraShipping?: number;
  images?: string[];
  previewImages?: string[];
  variants?: AdminDefaultStoreVariant[];
  options?: { name: string; values: string[] }[];
  updatedAt?: string;
};

export type AdminStripeSetting = {
  enabled: boolean;
  publishableKey: string;
  secretKey?: string;
  webhookSecret?: string;
  hasSecretKey?: boolean;
  hasWebhookSecret?: boolean;
};

export type AdminPayPalSetting = {
  enabled: boolean;
  environment: "sandbox" | "live";
  clientId: string;
  clientSecret?: string;
  webhookId?: string;
  hasClientSecret?: boolean;
};

export type AdminFreePlanSetting = {
  studioContactLimit?: number;
  studioProjectLimit?: number;
  studioProductLimit?: number;
  studioQuestionnaireLimit?: number;
  studioQuoteLimit?: number;
  studioMonthlyEmails?: number;
  storageGb: number;
  subdomainLimit: number;
  monthlyEmails: number;
};

export type AdminDashboardData = {
  stats: {
    users: number;
    collections: number;
    images: number;
    plans?: number;
    orders?: number;
    revenue?: number;
    monthly?: { month: string; users: number; orders: number; revenue: number }[];
    planMix?: { name: string; value: number }[];
    recentUsers?: AdminUser[];
  };
  users: AdminUser[];
  collections: AdminCollection[];
  plans: AdminPlan[];
  stripe: AdminStripeSetting;
  paypal: AdminPayPalSetting;
  freePlan: AdminFreePlanSetting;
  homeCms: HomeCmsData;
};

async function adminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = (await cookies()).get("access_token")?.value;
  try {
    const payload = await fetchBackendJson<{ data?: T }>(`${apiBaseUrl()}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", access_token: token || "" },
      cache: "no-store",
    });
    return payload?.data as T;
  } catch (error) {
    if (error instanceof BackendRequestError && (error.statusCode === 401 || error.statusCode === 403)) redirect("/login");
    throw error;
  }
}

async function adminOptionalRequest<T>(path: string, fallback: T): Promise<T> {
  try {
    return await adminRequest<T>(path);
  } catch {
    return fallback;
  }
}

export type AdminThumbnailCleanup = {
  status: "idle" | "queued" | "running" | "completed" | "failed";
  scanned: number; deleted: number; skipped: number; reclaimedBytes: number;
  batchSize: number; lastError: string; startedAt?: string; finishedAt?: string;
};

export async function getAdminThumbnailCleanup(): Promise<AdminThumbnailCleanup> {
  return adminRequest<AdminThumbnailCleanup>("/admin/storage/thumbnail-cleanup");
}

export async function startAdminThumbnailCleanup(): Promise<AdminThumbnailCleanup> {
  return adminRequest<AdminThumbnailCleanup>("/admin/storage/thumbnail-cleanup", { method: "POST", body: JSON.stringify({ confirm: true }) });
}

export async function getAdminDashboard(): Promise<AdminDashboardData> {
  const [stats, users, collections, plans, stripe, paypal, freePlan, homeCms] = await Promise.all([
    adminRequest<AdminDashboardData["stats"]>("/admin/dashboard"),
    adminRequest<AdminUser[]>("/admin/users"),
    adminRequest<AdminCollection[]>("/admin/collections"),
    adminRequest<AdminPlan[]>("/admin/plans"),
    adminOptionalRequest<AdminStripeSetting>("/admin/stripe", {
      enabled: false,
      publishableKey: "",
      hasSecretKey: false,
      hasWebhookSecret: false,
    }),
    adminOptionalRequest<AdminPayPalSetting>("/admin/paypal", {
      enabled: false,
      environment: "sandbox",
      clientId: "",
      hasClientSecret: false,
    }),
    adminOptionalRequest<AdminFreePlanSetting>("/admin/free-plan", {
      storageGb: 3,
      subdomainLimit: 1,
      monthlyEmails: 1000,
    }),
    adminOptionalRequest<HomeCmsData>("/home-cms", mergeHomeCms()),
  ]);
  return { stats, users, collections, plans, stripe, paypal, freePlan, homeCms: mergeHomeCms(homeCms) };
}

export async function createAdminUser(payload: {
  name: string;
  phoneNumber: string;
  password: string;
  email?: string;
  role: AdminUser["role"];
  gender?: string;
  planId?: string;
  studioPlanId?: string;
}) {
  const data = await adminRequest<AdminUser>("/admin/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function updateAdminUser(id: string, payload: Partial<AdminUser> & { password?: string }) {
  const data = await adminRequest<AdminUser>(`/admin/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function deleteAdminUser(id: string) {
  const data = await adminRequest<AdminUser>(`/admin/users/${id}`, { method: "DELETE" });
  revalidatePath("/admin");
  return data;
}

export async function createAdminLoginAccess(id: string, expiresInHours: number) {
  return adminRequest<AdminLoginAccess>(`/admin/users/${id}/login-access`, {
    method: "POST",
    body: JSON.stringify({ expiresInHours }),
  });
}

export async function sendAdminLoginAccessEmail(id: string, payload: Pick<AdminLoginAccess, "pin" | "link" | "subject" | "message">) {
  return adminRequest<{ email: string; expiresAt: string; sent: boolean; skipped?: boolean; reason?: string }>(`/admin/users/${id}/login-access/send`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getAdminUserDetails(id: string) {
  return adminRequest<AdminUser>(`/admin/users/${id}/details`);
}

export async function impersonateAdminUser(id: string) {
  const cookieStore = await cookies();
  const adminToken = cookieStore.get("access_token")?.value;
  const adminUser = cookieStore.get("user")?.value;
  const data = await adminRequest<{ accessToken: string; user: AdminUser }>(`/admin/users/${id}/impersonate`, { method: "POST" });
  if (adminToken) cookieStore.set("admin_access_token_backup", adminToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 2 });
  if (adminUser) cookieStore.set("admin_user_backup", adminUser, { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 2 });
  cookieStore.set("access_token", data.accessToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 2 });
  cookieStore.set("user", JSON.stringify(data.user), { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 2 });
  cookieStore.set("admin_impersonating", "1", { httpOnly: false, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 2 });
  return true;
}

export async function restoreAdminSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get("admin_access_token_backup")?.value;
  const user = cookieStore.get("admin_user_backup")?.value;
  if (!token || !user) return false;
  cookieStore.set("access_token", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 10 });
  cookieStore.set("user", user, { httpOnly: true, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 10 });
  cookieStore.delete("admin_access_token_backup");
  cookieStore.delete("admin_user_backup");
  cookieStore.delete("admin_impersonating");
  return true;
}

export async function updateAdminCollection(id: string, payload: { name?: string; slug?: string; status?: string }) {
  const data = await adminRequest<AdminCollection>(`/admin/collections/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
  revalidatePath("/admin");
  return data;
}

export async function deleteAdminCollection(id: string) {
  const data = await adminRequest<AdminCollection>(`/admin/collections/${id}`, { method: "DELETE" });
  revalidatePath("/admin");
  return data;
}

export async function createAdminPlan(payload: Omit<AdminPlan, "_id" | "createdAt">) {
  const data = await adminRequest<AdminPlan>("/admin/plans", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function updateAdminPlan(id: string, payload: Partial<Omit<AdminPlan, "_id" | "createdAt">>) {
  const data = await adminRequest<AdminPlan>(`/admin/plans/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function reorderAdminPlans(planIds: string[]) {
  const data = await adminRequest<AdminPlan[]>("/admin/plans/reorder", {
    method: "PATCH",
    body: JSON.stringify({ planIds }),
  });
  revalidatePath("/admin");
  revalidatePath("/plans");
  revalidatePath("/pricing");
  return data;
}

export async function deleteAdminPlan(id: string) {
  const data = await adminRequest<AdminPlan>(`/admin/plans/${id}`, { method: "DELETE" });
  revalidatePath("/admin");
  return data;
}

export async function updateAdminStripeSettings(payload: AdminStripeSetting) {
  const data = await adminRequest<AdminStripeSetting>("/admin/stripe", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function updateAdminPayPalSettings(payload: AdminPayPalSetting) {
  const data = await adminRequest<AdminPayPalSetting>("/admin/paypal", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function testAdminPayPalSettings() {
  return adminRequest<{ success: boolean; environment: "sandbox" | "live"; message: string }>("/admin/paypal/test", {
    method: "POST",
  });
}

export type AdminPurchaseLineItem = {
  productId?: string;
  collectionId?: string;
  imageId?: string;
  imageUrl?: string;
  name?: string;
  type?: string;
  variantId?: string;
  variantLabel?: string;
  options?: Record<string, string>;
  crop?: Record<string, unknown>;
  quantity?: number;
  unitPrice?: number;
  total?: number;
  fulfillmentStatus?: string;
};

export type AdminPurchaseDetails = {
  billingCustomer?: PlanCheckoutCustomer;
  productType?: string;
  planId?: string;
  planName?: string;
  billingInterval?: string;
  expiresAt?: string;
  stripeSessionId?: string;
  stripeCheckoutSessionId?: string;
  stripePaymentIntentId?: string;
  paypalOrderId?: string;
  paypalCaptureId?: string;
  orderNumber?: string;
  collectionId?: string;
  priceSheetId?: string;
  customer?: {
    name?: string;
    email?: string;
    phone?: string;
    address?: Record<string, unknown>;
  };
  customerId?: string;
  professionalInfo?: {
    company?: string;
    taxId?: string;
    invoiceNote?: string;
  };
  items?: AdminPurchaseLineItem[];
  subtotal?: number;
  tax?: number;
  shipping?: number;
  discount?: number;
  shippingMethodId?: string;
  shippingMethodName?: string;
  shippingNote?: string;
  note?: string;
  couponId?: string;
  stripeAccountMode?: string;
  activityLogIds?: string[];
  trackingNumber?: string;
  trackingUrl?: string;
  printLabNotificationStatus?: string;
  ownerNotificationStatus?: string;
};

export type AdminPurchaseRecord = {
  id: string;
  recordType: "plan" | "store-order";
  userId: string;
  createdAt?: string;
  amount: number;
  currency: string;
  status: string;
  paymentStatus: string;
  paymentProvider: string;
  source: string;
  user: {
    _id: string;
    customerId?: number;
    name: string;
    email: string;
    phoneNumber: string;
    role: string;
    planName: string;
    planId: string;
    studioPlanName: string;
    studioPlanId: string;
    planExpiresAt?: string;
    studioPlanExpiresAt?: string;
    businessName?: string;
    username?: string;
    website?: string;
    businessAddress?: string;
    avatar?: string;
    storageUsedBytes?: number;
    storageLimitGb?: number;
    galleryLimit?: number;
    createdAt?: string;
  } | null;
  details: AdminPurchaseDetails;
};

export type AdminPurchaseHistoryData = {
  items: AdminPurchaseRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  stats: {
    totalPlanPurchases: number;
    totalStoreOrders: number;
    totalRecords: number;
    paidPlanRevenue: number;
    paidStoreRevenue: number;
    totalPaidRevenue: number;
  };
};

export async function getAdminPurchaseHistory(filters: {
  page?: number;
  limit?: number;
  search?: string;
  type?: string;
  status?: string;
  provider?: string;
} = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim()) params.set(key, String(value));
  }
  return adminRequest<AdminPurchaseHistoryData>(`/admin/purchase-history?${params.toString()}`);
}

export type AdminMailTestStatus = {
  configured: boolean;
  host: string;
  port: number | null;
  secure: boolean;
  startTls: boolean;
  requireTls: boolean;
  authenticationEnabled: boolean;
  from: string;
};

export async function getAdminMailTestStatus() {
  return adminRequest<AdminMailTestStatus>("/admin/system-testing/mail");
}

export async function sendAdminTestEmail(email: string) {
  return adminRequest<{
    sent: boolean;
    skipped?: boolean;
    reason?: string;
    recipient: string;
    testedAt: string;
    messageId?: string;
    smtp: AdminMailTestStatus;
  }>("/admin/system-testing/mail", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function updateAdminFreePlanSettings(payload: AdminFreePlanSetting) {
  const data = await adminRequest<AdminFreePlanSetting>("/admin/free-plan", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin");
  return data;
}

export async function updateHomeCms(payload: HomeCmsData) {
  const data = await adminRequest<HomeCmsData>("/home-cms", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/", "layout");
  revalidatePath("/admin");
  revalidatePath("/admin/email-templates");
  revalidatePath("/login");
  revalidatePath("/register");
  revalidatePath("/terms-of-service");
  revalidatePath("/privacy-policy");
  revalidatePath("/legal/cookies");
  return mergeHomeCms(data);
}

export async function uploadHomeCmsFile(formData: FormData) {
  const response = await fetch(`${apiBaseUrl()}/image-upload/upload-image`, {
    method: "POST",
    body: formData,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message ?? "Upload failed");
  return payload?.data as string;
}

export async function getAdminHomeCms() {
  return adminRequest<HomeCmsData>("/home-cms");
}

export async function getAdminDefaultStoreProducts() {
  return adminRequest<AdminDefaultStoreProduct[]>("/admin/default-store-products");
}

export async function createAdminDefaultStoreProduct(payload: Partial<AdminDefaultStoreProduct>) {
  const data = await adminRequest<AdminDefaultStoreProduct>("/admin/default-store-products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin/default-products");
  return data;
}

export async function updateAdminDefaultStoreProduct(id: string, payload: Partial<AdminDefaultStoreProduct>) {
  const data = await adminRequest<AdminDefaultStoreProduct>(`/admin/default-store-products/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin/default-products");
  return data;
}

export async function deleteAdminDefaultStoreProduct(id: string) {
  const data = await adminRequest<AdminDefaultStoreProduct>(`/admin/default-store-products/${id}`, {
    method: "DELETE",
  });
  revalidatePath("/admin/default-products");
  return data;
}

export type AdminBlogCtaButton = {
  id?: string;
  enabled?: boolean;
  label?: string;
  url?: string;
  style?: string;
  newTab?: boolean;
};

export type AdminBlog = {
  _id: string;
  title: string;
  slug: string;
  excerpt?: string;
  content?: string;
  thumbnailUrl?: string;
  author?: string;
  category?: string;
  language?: string;
  featured?: boolean;
  ctaEnabled?: boolean;
  ctaTitle?: string;
  ctaText?: string;
  ctaButtons?: AdminBlogCtaButton[];
  keywords?: string[];
  seoTitle?: string;
  seoDescription?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
  robotsIndex?: boolean;
  robotsFollow?: boolean;
  published: boolean;
  publishedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export async function getAdminBlogs() {
  return adminRequest<AdminBlog[]>("/blogs/admin/all");
}

export async function createAdminBlog(payload: Partial<AdminBlog>) {
  const data = await adminRequest<AdminBlog>("/blogs/admin", { method: "POST", body: JSON.stringify(payload) });
  revalidatePath("/admin/blogs"); revalidatePath("/blog");
  return data;
}

export async function updateAdminBlog(id: string, payload: Partial<AdminBlog>) {
  const data = await adminRequest<AdminBlog>(`/blogs/admin/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
  revalidatePath("/admin/blogs"); revalidatePath("/blog"); revalidatePath(`/blog/${data.slug}`);
  return data;
}

export async function deleteAdminBlog(id: string) {
  const data = await adminRequest<AdminBlog>(`/blogs/admin/${id}`, { method: "DELETE" });
  revalidatePath("/admin/blogs"); revalidatePath("/blog");
  return data;
}

export type AdminDynamicPageColumn = {
  eyebrow?: string;
  title?: string;
  body?: string;
  imageUrl?: string;
  linkLabel?: string;
  linkUrl?: string;
};

export type AdminDynamicPageButton = {
  id?: string;
  enabled?: boolean;
  label?: string;
  url?: string;
  style?: string;
  newTab?: boolean;
};

export type AdminDynamicPageSectionItem = {
  id?: string;
  eyebrow?: string;
  title?: string;
  body?: string;
  imageUrl?: string;
  label?: string;
  value?: string;
  linkLabel?: string;
  linkUrl?: string;
};

export type AdminDynamicPageSectionType = "split" | "rich-text" | "feature-grid" | "gallery" | "stats" | "testimonial" | "cta" | "logo-strip" | "steps";

export type AdminDynamicPageSection = {
  id?: string;
  type: AdminDynamicPageSectionType;
  enabled?: boolean;
  eyebrow?: string;
  title?: string;
  body?: string;
  imageUrl?: string;
  layout?: string;
  tone?: string;
  alignment?: string;
  buttonLabel?: string;
  buttonUrl?: string;
  secondaryButtonLabel?: string;
  secondaryButtonUrl?: string;
  buttons?: AdminDynamicPageButton[];
  columns?: number;
  items?: AdminDynamicPageSectionItem[];
};

export type AdminDynamicPage = {
  _id: string;
  title: string;
  slug: string;
  navLabel?: string;
  navDescription?: string;
  showInNavbar: boolean;
  navOrder: number;
  eyebrow?: string;
  heroTitle?: string;
  heroDescription?: string;
  heroImageUrl?: string;
  heroEnabled?: boolean;
  heroLayout?: string;
  heroTone?: string;
  heroPrimaryLabel?: string;
  heroPrimaryUrl?: string;
  heroSecondaryLabel?: string;
  heroSecondaryUrl?: string;
  heroButtons?: AdminDynamicPageButton[];
  columnCount: number;
  legacyGridEnabled?: boolean;
  columns: AdminDynamicPageColumn[];
  sections?: AdminDynamicPageSection[];
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string[];
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
  robotsIndex: boolean;
  robotsFollow: boolean;
  published: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export async function getAdminDynamicPages() {
  return adminRequest<AdminDynamicPage[]>("/dynamic-pages/admin/all");
}

export async function createAdminDynamicPage(payload: Partial<AdminDynamicPage>) {
  const data = await adminRequest<AdminDynamicPage>("/dynamic-pages/admin", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin/pages");
  revalidatePath("/", "layout");
  revalidatePath(`/info/${data.slug}`);
  return data;
}
export async function updateAdminDynamicPage(id: string, payload: Partial<AdminDynamicPage>) {
  const data = await adminRequest<AdminDynamicPage>(`/dynamic-pages/admin/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  revalidatePath("/admin/pages");
  revalidatePath("/", "layout");
  revalidatePath(`/info/${data.slug}`);
  return data;
}

export async function deleteAdminDynamicPage(id: string) {
  const data = await adminRequest<AdminDynamicPage>(`/dynamic-pages/admin/${id}`, {
    method: "DELETE",
  });
  revalidatePath("/admin/pages");
  revalidatePath("/", "layout");
  return data;
}

export async function getAdminStudioLanguage() { return adminRequest<Array<{key:string;value:string}>>("/admin/studio-language"); }
export async function updateAdminStudioLanguage(changes:Array<{key:string;value:string|null}>) { return adminRequest<Array<{key:string;value:string}>>("/admin/studio-language",{method:"PATCH",body:JSON.stringify({changes})}); }


export async function getAdminExpiryReminders() {
  return adminRequest<ExpiryReminderOverview>("/admin/plan-expiry-reminders");
}
export async function saveAdminExpiryReminders(settings: ExpiryReminderSettings) {
  return adminRequest<ExpiryReminderOverview>("/admin/plan-expiry-reminders",{
    method:"PATCH",body:JSON.stringify(settings),
  });
}
export async function previewAdminExpiryReminder(settings:ExpiryReminderSettings) {
  return adminRequest<{subject:string;html:string;text:string}>("/admin/plan-expiry-reminders/preview",{
    method:"POST",body:JSON.stringify(settings),
  });
}
