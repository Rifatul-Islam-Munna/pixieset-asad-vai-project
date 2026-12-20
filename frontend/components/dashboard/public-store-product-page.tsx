"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { imageDisplayName } from "@/lib/image-display-name";
import { ChevronDown, ImageIcon, ShoppingBag } from "lucide-react";
import { useStoreGalleryImages } from "@/hooks/use-store-gallery-images";
import { toast } from "sonner";
import { groupedProductOptions } from "@/lib/store-product-options";
import { PublicProductOptionControls } from "./public-product-option-controls";
import { PublicStoreProductBuilder } from "./public-store-product-builder";
import { StoreCartPanel } from "./store-cart-panel";
import { FallbackImage } from "@/components/ui/fallback-image";
import {
  defaultVariant,
  displayPrice,
  formatMoney,
  publicImageSrc,
  storeProductImages,
  storeCartKey,
  reconcileStoreCart,
  mergeStoreCart,
  readyDigitalCartItem,
  saveStoreCart,
  stripHtml,
  visibleVariants,
  type PublicStoreCartItem,
  type PublicStoreData,
} from "@/lib/public-store";

export function PublicStoreProductPage({
  data,
  identifier,
  backHref,
  productSlug,
  initialImageId,
  initialVariantId,
  siteSlug,
  gallerySlug,
}: {
  data?: PublicStoreData | null;
  identifier: string;
  backHref: string;
  productSlug: string;
  initialImageId?: string;
  initialVariantId?: string;
  siteSlug: string;
  gallerySlug: string;
}) {
  const router = useRouter();
  const products = data?.products ?? [];
  const product = products.find(
    (item) => item.active !== false && (item.slug === productSlug || item._id === productSlug),
  );
  const related = products
    .filter(
      (item) =>
        item.active !== false &&
        item._id !== product?._id &&
        item.category === product?.category,
    )
    .slice(0, 4);
  const currency = data?.store?.currency ?? "EUR";
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderInitialImage, setBuilderInitialImage] = useState<string>();
  const [variantChoice, setVariantChoice] = useState<{ productId: string; variantId: string }>();
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<PublicStoreCartItem[]>([]);
  const [hydratedKey, setHydratedKey] = useState("");
  const [activePreview, setActivePreview] = useState(0);
  const [infoOpen, setInfoOpen] = useState(true);
  const cartKey = storeCartKey(data?.collection?._id ?? identifier);
  const requiresPhoto = product?.requiresPhoto !== false && !product?.noImageRequired;
  const photoPage = useStoreGalleryImages(identifier, siteSlug, gallerySlug, Boolean(product && data?.store?.enabled && requiresPhoto), initialImageId);
  const photos = photoPage.images.filter((image) => product?.type === "digital-download" || (image.mediaType !== "video" && !image.mimetype?.startsWith("video/")));
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const previews = useMemo(
    () => product ? storeProductImages(product) : [],
    [product],
  );

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(cartKey);
      const saved = stored ? JSON.parse(stored) as PublicStoreCartItem[] : [];
      setCart(data?.store?.enabled && data.products ? reconcileStoreCart(saved, data.products) : saved);
    } catch {
      window.localStorage.removeItem(cartKey);
    }
    setHydratedKey(cartKey);
  }, [cartKey, data]);

  useEffect(() => {
    if (hydratedKey !== cartKey || !data?.store?.enabled) return;
    window.localStorage.setItem(cartKey, JSON.stringify(cart));
  }, [cart, cartKey, hydratedKey, data?.store?.enabled]);

  useEffect(() => setActivePreview(0), [product?._id]);

  const addItems = (incoming: PublicStoreCartItem[], checkoutNow = product?.type === "digital-download") => {
    if (hydratedKey !== cartKey || !incoming.length) return false;
    const next = mergeStoreCart(reconcileStoreCart(cart, products), incoming);
    if (!saveStoreCart(cartKey, next)) {
      toast.error("Your cart could not be saved. Please allow browser storage and try again.");
      return false;
    }
    setCart(next);
    if (checkoutNow) router.push(backHref + "/checkout");
    else setCartOpen(true);
    incoming.forEach((item) => {
      void fetch("/api/public-print-store/" + encodeURIComponent(identifier) + "/activity?siteSlug=" + encodeURIComponent(siteSlug), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "add_to_cart", metadata: { productId: item.product._id, productName: item.product.name, imageId: item.image?._id, source: initialImageId ? "buy-photo" : "public-store", amount: Number(item.variant?.price ?? item.product.price ?? 0) * item.quantity, currency } }),
      }).catch(() => null);
    });
    toast.success(incoming.length > 1 ? `${incoming.length} products added` : "Product added");
    return true;
  };

  if (!data || data.store?.enabled === false || !product) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-center">
        <div>
          <h1 className="text-2xl font-medium">Product unavailable</h1>
          <Link href={`${backHref}/store`} className="mt-6 inline-flex border px-6 py-3 text-sm">
            Back to store
          </Link>
        </div>
      </main>
    );
  }

  const variants = visibleVariants(product);
  const groups = groupedProductOptions(product, variants);
  const chosenVariant =
    (variantChoice?.productId === product._id && variants.find((variant) => variant.id === variantChoice.variantId)) ||
    variants.find((variant) => variant.id === initialVariantId) || defaultVariant(product);
  const chooseVariant = (variantId: string) => setVariantChoice({ productId: product._id, variantId });
  const selectedPhoto = photos.find((image) => image._id === initialImageId);
  const readyDownload = readyDigitalCartItem(product, selectedPhoto, chosenVariant?.id);
  const productType =
    product.type === "digital-download" ? "Digital download" :
    product.type === "package" ? "Package" :
    product.category === "Wall Art" ? "Wall art" : product.category || "Physical product";

  return (
    <main className="min-h-screen bg-white text-[#171717]">
      <header className="sticky top-0 z-40 border-b bg-white">
        <div className="flex h-[68px] items-center justify-between gap-5 px-4 md:px-8">
          <Link href={backHref} className="min-w-0">
            <h1 className="truncate text-sm font-medium uppercase tracking-[0.05em] md:text-base">
              {data.collection?.name}
            </h1>
            {data.collection?.studioName && (
              <p className="mt-1 truncate text-[9px] uppercase tracking-[0.26em] text-[#8a8a8a]">
                {data.collection.studioName}
              </p>
            )}
          </Link>
          <div className="flex items-center gap-6">
            <Link href={`${backHref}/store`} className="text-sm font-medium">Print Store</Link>
            <Link href={backHref} className="hidden text-sm text-[#777] md:block">View Gallery</Link>
            <button className="relative flex size-10 items-center justify-center" onClick={() => setCartOpen(true)} aria-label="Open cart">
              <ShoppingBag className="size-5" />
              {cartCount > 0 && (
                <span className="absolute right-0 top-0 flex size-5 items-center justify-center rounded-full bg-[#28b9a4] text-[10px] font-bold text-white">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-[1200px] px-5 pb-20 pt-8 md:px-8">
        <div className="mb-5 text-sm text-[#888]">
          <Link href={`${backHref}/store`}>Home</Link>
          <span className="mx-2">/</span>
          <span>{product.category}</span>
          <span className="mx-2">/</span>
          <span className="font-medium text-[#222]">{product.name}</span>
        </div>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(390px,0.95fr)]">
          <div className="overflow-hidden border bg-[#f6f4f1]">
            <div className="flex min-h-[260px] items-center justify-center p-4 sm:min-h-[380px] sm:p-8 lg:min-h-[560px]">
              {previews[activePreview] ? (
                <FallbackImage
                  src={publicImageSrc(previews[activePreview])}
                  fallbackSources={previews.map(publicImageSrc)}
                  alt={product.name}
                  className="max-h-[620px] w-full object-contain"
                />
              ) : <ImageIcon className="size-14 text-[#aaa]" aria-label="No product image" />}
            </div>
            {selectedPhoto && requiresPhoto && (
              <div className="flex items-center gap-3 border-t bg-white p-4">
                <FallbackImage src={publicImageSrc(selectedPhoto.thumbnailUrl || selectedPhoto.url)} fallbackSrc={publicImageSrc(selectedPhoto.url)} alt="Selected collection photo" className="size-16 shrink-0 rounded object-cover" />
                <div className="min-w-0"><p className="text-sm font-medium">Selected photo</p><p className="truncate text-xs text-[#777]">{imageDisplayName(selectedPhoto, "Collection photo")}</p></div>
              </div>
            )}
            {previews.length > 1 && (
              <div className="flex gap-2 overflow-x-auto border-t bg-white p-3">
                {previews.map((preview, index) => (
                  <button
                    key={`${preview}-${index}`}
                    className={`size-16 shrink-0 border p-1 ${
                      activePreview === index ? "border-black" : "border-transparent"
                    }`}
                    onClick={() => setActivePreview(index)}
                  >
                    <FallbackImage src={publicImageSrc(preview)} fallbackSources={previews.map(publicImageSrc)} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="py-1">
            <p className="text-[11px] uppercase tracking-[0.24em] text-[#888]">{product.category}</p>
            <h2 className="break-words text-3xl font-normal">{product.name}</h2>
            <p className="mt-3 text-lg">
              {chosenVariant
                ? formatMoney(chosenVariant.price, currency)
                : <>From {formatMoney(displayPrice(product), currency)}</>}
            </p>
            <p className="mt-6 whitespace-pre-wrap break-words text-sm leading-7 text-[#555]">
              {stripHtml(product.description)}
            </p>

            <div className="mt-8 grid gap-3 border bg-[#faf9f7] p-5 text-sm text-[#555]">
              <div className="flex items-center justify-between gap-4">
                <span>Made for</span>
                <span className="font-medium text-[#222]">
                  {product.downloadType === "all-photos" ? "Entire gallery" : selectedPhoto ? "Selected photo" : requiresPhoto ? "Collection photos" : "No photo selection needed"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Product type</span>
                <span className="font-medium text-[#222]">
                  {productType}
                </span>
              </div>
            </div>

            {groups.length > 0 ? (
              <div className="mt-8 grid gap-4">
                <PublicProductOptionControls
                  groups={groups}
                  variants={variants}
                  selected={chosenVariant}
                  onChange={(variant) => chooseVariant(variant.id)}
                />
              </div>
            ) : variants.length > 0 && (
              <div className="mt-8">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#777]">
                  Variations
                </p>
                <div className="flex flex-wrap gap-2">
                  {variants.map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={chosenVariant?.id === variant.id}
                      className={"border px-3 py-2 text-sm transition hover:border-black " + (chosenVariant?.id === variant.id ? "border-[#6337d8] bg-[#f4f0ff] text-[#6337d8]" : "")}
                      onClick={() => chooseVariant(variant.id)}
                    >
                      {variant.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {requiresPhoto && !photos.length && !photoPage.loading && !photoPage.hasMore && (
              <div className="mt-6 text-sm text-[#666]">
                <p>{photoPage.error || "No accessible photos. Open the gallery to unlock it first."}</p>
                <Link href={backHref} className="mt-2 inline-block underline">Open gallery</Link>
                {photoPage.error && <button type="button" className="ml-4 underline" onClick={photoPage.loadMore}>Try again</button>}
              </div>
            )}
            <button
              className="mt-8 h-12 w-full max-w-[340px] rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-sm font-semibold text-white disabled:opacity-50"
              disabled={hydratedKey !== cartKey || (requiresPhoto && !photos.length && !photoPage.hasMore) || Boolean(product.variants?.length && !chosenVariant)}
              onClick={() => {
                if (readyDownload) { addItems([readyDownload], true); return; }
                setBuilderInitialImage(selectedPhoto?._id);
                setBuilderOpen(true);
              }}
            >
              {readyDownload ? "Go to checkout" : requiresPhoto ? photoPage.loading && !photos.length ? "Loading photos..." : selectedPhoto ? "Customize selected photo" : "Choose photos" : "Add to cart"}
            </button>

            <div className="mt-10 border-y">
              <button
                className="flex w-full items-center justify-between py-5 text-sm font-medium"
                onClick={() => setInfoOpen((value) => !value)}
              >
                <span className="text-[11px] uppercase tracking-[0.2em]">Product info</span>
                <ChevronDown className={`size-4 transition ${infoOpen ? "rotate-180" : ""}`} />
              </button>
              {infoOpen && (
                <div className="pb-6 text-sm leading-7 text-[#555]">
                  <p>{stripHtml(product.productInfo) || "Personalize this product with your collection photos."}</p>
                  {product.productionNote && (
                    <p className="mt-3">{stripHtml(product.productionNote)}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {related.length > 0 && (
          <section className="pt-16">
            <h3 className="text-2xl font-normal">You Might Also Like</h3>
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((item) => {
                const images = storeProductImages(item);
                const preview = images[0];
                return (
                  <Link
                    key={item._id}
                    href={`${backHref}/store/${encodeURIComponent(item._id)}${
                      initialImageId ? `?imageId=${encodeURIComponent(initialImageId)}` : ""
                    }`}
                  >
                    <div className="aspect-square overflow-hidden bg-[#f2f2f0]">
                      {preview && (
                        <FallbackImage src={publicImageSrc(preview)} fallbackSources={images.map(publicImageSrc)} alt={item.name} className="h-full w-full object-cover" />
                      )}
                    </div>
                    <p className="mt-3 text-sm font-medium">{item.name}</p>
                    <p className="mt-1 text-sm text-[#888]">
                      From {formatMoney(displayPrice(item), currency)}
                    </p>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </section>

      <PublicStoreProductBuilder
        open={builderOpen}
        product={product}
        images={photos}
        initialStep={requiresPhoto && !builderInitialImage ? "photos" : "product"}
        hasMoreImages={photoPage.hasMore}
        loadingImages={photoPage.loading}
        onLoadMoreImages={photoPage.loadMore}
        currency={currency}
        allowBulkBuy={data.store?.allowBulkBuy !== false}
        initialImageId={builderInitialImage}
        initialVariantId={chosenVariant?.id}
        onClose={() => setBuilderOpen(false)}
        onAdd={addItems}
      />

      <StoreCartPanel
        open={cartOpen}
        items={cart}
        data={data}
        identifier={identifier}
        checkoutHref={backHref + "/checkout"}
        onClose={() => setCartOpen(false)}
        onChange={(itemId, patch) =>
          setCart((items) =>
            items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
          )
        }
        onRemove={(itemId) => setCart((items) => items.filter((item) => item.id !== itemId))}
        onClear={() => setCart([])}
      />
    </main>
  );
}
