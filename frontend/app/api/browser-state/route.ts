import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";

export const dynamic = "force-dynamic";
const cookieName = "gallerista_browser_session";
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "CDN-Cache-Control": "no-store" };

async function proxy(request: NextRequest, write: boolean) {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host).split(",")[0].trim().toLowerCase();
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || request.nextUrl.protocol.replace(":", "");
  const origin = `${protocol}://${host}`;
  if (write && (request.headers.get("origin") !== origin || request.headers.get("sec-fetch-site") === "cross-site")) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403, headers });
  }
  const previous = request.cookies.get(cookieName)?.value ?? "";
  // Only a first-party GET creates a session; concurrent writes cannot rotate it.
  if (write && !/^[a-f0-9]{64}$/.test(previous)) return NextResponse.json({ message: "Browser session unavailable." }, { status: 409, headers });
  const session = /^[a-f0-9]{64}$/.test(previous) ? previous : randomBytes(32).toString("hex");
  let body: string | undefined;
  if (write) {
    body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 5_000_000) return NextResponse.json({ message: "Saved state is too large." }, { status: 413, headers });
  }
  const query = new URLSearchParams();
  for (const name of ["area", "key"]) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  const upstream = await fetch(`${apiBaseUrl()}/browser-state${query.size ? "?" + query : ""}`, {
    method: write ? "PUT" : "GET",
    headers: {
      "Content-Type": "application/json",
      "x-browser-session": session,
      "x-browser-origin": origin,
      ...(request.cookies.get("access_token")?.value ? { access_token: request.cookies.get("access_token")!.value } : {}),
    },
    body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const payload = upstream ? await upstream.json().catch(() => null) : null;
  const response = NextResponse.json(payload ?? { message: "Saved state service is unavailable." }, { status: upstream?.status ?? 503, headers });
  if (!write) response.cookies.set(cookieName, session, { httpOnly: true, secure: protocol === "https", sameSite: "lax", path: "/", maxAge: 30 * 86_400 });
  return response;
}

export function GET(request: NextRequest) { return proxy(request, false); }
export function PUT(request: NextRequest) { return proxy(request, true); }
