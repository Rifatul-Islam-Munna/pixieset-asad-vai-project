function cleanHostname(value: string) {
  return value.trim().toLowerCase().split(",")[0].replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
}

export function tenantSlugFromHost(host: string | null) {
  const hostname = cleanHostname(host || "");
  const root = cleanHostname(process.env.ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost");
  if (!hostname.endsWith(`.${root}`)) return "";
  const slug = hostname.slice(0, -(root.length + 1));
  return slug && !slug.includes(".") ? slug : "";
}

const publicSlug = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const platformHosts = new Set(["www", "api", "admin", "app", "mail", "ftp", "cdn", "assets", "support", "status"]);

export function publicTenantSlugFromHeaders(headers: Pick<Headers, "get">) {
  const hosts = [headers.get("x-forwarded-host"), headers.get("host")];
  return hosts.map(tenantSlugFromHost).find((slug) => publicSlug.test(slug) && !platformHosts.has(slug)) ?? "";
}

export function publicStoreScope(request: Request, required = false): string | null {
  const explicit = new URL(request.url).searchParams.get("siteSlug")?.trim().toLowerCase() ?? "";
  const tenant = publicTenantSlugFromHeaders(request.headers);
  if (explicit && (!publicSlug.test(explicit) || (tenant && tenant !== explicit))) return null;
  const slug = explicit || tenant;
  return slug ? "?" + new URLSearchParams({ siteSlug: slug }).toString() : required ? null : "";
}

export function siteSlugQuery(host: string | null) {
  const slug = tenantSlugFromHost(host);
  return slug ? `?siteSlug=${encodeURIComponent(slug)}` : "";
}
