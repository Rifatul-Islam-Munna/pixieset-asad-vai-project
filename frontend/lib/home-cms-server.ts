import { mergeHomeCms, type HomeCmsData } from "@/lib/home-cms";
import { apiBaseUrl } from "@/lib/api-base-url";
import { cache } from "react";

const loadHomeCms = cache(async (scope: "" | "/shell" | "/email-templates"): Promise<HomeCmsData> => {
  try {
    const response = await fetch(`${apiBaseUrl()}/home-cms${scope}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 0 },
      headers: { "Cache-Control": "no-cache, no-store" },
    });
    if (scope && (response.status === 404 || response.status === 405)) return loadHomeCms("");
    if (!response.ok) throw new Error(`Home CMS request failed (${response.status})`);
    const payload = await response.json();
    return mergeHomeCms(payload?.data as Partial<HomeCmsData>);
  } catch (error) {
    // CMS is optional during an API restart; avoid printing sensitive
    // upstream response bodies and retain the built-in branding fallback.
    console.warn("Home CMS unavailable; using defaults", error instanceof Error ? error.name : "request failed");
    return mergeHomeCms();
  }
});

export const getHomeCms = () => loadHomeCms("");
export const getHomeCmsShell = () => loadHomeCms("/shell");
export const getHomeCmsEmailTemplates = () => loadHomeCms("/email-templates");
