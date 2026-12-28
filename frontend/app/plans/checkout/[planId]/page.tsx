import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/actions/auth";
import { getPublicPaymentMethods, getPublicPlans, getStudioOffer } from "@/actions/billing";
import { planAmount } from "@/lib/studio-offer";
import { planCheckoutBackHref } from "@/lib/plan-checkout";
import { PlanCheckoutPage } from "@/components/dashboard/plan-checkout-page";

export const metadata: Metadata = {
  title: "Plan checkout",
  robots: { index: false, follow: false },
};

export default async function PlanCheckoutRoute({ params, searchParams }: {
  params: Promise<{ planId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ planId }, query, { plans, error }, methods, user, offer] = await Promise.all([
    params, searchParams, getPublicPlans(), getPublicPaymentMethods(), getUser(), getStudioOffer(),
  ]);
  const plan = plans.find((item) => item._id === planId && item.active);
  const billingInterval = query.billingInterval === "year" ? "year" : "month";
  const requestedProvider = query.paymentProvider === "paypal" ? "paypal" : "stripe";
  const paymentProvider = methods[requestedProvider] || (!methods.stripe && !methods.paypal)
    ? requestedProvider
    : methods.stripe ? "stripe" : "paypal";
  const backHref = planCheckoutBackHref(query.source, plan?.productType ?? (query.source === "studio-pricing" ? "studio-manager" : "client-gallery"), billingInterval, paymentProvider);
  const amount = plan ? planAmount(plan,billingInterval,offer) : 0;

  if (plan?.productType==="studio-manager" && offer?.studioPlanId===plan._id && offer.discountPercent===100) redirect("/dashboard/studio-management/subscription");

  if (!plan || !Number.isFinite(amount) || amount <= 0 || (billingInterval === "year" && !plan.yearlyEnabled)) {
    return (
      <main className="min-h-dvh bg-[#f8f7f4] px-4 py-16 text-[#222]">
        <div className="mx-auto max-w-xl border border-[#e8e5ed] bg-white p-6 sm:p-8">
          <h1 className="text-2xl font-semibold">Plan unavailable</h1>
          <p className="mt-3 text-sm text-[#777]">{error ? "Plans could not be loaded. Please try again." : "This plan is unavailable for the selected billing period. Please choose another plan."}</p>
          <Link href={backHref} className="mt-6 inline-flex min-h-11 items-center bg-[#6337d8] px-5 text-sm font-semibold text-white hover:bg-[#532ac2]">Back to plans</Link>
        </div>
      </main>
    );
  }

  return <PlanCheckoutPage plan={plan} offer={offer} billingInterval={billingInterval} paymentProvider={paymentProvider} backHref={backHref} paymentAvailable={methods.stripe || methods.paypal} initialContact={user ? { name: user.name, email: user.email, phoneNumber: user.phoneNumber } : undefined} />;
}
