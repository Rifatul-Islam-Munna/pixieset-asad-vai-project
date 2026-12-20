import { apiBaseUrl } from "@/lib/api-base-url";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ identifier: string }> },
) {
  const { identifier } = await params;
  const siteSlug = new URL(request.url).searchParams.get("siteSlug") ?? "";
  const headers = { "Cache-Control": "no-store" };
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(siteSlug) || !/^[a-z0-9-]+$/i.test(identifier)) {
    return Response.json({ message: "Invalid gallery address." }, { status: 400, headers });
  }

  const query = new URLSearchParams({ siteSlug, catalogOnly: "1" });
  const response = await fetch(
    `${apiBaseUrl()}/public/collections/${encodeURIComponent(identifier)}/store?${query}`,
    { cache: "no-store", signal: AbortSignal.timeout(8000) },
  ).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  if (!payload?.data) {
    const status = response?.status === 404 ? 404 : 503;
    const message = status === 404 ? "Gallery store not found." : "Store service is unavailable.";
    return Response.json({ message }, { status, headers });
  }
  return Response.json(payload, { headers });
}
