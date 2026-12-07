import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";
import { BackendRequestError, fetchBackendJson } from "@/lib/backend-request";
import { isDashboardReadPath } from "@/lib/dashboard-read-path";
import { customerFacingStorageMessage } from "@/lib/customer-facing-storage-message";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!isDashboardReadPath(path)) return NextResponse.json({ ok: false, error: { statusCode: 400, message: "Invalid dashboard request." } }, { status: 400, headers });
  const token = (await cookies()).get("access_token")?.value;
  if (!token) return NextResponse.json({ ok: false, error: { statusCode: 401, message: "Please log in." } }, { status: 401, headers });
  try {
    const data = await fetchBackendJson(apiBaseUrl() + path, { headers: { access_token: token }, cache: "no-store", redirect: "error", signal: request.signal });
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    const statusCode = error instanceof BackendRequestError ? error.statusCode : 503;
    const message = statusCode >= 500 ? "Service temporarily unavailable. Please try again." : customerFacingStorageMessage(error instanceof Error ? error.message : "", "Request could not be completed.");
    return NextResponse.json({ ok: false, error: { statusCode, message } }, { status: statusCode >= 400 && statusCode <= 599 ? statusCode : 502, headers });
  }
}
