import { notFound } from "next/navigation";
import { ConsentedGoogleAnalytics } from "@/components/cookie-consent";
import { PublicHomepage, type PublicHomepageData } from "@/components/dashboard/public-homepage";

import { homepageAccessHeaders } from "@/lib/homepage-access";

export const dynamic = "force-dynamic";

function gaIdFrom(data: PublicHomepageData) {
  const settings = data.integrations?.googleAnalytics;
  const id = String(settings?.measurementId ?? "").trim().toUpperCase();
  return settings?.enabled && /^G-[A-Z0-9]+$/.test(id) ? id : "";
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const baseUrl = process.env.BASE_URL ?? process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  const response = await fetch(`${baseUrl}/public/homepages/${encodeURIComponent(slug)}`, { cache: "no-store", headers: await homepageAccessHeaders(slug) });
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error("Could not load homepage");
  const payload = (await response.json()) as { data: PublicHomepageData };
  const gaId = gaIdFrom(payload.data);
  return (
    <>
      {gaId && <ConsentedGoogleAnalytics gaId={gaId} />}
      <PublicHomepage initialData={payload.data} />
    </>
  );
}
