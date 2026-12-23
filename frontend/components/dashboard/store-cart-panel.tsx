"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { flushBrowserStorage } from "@/lib/browser-storage.mjs";
import { ArrowRight, ImageIcon, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  cartItemPrice,
  formatMoney,
  publicImageSrc,
  saveStoreCart,
  storeCartKey,
  storeProductImages,
  type PublicStoreCartItem,
  type PublicStoreData,
} from "@/lib/public-store";
import { imageDisplayName } from "@/lib/image-display-name";
import { FallbackImage } from "@/components/ui/fallback-image";
import { PhotoAdjustDialog } from "./photo-adjust-dialog";
import { StoreOrderPanel } from "./store-order-panel";

export function StoreCartPanel({
  open,
  items,
  data,
  identifier,
  checkoutHref,
  printRequestMode = false,
  onClose,
  onChange,
  onRemove,
  onClear,
}: {
  open: boolean;
  items: PublicStoreCartItem[];
  data?: PublicStoreData | null;
  identifier: string;
  checkoutHref?: string;
  printRequestMode?: boolean;
  onClose: () => void;
  onChange: (itemId: string, patch: Partial<PublicStoreCartItem>) => void;
  onRemove: (itemId: string) => void;
  onClear: () => void;
}) {
  const router = useRouter();
  const [orderOpen, setOrderOpen] = useState(false);
  const [cropItemId, setCropItemId] = useState("");
  const currency = data?.store?.currency ?? "EUR";
  const cropItem = items.find((item) => item.id === cropItemId);
  const subtotal = useMemo(
    () => printRequestMode ? 0 : items.reduce((sum, item) => sum + cartItemPrice(item) * item.quantity, 0),
    [items, printRequestMode],
  );
  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-black/45" role="dialog" aria-modal="true" aria-label="Shopping cart" data-store-cart-panel>
      <button className="absolute inset-0 cursor-default" aria-label="Close cart" onClick={onClose} />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[560px] flex-col bg-white font-sans text-[#202124] shadow-2xl">
        <header className="flex h-[80px] shrink-0 items-center justify-between gap-3 border-b border-[#e9e9e7] px-4 md:px-7">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{orderOpen ? "Checkout" : "Your cart"}</h2>
            <p className="text-xs text-[#777]">{count} {count === 1 ? "item" : "items"}</p>
          </div>
          <button className="flex size-11 items-center justify-center rounded-full border border-[#e9e9e7] transition hover:bg-[#f5f5f4]" onClick={onClose} aria-label="Close shopping cart"><X className="size-5" /></button>
        </header>

        {!items.length ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-[#f3f3f1]"><ShoppingBag className="size-7" /></span>
            <h2 className="mt-5 text-xl font-medium">Your cart is empty</h2>
            <p className="mt-2 max-w-[300px] text-sm leading-6 text-[#666]">Choose a print, wall-art product or digital download from this collection.</p>
            <button className="mt-7 h-11 rounded-lg bg-[#252525] px-7 text-sm font-semibold text-white" onClick={onClose}>Continue Shopping</button>
          </div>
        ) : orderOpen ? (
          <StoreOrderPanel
            items={items}
            data={data}
            identifier={identifier}
            printRequestMode={printRequestMode}
            onBack={() => setOrderOpen(false)}
            onClear={onClear}
          />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 md:px-7">
              {items.map((item) => {
                const productImages = storeProductImages(item.product);
                const photoSrc = publicImageSrc(item.image?.thumbnailUrl || item.image?.url);
                const coverSrc = publicImageSrc(productImages[0]) || photoSrc;
                const digital = item.product.type === "digital-download";
                return (
                  <article key={item.id} data-cart-item className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 border-b border-[#e9e9e7] py-5 sm:grid-cols-[108px_minmax(0,1fr)] sm:gap-4">
                    <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-[#ececeb] bg-[#f5f5f3]">
                      {coverSrc ? <FallbackImage
                        src={coverSrc}
                        fallbackSources={[...productImages.map(publicImageSrc), photoSrc, publicImageSrc(item.image?.url)]}
                        alt={item.product.name}
                        className="h-full w-full object-contain"
                      /> : <ImageIcon className="size-7 text-[#999]" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-[#777]">{digital ? "Digital download" : item.product.category || "Print product"}</p>
                          <h3 className="mt-1 break-words text-sm font-semibold leading-5">{item.product.name}</h3>
                          {item.variant?.label && <p className="mt-1 break-words text-xs text-[#666]">{item.variant.label}</p>}
                          {digital && item.product.downloadSize && <p className="mt-1 break-words text-xs text-[#666]">{item.product.downloadSize}</p>}
                        </div>
                        <button className="flex size-9 shrink-0 items-center justify-center rounded-full text-[#777] transition hover:bg-red-50 hover:text-red-600" onClick={() => onRemove(item.id)} aria-label={"Remove " + item.product.name}><Trash2 className="size-4" /></button>
                      </div>
                      {item.image ? (
                        <div className="mt-3 flex min-w-0 items-center gap-2 rounded-lg bg-[#f6f6f5] p-2">
                          <div className="size-10 shrink-0 overflow-hidden rounded bg-[#e8e8e6]">
                            {photoSrc && <FallbackImage src={photoSrc} fallbackSrc={publicImageSrc(item.image.url)} alt="Selected photo" className="h-full w-full"
                              style={item.crop ? { objectFit: item.crop.fit === "contain" ? "contain" : "cover", transform: "translate(" + item.crop.x / 3 + "%, " + item.crop.y / 3 + "%) scale(" + item.crop.zoom + ") rotate(" + item.crop.rotation + "deg)" } : { objectFit: "cover" }} />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-medium text-[#777]">Selected photo</p>
                            <p className="truncate text-xs font-medium" title={imageDisplayName(item.image)}>{imageDisplayName(item.image)}</p>
                          </div>
                        </div>
                      ) : digital && item.product.downloadType === "all-photos" ? (
                        <p className="mt-3 rounded-md bg-[#f6f6f5] px-2.5 py-2 text-xs font-medium text-[#555]">All photos in this gallery</p>
                      ) : null}
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        {digital || item.product.limitOnePerCheckout ? <span className="text-xs text-[#777]">Qty {item.quantity}</span> : (
                          <div className="inline-flex h-10 items-center rounded-lg border border-[#dededb]">
                            <button className="flex size-10 items-center justify-center disabled:opacity-40" aria-label="Decrease quantity" disabled={item.quantity <= 1} onClick={() => onChange(item.id, { quantity: Math.max(1, item.quantity - 1) })}><Minus className="size-3.5" /></button>
                            <span className="w-7 text-center text-sm tabular-nums">{item.quantity}</span>
                            <button className="flex size-10 items-center justify-center disabled:opacity-40" aria-label="Increase quantity" disabled={item.quantity >= 99} onClick={() => onChange(item.id, { quantity: Math.min(99, item.quantity + 1) })}><Plus className="size-3.5" /></button>
                          </div>
                        )}
                        <span className="text-sm font-semibold tabular-nums">{printRequestMode ? "Free" : formatMoney(cartItemPrice(item) * item.quantity, currency)}</span>
                      </div>
                      {item.crop && <button className="mt-3 text-xs font-medium underline underline-offset-4" onClick={() => setCropItemId(item.id)}>Edit crop</button>}
                    </div>
                  </article>
                );
              })}
            </div>
            <footer className="shrink-0 border-t bg-white px-4 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] md:px-7">
              <div className="flex items-center justify-between text-base font-semibold"><span>{printRequestMode ? "Print request" : "Subtotal"}</span><span>{printRequestMode ? "Free" : formatMoney(subtotal, currency)}</span></div>
              <button
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#252525] text-sm font-semibold text-white transition hover:bg-black"
                onClick={async () => {
                  if (checkoutHref) {
                    if (!saveStoreCart(storeCartKey(data?.collection?._id ?? identifier), items)) {
                      toast.error("Your cart could not be saved. Please try again.");
                      return;
                    }
                    await flushBrowserStorage();
                    router.push(checkoutHref);
                  } else setOrderOpen(true);
                }}
              >
                {printRequestMode ? "Continue to print request" : "Checkout"} <ArrowRight className="size-4" />
              </button>
              <button className="mt-2 h-11 w-full rounded-lg border border-[#dededb] text-sm font-medium transition hover:bg-[#f6f6f5]" onClick={onClose}>Continue shopping</button>
              <button className="mt-2 h-9 w-full text-xs font-medium text-[#777] hover:text-red-600" onClick={onClear}>Clear cart</button>
            </footer>
          </>
        )}

        {cropItem && (
          <PhotoAdjustDialog
            item={cropItem}
            onClose={() => setCropItemId("")}
            onSave={(crop) => {
              onChange(cropItem.id, { crop });
              setCropItemId("");
              toast.success("Crop updated");
            }}
          />
        )}
      </aside>
    </div>
  );
}
