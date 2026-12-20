"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Check, ChevronDown, ImageIcon, Minus, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import {
  createCartItemId,
  defaultVariant,
  formatMoney,
  publicImageSrc,
  storeProductImages,
  stripHtml,
  type PublicStoreCartItem,
  type PublicStoreImage,
  type PublicStoreProduct,
  type PublicStoreVariant,
  type StoreCrop,
  visibleVariants,
} from "@/lib/public-store";
import { cn } from "@/lib/utils";
import { groupedProductOptions } from "@/lib/store-product-options";
import { PublicProductOptionControls } from "./public-product-option-controls";
import { imageDisplayName } from "@/lib/image-display-name";
import { FallbackImage } from "@/components/ui/fallback-image";

type BuilderStep = "product" | "photos" | "crop";

export function PublicStoreProductBuilder({
  open,
  product,
  images,
  currency,
  allowBulkBuy,
  initialImageId,
  initialVariantId,
  initialStep = "product",
  hasMoreImages = false,
  loadingImages = false,
  onLoadMoreImages,
  onClose,
  onAdd,
}: {
  open: boolean;
  product: PublicStoreProduct | null;
  images: PublicStoreImage[];
  currency: string;
  allowBulkBuy: boolean;
  initialImageId?: string;
  initialVariantId?: string;
  initialStep?: BuilderStep;
  hasMoreImages?: boolean;
  loadingImages?: boolean;
  onLoadMoreImages?: () => void;
  onClose: () => void;
  onAdd: (items: PublicStoreCartItem[]) => boolean | void;
}) {
  const variants = useMemo(() => product ? visibleVariants(product) : [], [product]);
  const [step, setStep] = useState<BuilderStep>("product");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [variantQuantities, setVariantQuantities] = useState<Record<string, number>>({});
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [activeCropImageId, setActiveCropImageId] = useState("");
  const [crop, setCrop] = useState<StoreCrop>(defaultCrop("4:3"));
  const [cropsByImageId, setCropsByImageId] = useState<Record<string, StoreCrop>>({});
  const [infoOpen, setInfoOpen] = useState(true);

  useEffect(() => {
    if (!open || !product) return;
    const initialVariant = variants.find((variant) => variant.id === initialVariantId) ?? defaultVariant(product);
    setStep(initialStep);
    setVariantId(initialVariant?.id ?? "");
    setQuantity(1);
    setVariantQuantities(initialVariant ? { [initialVariant.id]: 1 } : {});
    setSelectedImageIds(initialImageId ? [initialImageId] : []);
    setActiveCropImageId(initialImageId ?? "");
    setCrop(defaultCrop(variantAspect(product, initialVariant)));
    setCropsByImageId({});
  }, [initialImageId, initialVariantId, initialStep, open, product, variants]);

  if (!open || !product) return null;

  const groups = groupedProductOptions(product, variants);
  const multiVariantMode = !groups.length && variants.length > 1 && !product.limitOnePerCheckout && product.type !== "digital-download";
  const selectedVariants = multiVariantMode ? variants.filter((variant) => (variantQuantities[variant.id] ?? 0) > 0) : [];
  const selectedVariant = multiVariantMode ? (selectedVariants[0] ?? variants[0]) : (variants.find((variant) => variant.id === variantId) ?? variants[0]);
  const requiresPhoto = product.requiresPhoto !== false && !product.noImageRequired;
  const digital = product.type === "digital-download";
  const canCrop = !digital && product.allowCrop !== false;
  const canBulkSelect = Boolean(allowBulkBuy && product.allowBulkPurchase);
  const selectedImages = selectedImageIds
    .map((id) => images.find((image) => image._id === id))
    .filter(Boolean) as PublicStoreImage[];
  const activeCropImage = images.find((image) => image._id === activeCropImageId) ?? selectedImages[0];
  const buyPhotoMode = Boolean(initialImageId && selectedImages.length);
  const price = Number(selectedVariant?.price ?? product.price ?? 0);
  const activeCropIndex = Math.max(0, selectedImages.findIndex((image) => image._id === activeCropImageId));

  const choosePhoto = (imageId: string) => {
    if (!canBulkSelect) {
      setSelectedImageIds([imageId]);
      setActiveCropImageId(imageId);
      return;
    }
    setSelectedImageIds((current) =>
      current.includes(imageId)
        ? current.filter((id) => id !== imageId)
        : [...current, imageId],
    );
    setActiveCropImageId(imageId);
  };

  const startAdd = () => {
    if (multiVariantMode && !selectedVariants.length) {
      toast.error("Choose at least one size");
      return;
    }
    if (product.variants?.length && !selectedVariant) {
      toast.error("Choose a product size or variation");
      return;
    }
    if (!requiresPhoto) {
      completeAdd([]);
      return;
    }
    if (selectedImages.length) {
      if (canCrop) {
        setActiveCropImageId(selectedImages[0]._id);
        setCrop(cropsByImageId[selectedImages[0]._id] ?? defaultCrop(variantAspect(product, selectedVariant)));
        setStep("crop");
        return;
      }
      completeAdd(selectedImages);
      return;
    }
    if (!images.length) {
      toast.error("This collection has no photos available for this product");
      return;
    }
    setStep("photos");
  };

  const continueFromPhotos = () => {
    if (!selectedImages.length) {
      toast.error("Choose at least one photo");
      return;
    }
    if (canCrop) {
      setActiveCropImageId(selectedImages[0]._id);
      setCrop(cropsByImageId[selectedImages[0]._id] ?? defaultCrop(variantAspect(product, selectedVariant)));
      setStep("crop");
      return;
    }
    completeAdd(selectedImages);
  };

  const completeAdd = (chosen: PublicStoreImage[], customCrop?: StoreCrop, customCropsByImageId?: Record<string, StoreCrop>) => {
    if (product.variants?.length && !selectedVariant) {
      toast.error("This product has no available variation");
      return;
    }
    const targets = requiresPhoto ? chosen : [undefined];
    const selections = multiVariantMode
      ? selectedVariants.map((variant) => ({ variant, quantity: variantQuantities[variant.id] ?? 1 }))
      : [{ variant: selectedVariant, quantity: (digital || product.limitOnePerCheckout) ? 1 : Math.max(1, quantity) }];
    const items = targets.flatMap((image) => selections.map((selection) => {
      const baseCrop = image && canCrop
        ? customCropsByImageId?.[image._id] ?? customCrop ?? defaultCrop(variantAspect(product, selection.variant))
        : undefined;
      return {
        id: createCartItemId(product, selection.variant, image),
        product,
        variant: selection.variant,
        image,
        crop: baseCrop ? { ...baseCrop, aspectRatio: variantAspect(product, selection.variant) } : undefined,
        quantity: Math.max(1, selection.quantity),
      };
    }));
    if (onAdd(items) !== false) onClose();
  };
  const saveActiveCrop = () => {
    if (!activeCropImage) return cropsByImageId;
    const next = { ...cropsByImageId, [activeCropImage._id]: crop };
    setCropsByImageId(next);
    return next;
  };
  const nextCropPhoto = () => {
    const next = saveActiveCrop();
    const nextImage = selectedImages[activeCropIndex + 1];
    if (!nextImage) return completeAdd(selectedImages, undefined, next);
    setActiveCropImageId(nextImage._id);
    setCrop(next[nextImage._id] ?? defaultCrop(variantAspect(product, selectedVariant)));
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/65 p-0 md:p-5" role="dialog" aria-modal="true">
      <div className="mx-auto flex h-full max-h-[960px] w-full max-w-[1180px] flex-col overflow-hidden bg-white shadow-2xl">
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4 md:px-8">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8c8c8c]">
              {step === "product"
                ? buyPhotoMode ? "Buy This Photo" : product.category || "Product"
                : step === "photos" ? "Choose photos" : "Adjust crop"}
            </p>
            <p className="truncate text-base font-medium">{product.name}</p>
          </div>
          <button className="flex size-10 items-center justify-center" onClick={onClose} aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        {step === "product" && (
          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1.15fr)_minmax(390px,0.85fr)]">
            <ProductPreview product={product} selectedImage={buyPhotoMode ? selectedImages[0] : undefined} />
            <div className="p-5 sm:p-6 md:p-10">
              <h2 className="break-words text-2xl font-normal tracking-tight sm:text-3xl">{product.name}</h2>
              <p className="mt-3 text-lg">From {formatMoney(price, currency)}</p>
              {product.description && (
                <p className="mt-6 text-sm leading-7 text-[#565656]">{stripHtml(product.description)}</p>
              )}
              {product.type === "package" && Boolean(product.packageItems?.length) && (
                <div className="mt-7 border bg-[#f8f8f6] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#777]">Package includes</p>
                  <div className="mt-3 grid gap-2 text-sm text-[#555]">
                    {product.packageItems?.map((item, index) => (
                      <p key={`${item.productId ?? item.name}-${index}`} className="flex justify-between gap-4">
                        <span>{item.name}</span>
                        <span className="shrink-0">x{item.quantity || 1}</span>
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {groups.length > 0 && (
                <div className="mt-8">
                  <PublicProductOptionControls groups={groups} variants={variants} selected={selectedVariant} onChange={(variant) => {
                    setVariantId(variant.id);
                    setCrop(defaultCrop(variantAspect(product, variant)));
                    setCropsByImageId({});
                  }} />
                </div>
              )}
              {!groups.length && variants.length > 0 && (
                <div className="mt-8">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#777]">Size / option</p>
                  {multiVariantMode && <p className="mb-3 text-xs leading-5 text-[#777]">Select as many sizes as you need. Each selected size has its own quantity.</p>}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {variants.map((variant) => {
                      const variantQuantity = variantQuantities[variant.id] ?? 0;
                      const selected = multiVariantMode ? variantQuantity > 0 : selectedVariant?.id === variant.id;
                      return <div key={variant.id} className={cn("border px-3 py-3 transition", selected ? "border-[#6337d8] bg-[#f3efff] text-[#4f2bb7] ring-1 ring-[#6337d8]/15" : "border-[#ded8eb]")}>
                        <button type="button" onClick={() => {
                          if (multiVariantMode) {
                            setVariantQuantities((current) => {
                              const next = { ...current };
                              if ((next[variant.id] ?? 0) > 0) delete next[variant.id]; else next[variant.id] = 1;
                              return next;
                            });
                          } else {
                            setVariantId(variant.id);
                            setCrop(defaultCrop(variantAspect(product, variant)));
                          }
                        }} className="flex w-full items-center justify-between gap-3 text-left text-sm">
                          <span>{variant.label}</span><span className="whitespace-nowrap text-[#666]">{formatMoney(variant.price, currency)}</span>
                        </button>
                        {multiVariantMode && selected && <div className="mt-3 flex h-10 items-center border border-[#cfc5e8] bg-white text-[#333]">
                          <button type="button" className="flex size-10 items-center justify-center border-r" onClick={() => setVariantQuantities((current) => ({ ...current, [variant.id]: Math.max(1, variantQuantity - 1) }))}><Minus className="size-3.5" /></button>
                          <input type="number" min={1} max={99} value={variantQuantity} onChange={(event) => setVariantQuantities((current) => ({ ...current, [variant.id]: Math.min(99, Math.max(1, Math.floor(Number(event.target.value) || 1))) }))} className="h-full min-w-0 flex-1 text-center text-sm outline-none" aria-label={`${variant.label} quantity`} />
                          <button type="button" className="flex size-10 items-center justify-center border-l" onClick={() => setVariantQuantities((current) => ({ ...current, [variant.id]: Math.min(99, variantQuantity + 1) }))}><Plus className="size-3.5" /></button>
                        </div>}
                      </div>;
                    })}
                  </div>
                </div>
              )}
              {!digital && !product.limitOnePerCheckout && !multiVariantMode && (
                <div className="mt-8">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#777]">Quantity</p>
                  <div className="inline-flex h-12 items-center rounded-[7px] border border-[#ded8eb] bg-white">
                    <button className="flex size-12 items-center justify-center" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>
                      <Minus className="size-4" />
                    </button>
                    <span className="w-12 text-center text-sm">{quantity}</span>
                    <button className="flex size-12 items-center justify-center" onClick={() => setQuantity((value) => Math.min(99, value + 1))}>
                      <Plus className="size-4" />
                    </button>
                  </div>
                </div>
              )}

              <button
                className="mt-9 h-12 w-full rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] px-6 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(99,55,216,.2)] transition hover:opacity-95 disabled:opacity-45"
                disabled={Boolean(product.variants?.length && !selectedVariant)}
                onClick={startAdd}
              >
                {digital
                  ? !requiresPhoto || selectedImages.length ? "Go to checkout" : "Choose photos"
                  : buyPhotoMode ? canCrop ? "Adjust photo" : "Add to cart"
                  : requiresPhoto ? "Choose photos" : "Add to cart"}
              </button>

              <div className="mt-9 border-t">
                <button
                  className="flex w-full items-center justify-between py-5 text-left text-sm font-medium"
                  onClick={() => setInfoOpen((value) => !value)}
                >
                  Product info
                  <ChevronDown className={cn("size-4 transition-transform", infoOpen && "rotate-180")} />
                </button>
                {infoOpen && (
                  <div className="pb-6 text-sm leading-7 text-[#555]">
                    <p>{stripHtml(product.productInfo) || stripHtml(product.description) || "Professional photo product made for this collection."}</p>
                    {product.productionNote && <p className="mt-3">{stripHtml(product.productionNote)}</p>}
                    {product.downloadSize && <p className="mt-3">Delivery: {product.downloadSize}</p>}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {step === "photos" && (
          <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[minmax(260px,0.75fr)_minmax(0,1.7fr)] lg:grid-rows-1">
            <aside className="flex items-center gap-3 border-b bg-[#f6f4f1] p-4 lg:flex-col lg:items-stretch lg:justify-start lg:overflow-y-auto lg:border-b-0 lg:border-r lg:p-6">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white lg:aspect-square lg:h-auto lg:w-full">
                {storeProductImages(product)[0] ? <FallbackImage src={publicImageSrc(storeProductImages(product)[0])} fallbackSources={storeProductImages(product).map(publicImageSrc)} alt={product.name} className="h-full w-full object-contain" /> : <ImageIcon className="size-8 text-[#999]" />}
              </div>
              <div className="min-w-0 lg:mt-2">
                <p className="text-base font-semibold">{product.name}</p>
                {selectedVariant?.label && <p className="mt-1 text-xs text-[#666]">{selectedVariant.label}</p>}
                <p className="mt-1 text-sm font-semibold">{formatMoney(price, currency)} each</p>
                {digital && product.downloadSize && <p className="mt-1 text-xs text-[#666]">{product.downloadSize}</p>}
                <p className="mt-2 text-xs text-[#666]">{selectedImages.length} selected</p>
              </div>
              {selectedImages.length > 0 && <div className="hidden flex-wrap gap-2 lg:flex">{selectedImages.slice(0, 12).map((image) => <FallbackImage key={image._id} src={publicImageSrc(image.thumbnailUrl || image.url)} fallbackSrc={publicImageSrc(image.url)} alt={imageDisplayName(image)} className="size-11 rounded object-cover" />)}</div>}
            </aside>
            <div className="flex min-h-0 min-w-0 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4 md:px-8">
              <div>
                <p className="text-sm font-medium">Select {canBulkSelect ? "one or more photos" : "one photo"}</p>
                <p className="mt-1 text-xs text-[#777]">{selectedImageIds.length} selected</p>
              </div>
              <div className="flex shrink-0 gap-2 sm:gap-3">
                {visibleVariants(product).length > 1 && <button className="h-10 border px-4 text-sm sm:px-5" onClick={() => setStep("product")}>Options</button>}
                <button className="h-10 rounded-[6px] bg-gradient-to-r from-[#5527c9] to-[#7436db] px-4 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(99,55,216,.18)] disabled:opacity-40 sm:px-6" disabled={!selectedImages.length} onClick={continueFromPhotos}>
                  {digital ? "Go to checkout" : canCrop ? "Adjust selected photos" : "Add to cart"}
                </button>
              </div>
            </div>
            <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-2 gap-2 overflow-y-auto p-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
              {images.map((image) => {
                const selected = selectedImageIds.includes(image._id);
                return (
                  <button
                    key={image._id}
                    type="button"
                    className={cn("group relative aspect-square overflow-hidden bg-[#eee]", selected && "ring-2 ring-[#6337d8] ring-offset-2")}
                    onClick={() => choosePhoto(image._id)}
                  >
                    <FallbackImage src={publicImageSrc(image.thumbnailUrl || image.url)} fallbackSrc={publicImageSrc(image.url)} alt={imageDisplayName(image, "Collection photo")} className="h-full w-full object-cover" />
                    <span className={cn("absolute right-2 top-2 flex size-7 items-center justify-center rounded-full border bg-white/95", selected ? "border-[#6337d8] bg-[#6337d8] text-white" : "border-white text-transparent") }>
                      <Check className="size-4" />
                    </span>
                  </button>
                );
              })}
              {(hasMoreImages || loadingImages) && <button type="button" className="col-span-full my-2 h-11 border text-sm font-medium disabled:opacity-50" disabled={loadingImages} onClick={onLoadMoreImages}>{loadingImages ? "Loading more photos..." : "Load more photos"}</button>}
            </div>
            </div>
          </div>
        )}

        {step === "crop" && activeCropImage && (
          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_390px]">
            <div className="flex min-h-[320px] flex-col items-center justify-center bg-[#ececea] p-4 sm:min-h-[420px] sm:p-8">
              <CropCanvas crop={crop} imageUrl={activeCropImage.url} alt="Crop preview" onChange={setCrop} />
              {selectedImages.length > 1 && (
                <div className="mt-4 flex max-w-[720px] gap-2 overflow-x-auto">
                  {selectedImages.map((image, index) => (
                    <button key={image._id} className={cn("size-14 shrink-0 border bg-white p-1", image._id === activeCropImage._id && "border-[#6337d8] ring-1 ring-[#6337d8]/20")} onClick={() => {
                      const next = saveActiveCrop();
                      setActiveCropImageId(image._id);
                      setCrop(next[image._id] ?? defaultCrop(variantAspect(product, selectedVariant)));
                    }}>
                      <FallbackImage src={publicImageSrc(image.thumbnailUrl || image.url)} fallbackSrc={publicImageSrc(image.url)} alt="" className="h-full w-full object-cover" />
                      <span className="sr-only">Photo {index + 1}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="p-5 sm:p-7 md:p-9">
              <h3 className="text-2xl font-normal">Adjust your photo</h3>
              <p className="mt-3 text-sm leading-6 text-[#666]">Whole photo shows first. Drag directly, zoom in or out, rotate, then save.</p>
              {selectedImages.length > 1 && <p className="mt-2 text-xs font-semibold text-[#777]">Photo {activeCropIndex + 1} of {selectedImages.length}</p>}
              <CropSlider label="Horizontal" min={-100} max={100} step={1} value={crop.x} onChange={(x) => setCrop((value) => ({ ...value, x }))} />
              <CropSlider label="Vertical" min={-100} max={100} step={1} value={crop.y} onChange={(y) => setCrop((value) => ({ ...value, y }))} />
              <CropSlider label="Zoom" min={0.2} max={4} step={0.05} value={crop.zoom} onChange={(zoom) => setCrop((value) => ({ ...value, zoom }))} />
              <div className="mt-7">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#777]">Rotation</p>
                <div className="flex gap-2">
                  <button className="flex h-11 flex-1 items-center justify-center gap-2 border text-sm" onClick={() => setCrop((value) => ({ ...value, rotation: value.rotation - 90 }))}>
                    <RotateCcw className="size-4" /> Left
                  </button>
                  <button className="flex h-11 flex-1 items-center justify-center gap-2 border text-sm" onClick={() => setCrop((value) => ({ ...value, rotation: value.rotation + 90 }))}>
                    <RotateCw className="size-4" /> Right
                  </button>
                </div>
              </div>
              <div className="mt-9 flex gap-3">
                <button className="h-12 flex-1 border text-sm" onClick={() => setStep("product")}>Back</button>
                <button className="h-12 flex-[1.4] rounded-[7px] bg-gradient-to-r from-[#5527c9] to-[#7436db] text-sm font-semibold text-white shadow-[0_10px_24px_rgba(99,55,216,.18)]" onClick={nextCropPhoto}>
                  {selectedImages.length > 1 && activeCropIndex < selectedImages.length - 1 ? "Next Photo" : "Add to Cart"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ProductPreview({
  product,
  selectedImage,
}: {
  product: PublicStoreProduct;
  selectedImage?: PublicStoreImage;
}) {
  const covers = storeProductImages(product);
  const previews = covers.length ? covers : selectedImage ? [selectedImage.url] : [];
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [product._id, selectedImage?._id]);
  return (
    <div className="flex min-h-[320px] flex-col bg-[#f3f3f2] p-5 sm:min-h-[420px] sm:p-6 md:p-10">
      <div className="flex min-h-[260px] flex-1 items-center justify-center sm:min-h-[380px]">
        {previews[active] ? (
          <FallbackImage src={publicImageSrc(previews[active])} fallbackSources={covers.length ? previews.map(publicImageSrc) : [publicImageSrc(selectedImage?.thumbnailUrl)]} alt={covers.length ? product.name : imageDisplayName(selectedImage, product.name)} className="max-h-[680px] w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center text-[#8b8b8b]"><ImageIcon className="size-10" /><span className="mt-3 text-sm">Product preview</span></div>
        )}
      </div>
      {selectedImage && (
        <div className="mt-5 flex items-center gap-3 rounded-lg border bg-white p-3">
          <FallbackImage src={publicImageSrc(selectedImage.thumbnailUrl || selectedImage.url)} fallbackSrc={publicImageSrc(selectedImage.url)} alt="Selected photo" className="size-14 shrink-0 rounded object-cover" />
          <div className="min-w-0"><p className="text-xs font-semibold">Selected photo</p><p className="mt-1 truncate text-xs text-[#777]">{imageDisplayName(selectedImage, "Collection photo")}</p></div>
        </div>
      )}
      {previews.length > 1 && (
        <div className="mt-5 flex justify-center gap-2 overflow-x-auto">
          {previews.map((image, index) => (
            <button key={`${image}-${index}`} className={cn("size-16 shrink-0 border bg-white p-1", active === index && "border-[#6337d8] ring-1 ring-[#6337d8]/20")} onClick={() => setActive(index)}>
              <FallbackImage src={publicImageSrc(image)} fallbackSources={previews.map(publicImageSrc)} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CropSlider({ label, min, max, step, value, onChange }: { label: string; min: number; max: number; step: number; value: number; onChange: (value: number) => void }) {
  return (
    <label className="mt-7 block">
      <span className="flex items-center justify-between text-xs font-medium"><span>{label}</span><span className="text-[#777]">{Number(value).toFixed(step < 1 ? 2 : 0)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="mt-3 w-full accent-[#6337d8]" />
    </label>
  );
}

export function CropCanvas({
  crop,
  imageUrl,
  alt,
  onChange,
}: {
  crop: StoreCrop;
  imageUrl?: string;
  alt: string;
  onChange: (crop: StoreCrop) => void;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; cropX: number; cropY: number } | null>(null);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame) return;
    const rect = frame.getBoundingClientRect();
    const dx = ((event.clientX - drag.x) / rect.width) * 100;
    const dy = ((event.clientY - drag.y) / rect.height) * 100;
    onChange({ ...crop, x: clamp(drag.cropX + dx, -100, 100), y: clamp(drag.cropY + dy, -100, 100) });
  };

  return (
    <div
      ref={frameRef}
      className="relative w-full max-w-[720px] touch-none overflow-hidden bg-white shadow-xl"
      style={{ aspectRatio: cropAspectNumber(crop.aspectRatio) }}
      onPointerDown={(event) => {
        dragRef.current = { x: event.clientX, y: event.clientY, cropX: crop.x, cropY: crop.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={() => { dragRef.current = null; }}
      onPointerCancel={() => { dragRef.current = null; }}
    >
      <img
        src={publicImageSrc(imageUrl)}
        alt={alt}
        className="absolute left-1/2 top-1/2 h-full w-full max-w-none cursor-grab object-contain active:cursor-grabbing"
        draggable={false}
        style={{ objectFit: crop.fit === "cover" ? "cover" : "contain", transform: `translate(calc(-50% + ${crop.x}%), calc(-50% + ${crop.y}%)) scale(${crop.zoom}) rotate(${crop.rotation}deg)` }}
      />
      <div className="pointer-events-none absolute inset-0 border border-white/70 shadow-[inset_0_0_0_999px_rgba(0,0,0,0.04)]" />
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function variantAspect(product: PublicStoreProduct, variant?: PublicStoreVariant) {
  const size = Object.entries(variant?.options ?? {}).find(([name]) => name.toLowerCase() === "size")?.[1];
  const legacyLabel = !product.options?.some((option) => option.displayLayout) ? variant?.label : undefined;
  const match = String(size ?? legacyLabel ?? "").match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
  return match ? `${match[1]}:${match[2]}` : "4:3";
}

function cropAspectNumber(value: string) {
  const [width, height] = value.split(":").map(Number);
  return width > 0 && height > 0 ? width / height : 4 / 3;
}

export function defaultCrop(aspectRatio = "4:3"): StoreCrop {
  return { x: 0, y: 0, width: 100, height: 100, zoom: 1, rotation: 0, aspectRatio, fit: "contain" };
}

