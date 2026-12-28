"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { publicImageSrc, storeProductImages, type PublicStoreData } from "@/lib/public-store";

const FRESH_FOR = 60_000;

export function useGalleryStoreCatalog(identifier: string, siteSlug: string, collectionId: string | undefined, enabled: boolean) {
  // Catalogs contain no gallery photos; cache them only in this browser's memory,
  // scoped to both the tenant and the exact collection.
  const query = useQuery({
    queryKey: ["gallery-store-catalog", siteSlug, identifier, collectionId ?? ""],
    enabled: enabled && Boolean(identifier && siteSlug),
    staleTime: FRESH_FOR,
    gcTime: 120_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }): Promise<PublicStoreData> => {
      const params = new URLSearchParams({ siteSlug, prefetch: "1" });
      const response = await fetch(`/api/public-print-store/${encodeURIComponent(identifier)}?${params}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("The store could not be loaded.");
      const payload = await response.json();
      const catalog = payload?.data as PublicStoreData | undefined;
      if (!catalog?.collection?._id || (collectionId && String(catalog.collection._id) !== collectionId)) {
        throw new Error("The gallery catalog could not be verified.");
      }
      return catalog;
    },
  });

  const catalog = enabled ? query.data : undefined;
  useEffect(() => {
    if (!catalog?.store?.enabled || !catalog.products?.length) return;
    // Warm a small number of real cover images after the gallery has loaded.
    // Avoid fetching the full image set or competing with critical gallery photos.
    const timer = window.setTimeout(() => {
      const products = [...catalog.products!].filter(p=>p.active!==false).sort((a,b)=>
        Number(b.category==="Prints")-Number(a.category==="Prints") || Number(a.sortOrder??0)-Number(b.sortOrder??0));
      const covers = [...new Set(products.map(p=>publicImageSrc(storeProductImages(p)[0])).filter(Boolean))].slice(0,4);
      for (const src of covers) {
        const image = new Image();
        image.decoding = "async";
        image.fetchPriority = "low";
        image.src = src;
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [catalog]);
  return { ...query, catalog };
}
