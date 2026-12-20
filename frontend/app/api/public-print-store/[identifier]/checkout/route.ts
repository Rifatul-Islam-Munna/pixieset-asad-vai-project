import { NextRequest, NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/api-base-url";
import { publicStoreScope } from "@/lib/tenant-host";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ identifier: string }> },
) {
  const { identifier } = await params;
  const scope = publicStoreScope(request);
  if (scope === null) return NextResponse.json({ message: "Invalid gallery address." }, { status: 400 });
  const body = await request.json();
  const response = await fetch(
    `${apiBaseUrl()}/public/collections/${encodeURIComponent(identifier)}/store/checkout${scope}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    },
  ).catch(() => null);
  if (!response) return NextResponse.json({ message: "Store service is unavailable." }, { status: 503 });
  const payload = await response.json().catch(() => ({}));
  return NextResponse.json(payload, { status: response.status });
}
