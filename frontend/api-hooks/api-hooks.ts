// Existing call sites use this facade. Actual HTTP requests, auth cookies
// and mutation actions stay in the separate "use server" module.
import { GetRequestNormalResult } from "./api-hooks.server";
export {
  getToken, PostRequestAxios, PatchRequestAxios, GetRequestAxios, DeleteRequestAxios,
} from "./api-hooks.server";
import { isDashboardReadPath } from "../lib/dashboard-read-path";
import type { BackendReadResult } from "../lib/backend-read-result";
import { unwrapBackendRead } from "../lib/backend-read-result";

export async function GetRequestNormal<T>(url: string, revalidate = 0, revalidateTags = "stumaps"): Promise<T> {
  if (typeof window !== "undefined" && revalidate === 0 && isDashboardReadPath(url)) {
    const response = await fetch("/api/dashboard-read?path=" + encodeURIComponent(url), { cache: "no-store", credentials: "same-origin" });
    if (response.status === 401 || response.status === 403) { window.location.assign("/login"); throw Object.assign(new Error("Please log in."), { statusCode: response.status }); }
    const result = await response.json().catch(() => null) as BackendReadResult<T> | null;
    // Older frontend deployments may not have this optional transport route.
    // Fall back only if the proxy itself is missing, never on a valid API 404.
    if ((response.status === 404 || response.status === 405) && (!result || typeof result.ok !== "boolean")) return unwrapBackendRead(await GetRequestNormalResult<T>(url, revalidate, revalidateTags));
    if (!result || typeof result.ok !== "boolean") throw Object.assign(new Error("Service temporarily unavailable. Please try again."), { statusCode: response.status || 503 });
    return unwrapBackendRead(result);
  }
  return unwrapBackendRead(await GetRequestNormalResult<T>(url, revalidate, revalidateTags));
}
