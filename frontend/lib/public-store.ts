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

export const STORE_CATEGORY_ORDER = ["Prints", "Wall Art", "Packages", "Digital Downloads"];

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

/** Save before navigation: React effects may not run when checkout opens immediately. */
export function saveStoreCart(key: string, items: PublicStoreCartItem[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
    return true;
  } catch {
    return false;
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
  return (Array.isArray(product.images) ? product.images : product.previewImages ?? [])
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
