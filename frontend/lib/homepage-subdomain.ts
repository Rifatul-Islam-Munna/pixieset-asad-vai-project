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

export const HOMEPAGE_PIN_MIN_LENGTH = 4;
export const HOMEPAGE_PIN_MAX_LENGTH = 10;
export const HOMEPAGE_PIN_INPUT_PATTERN = "[0-9]{" + HOMEPAGE_PIN_MIN_LENGTH + "," + HOMEPAGE_PIN_MAX_LENGTH + "}";
const homepagePinPattern = new RegExp("^" + HOMEPAGE_PIN_INPUT_PATTERN + "$");

/** A PIN is required only when homepage protection is switched on. */
export function homepagePinError(enabled: boolean, pin: string): string {
  return enabled && !homepagePinPattern.test(pin) ? "Enter a PIN with 4 to 10 digits." : "";
}

export function homepagePinForCreate(enabled: boolean, pin: string): string | undefined {
  const error = homepagePinError(enabled, pin);
  if (error) throw new Error(error);
  return enabled ? pin : undefined;
}
