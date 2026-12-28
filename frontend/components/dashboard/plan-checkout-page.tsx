"use client";

import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CreditCard, Loader2, LockKeyhole } from "lucide-react";
import type { AdminPlan } from "@/actions/admin";
import { planAmount } from "@/lib/studio-offer";
import { checkoutPlan, type StudioOffer } from "@/actions/billing";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";
import { CountryPicker } from "@/components/ui/country-picker";
import { Field as FormField, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const subscribeToHydration = () => () => {};

type Props = {
  plan: AdminPlan;
  offer?: StudioOffer | null;
  billingInterval: "month" | "year";
  paymentProvider: "stripe" | "paypal";
  backHref: string;
  paymentAvailable: boolean;
  initialContact?: { name?: string; email?: string; phoneNumber?: string };
};

export function PlanCheckoutPage({ plan, offer, billingInterval, paymentProvider, backHref, paymentAvailable, initialContact }: Props) {
  // Keep the server-rendered form inert until React can intercept submission.
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [customerType, setCustomerType] = useState<PlanCheckoutCustomer["customerType"]>("individual");
  const [country, setCountry] = useState("");
  const amount = planAmount(plan,billingInterval,offer);
  const total = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(amount);
  const provider = paymentProvider === "paypal" ? "PayPal" : "Stripe";
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hydrated || pending || !paymentAvailable) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim();
    const customer: PlanCheckoutCustomer = {
      customerType,
      name: text("name"), email: text("email"), phone: text("phone"),
      invoiceEmail: text("invoiceEmail") || text("email"),
      ...(customerType === "business" ? {
        business: {
          companyName: text("companyName"), vatNumber: text("vatNumber"),
          taxOffice: text("taxOffice"), businessActivity: text("businessActivity"),
        },
      } : {}),
      address: {
        country: text("country"), street: text("street"), apartment: text("apartment"),
        city: text("city"), state: text("state"), postalCode: text("postalCode"),
      },
    };
    setError("");
    startTransition(async () => {
      try {
        const result = await checkoutPlan(plan._id, billingInterval, paymentProvider, plan.productType ?? "client-gallery", customer, amount);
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
            {plan.productType==="studio-manager"&&offer?.studioPlanId===plan._id&&<p className="mt-4 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">{offer.discountPercent}% discount from {offer.galleryPlanName}<span className="mt-1 block text-xs font-normal">Regular price: <s>{new Intl.NumberFormat("en-IE",{style:"currency",currency:"EUR"}).format(Number(billingInterval==="year"?plan.priceYearly:plan.priceMonthly))}</s></span></p>}
            <div className="mt-6 flex items-center justify-between border-t border-[#eeeaf3] pt-5"><span>Total</span><strong className="text-2xl">{total}</strong></div>
            <p className="mt-3 text-xs text-[#777]">One-time payment. No automatic renewal.</p>
            <p className="mt-5 flex items-center gap-2 text-xs text-[#6337d8]"><LockKeyhole className="size-3.5" />Secure payment with {provider}</p>
          </section>
          <form method="post" onSubmit={submit} aria-busy={!hydrated || pending} className="min-w-0 border border-[#e8e5ed] bg-white p-5 sm:p-6">
            <noscript><p className="mb-4 text-sm text-amber-800">Enable JavaScript to continue to secure payment.</p></noscript>
            <fieldset disabled={!hydrated || pending} className="min-w-0 space-y-5">
              <legend className="mb-4 text-lg font-semibold">Billing information</legend>
              <p className="text-sm text-[#777]">Choose who you are buying for, then enter your billing details.</p>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Who is this purchase for?</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(["individual", "business"] as const).map((type) => (
                    <label key={type} className={`flex min-h-11 flex-1 cursor-pointer items-center gap-2 border px-4 py-3 text-sm ${customerType === type ? "border-[#6337d8] bg-[#f7f4ff] text-[#6337d8]" : "border-[#e8e5ed] text-[#666]"}`}>
                      <input type="radio" name="customerType" value={type} checked={customerType === type} onChange={() => { setCustomerType(type); setError(""); }} className="size-4 accent-[#6337d8]" />
                      <span><span className="block font-semibold">{type === "business" ? "Business" : "Individual"}</span><span className="mt-1 block text-xs text-[#777]">{type === "business" ? "Invoice in your company’s name" : "Invoice in your own name"}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset data-checkout-section="required" className="min-w-0 space-y-5 border-t border-[#eeeaf3] pt-5">
                <legend className="pr-2 text-base font-semibold">Required details</legend>
                <p className="text-xs text-[#777]">Complete these fields to continue to payment.</p>
                <fieldset hidden={customerType !== "business"} disabled={customerType !== "business"} className="min-w-0">
                  <legend className="mb-3 text-sm font-semibold">Business details</legend>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Company / business name" name="companyName" autoComplete="organization" maxLength={200} required={customerType === "business"} className="sm:col-span-2" />
                    <Field label="VAT / tax number (ΑΦΜ)" name="vatNumber" minLength={2} maxLength={32} pattern="(?=.*[0-9])[A-Za-z0-9][A-Za-z0-9 .\u002f\u002d]{1,31}" title="Enter 2–32 characters: letters, numbers, spaces, dots, slashes or hyphens, including at least one number." required={customerType === "business"} description="Enter your business VAT or tax registration number." className="sm:col-span-2" />
                  </div>
                </fieldset>
                <section>
                  <h3 className="mb-3 text-sm font-semibold">Contact details</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={customerType === "business" ? "Contact person’s full name" : "Full name"} name="name" autoComplete="name" maxLength={160} defaultValue={initialContact?.name} required className="sm:col-span-2" />
                    <Field label="Email address" name="email" type="email" autoComplete="email" maxLength={240} defaultValue={initialContact?.email} required />
                    <Field label="Phone number" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={initialContact?.phoneNumber} required />
                  </div>
                </section>
                <section>
                  <h3 className="mb-3 text-sm font-semibold">Billing address</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField className="sm:col-span-2">
                      <FieldLabel htmlFor="checkout-country" className="justify-between">
                        Country <span className="text-xs text-primary">Required</span>
                      </FieldLabel>
                      <CountryPicker id="checkout-country" name="country" value={country} onChange={setCountry} required disabled={!hydrated || pending} className="h-11" />
                    </FormField>
                    <Field label="Street and number" name="street" autoComplete="billing address-line1" maxLength={240} required className="sm:col-span-2" />
                    <Field label="City" name="city" autoComplete="billing address-level2" maxLength={120} required className="sm:col-span-2" />
                  </div>
                </section>
              </fieldset>
              <fieldset data-checkout-section="optional" className="min-w-0 space-y-4 rounded-lg border border-[#eeeaf3] bg-[#fbfafc] p-4">
                <legend className="px-2 text-base font-semibold">Optional details</legend>
                <p className="text-xs text-[#777]">You can leave all fields in this section blank.</p>
                <fieldset hidden={customerType !== "business"} disabled={customerType !== "business"} className="min-w-0">
                  <legend className="mb-3 text-sm font-semibold">Additional business details</legend>
                  <div className="grid gap-4">
                    <Field label="Tax office (ΔΟΥ)" name="taxOffice" maxLength={160} />
                    <Field label="Business activity" name="businessActivity" maxLength={200} />
                  </div>
                </fieldset>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Apartment / suite" name="apartment" autoComplete="billing address-line2" maxLength={160} className="sm:col-span-2" />
                  <Field label="State / region" name="state" autoComplete="billing address-level1" maxLength={120} />
                  <Field label="Postal code" name="postalCode" autoComplete="billing postal-code" maxLength={32} />
                  <Field label="Invoice email address" name="invoiceEmail" type="email" maxLength={240} placeholder="Same as contact email" description="Leave blank to use your contact email address." className="sm:col-span-2" />
                </div>
              </fieldset>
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

function Field({ label, description, className, ...props }: React.ComponentProps<typeof Input> & { label: string; description?: string }) {
  const id = props.id ?? `checkout-${props.name}`;
  return (
    <label htmlFor={id} className={`block min-w-0 text-xs text-[#666] ${className ?? ""}`}>
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"><span>{label}</span><span className={`text-[10px] ${props.required ? "font-medium text-[#6337d8]" : "text-[#666]"}`}>{props.required ? "Required" : "Optional"}</span></span>
      <Input {...props} id={id} aria-describedby={description ? `${id}-description` : undefined} className="mt-1.5 h-11 rounded-md bg-white text-sm text-[#222]" />
      {description && <span id={`${id}-description`} className="mt-1.5 block leading-relaxed text-[#777]">{description}</span>}
    </label>
  );
}
