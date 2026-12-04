// Existing call sites use this facade. Actual HTTP requests, auth cookies
// and mutation actions stay in the separate "use server" module.
import { GetRequestNormalResult } from "./api-hooks.server";
export {
  getToken, PostRequestAxios, PatchRequestAxios, GetRequestAxios, DeleteRequestAxios,
} from "./api-hooks.server";
import { unwrapBackendRead } from "../lib/backend-read-result";

export async function GetRequestNormal<T>(url: string, revalidate = 0, revalidateTags = "stumaps"): Promise<T> {
  return unwrapBackendRead(await GetRequestNormalResult<T>(url, revalidate, revalidateTags));
}
