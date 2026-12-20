import { PublicStore } from "@/components/dashboard/public-store";
import { loadPublicStorePage } from "@/lib/public-store-page";

export default async function CollectionStorePage({ params }: {
  params: Promise<{ name: string; galary: string }>;
}) {
  const { name, galary } = await params;
  const { data, backHref } = await loadPublicStorePage(name, galary);
  return <PublicStore data={data} identifier={data?.collection?._id ?? galary} backHref={backHref} siteSlug={name} gallerySlug={galary} />;
}
