import { PublicStoreCheckoutPage } from "@/components/dashboard/public-store-checkout-page";
import { apiBaseUrl } from "@/lib/api-base-url";
import { tenantSlugFromHost } from "@/lib/tenant-host";
import { headers } from "next/headers";

async function getStore(identifier: string, siteSlug: string) {
  const response = await fetch(`${apiBaseUrl()}/public/collections/${encodeURIComponent(identifier)}/store?siteSlug=${encodeURIComponent(siteSlug)}&catalogOnly=1`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  return payload?.data ?? null;
}

export default async function CollectionCheckoutPage({
  params,
}: {
  params: Promise<{ name: string; galary: string }>;
}) {
  const { name, galary } = await params;
  const [data, requestHeaders] = await Promise.all([getStore(galary, name), headers()]);
  const tenant = tenantSlugFromHost(requestHeaders.get("x-forwarded-host") || requestHeaders.get("host"));
  const galleryPath = `/${encodeURIComponent(galary)}`;

  return (
    <PublicStoreCheckoutPage
      data={data}
      identifier={data?.collection?._id ?? galary}
      backHref={tenant === name ? galleryPath : `/collection/${encodeURIComponent(name)}${galleryPath}`}
    />
  );
}
