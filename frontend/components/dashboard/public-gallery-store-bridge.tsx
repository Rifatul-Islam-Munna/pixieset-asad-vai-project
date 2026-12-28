"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browserStorageReady } from "@/lib/browser-storage.mjs";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useGalleryStoreCatalog } from "@/hooks/use-gallery-store-catalog";
import { useStoreGalleryImages } from "@/hooks/use-store-gallery-images";
import { useStoreCartSync } from "@/hooks/use-store-cart-sync";
import { PublicStoreProductBuilder } from "./public-store-product-builder";
import { ChevronRight, ImageIcon, ShoppingBag, Store, X } from "lucide-react";
import { cn } from "@/lib/utils";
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
  storeProductImages,
  visibleVariants,
  type GalleryStorePhotoSelection,
  type PublicStoreCartItem,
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
  const [navHost, setNavHost] = useState<HTMLElement | null>(null);
  const [cartHost, setCartHost] = useState<HTMLElement | null>(null);
  const [activeImageId, setActiveImageId] = useState("");
  const [buyOpen, setBuyOpen] = useState(false);
  const [printRequestOpen, setPrintRequestOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [builder, setBuilder] = useState<{ product: PublicStoreProduct; variantId?: string }>();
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
  const {catalog: storeData, isFetching, isError, isStale, refetch} = useGalleryStoreCatalog(identifier, name, collection?._id, enabled);
  const refreshCatalog = useCallback(() => {
    // A prefetch in progress is shared with the first open. Do not abort it.
    if (isStale && !isFetching) void refetch({ cancelRefetch: false });
  }, [isStale, isFetching, refetch]);
  const trackStoreOpen = useCallback(() => {
    void fetch("/api/public-print-store/" + encodeURIComponent(identifier) + "/activity?siteSlug=" + encodeURIComponent(name), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({type:"store_view",metadata:{source:"buy-photo"}}),
    }).catch(() => null);
  }, [identifier,name]);
  useStoreCartSync(cartKey, hydratedKey === cartKey, setCart, storeData?.products);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const catalogMessage = !storeData && isError ? "The store could not be loaded. Please try again." : "";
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
    if (!storeData?.store?.enabled || !incoming.length || hydratedKey !== cartKey) {
      toast.error("Your cart is not ready. Please try again.");
      return false;
    }
    const verified = reconcileStoreCart(incoming, storeData.products ?? []);
    if (verified.length !== incoming.length) {
      toast.error("This product is no longer available. Please reopen the store.");
      return false;
    }
    // Reconcile with the exact gallery price sheet before merging the selection.
    const existing = reconcileStoreCart(cart, storeData.products ?? []);
    const next = mergeStoreCart(existing, verified);
    if (!saveStoreCart(cartKey, next)) {
      toast.error("Your cart could not be saved. Please try again.");
      return false;
    }
    setCart(next);
    verified.forEach((item) => {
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
      refreshCatalog();
      trackStoreOpen();
      setActiveImageId(image._id);
      setBuyOpen(action === "buy");
      setPrintRequestOpen(action === "request");
    };
    window.addEventListener(GALLERY_STORE_PHOTO_EVENT, openPhotoStore);
    return () => window.removeEventListener(GALLERY_STORE_PHOTO_EVENT, openPhotoStore);
  }, [enabled, refreshCatalog, trackStoreOpen]);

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
            onClick={() => { refreshCatalog(); trackStoreOpen(); setCartOpen(true); }}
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
          products={storeData?.store?.enabled === false ? [] : isVideo(selectedImage) ? (storeData?.products ?? []).filter((product) => product.type === "digital-download") : storeData?.products ?? []}
          catalogMessage={catalogMessage}
          loading={!storeData && !isError}
          onRetry={() => void refetch({cancelRefetch:false})}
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
  loading,
  onRetry,
  onOpenStore,
  onPickProduct,
  onClose,
}: {
  image: GalleryImage;
  products: PublicStoreProduct[];
  catalogMessage: string;
  currency: string;
  loading: boolean;
  onRetry: () => void;
  onOpenStore: () => void;
  onPickProduct: (product: PublicStoreProduct, variantId?: string) => void;
  onClose: () => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const availableProducts = useMemo(() => products.filter(product => product.active !== false), [products]);
  const categories = useMemo(() => categoryNames(availableProducts), [availableProducts]);
  const tab = categories.includes(selectedCategory) ? selectedCategory : categories[0];
  const activeProducts = useMemo(() => availableProducts
    .filter(product => productCategory(product) === tab)
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0)), [availableProducts,tab]);
  const photoSrc = publicImageSrc(image.thumbnailUrl || image.url);
  const fullSrc = publicImageSrc(image.url);
  const video = isVideo(image);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("[data-buy-photo-close]")?.focus({preventScroll:true});
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); closeRef.current(); return;
      }
      if (event.key !== "Tab") return;
      const elements = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])') ?? []).filter(el=>el.getClientRects().length);
      const first=elements[0], last=elements.at(-1);
      if (event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
      else if(!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown",key,true); previous?.focus({preventScroll:true}); };
  }, []);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 sm:p-5" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Buy this photo" data-buy-photo-dialog
        className="relative grid h-[100dvh] w-full max-w-[1120px] overflow-hidden bg-white text-[#252522] shadow-2xl sm:h-[min(84dvh,800px)] sm:max-h-[800px] lg:grid-cols-[minmax(270px,1fr)_minmax(0,2fr)]">
        <div className="relative hidden min-h-0 items-center justify-center overflow-hidden bg-[#e8e5df] px-8 py-10 lg:flex">
          {!video && photoSrc && <div aria-hidden="true" className="absolute inset-[-10%] bg-cover bg-center opacity-65 blur-[34px] scale-110" style={{backgroundImage:`url(${JSON.stringify(photoSrc)})`}}/>}
          <div className="absolute inset-0 bg-white/15"/>
          {video ? (
            <video src={fullSrc} className="relative z-10 max-h-[78%] w-full object-contain shadow-lg" preload="metadata" muted />
          ) : (
            <FallbackImage src={photoSrc} fallbackSrc={fullSrc} alt={imageDisplayName(image,"Selected photo")} decoding="async"
              className="relative z-10 max-h-[78%] w-full object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.18)]"/>
          )}
        </div>
        <div className="flex min-h-0 min-w-0 flex-col bg-white">
          <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-3 sm:px-8 sm:pt-7">
            <h2 className="min-w-0 text-lg font-medium tracking-tight">Buy this photo</h2>
            <div className="flex shrink-0 items-center gap-2 sm:gap-5">
              <button type="button" onClick={onOpenStore} className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap text-xs text-[#73736e] transition hover:text-black sm:text-sm">
                Visit Store <ChevronRight className="size-3.5"/>
              </button>
              <button type="button" data-buy-photo-close className="grid size-10 place-items-center text-[#4d4d49] hover:bg-[#f2f2ef] focus-visible:outline-2 focus-visible:outline-[#777]" onClick={onClose} aria-label="Close">
                <X className="size-5"/>
              </button>
            </div>
          </header>
          <div className="mx-5 mb-3 flex shrink-0 items-center gap-3 border-b border-[#ecebe8] pb-3 sm:mx-8 lg:hidden">
            {video ? <video src={fullSrc} muted preload="metadata" className="size-14 object-cover"/> : <FallbackImage src={photoSrc} fallbackSrc={fullSrc} alt="" className="size-14 object-cover"/>}
            <div className="min-w-0"><p className="text-xs font-medium">Selected photo</p><p className="mt-1 truncate text-xs text-[#777]">{imageDisplayName(image,"Collection photo")}</p></div>
          </div>
          <div role="group" aria-label="Product categories" className="mx-5 flex shrink-0 gap-5 overflow-x-auto border-b border-[#e6e5e2] sm:mx-8 sm:gap-7">
            {categories.map(category=>(
              <button key={category} type="button" aria-pressed={tab===category}
                className={cn("shrink-0 border-b-2 px-0.5 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[#777]",tab===category?"border-[#333] font-medium text-[#252522]":"border-transparent text-[#858580] hover:text-[#252522]")}
                onClick={()=>setSelectedCategory(category)}>
                {category==="Digital Downloads"?"Digital":category}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8 pt-5 sm:px-8">
            {loading ? <div role="status" aria-label="Loading products" className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5">
              {[0,1,2].map(i=><div key={i} aria-hidden="true" className="animate-pulse"><div className="aspect-square bg-[#efeeeb]"/><div className="mt-3 h-3 w-3/4 bg-[#efeeeb]"/><div className="mt-2 h-3 w-1/2 bg-[#efeeeb]"/></div>)}
            </div> : activeProducts.length ? (
              <ProductChoiceGrid products={activeProducts} currency={currency} onPickProduct={onPickProduct}/>
            ) : (
              <div className="py-14 text-center"><p className="text-sm text-[#777]">{catalogMessage||"No products are available for this photo."}</p>{catalogMessage&&<button type="button" onClick={onRetry} className="mt-4 border border-[#ddd] px-5 py-2 text-sm font-medium hover:bg-[#f7f7f5]">Try again</button>}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductChoiceGrid({products,currency,onPickProduct}: {
  products: PublicStoreProduct[];
  currency: string;
  onPickProduct: (product: PublicStoreProduct) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5">
      {products.map((product,index)=>{
        const images=storeProductImages(product).map(publicImageSrc);
        const preview=images[0];
        return (
          <button key={product._id} type="button" data-buy-photo-product={product._id}
            className="group min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#777]" onClick={()=>onPickProduct(product)}>
            <div className="relative aspect-square overflow-hidden bg-[#f2f1ef]">
              {preview ? <FallbackImage src={preview} fallbackSources={images.slice(1)} alt={product.name} loading={index<6?"eager":"lazy"} decoding="async"
                className="h-full w-full object-cover transition-transform duration-300 motion-reduce:transition-none group-hover:scale-[1.035]"/>
                : <div className="flex h-full flex-col items-center justify-center gap-2 text-[#8a8984]"><ImageIcon className="size-7"/><span className="px-2 text-center text-[10px]">No preview</span></div>}
              <span aria-hidden="true" className="absolute bottom-2 right-2 grid size-7 place-items-center bg-white/95 text-[#333] opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><ChevronRight className="size-4"/></span>
            </div>
            <h3 className="mt-3 break-words text-sm font-medium leading-5">{product.name}</h3>
            <p className="mt-1 text-xs text-[#777]">{visibleVariants(product).length>1?"From ":""}{formatMoney(displayPrice(product),currency)}</p>
          </button>
        );
      })}
    </div>
  );
}
