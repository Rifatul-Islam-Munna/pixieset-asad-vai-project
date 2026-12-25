"use client";

import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CreditCard, Loader2, LockKeyhole } from "lucide-react";
import type { AdminPlan } from "@/actions/admin";
import { checkoutPlan } from "@/actions/billing";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";
import { Input } from "@/components/ui/input";

const subscribeToHydration = () => () => {};

type Props = {
  plan: AdminPlan;
  billingInterval: "month" | "year";
  paymentProvider: "stripe" | "paypal";
  backHref: string;
  paymentAvailable: boolean;
  initialContact?: { name?: string; email?: string; phoneNumber?: string };
};

export function PlanCheckoutPage({ plan, billingInterval, paymentProvider, backHref, paymentAvailable, initialContact }: Props) {
  // Keep the server-rendered form inert until React can intercept submission.
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const amount = Number(billingInterval === "year" ? plan.priceYearly ?? 0 : plan.priceMonthly ?? 0);
  const total = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(amount);
  const provider = paymentProvider === "paypal" ? "PayPal" : "Stripe";
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hydrated || pending || !paymentAvailable) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim();
    const customer: PlanCheckoutCustomer = {
      name: text("name"), email: text("email"), phone: text("phone"),
      address: {
        country: text("country"), street: text("street"), apartment: text("apartment"),
        city: text("city"), state: text("state"), postalCode: text("postalCode"),
      },
    };
    setError("");
    startTransition(async () => {
      try {
        const result = await checkoutPlan(plan._id, billingInterval, paymentProvider, plan.productType ?? "client-gallery", customer);
        if (result.checkoutUrl) window.location.href = result.checkoutUrl;
        else if (result.activated) window.location.href = plan.productType === "studio-manager" ? "/dashboard/studio-management/subscription" : "/dashboard/client-gallery/storage";
        else setError("Checkout URL missing.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Checkout failed.");
      }
    });
  };

  return (
    <main className="min-h-dvh bg-[#f8f7f4] px-4 py-6 text-[#222] sm:px-8 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <Link href={backHref} className="inline-flex min-h-10 items-center gap-2 text-sm text-[#666] hover:text-[#222]">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to plans
        </Link>
        <header className="mb-8 mt-6">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Plan checkout</h1>
          <p className="mt-3 text-sm text-[#777]">Enter your contact and billing details to continue to secure payment.</p>
        </header>
        <div className="grid items-start gap-5 md:grid-cols-[0.8fr_1.2fr]">
          <section aria-label="Order summary" className="border border-[#e8e5ed] bg-white p-5 sm:p-6 md:sticky md:top-8">
            <h2 className="text-lg font-semibold">Order summary</h2>
            <p className="mt-5 text-xs text-[#777]">{plan.productType === "studio-manager" ? "Studio Manager" : "Client Gallery"}</p>
            <p className="mt-1 text-xl font-semibold">{plan.name}</p>
            <p className="mt-2 text-sm text-[#777]">{billingInterval === "year" ? "Yearly · 365-day access" : "Monthly · 30-day access"}</p>
            <div className="mt-6 flex items-center justify-between border-t border-[#eeeaf3] pt-5"><span>Total</span><strong className="text-2xl">{total}</strong></div>
            <p className="mt-3 text-xs text-[#777]">One-time payment. No automatic renewal.</p>
            <p className="mt-5 flex items-center gap-2 text-xs text-[#6337d8]"><LockKeyhole className="size-3.5" />Secure payment with {provider}</p>
          </section>
          <form method="post" onSubmit={submit} aria-busy={!hydrated || pending} className="min-w-0 border border-[#e8e5ed] bg-white p-5 sm:p-6">
            <noscript><p className="mb-4 text-sm text-amber-800">Enable JavaScript to continue to secure payment.</p></noscript>
            <fieldset disabled={!hydrated || pending} className="min-w-0 space-y-5">
              <legend className="mb-4 text-lg font-semibold">Contact &amp; billing</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" name="name" autoComplete="name" maxLength={160} defaultValue={initialContact?.name} required />
                <Field label="Email address" name="email" type="email" autoComplete="email" maxLength={240} defaultValue={initialContact?.email} required />
                <Field label="Phone number" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={initialContact?.phoneNumber} required className="sm:col-span-2" />
              </div>
              <section className="border-t border-[#eeeaf3] pt-5">
                <h3 className="mb-4 font-semibold">Billing address</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Country" name="country" autoComplete="billing country-name" maxLength={100} required className="sm:col-span-2" />
                  <Field label="Street address" name="street" autoComplete="billing address-line1" maxLength={240} required className="sm:col-span-2" />
                  <Field label="Apartment, suite (optional)" name="apartment" autoComplete="billing address-line2" maxLength={160} className="sm:col-span-2" />
                  <Field label="City" name="city" autoComplete="billing address-level2" maxLength={120} required />
                  <Field label="State / region (optional)" name="state" autoComplete="billing address-level1" maxLength={120} />
                  <Field label="Postal code (optional)" name="postalCode" autoComplete="billing postal-code" maxLength={32} />
                </div>
              </section>
              {error && <p role="alert" className="bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              {!paymentAvailable && <p role="alert" className="bg-amber-50 p-3 text-sm text-amber-800">No paid checkout provider is enabled right now. Please try again later.</p>}
              <button type="submit" disabled={!hydrated || pending || !paymentAvailable} className="flex min-h-11 w-full items-center justify-center gap-2 bg-[#6337d8] px-4 py-3 text-sm font-semibold text-white hover:bg-[#532ac2] disabled:cursor-not-allowed disabled:opacity-60">
                {pending ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                {pending ? "Opening payment…" : `Continue to ${provider} · ${total}`}
              </button>
            </fieldset>
          </form>
        </div>
      </div>
    </main>
  );
}

function Field({ label, className, ...props }: React.ComponentProps<typeof Input> & { label: string }) {
  return <label className={`block text-xs text-[#666] ${className ?? ""}`}><span>{label}{props.required ? " *" : ""}</span><Input {...props} className="mt-1.5 h-10 rounded-none bg-white text-sm text-[#222]" /></label>;
}
