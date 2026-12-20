import { headers } from "next/headers";
import { apiBaseUrl } from "@/lib/api-base-url";
import { publicTenantSlugFromHeaders } from "@/lib/tenant-host";
import type { PublicStoreData } from "@/lib/public-store";

export async function loadPublicStorePage(name: string, galary: string) {
  const tenant = publicTenantSlugFromHeaders(await headers());
  const path = "/" + encodeURIComponent(galary);
  const backHref = tenant === name ? path : "/collection/" + encodeURIComponent(name) + path;
  if (tenant && tenant !== name) return { data: null, backHref };
  const base = apiBaseUrl() + "/public/collections/" + encodeURIComponent(galary);
  const scope = "siteSlug=" + encodeURIComponent(name);
  // Check that the collection is publicly reachable (including mobile-only and publication rules).
  const gallery = await fetch(base + "?" + scope + "&limit=1&offset=0", {
    cache: "no-store", signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!gallery?.ok) return { data: null, backHref };
  const galleryData = (await gallery.json().catch(() => null))?.data;
  const response = await fetch(base + "/store?" + scope + "&catalogOnly=1", {
    cache: "no-store", signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  const data = payload?.data as PublicStoreData | undefined;
  return { data: data?.collection?._id && String(data.collection._id) === String(galleryData?._id) ? data : null, backHref };
}
