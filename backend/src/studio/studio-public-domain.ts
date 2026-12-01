/**
 * Resolve the public tenant root used by customer-facing Studio links.
 * Local dashboard origins must never override the public tenant domain.
 */
function publicHostname(value?: string): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    const labels = hostname.split(".");
    if (labels.length < 2 || labels.some((label) =>
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return "";
    if (!/^[a-z]{2,63}$/.test(labels[labels.length - 1])) return "";
    return hostname;
  } catch {
    return "";
  }
}

export function studioPublicRootDomain(): string {
  const configured = [
    process.env.STUDIO_PUBLIC_ROOT_DOMAIN,
    process.env.ROOT_DOMAIN,
    process.env.NEXT_PUBLIC_ROOT_DOMAIN,
  ];
  for (const value of configured) {
    const hostname = publicHostname(value);
    if (hostname) return hostname;
  }

  // Production can still create tenant URLs when an older deployment only has
  // FRONTEND_URL/PUBLIC_APP_URL configured and ROOT_DOMAIN is left as localhost.
  for (const value of [process.env.FRONTEND_URL, process.env.PUBLIC_APP_URL]) {
    const hostname = publicHostname(value);
    if (hostname) return hostname;
  }

  // Only explicit development/test runtimes should generate localhost links.
  // Production deployments without NODE_ENV still use the real tenant domain.
  return ["development", "test"].includes(process.env.NODE_ENV || "")
    ? "localhost"
    : "gallerista.app";
}
