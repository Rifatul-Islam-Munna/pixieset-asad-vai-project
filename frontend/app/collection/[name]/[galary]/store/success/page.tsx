import { headers } from "next/headers";
import { publicTenantSlugFromHeaders } from "@/lib/tenant-host";
import { PublicCheckoutSuccess } from "@/components/dashboard/public-checkout-success";

export default async function CollectionStoreSuccessPage({ params, searchParams }: {
  params: Promise<{ name: string; galary: string }>;
  searchParams: Promise<{ session_id?: string; provider?: string; token?: string }>;
}) {
  const { name, galary } = await params;
  const { session_id, provider, token } = await searchParams;
  const tenant = publicTenantSlugFromHeaders(await headers());
  const backHref = (tenant === name ? "" : "/collection/" + encodeURIComponent(name)) + "/" + encodeURIComponent(galary) + "/store";
  return <PublicCheckoutSuccess sessionId={session_id} paypalOrderId={provider === "paypal" ? token : undefined} backHref={backHref} />;
}
