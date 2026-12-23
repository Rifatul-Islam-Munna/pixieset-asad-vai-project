"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";
import { BROWSER_STORAGE_EVENT } from "@/lib/browser-storage.mjs";
import { loadStoreCart, reconcileStoreCart, type PublicStoreCartItem, type PublicStoreProduct } from "@/lib/public-store";

/** Keep an already-mounted cart current when Safari restores a tab or another
 * view changes the same cart. Storage writes notify only when the value changes. */
export function useStoreCartSync(
  key: string,
  hydrated: boolean,
  setItems: Dispatch<SetStateAction<PublicStoreCartItem[]>>,
  products?: PublicStoreProduct[],
) {
  useEffect(() => {
    if (!hydrated) return;
    const restore = (event: Event) => {
      const detail = (event as CustomEvent<{ area?: string; key?: string }>).detail;
      if (detail?.area !== "local" || detail.key !== key) return;
      const saved = loadStoreCart(key);
      setItems(products ? reconcileStoreCart(saved, products) : saved);
    };
    window.addEventListener(BROWSER_STORAGE_EVENT, restore);
    return () => window.removeEventListener(BROWSER_STORAGE_EVENT, restore);
  }, [hydrated, key, products, setItems]);
}
