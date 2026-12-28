import type { AdminPlan } from "@/actions/admin";
import type { StudioOffer } from "@/actions/billing";

export function studioOfferAmount(amount: number, percent: number) {
  const cents = Math.round(amount * 100);
  return percent === 100 || cents === 0 ? 0 : Math.max(1, Math.round(cents * (100 - percent) / 100)) / 100;
}
export function planAmount(plan: AdminPlan, interval: "month" | "year", offer?: StudioOffer | null) {
  const original = Number(interval === "year" ? plan.priceYearly ?? 0 : plan.priceMonthly ?? 0);
  return studioOfferAmount(original, plan.productType === "studio-manager" && offer?.studioPlanId === plan._id ? offer.discountPercent : 0);
}
