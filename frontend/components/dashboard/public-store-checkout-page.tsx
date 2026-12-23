"use client";

import { useEffect, useMemo, useState } from "react";
import { browserStorageReady } from "@/lib/browser-storage.mjs";
import { useStoreCartSync } from "@/hooks/use-store-cart-sync";
import Link from "next/link";
import { ShoppingBag, LockKeyhole } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { StoreOrderPanel } from "./store-order-panel";
import { loadStoreCart, reconcileStoreCart, saveStoreCart, storeCartKey, type PublicStoreCartItem, type PublicStoreData } from "@/lib/public-store";

export function PublicStoreCheckoutPage({
  data,
  identifier,
  siteSlug,
  backHref,
}: {
  data?: PublicStoreData | null;
  identifier: string;
  siteSlug: string;
  backHref: string;
}) {
  const router = useRouter();
  const cartKey = storeCartKey(data?.collection?._id ?? identifier);
  const [items, setItems] = useState<PublicStoreCartItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  useStoreCartSync(cartKey, loaded, setItems, data?.products);
  const [catalogChanged, setCatalogChanged] = useState(false);
  const count = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);

  useEffect(() => {
    let active = true;
    void browserStorageReady({ refresh: true }).then(() => {
      if (!active) return;
      const saved = loadStoreCart(cartKey);
      const valid = data?.store?.enabled && data.products ? reconcileStoreCart(saved, data.products) : saved;
      setItems(valid);
      setCatalogChanged(valid.length !== saved.length);
      saveStoreCart(cartKey, valid);
      setLoaded(true);
    });
    return () => { active = false; };
  }, [cartKey, data]);

  const updateItems = (next: PublicStoreCartItem[]) => {
    if (!saveStoreCart(cartKey, next)) {
      toast.error("Your cart could not be updated. Please try again.");
      return;
    }
    setItems(next);
  };
  const clearCart = () => updateItems([]);

  return (
    <main className="min-h-screen bg-[#f7f6f3] text-[#222]">
      <header className="border-b border-[#e8e6e2] bg-white">
        <div className="mx-auto flex min-h-[64px] max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-7">
          <Link href={backHref} className="min-w-0">
            <p className="truncate text-base font-semibold tracking-tight">{data?.collection?.name ?? "Print Store"}</p>
            {data?.collection?.studioName && <p className="mt-1 truncate text-xs text-[#777]">{data.collection.studioName}</p>}
          </Link>
          <Link href={backHref} className="shrink-0 text-sm font-medium text-[#666] hover:text-black">Back to gallery</Link>
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] px-4 pb-14 pt-5 sm:px-7 sm:pt-7">
        <div className="mb-3 flex items-end justify-between gap-4">
          <h1 className="text-[28px] font-semibold tracking-tight sm:text-[34px]">Checkout</h1>
          <span className="hidden items-center gap-1.5 text-xs font-medium text-[#777] sm:inline-flex"><LockKeyhole className="size-4" /> Secure payment</span>
        </div>
        {catalogChanged && <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">The gallery catalog has changed. Unavailable products have been removed from your cart.</p>}
        {!data?.store?.enabled ? (
          <div className="rounded-2xl border bg-white p-10 text-center"><h2 className="text-xl font-semibold">This store is unavailable</h2><Link href={backHref} className="mt-5 inline-block underline">Return to gallery</Link></div>
        ) : !loaded ? (
          <div className="rounded-2xl border bg-white p-10 text-sm text-[#777]">Loading your selected products...</div>
        ) : !count ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border bg-white px-8 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-[#f3f0fb] text-[#6337d8]"><ShoppingBag className="size-7" /></span>
            <h2 className="mt-5 text-xl font-medium">Your cart is empty</h2>
            <Link href={backHref + "/store"} className="mt-6 inline-flex h-11 items-center rounded-lg bg-[#6337d8] px-7 text-sm font-semibold text-white">Continue shopping</Link>
          </div>
        ) : (
          <StoreOrderPanel
            layout="page"
            items={items}
            data={data}
            identifier={identifier}
            siteSlug={siteSlug}
            backLabel="Continue shopping"
            onBack={() => router.push(backHref + "/store")}
            onClear={clearCart}
            onRemove={(id) => updateItems(items.filter((item) => item.id !== id))}
            onQuantityChange={(id, quantity) => updateItems(items.map((item) => item.id === id ? { ...item, quantity } : item))}
          />
        )}
      </div>
    </main>
  );
}
