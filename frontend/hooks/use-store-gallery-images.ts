import { browserStorageReady, localStore, sessionStore } from "@/lib/browser-storage.mjs";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicStoreImage } from "@/lib/public-store";

type PhotoPage = { items: PublicStoreImage[]; hasMore: boolean };

export function useStoreGalleryImages(identifier: string, siteSlug: string, gallerySlug: string, enabled: boolean, initialImageId?: string) {
  const [images, setImages] = useState<PublicStoreImage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const offset = useRef(0);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (first = false) => {
    if (!enabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      await browserStorageReady();
      let pin = "";
      let email = "";
      try { pin = sessionStore.getItem("collection-access-pin:" + gallerySlug) || ""; } catch { /* Public galleries need no stored PIN. */ }
      try { email = localStore.getItem("collection-access-email:" + gallerySlug) || ""; } catch { /* The endpoint still enforces gallery access. */ }
      let more = true;
      let found = !initialImageId;
      let pages = 0;
      do {
        const query = new URLSearchParams({ siteSlug, setId: "__all__", limit: "60", offset: String(offset.current) });
        if (pin) query.set("pin", pin);
        if (email) query.set("email", email);
        const response = await fetch("/api/public/collections/" + encodeURIComponent(identifier) + "/images?" + query, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Photos could not be loaded. Return to the gallery or try again.");
        const page = (await response.json()).data as PhotoPage;
        if (!Array.isArray(page?.items)) throw new Error("Photos could not be loaded.");
        if (controller.signal.aborted) return;
        offset.current += page.items.length;
        more = Boolean(page.hasMore && page.items.length);
        found ||= page.items.some((image) => image._id === initialImageId);
        setImages((old) => {
          const seen = new Set(old.map((image) => image._id));
          return [...old, ...page.items.filter((image) => !seen.has(image._id))];
        });
        setHasMore(more);
        pages++;
        // When a viewer starts a print order for a later photo, locate that photo
        // using the same access-checked, paginated endpoint as the gallery.
      } while (first && !found && more && pages < 20);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Photos could not be loaded.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [enabled, gallerySlug, identifier, initialImageId, siteSlug]);

  useEffect(() => {
    offset.current = 0;
    setImages([]);
    setHasMore(false);
    if (enabled) void load(true);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [enabled, load]);
  return { images, hasMore, loading, error, loadMore: () => void load() };
}
