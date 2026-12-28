import { getPublicPlans, getPublicFreePlan, getStudioOffer } from "@/actions/billing";
import { PlansPage } from "@/components/dashboard/plans-page";

export default async function PricingRoute() {
  const [{plans,error},freePlan,offer] = await Promise.all([getPublicPlans(),getPublicFreePlan(),getStudioOffer()]);
  return <PlansPage plans={plans} loadError={error} freePlan={freePlan} offer={offer} />;
}
