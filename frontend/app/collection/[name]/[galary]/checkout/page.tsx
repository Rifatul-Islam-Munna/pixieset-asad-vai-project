import { PublicStoreCheckoutPage } from "@/components/dashboard/public-store-checkout-page";
import { loadPublicStorePage } from "@/lib/public-store-page";

export default async function CollectionCheckoutPage({ params }: {
  params: Promise<{ name: string; galary: string }>;
}) {
  const { name, galary } = await params;
  const { data, backHref } = await loadPublicStorePage(name, galary);
  return <PublicStoreCheckoutPage data={data} identifier={data?.collection?._id ?? galary} siteSlug={name} backHref={backHref} />;
}
