const reserved = new Set(["www", "api", "admin", "app", "mail", "ftp", "cdn", "assets", "support", "status"]);

export function suggestHomepageSubdomain(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63).replace(/-+$/g, "");
}

export function homepageSubdomainError(slug: string, existing: readonly string[] = []): string {
  if (!slug) return "Enter a subdomain.";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return "Use 1-63 letters, numbers or hyphens, with no leading or trailing hyphen.";
  if (reserved.has(slug)) return "This subdomain is reserved.";
  if (existing.includes(slug)) return "You already have this subdomain.";
  return "";
}
