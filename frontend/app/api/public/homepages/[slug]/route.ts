import { NextRequest, NextResponse } from "next/server";
import { homepageAccessCookie, HOMEPAGE_ACCESS_SECONDS } from "@/lib/homepage-access";

const backend = () => process.env.BASE_URL ?? process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
const noCache = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const token = request.cookies.get(homepageAccessCookie(slug))?.value;
  const response = await fetch(backend() + "/public/homepages/" + encodeURIComponent(slug), {
    cache: "no-store", headers: token ? { "x-homepage-access": token } : {},
  });
  const payload = await response.json().catch(() => ({ message: "Could not load homepage" }));
  return NextResponse.json(payload, { status: response.status, headers: noCache });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return NextResponse.json({ message: "Homepage not found" }, { status: 404, headers: noCache });
  const body = await request.json().catch(() => null);
  if (typeof body?.password !== "string" || !body.password || body.password.length > 100) {
    return NextResponse.json({ message: "Enter a valid PIN or password" }, { status: 400, headers: noCache });
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const clientIp = request.headers.get("x-forwarded-for");
  if (clientIp) headers["x-forwarded-for"] = clientIp;
  const response = await fetch(backend() + "/public/homepages/" + encodeURIComponent(slug) + "/unlock", {
    method: "POST", cache: "no-store", headers, body: JSON.stringify({ password: body.password }),
  });
  const payload = await response.json().catch(() => ({ message: "Could not unlock homepage" }));
  const token = payload?.data?.accessToken;
  if (payload?.data) delete payload.data.accessToken;
  const result = NextResponse.json(payload, { status: response.status, headers: noCache });
  if (response.ok && typeof token === "string") {
    result.cookies.set(homepageAccessCookie(slug), token, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
      path: "/", maxAge: HOMEPAGE_ACCESS_SECONDS,
    });
  }
  return result;
}
