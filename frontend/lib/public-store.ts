import { localStore, sessionStore } from "./browser-storage.mjs";

export type PublicStoreVariant = {
  id: string;
  label: string;
  options: Record<string, string>;
  price: number;
  extraShipping?: number;
  hidden?: boolean;
  sortOrder?: number;
  isDefault?: boolean;
};

export type PublicStoreProduct = {
  _id: string;
  slug: string;
  name: string;
  active?: boolean;
  sortOrder?: number;
  description?: string;
  productInfo?: string;
  productionNote?: string;
  price: number;
  extraShipping?: number;
  category?: string;
  type: "digital-download" | "self-fulfilled" | "package";
  images?: string[];
  previewImages?: string[];
  requiresPhoto?: boolean;
  allowCrop?: boolean;
  allowBulkPurchase?: boolean;
  noImageRequired?: boolean;
  limitOnePerCheckout?: boolean;
  downloadType?: "single-photo" | "all-photos";
  downloadSize?: string;
  options?: { name: string; values: string[]; displayLayout?: "radio" | "dropdown" }[];
  variants?: PublicStoreVariant[];
  packageItems?: Array<{
    productId?: string;
    name: string;
    quantity: number;
    variantId?: string;
    variantLabel?: string;
    unitPrice?: number;
  }>;
  singleImageRestriction?: boolean;
};

export type PublicStoreImage = {
  _id: string;
  setId?: string;
  url: string;
  thumbnailUrl?: string;
  blurDataUrl?: string;
  mediaType?: "image" | "video";
  mimetype?: string;
  originalName?: string;
  metadata?: Record<string, unknown>;
};

export const GALLERY_STORE_PHOTO_EVENT = "gallery-store-photo";

export type GalleryStorePhotoSelection = {
  image: PublicStoreImage;
  action: "buy" | "request";
};

export type PublicStoreData = {
  collection?: {
    _id?: string;
    name?: string;
    slug?: string;
    studioName?: string;
    coverImage?: string;
    sets?: Array<{ id: string; name: string }>;
    images?: PublicStoreImage[];
  };
  store?: {
    enabled?: boolean;
    paidStoreEnabled?: boolean;
    printRequestsEnabled?: boolean;
    priceSheetId?: string;
    showPrintStoreNav?: boolean;
    showBuyPhotoButton?: boolean;
    allowBulkBuy?: boolean;
    minimumOrderAmount?: number;
    requireProfessionalInfo?: boolean;
    freePrintSizes?: string[];
    freePrintPapers?: string[];
    currency?: string;
    canCheckout?: boolean;
    checkoutMessage?: string;
    paymentMethods?: {
      stripe?: { enabled?: boolean; publishableKey?: string };
      paypal?: { enabled?: boolean; environment?: "sandbox" | "live" };
    };
  };
  priceSheet?: { _id?: string; name?: string; minimumOrderAmount?: number };
  products?: PublicStoreProduct[];
  shipping?: Array<{
    _id: string;
    name: string;
    region?: string;
    price: number;
    freeOver?: number;
    shipInternational?: boolean;
  }>;
  coupons?: Array<{
    code: string;
    name: string;
    discountType: "percent" | "fixed";
    amount: number;
  }>;
  marketing?: {
    optIn?: {
      storeCheckout?: boolean;
    };
  };
};

export type StoreCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  rotation: number;
  aspectRatio: string;
  fit?: "contain" | "cover";
};

export type PublicStoreCartItem = {
  id: string;
  product: PublicStoreProduct;
  variant?: PublicStoreVariant;
  image?: PublicStoreImage;
  crop?: StoreCrop;
  quantity: number;
};

export const STORE_CATEGORY_ORDER = ["Prints", "Wall Art", "Packages", "Gifts", "Digital Downloads"];

export function visibleVariants(product: PublicStoreProduct) {
  return (product.variants ?? [])
    .filter((variant) => !variant.hidden)
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
}

export function defaultVariant(product: PublicStoreProduct) {
  const variants = visibleVariants(product);
  return variants.find((variant) => variant.isDefault) ?? variants[0];
}

export function displayPrice(product: PublicStoreProduct) {
  const prices = visibleVariants(product).map((variant) => Number(variant.price));
  return prices.length ? Math.min(...prices) : Number(product.price ?? 0);
}

/** A cart can outlive a price-sheet reassignment. Never display or charge old products or prices. */
export function reconcileStoreCart(items: PublicStoreCartItem[], products: PublicStoreProduct[]): PublicStoreCartItem[] {
  const available = new Map(products.filter((p) => p.active !== false).map((p) => [p._id, p]));
  return items.flatMap((item) => {
    const product = available.get(item.product._id);
    if (!product) return [];
    const variants = visibleVariants(product);
    const variant = item.variant ? variants.find((v) => v.id === item.variant?.id) : undefined;
    if ((item.variant && !variant) || (!item.variant && variants.length)) return [];
    return [{ ...item, product, variant }];
  });
}

export function cartItemPrice(item: PublicStoreCartItem) {
  return Number(item.variant?.price ?? item.product.price ?? 0);
}

export function createCartItemId(
  product: PublicStoreProduct,
  variant?: PublicStoreVariant,
  image?: PublicStoreImage,
) {
  return [product._id, variant?.id ?? "base", image?._id ?? "gallery"].join(":");
}

/** For a digital purchase, skip configuration only when the exact product,
 * variation and (when required) collection photo are known. */
export function readyDigitalCartItem(
  product: PublicStoreProduct,
  image?: PublicStoreImage,
  chosenVariantId?: string,
): PublicStoreCartItem | undefined {
  if (product.type !== "digital-download" || product.active === false) return undefined;
  const requiresPhoto = product.requiresPhoto !== false && !product.noImageRequired;
  if (requiresPhoto && !image?._id) return undefined;
  const variants = visibleVariants(product);
  const variant = chosenVariantId
    ? variants.find((entry) => entry.id === chosenVariantId)
    : variants.length === 1 ? variants[0] : undefined;
  if ((product.variants?.length || chosenVariantId) && !variant) return undefined;
  const selectedPhoto = requiresPhoto ? image : undefined;
  return { id: createCartItemId(product, variant, selectedPhoto), product, variant, image: selectedPhoto, quantity: 1 };
}

/** Preserve the selected photo and variant, and avoid duplicating digital licenses. */
export function mergeStoreCart(current: PublicStoreCartItem[], incoming: PublicStoreCartItem[]): PublicStoreCartItem[] {
  const result = [...current];
  for (const entry of incoming) {
    const index = result.findIndex((item) => item.id === entry.id);
    const quantity = entry.product.limitOnePerCheckout || entry.product.type === "digital-download"
      ? 1
      : Math.min(99, Math.max(1, Math.floor(Number(entry.quantity) || 1)) + (index >= 0 ? result[index].quantity : 0));
    const next = { ...entry, quantity };
    if (index >= 0) result[index] = next;
    else result.push(next);
  }
  return result;
}

function* storedCartValues(key: string) {
  const current = localStore.getItem(key);
  if (current !== null) yield current;
  // Migrate the fallback used by earlier storefront versions.
  const legacy = sessionStore.getItem(key);
  if (legacy !== null) yield legacy;
}

function saveCartValue(key: string, value: string) {
  if (typeof window === "undefined") return false;
  localStore.setItem(key, value);
  if (sessionStore.getItem(key) !== null) sessionStore.removeItem(key);
  return true;
}

function storedImageUrl(value?: string) {
  return value && !/^(data|blob):/i.test(value) ? value : undefined;
}

/** Persist checkout details, not entire catalogs, image metadata or inline media. */
function compactCartItem(item: PublicStoreCartItem): PublicStoreCartItem {
  const { product, variant, image, crop } = item;
  return {
    id: item.id,
    quantity: item.quantity,
    product: {
      _id: product._id,
      slug: product.slug,
      name: product.name,
      type: product.type,
      price: product.price,
      extraShipping: product.extraShipping,
      category: product.category,
      images: storeProductImages(product).map(storedImageUrl).filter((url): url is string => Boolean(url)).slice(0, 1),
      limitOnePerCheckout: product.limitOnePerCheckout,
      downloadType: product.downloadType,
      downloadSize: product.downloadSize,
    },
    variant: variant ? { id: variant.id, label: variant.label, options: variant.options, price: variant.price, extraShipping: variant.extraShipping } : undefined,
    image: image ? {
      _id: image._id,
      url: storedImageUrl(image.url) ?? storedImageUrl(image.thumbnailUrl) ?? "",
      thumbnailUrl: storedImageUrl(image.thumbnailUrl),
      originalName: image.originalName,
      mediaType: image.mediaType,
      mimetype: image.mimetype,
      metadata: image.metadata ? Object.fromEntries(
        ["fileTitle", "title", "filename"].flatMap((key) => typeof image.metadata?.[key] === "string" ? [[key, image.metadata[key]]] : []),
      ) : undefined,
    } : undefined,
    crop: crop ? { x: crop.x, y: crop.y, width: crop.width, height: crop.height, zoom: crop.zoom, rotation: crop.rotation, aspectRatio: crop.aspectRatio, fit: crop.fit } : undefined,
  };
}

function isCartItem(value: unknown): value is PublicStoreCartItem {
  if (!value || typeof value !== "object") return false;
  const item = value as PublicStoreCartItem;
  return typeof item.id === "string" && Boolean(item.id)
    && Boolean(item.product) && typeof item.product._id === "string"
    && typeof item.product.name === "string"
    && ["digital-download", "self-fulfilled", "package"].includes(item.product.type)
    && Number.isFinite(item.product.price) && item.product.price >= 0
    && Number.isFinite(item.quantity) && item.quantity > 0
    && (!item.variant || (typeof item.variant.id === "string" && Number.isFinite(item.variant.price) && (item.variant.label === undefined || typeof item.variant.label === "string")))
    && (!item.image || (typeof item.image._id === "string" && typeof item.image.url === "string"
      && (item.image.mimetype === undefined || typeof item.image.mimetype === "string")
      && (item.image.thumbnailUrl === undefined || typeof item.image.thumbnailUrl === "string")));
}

/** Accept legacy carts, discard corrupt entries, and isolate each collection. */
export function loadStoreCart(key: string): PublicStoreCartItem[] {
  for (const raw of storedCartValues(key)) {
    try {
      const value: unknown = JSON.parse(raw);
      if (!Array.isArray(value)) continue;
      const items = value.filter(isCartItem).map((item) => ({
        ...item,
        quantity: item.product.limitOnePerCheckout || item.product.type === "digital-download"
          ? 1 : Math.min(99, Math.max(1, Math.floor(item.quantity))),
      }));
      if (!value.length || items.length) return items;
    } catch { /* Try another copy before treating the cart as empty. */ }
  }
  return [];
}

/** Save synchronously before navigation; persistence restrictions must not block buying. */
export function saveStoreCart(key: string, items: PublicStoreCartItem[]) {
  try {
    return saveCartValue(key, JSON.stringify(items.map(compactCartItem)));
  } catch {
    return false;
  }
}

export function savePendingStoreCheckout(orderId: string, cartKey: string, items: PublicStoreCartItem[]) {
  return saveCartValue("pixieset-store-pending:" + orderId, JSON.stringify({
    cartKey,
    items: items.map((item) => ({ id: item.id, quantity: item.quantity })),
  }));
}

/** Call only after the provider confirms payment. Cancellation keeps the cart. */
export function completeStoreCheckout(orderId: string) {
  const key = "pixieset-store-pending:" + orderId;
  for (const raw of storedCartValues(key)) {
    try {
      const pending = JSON.parse(raw) as { cartKey?: string; items?: { id: string; quantity: number }[] } | null;
      if (pending === null) return;
      if (typeof pending.cartKey !== "string" || !pending.cartKey.startsWith("pixieset-store-cart:") || !Array.isArray(pending.items)) continue;
      if (!pending.items.every((item) => item && typeof item.id === "string" && Number.isFinite(item.quantity) && item.quantity > 0)) continue;
      const purchased = new Map(pending.items.map((item) => [item.id, item.quantity]));
      const remaining = loadStoreCart(pending.cartKey)
        .map((item) => ({ ...item, quantity: item.quantity - (purchased.get(item.id) ?? 0) }))
        .filter((item) => item.quantity > 0);
      if (saveStoreCart(pending.cartKey, remaining)) {
        // A tombstone prevents stale pending copies from subtracting twice.
        saveCartValue(key, "null");
      }
      return;
    } catch { /* Malformed pending data must not affect payment verification. */ }
  }
}

export function storeCartKey(collectionId?: string) {
  return `pixieset-store-cart:${collectionId || "unknown"}`;
}

export function formatMoney(value: number, currency = "EUR") {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
    }).format(Number(value || 0));
  } catch {
    return `${currency} ${Number(value || 0).toFixed(2)}`;
  }
}

/** The owner-facing product editor saves images. Legacy previews must not
 * replace an edited or explicitly removed cover. */
export function storeProductImages(product: Pick<PublicStoreProduct, "images" | "previewImages">) {
  return (Array.isArray(product.images) ? product.images : Array.isArray(product.previewImages) ? product.previewImages : [])
    .filter((image): image is string => typeof image === "string" && Boolean(image.trim()));
}

export function publicImageSrc(url?: string) {
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("http://") || url.startsWith("https://")) return url;
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  return url.startsWith("/") ? `${base}${url}` : url;
}

export function stripHtml(value?: string) {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
