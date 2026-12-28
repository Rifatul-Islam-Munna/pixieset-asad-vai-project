import { apiBaseUrl } from "@/lib/api-base-url";
import { publicStoreScope } from "@/lib/tenant-host";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ identifier: string }> },
) {
  const { identifier } = await params;
  const scope = publicStoreScope(request, true);
  const headers = { "Cache-Control": "no-store" };
  const prefetch = new URL(request.url).searchParams.get("prefetch") === "1" ? "&prefetch=1" : "";
  if (!scope || !/^[a-z0-9-]+$/i.test(identifier)) {
    return Response.json({ message: "Invalid gallery address." }, { status: 400, headers });
  }

  const response = await fetch(
    `${apiBaseUrl()}/public/collections/${encodeURIComponent(identifier)}/store${scope}&catalogOnly=1${prefetch}`,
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
