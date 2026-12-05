import { NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";

// Redeem the bearer link before any page or analytics script loads.
// The tracking page URL contains no secret, and the cookie is HTTP-only and order-scoped.
export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const token = new URL(request.url).searchParams.get("token");
  const validId = /^[a-fA-F0-9]{24}$/.test(orderId);
  const path = validId ? "/track-order/" + orderId : "/track-order/unavailable";
  const headers = new Headers({ Location: path, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  const response = new NextResponse(null, { status: 303, headers });
  if (!validId || !token || !/^\d{1,12}\.[A-Za-z0-9_-]{43}$/.test(token)) return response;
  const verified = await fetch(apiBaseUrl() + "/public/customer-orders/" + orderId + "?token=" + encodeURIComponent(token), { cache: "no-store" }).catch(() => null);
  if (!verified?.ok) return response;
  const seconds = Number(token.split(".")[0]) - Math.floor(Date.now() / 1000);
  response.cookies.set("order_tracking_" + orderId, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path,
    maxAge: Math.max(0, Math.min(30 * 86400, seconds)),
  });
  return response;
}
