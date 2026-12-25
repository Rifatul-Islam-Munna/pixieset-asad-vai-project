"use client";

import type { FormEvent } from "react";
import { CreditCard, Loader2, LockKeyhole } from "lucide-react";
import type { AdminPlan } from "@/actions/admin";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Props = {
  plan: AdminPlan;
  billingInterval: "month" | "year";
  paymentProvider: "stripe" | "paypal";
  pending: boolean;
  error: string;
  initialContact?: { name?: string; email?: string; phoneNumber?: string };
  onClose: () => void;
  onSubmit: (customer: PlanCheckoutCustomer) => void;
};

export function PlanCheckoutDialog({ plan, billingInterval, paymentProvider, pending, error, initialContact, onClose, onSubmit }: Props) {
  const amount = Number(billingInterval === "year" ? plan.priceYearly ?? 0 : plan.priceMonthly ?? 0);
  const total = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(amount);
  const provider = paymentProvider === "paypal" ? "PayPal" : "Stripe";
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim();
    onSubmit({
      name: text("name"), email: text("email"), phone: text("phone"),
      address: {
        country: text("country"), street: text("street"), apartment: text("apartment"),
        city: text("city"), state: text("state"), postalCode: text("postalCode"),
      },
    });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
      <DialogContent showCloseButton={!pending} className="max-h-[90dvh] overflow-y-auto rounded-none bg-[#f8f7f4] p-5 sm:max-w-4xl sm:p-8">
        <header className="pr-8">
          <DialogTitle className="text-2xl">Plan checkout</DialogTitle>
          <DialogDescription className="mt-2">Enter your contact and billing details to continue to secure payment.</DialogDescription>
        </header>
        <div className="grid items-start gap-5 md:grid-cols-[0.8fr_1.2fr]">
          <section aria-label="Order summary" className="border border-[#e8e5ed] bg-white p-5">
            <h2 className="text-lg font-semibold">Order summary</h2>
            <p className="mt-5 text-xs text-[#777]">{plan.productType === "studio-manager" ? "Studio Manager" : "Client Gallery"}</p>
            <p className="mt-1 text-xl font-semibold">{plan.name}</p>
            <p className="mt-2 text-sm text-[#777]">{billingInterval === "year" ? "Yearly · 365-day access" : "Monthly · 30-day access"}</p>
            <div className="mt-6 flex items-center justify-between border-t border-[#eeeaf3] pt-5"><span>Total</span><strong className="text-2xl">{total}</strong></div>
            <p className="mt-3 text-xs text-[#777]">One-time payment. No automatic renewal.</p>
            <p className="mt-5 flex items-center gap-2 text-xs text-[#6337d8]"><LockKeyhole className="size-3.5" />Secure payment with {provider}</p>
          </section>
          <form onSubmit={submit} className="border border-[#e8e5ed] bg-white p-5">
            <fieldset disabled={pending} className="min-w-0 space-y-5">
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
              <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 bg-[#6337d8] px-4 text-sm font-semibold text-white hover:bg-[#532ac2] disabled:cursor-wait disabled:opacity-60">
                {pending ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                {pending ? "Opening payment…" : `Continue to ${provider} · ${total}`}
              </button>
            </fieldset>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, className, ...props }: React.ComponentProps<typeof Input> & { label: string }) {
  return <label className={`block text-xs text-[#666] ${className ?? ""}`}><span>{label}{props.required ? " *" : ""}</span><Input {...props} className="mt-1.5 h-10 rounded-none bg-white text-sm text-[#222]" /></label>;
}
