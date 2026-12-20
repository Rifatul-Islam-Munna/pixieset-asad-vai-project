import { PublicStoreProductPage } from "@/components/dashboard/public-store-product-page";
import { loadPublicStorePage } from "@/lib/public-store-page";

export default async function StoreProductPage({ params, searchParams }: {
  params: Promise<{ name: string; galary: string; productSlug: string }>;
  searchParams: Promise<{ imageId?: string; variantId?: string }>;
}) {
  const { name, galary, productSlug } = await params;
  const { imageId, variantId } = await searchParams;
  const { data, backHref } = await loadPublicStorePage(name, galary);
  return <PublicStoreProductPage data={data} identifier={data?.collection?._id ?? galary}
    siteSlug={name} gallerySlug={galary} backHref={backHref} productSlug={productSlug}
    initialImageId={typeof imageId === "string" ? imageId : undefined}
    initialVariantId={typeof variantId === "string" ? variantId : undefined} />;
}
