"use client";

import { useEffect } from "react";
import { useCookieChoices } from "@/components/cookie-consent";

export function PublicGalleryViewTracker({
  identifier,
  siteSlug,
  viewToken,
}: {
  identifier: string;
  siteSlug: string;
  viewToken: string;
}) {
  const { analytics } = useCookieChoices();
  useEffect(() => {
    if (!analytics) return;
    void fetch(
      `/api/public/collections/${encodeURIComponent(identifier)}/view?siteSlug=${encodeURIComponent(siteSlug)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ viewToken, source: "gallery-page" }),
        cache: "no-store",
        keepalive: true,
      },
    ).catch(() => undefined);
  }, [analytics, identifier, siteSlug, viewToken]);

  return null;
}
