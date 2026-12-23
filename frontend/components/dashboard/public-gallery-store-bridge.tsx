"use client";

import { useEffect, useMemo, useState } from "react";
import { browserStorageReady } from "@/lib/browser-storage.mjs";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useStoreGalleryImages } from "@/hooks/use-store-gallery-images";
import { useStoreCartSync } from "@/hooks/use-store-cart-sync";
import { PublicStoreProductBuilder } from "./public-store-product-builder";
import { ChevronRight, ShoppingBag, Store, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { groupedProductOptions } from "@/lib/store-product-options";
import { imageDisplayName } from "@/lib/image-display-name";
import { FallbackImage } from "@/components/ui/fallback-image";
import {
  displayPrice,
  formatMoney,
  GALLERY_STORE_PHOTO_EVENT,
  storeCartKey,
  reconcileStoreCart,
  mergeStoreCart,
  readyDigitalCartItem,
  saveStoreCart,
  loadStoreCart,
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
import { categoryNames, productCategory } from "./public-store-catalog";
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
  const router = useRouter();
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
  const [cartOpen, setCartOpen] = useState(false);
  const [builder, setBuilder] = useState<{ product: PublicStoreProduct; variantId?: string }>();
  const catalogOpen = buyOpen || printRequestOpen || cartOpen || Boolean(builder);
  const [cart, setCart] = useState<PublicStoreCartItem[]>([]);
  const [hydratedKey, setHydratedKey] = useState("");
  const [extraImages, setExtraImages] = useState<GalleryImage[]>([]);
  const images = useMemo(() => {
    const base = collection?.images ?? [];
    const ids = new Set(base.map((image) => image._id));
    return [...base, ...extraImages.filter((image) => !ids.has(image._id))];
  }, [collection?.images, extraImages]);
  const selectedImage = images.find((image) => image._id === activeImageId);
  const identifier = collection?._id ?? galary;
  const cartKey = storeCartKey(identifier);
  useStoreCartSync(cartKey, hydratedKey === cartKey, setCart, storeData?.products);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const catalogMessage = storeData === undefined
    ? "Loading products…"
    : storeData === null ? "The store could not be loaded. Please refresh and try again." : "";
  const galleryHref = pathname.startsWith("/collection/")
    ? '/collection/' + encodeURIComponent(name) + '/' + encodeURIComponent(galary)
    : '/' + encodeURIComponent(galary);
  const storeHref = galleryHref + "/store";
  const checkoutHref = galleryHref + "/checkout";
  const photoPage = useStoreGalleryImages(identifier, name, galary, Boolean(builder && builder.product.requiresPhoto !== false && !builder.product.noImageRequired));
  const builderImages = useMemo(() => {
    const byId = new Map([...photoPage.images, ...images].map((image) => [image._id, image]));
    return Array.from(byId.values()).filter((image) => builder?.product.type === "digital-download" || !isVideo(image));
  }, [photoPage.images, images, builder?.product.type]);

  const addItems = (incoming: PublicStoreCartItem[]) => {
    if (!storeData?.store?.enabled || !incoming.length || hydratedKey !== cartKey) return false;
    // Reconcile with the exact gallery price sheet before merging the selection.
    const existing = reconcileStoreCart(cart, storeData.products ?? []);
    const next = mergeStoreCart(existing, incoming);
    if (!saveStoreCart(cartKey, next)) {
      toast.error("Your cart could not be saved. Please try again.");
      return false;
    }
    setCart(next);
    incoming.forEach((item) => {
      void fetch("/api/public-print-store/" + encodeURIComponent(identifier) + "/activity?siteSlug=" + encodeURIComponent(name), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "add_to_cart", metadata: { productId: item.product._id, productName: item.product.name, imageId: item.image?._id, source: "buy-photo", amount: Number(item.variant?.price ?? item.product.price ?? 0) * item.quantity, currency: storeData.store?.currency ?? "EUR" } }),
      }).catch(() => null);
    });
    setBuyOpen(false);
    setBuilder(undefined);
    setCartOpen(true);
    toast.success("Added to cart");
    return true;
  };

  useEffect(() => {
    let active = true;
    void browserStorageReady({ refresh: true }).then(() => {
      if (!active) return;
      setCart(loadStoreCart(cartKey));
      setHydratedKey(cartKey);
    });
    return () => { active = false; };
  }, [cartKey]);

  useEffect(() => {
    if (hydratedKey === cartKey) saveStoreCart(cartKey, cart);
  }, [cart, cartKey, hydratedKey]);

  useEffect(() => {
    if (hydratedKey !== cartKey || !storeData?.store?.enabled || !storeData.products) return;
    setCart((items) => reconcileStoreCart(items, storeData.products ?? []));
  }, [cartKey, hydratedKey, storeData]);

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
        const ownCatalog = catalog && (!collection?._id || catalog.collection?._id === collection._id) ? catalog : null;
        setStoreData(ownCatalog);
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
              onClick={() => router.push(storeHref)}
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
          onOpenStore={() => router.push(storeHref)}
          onPickProduct={(product, variantId) => {
            const ready = readyDigitalCartItem(product, selectedImage, variantId);
            if (ready) {
              addItems([ready]);
              return;
            }
            setBuilder({ product, variantId });
            setBuyOpen(false);
          }}
          onClose={() => setBuyOpen(false)}
        />
      )}

      {builder && (
        <PublicStoreProductBuilder
          open
          product={builder.product}
          images={builderImages}
          currency={storeData?.store?.currency ?? "EUR"}
          allowBulkBuy={storeData?.store?.allowBulkBuy !== false}
          initialImageId={selectedImage?._id}
          initialVariantId={builder.variantId}
          hasMoreImages={photoPage.hasMore}
          loadingImages={photoPage.loading}
          onLoadMoreImages={photoPage.loadMore}
          onClose={() => setBuilder(undefined)}
          onAdd={addItems}
        />
      )}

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
      <div className="mx-auto grid h-full max-h-[930px] w-full max-w-[1200px] overflow-hidden bg-white shadow-2xl lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.45fr)]">
        <div className="relative hidden items-center justify-center overflow-hidden bg-[#f3f1ee] p-10 lg:flex">
          <div className="absolute inset-0 bg-gradient-to-b from-[#e8e5e0]/50 via-transparent to-[#e1ddd6]/40" />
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
            <h2 className="min-w-0 text-lg font-medium">Order this photo</h2>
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
            <div className="mb-5 flex items-center gap-3 rounded-lg border p-3 lg:hidden">
              {isVideo(image) ? <video src={publicImageSrc(image.url)} muted preload="metadata" className="size-12 rounded object-cover" /> : <FallbackImage src={publicImageSrc(image.thumbnailUrl || image.url)} fallbackSrc={publicImageSrc(image.url)} alt="" className="size-12 rounded object-cover" />}
              <div className="min-w-0"><p className="text-xs font-medium">Selected photo</p><p className="truncate text-xs text-[#777]">{imageDisplayName(image, "Collection photo")}</p></div>
            </div>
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
                      className="flex min-h-11 w-full items-center justify-between gap-5 py-3 text-left text-sm"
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
            {description && <p className="mt-1 line-clamp-2 break-words text-sm text-[#666]">{description}</p>}
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{visibleVariants(product).length > 1 ? "From " : ""}{formatMoney(displayPrice(product), currency)}</p>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6337d8]">{product.type === "digital-download" ? "Buy" : "Choose"} <ChevronRight className="size-3.5" /></span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
