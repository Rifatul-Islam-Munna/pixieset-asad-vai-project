import type { Metadata } from "next";
import { getPublicPlans, getPublicFreePlan, getStudioOffer, getPublicPaymentMethods } from "@/actions/billing";
import { PlansPage } from "@/components/dashboard/plans-page";

export const metadata: Metadata = {
  title: "Studio Manager Pricing",
  description: "Compare Gallerista Studio Manager plans for contacts, projects, session types, questionnaires, quotes and email. Choose monthly or yearly access for your photography business.",
  alternates: { canonical: "/pricing/studio-manager" },
};

export default async function StudioManagerPricingRoute({ searchParams }: {
  searchParams: Promise<{ interval?: string; provider?: string }>;
}) {
  const [{ plans, error }, freePlan, offer, methods, query] = await Promise.all([
    getPublicPlans(), getPublicFreePlan(), getStudioOffer(), getPublicPaymentMethods(), searchParams,
  ]);
  return <PlansPage plans={plans.filter(p => p.productType === "studio-manager")} freePlan={freePlan}
    offer={offer} loadError={error} fixedProduct="studio-manager" initialInterval={query.interval === "year" ? "year" : "month"}
    initialProvider={query.provider === "paypal" ? "paypal" : "stripe"} initialMethods={methods} />;
}
