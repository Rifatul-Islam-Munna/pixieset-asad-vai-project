import type { HomepageRecord } from "../api-hooks/use-homepage";

export function collectionShareSiteSlug(
  homepage: Pick<HomepageRecord, "slug" | "sites" | "enabled"> | undefined,
  assignedSiteIds?: string[],
) {
  if (!homepage || homepage.enabled === false) return "";
  const siteIds = assignedSiteIds?.length ? assignedSiteIds : ["main"];
  if (siteIds.includes("main") && homepage.slug) return homepage.slug;
  return homepage.sites?.find((site) => site.enabled && siteIds.includes(site.id))?.slug ?? "";
}

export function publicSiteOrigin(siteSlug: string, fallbackOrigin = "") {
  const configuredRoot = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim();
  const rootDomain = configuredRoot?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!rootDomain) return fallbackOrigin;
  const protocol = configuredRoot?.startsWith("http://") || fallbackOrigin.startsWith("http://") ? "http" : "https";
  return `${protocol}://${siteSlug}.${rootDomain}`;
}

export function publicCollectionUrl(siteSlug: string, collectionSlug: string, fallbackOrigin = "") {
  const configuredRoot = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim();
  const rootDomain = configuredRoot?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const path = `/${encodeURIComponent(collectionSlug)}`;
  if (rootDomain && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(rootDomain)) {
    return `${publicSiteOrigin(siteSlug, fallbackOrigin)}${path}`;
  }
  // Production can configure the routing root at runtime, after the browser bundle is built.
  if (/^https?:\/\/(?:[a-z0-9-]+\.)?gallerista\.app$/i.test(fallbackOrigin)) {
    return `https://${siteSlug}.gallerista.app${path}`;
  }
  return `${fallbackOrigin}/collection/${encodeURIComponent(siteSlug)}${path}`;
}

export function publicHomepagePath(siteSlug: string) {
  const configuredRoot = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim();
  const rootDomain = configuredRoot?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (rootDomain && !/^localhost(:\d+)?$/.test(rootDomain)) return "/";
  return `/home/${encodeURIComponent(siteSlug)}`;
}

export function publicHomepageBlogPath(siteSlug: string, postSlug?: string) {
  const configuredRoot = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim();
  const rootDomain = configuredRoot?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const suffix = postSlug ? `/${encodeURIComponent(postSlug)}` : "";
  if (rootDomain && !/^localhost(:\d+)?$/.test(rootDomain)) return `/blog${suffix}`;
  return `/home/${encodeURIComponent(siteSlug)}/blog${suffix}`;
}
