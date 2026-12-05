import { NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";

export async function GET(request: Request, { params }: { params: Promise<{ orderId: string; itemIndex: string }> }) {
  const { orderId, itemIndex } = await params;
  const token = new URL(request.url).searchParams.get("token");
  if (!token || !/^\d+$/.test(itemIndex)) return NextResponse.json({ message: "Print file unavailable" }, { status: 404 });
  const response = await fetch(apiBaseUrl() + "/public/print-lab/orders/" + encodeURIComponent(orderId) + "/items/" + encodeURIComponent(itemIndex) + "/print-file?token=" + encodeURIComponent(token), { cache: "no-store" }).catch(() => null);
  if (!response) return NextResponse.json({ message: "Print service unavailable" }, { status: 503 });
  const headers = new Headers({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  for (const name of ["content-type", "content-length", "content-disposition"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new NextResponse(response.body, { status: response.status, headers });
}
