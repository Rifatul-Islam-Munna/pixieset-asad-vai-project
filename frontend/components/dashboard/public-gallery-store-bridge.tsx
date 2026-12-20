"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { ChevronRight, ShoppingBag, Store, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { groupedProductOptions } from "@/lib/store-product-options";
import { imageDisplayName } from "@/lib/image-display-name";
import { FallbackImage } from "@/components/ui/fallback-image";
import {
  displayPrice,
  formatMoney,
  GALLERY_STORE_PHOTO_EVENT,
  storeCartKey,
  publicImageSrc,
  stripHtml,
  storeProductImages,
  visibleVariants,
  type GalleryStorePhotoSelection,
  type PublicStoreCartItem,
  type PublicStoreData,
  type PublicStoreImage,
  type PublicStoreProduct,
} from "@/lib/public-store";
import { categoryNames, productCategory, PublicStoreCatalog } from "./public-store-catalog";
import { PublicStoreProductBuilder } from "./public-store-product-builder";
import { StoreCartPanel } from "./store-cart-panel";
import { FreePrintRequestDialog } from "./free-print-request-dialog";

type GalleryImage = PublicStoreImage;

type GalleryStoreSettings = {
  enabled?: boolean;
  storeStatus?: boolean;
  printRequestsEnabled?: boolean;
  showPrintStoreNav?: boolean;
  showBuyPhotoButton?: boolean;
};

function isVideo(image?: GalleryImage) {
  return image?.mediaType === "video" || String(image?.mimetype || "").startsWith("video/");
}

export function PublicGalleryStoreBridge({
  name,
  galary,
  collection,
}: {
  name: string;
  galary: string;
  collection?: {
    _id?: string;
    images?: GalleryImage[];
    design?: { navigationStyle?: "Icon Only" | "Icon & Text" };
    settings?: { store?: GalleryStoreSettings };
  } | null;
}) {
  const pathname = usePathname();
  const storeSettings = collection?.settings?.store ?? {};
  const paidStoreEnabled = Boolean(storeSettings.enabled || storeSettings.storeStatus);
  const printRequestsEnabled = Boolean(storeSettings.printRequestsEnabled);
  const enabled = paidStoreEnabled || printRequestsEnabled;
  const showPrintStoreNav = storeSettings.showPrintStoreNav !== false;
  const navigationWithText = collection?.design?.navigationStyle === "Icon & Text";
  const [storeData, setStoreData] = useState<PublicStoreData | null | undefined>();
  const [navHost, setNavHost] = useState<HTMLElement | null>(null);
  const [cartHost, setCartHost] = useState<HTMLElement | null>(null);
  const [activeImageId, setActiveImageId] = useState("");
  const [buyOpen, setBuyOpen] = useState(false);
  const [printRequestOpen, setPrintRequestOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const catalogOpen = buyOpen || storeOpen || printRequestOpen || cartOpen;
  const [activeProduct, setActiveProduct] = useState<PublicStoreProduct | null>(null);
  const [activeVariantId, setActiveVariantId] = useState<string>();
  const [cart, setCart] = useState<PublicStoreCartItem[]>([]);
  const [extraImages, setExtraImages] = useState<GalleryImage[]>([]);
  const images = useMemo(() => {
    const base = collection?.images ?? [];
    const ids = new Set(base.map((image) => image._id));
    return [...base, ...extraImages.filter((image) => !ids.has(image._id))];
  }, [collection?.images, extraImages]);
  const selectedImage = images.find((image) => image._id === activeImageId);
  const identifier = collection?._id ?? galary;
  const cartKey = storeCartKey(identifier);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const catalogMessage = storeData === undefined
    ? "Loading products…"
    : storeData === null ? "The store could not be loaded. Please refresh and try again." : "";
  const checkoutHref = pathname.startsWith("/collection/")
    ? `/collection/${encodeURIComponent(name)}/${encodeURIComponent(galary)}/checkout`
    : `/${encodeURIComponent(galary)}/checkout`;

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(cartKey);
      if (stored) setCart(JSON.parse(stored) as PublicStoreCartItem[]);
    } catch {
      setCart([]);
    }
  }, [cartKey]);

  useEffect(() => {
    window.localStorage.setItem(cartKey, JSON.stringify(cart));
  }, [cart, cartKey]);

  const addItems = (incoming: PublicStoreCartItem[]) => {
    setCart((current) => {
      const next = [...current];
      incoming.forEach((item) => {
        const existing = next.find((entry) => entry.id === item.id);
        if (existing) existing.quantity += item.quantity;
        else next.push(item);
      });
      return next;
    });
    setCartOpen(true);
    toast.success(incoming.length > 1 ? `${incoming.length} products added to cart` : "Product added to cart");
  };

  useEffect(() => {
    if (!enabled || !catalogOpen) return;
    const controller = new AbortController();
    setStoreData(undefined);
    fetch(`/api/public-print-store/${encodeURIComponent(identifier)}?siteSlug=${encodeURIComponent(name)}`, {
      // The catalog response controls caching; opening the Store is the trigger.
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (controller.signal.aborted) return;
        const catalog = payload?.data as PublicStoreData | undefined;
        // A catalog response must belong to this gallery, even when galleries
        // have identical slugs on other sites.
        setStoreData(catalog && (!collection?._id || catalog.collection?._id === collection._id) ? catalog : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStoreData(null);
      });
    return () => controller.abort();
  }, [catalogOpen, collection?._id, enabled, identifier, name]);

  useEffect(() => {
    if (!paidStoreEnabled) return;

    let previousNav: HTMLElement | null | undefined;
    let previousCart: HTMLElement | null | undefined;
    const attach = () => {
      const nav = document.querySelector<HTMLElement>('[data-print-store-nav-host="true"]');
      if (nav !== previousNav) {
        previousNav = nav;
        setNavHost(nav);
      }
      const cart = document.querySelector<HTMLElement>('[data-public-store-cart-host="true"]');
      if (cart !== previousCart) {
        previousCart = cart;
        setCartHost(cart);
      }
    };

    const observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });
    attach();

    return () => observer.disconnect();
  }, [paidStoreEnabled]);

  useEffect(() => {
    if (!enabled) return;
    const openPhotoStore = (event: Event) => {
      const { image, action } = (event as CustomEvent<GalleryStorePhotoSelection>).detail;
      setExtraImages((current) => current.some((item) => item._id === image._id)
        ? current.map((item) => item._id === image._id ? image : item)
        : [...current, image]);
      setStoreData(undefined);
      setActiveImageId(image._id);
      setBuyOpen(action === "buy");
      setPrintRequestOpen(action === "request");
    };
    window.addEventListener(GALLERY_STORE_PHOTO_EVENT, openPhotoStore);
    return () => window.removeEventListener(GALLERY_STORE_PHOTO_EVENT, openPhotoStore);
  }, [enabled]);

  if (!enabled) return null;

  return (
    <>
      {navHost && paidStoreEnabled && showPrintStoreNav &&
        createPortal(
          <div className="relative shrink-0">
            <button
              type="button"
              data-print-store-reference="true"
              className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap border border-black/10 px-3 text-xs font-bold uppercase tracking-[0.12em] text-black/70 transition-colors hover:text-black"
              onClick={() => {
                setStoreData(undefined);
                setActiveImageId("");
                setStoreOpen(true);
              }}
              aria-label="Print Store"
            >
              <Store className="size-5" />
              {navigationWithText && <span>Print Store</span>}
            </button>
          </div>,
          navHost,
        )}

      {cartHost && paidStoreEnabled &&
        createPortal(
          <button
            type="button"
            className={cn(
              "relative inline-flex h-10 items-center justify-center text-black/70 transition hover:text-black",
              navigationWithText ? "gap-2 px-3 text-xs font-semibold" : "w-10",
            )}
            onClick={() => setCartOpen(true)}
            aria-label="Open cart"
          >
            <ShoppingBag className="size-5" />
            {navigationWithText && <span>Cart</span>}
            {cartCount > 0 && (
              <span className="absolute right-0 top-0 flex min-w-4 items-center justify-center rounded-full bg-[#202326] px-1 text-[10px] font-bold text-white">
                {cartCount}
              </span>
            )}
          </button>,
          cartHost,
        )}

      {buyOpen && paidStoreEnabled && selectedImage && (
        <BuyPhotoDialog
          image={selectedImage}
          products={isVideo(selectedImage) ? (storeData?.products ?? []).filter((product) => product.type === "digital-download") : storeData?.products ?? []}
          catalogMessage={catalogMessage}
          currency={storeData?.store?.currency ?? "EUR"}
          onOpenStore={() => {
            setBuyOpen(false);
            setStoreOpen(true);
          }}
          onPickProduct={(product, variantId) => {
            setBuyOpen(false);
            setActiveProduct(product);
            setActiveVariantId(variantId);
          }}
          onClose={() => setBuyOpen(false)}
        />
      )}

      {storeOpen && paidStoreEnabled && (
        <StoreOverlay
          data={storeData}
          catalogMessage={catalogMessage}
          currency={storeData?.store?.currency ?? "EUR"}
          onClose={() => setStoreOpen(false)}
          onOpenProduct={(product) => {
            setStoreOpen(false);
            setActiveProduct(product);
            setActiveVariantId(undefined);
          }}
          onOpenCart={() => {
            setStoreOpen(false);
            setCartOpen(true);
          }}
          cartCount={cartCount}
        />
      )}

      <PublicStoreProductBuilder
        open={Boolean(activeProduct)}
        product={activeProduct}
        images={images}
        currency={storeData?.store?.currency ?? "EUR"}
        allowBulkBuy={Boolean(storeData?.store?.allowBulkBuy)}
        initialImageId={activeImageId}
        initialVariantId={activeVariantId}
        onClose={() => setActiveProduct(null)}
        onAdd={addItems}
      />

      <StoreCartPanel
        open={cartOpen}
        items={cart}
        data={storeData}
        identifier={identifier}
        checkoutHref={checkoutHref}
        onClose={() => setCartOpen(false)}
        onChange={(itemId, patch) =>
          setCart((items) => items.map((item) => item.id === itemId ? { ...item, ...patch } : item))
        }
        onRemove={(itemId) => setCart((items) => items.filter((item) => item.id !== itemId))}
        onClear={() => setCart([])}
      />

      {printRequestOpen && printRequestsEnabled && selectedImage && (
        <FreePrintRequestDialog
          image={selectedImage}
          identifier={identifier}
          siteSlug={name}
          sizes={storeData?.store?.freePrintSizes}
          papers={storeData?.store?.freePrintPapers}
          onClose={() => setPrintRequestOpen(false)}
        />
      )}
    </>
  );
}

function BuyPhotoDialog({
  image,
  products,
  catalogMessage,
  currency,
  onOpenStore,
  onPickProduct,
  onClose,
}: {
  image: GalleryImage;
  products: PublicStoreProduct[];
  catalogMessage: string;
  currency: string;
  onOpenStore: () => void;
  onPickProduct: (product: PublicStoreProduct, variantId?: string) => void;
  onClose: () => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState("");
  const availableProducts = products.filter((product) => product.active !== false);
  const categories = categoryNames(availableProducts);
  const tab = categories.includes(selectedCategory) ? selectedCategory : categories[0];
  const activeProducts = availableProducts
    .filter((product) => productCategory(product) === tab)
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
  const mainPrint = activeProducts.find((product) => product.slug === "print") ?? activeProducts[0];
  const printVariants = mainPrint ? visibleVariants(mainPrint) : [];
  const printHasGroups = mainPrint ? groupedProductOptions(mainPrint, printVariants).length > 0 : false;

  return (
    <div className="fixed inset-0 z-[120] bg-black/55 p-0 md:p-4" role="dialog" aria-modal="true">
      <div className="mx-auto grid h-full max-h-[930px] w-full max-w-[1200px] overflow-hidden bg-white shadow-2xl lg:grid-cols-[400px_1fr]">
        <div className="relative hidden items-center justify-center overflow-hidden bg-[#a95a54] p-10 lg:flex">
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/20" />
          {isVideo(image) ? (
            <video src={publicImageSrc(image.url)} className="relative z-10 max-h-[72%] w-full object-contain shadow-xl" preload="metadata" muted />
          ) : (
            <FallbackImage
              src={publicImageSrc(image.url)}
              fallbackSrc={publicImageSrc(image.thumbnailUrl)}
              alt={imageDisplayName(image, "Selected photo")}
              className="relative z-10 max-h-[72%] w-full object-contain shadow-xl"
            />
          )}
        </div>

        <div className="min-h-0 overflow-y-auto bg-white">
          <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-white px-4 py-4 md:px-10 md:py-5">
            <h2 className="min-w-0 text-lg font-medium">Print Order</h2>
            <div className="flex shrink-0 items-center gap-3 sm:gap-5">
              <button type="button" onClick={onOpenStore} className="whitespace-nowrap text-sm text-[#777] hover:text-black">
                Visit Store <ChevronRight className="ml-1 inline size-4" />
              </button>
              <button className="flex size-9 items-center justify-center" onClick={onClose} aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
          </header>

          <div className="px-4 pb-10 pt-5 md:px-10">
            <div className="flex gap-5 overflow-x-auto border-b md:gap-7">
              {categories.map((category) => (
                <button
                  key={category}
                  className={`shrink-0 border-b-2 pb-3 text-sm ${
                    tab === category
                      ? "border-black font-semibold text-black"
                      : "border-transparent text-[#888]"
                  }`}
                  onClick={() => setSelectedCategory(category)}
                >
                  {category}
                </button>
              ))}
            </div>

            {tab === "Prints" && mainPrint ? (
              <>
                <div className="divide-y border-b">
                  {printHasGroups ? (
                    <button
                      type="button"
                      onClick={() => onPickProduct(mainPrint)}
                      className="flex min-h-11 w-full items-center justify-between gap-5 py-3 text-left text-sm"
                    >
                      <span>Choose options for {mainPrint.name}</span>
                      <span className="flex items-center gap-5 text-[#777]">
                        From {formatMoney(displayPrice(mainPrint), currency)}
                        <ChevronRight className="size-4" />
                      </span>
                    </button>
                  ) : printVariants.map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => onPickProduct(mainPrint, variant.id)}
                      className="flex min-h-11 items-center justify-between gap-5 py-3 text-sm"
                    >
                      <span>{variant.label}</span>
                      <span className="flex items-center gap-5 text-[#777]">
                        {formatMoney(variant.price, currency)}
                        <ChevronRight className="size-4" />
                      </span>
                    </button>
                  ))}
                </div>
                <h3 className="mt-9 text-base font-medium">Shop All Prints</h3>
                <ProductChoiceGrid products={activeProducts} currency={currency} onPickProduct={onPickProduct} />
              </>
            ) : (
              <ProductChoiceGrid products={activeProducts} currency={currency} onPickProduct={onPickProduct} />
            )}

            {!activeProducts.length && (
              <p className="py-16 text-center text-sm text-[#777]">
                {catalogMessage || "No products are available for this photo."}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductChoiceGrid({
  products,
  currency,
  onPickProduct,
}: {
  products: PublicStoreProduct[];
  currency: string;
  onPickProduct: (product: PublicStoreProduct) => void;
}) {
  return (
    <div className="mt-5 grid gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
      {products.map((product) => {
        const images = storeProductImages(product);
        const preview = images[0];
        const description = stripHtml(product.description);
        return (
          <button
            key={product._id}
            type="button"
            className="group text-left"
            onClick={() => onPickProduct(product)}
          >
            <div className="aspect-square overflow-hidden bg-[#f2f2f0]">
              {preview && (
                <FallbackImage
                  src={publicImageSrc(preview)}
                  fallbackSources={images.map(publicImageSrc)}
                  alt={product.name}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.025]"
                />
              )}
            </div>
            <p className="mt-3 text-sm font-medium">{product.name}</p>
            {description && <p className="mt-1 break-words text-sm text-[#666]">{description}</p>}
            <p className="mt-1 text-sm text-[#888]">
              From {formatMoney(displayPrice(product), currency)}
            </p>
          </button>
        );
      })}
    </div>
  );
}

function StoreOverlay({
  data,
  catalogMessage,
  currency,
  cartCount,
  onClose,
  onOpenProduct,
  onOpenCart,
}: {
  data?: PublicStoreData | null;
  catalogMessage: string;
  currency: string;
  cartCount: number;
  onClose: () => void;
  onOpenProduct: (product: PublicStoreProduct) => void;
  onOpenCart: () => void;
}) {
  const products = (data?.products ?? []).filter((product) => product.active !== false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const categories = categoryNames(products);
  const activeCategory = selectedCategory && categories.includes(selectedCategory) ? selectedCategory : null;
  const visibleProducts = activeCategory ? products.filter((product) => productCategory(product) === activeCategory) : products;
  return (
    <div className="fixed inset-0 z-[110] bg-black/55 p-0 md:p-5" role="dialog" aria-modal="true">
      <div className="mx-auto flex h-full max-h-[940px] w-full max-w-[1180px] flex-col overflow-hidden bg-white shadow-2xl">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4 md:px-8">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#888]">Store</p>
            <h2 className="truncate text-lg font-medium">{data?.collection?.name || "Collection Store"}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button className="inline-flex h-10 items-center gap-2 border px-4 text-sm" onClick={onOpenCart} type="button">
              <ShoppingBag className="size-4" /> {cartCount}
            </button>
            <button className="flex size-10 items-center justify-center" onClick={onClose} aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
        </header>
        {categories.length > 0 && (
          <nav aria-label="Product categories" className="flex shrink-0 gap-5 overflow-x-auto border-b bg-white px-5 md:px-8">
            {[null, ...categories].map((category) => (
              <button
                key={category ?? "all-products"}
                type="button"
                aria-pressed={activeCategory === category}
                onClick={() => setSelectedCategory(category)}
                className={cn(
                  "min-h-12 shrink-0 whitespace-nowrap border-b-2 px-1 text-sm",
                  activeCategory === category ? "border-black font-semibold" : "border-transparent text-[#666] hover:text-black",
                )}
              >
                {category ?? "All products"}
              </button>
            ))}
          </nav>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8" key={activeCategory ?? "all-products"}>
          {catalogMessage ? <p className="py-16 text-center text-sm text-[#777]">{catalogMessage}</p> : <PublicStoreCatalog
            products={visibleProducts}
            currency={currency}
            enabled={data?.store?.enabled !== false}
            onOpen={onOpenProduct}
          />}
        </div>
      </div>
    </div>
  );
}
