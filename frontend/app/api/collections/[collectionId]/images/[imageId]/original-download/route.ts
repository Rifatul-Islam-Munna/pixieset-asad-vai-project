import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ collectionId: string; imageId: string }> },
) {
  const token = (await cookies()).get("access_token")?.value;
  if (!token) return NextResponse.json({ message: "Sign in to download the original." }, { status: 401 });
  const { collectionId, imageId } = await params;
  const response = await fetch(
    apiBaseUrl() + "/collections/" + encodeURIComponent(collectionId) +
      "/images/" + encodeURIComponent(imageId) + "/original-download",
    { cache: "no-store", headers: { access_token: token }, signal: AbortSignal.timeout(10000) },
  ).catch(() => null);
  if (!response) return NextResponse.json({ message: "Original download is temporarily unavailable." }, { status: 504 });
  const payload = await response.json().catch(() => null);
  return NextResponse.json(payload ?? { message: "Original download is unavailable." }, {
    status: response.status,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
