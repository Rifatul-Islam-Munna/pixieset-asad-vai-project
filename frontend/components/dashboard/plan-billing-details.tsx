import type { ReactNode } from "react";
import type { PlanCheckoutCustomer } from "@/lib/plan-checkout";

export function PlanBillingDetails({ customer }: { customer?: PlanCheckoutCustomer }) {
  return (
    <section aria-label="Saved billing details" className="rounded-xl border border-[#e6e0f1] bg-[#fcfaff] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-[#393340]">Saved billing details</h3>
        {customer && <span className="rounded-full bg-[#eee7fc] px-3 py-1 text-xs font-semibold text-[#6337d8]">{customer.customerType === "business" ? "Business" : customer.customerType === "individual" ? "Individual" : "Customer type not recorded"}</span>}
      </div>
      {customer ? <>
        <p className="mt-2 text-xs text-[#817b89]">Details submitted for this purchase. Account profile changes do not change this record.</p>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <BillingGroup title="Contact & invoice">
            <BillingLine label={customer.customerType === "business" ? "Contact person" : "Full name"} value={customer.name} />
            <BillingLine label="Contact email" value={customer.email} />
            <BillingLine label="Phone number" value={customer.phone} />
            <BillingLine label="Invoice email" value={customer.invoiceEmail || customer.email} />
          </BillingGroup>
          <BillingGroup title="Billing address">
            <BillingLine label="Country" value={customer.address?.country} />
            <BillingLine label="Street and number" value={customer.address?.street} />
            <BillingLine label="Apartment / suite" value={customer.address?.apartment} />
            <BillingLine label="City" value={customer.address?.city} />
            <BillingLine label="State / region" value={customer.address?.state} />
            <BillingLine label="Postal code" value={customer.address?.postalCode} />
          </BillingGroup>
          {(customer.customerType === "business" || customer.business) && <BillingGroup title="Business details">
            <BillingLine label="Company / business name" value={customer.business?.companyName} />
            <BillingLine label="VAT / tax number (ΑΦΜ)" value={customer.business?.vatNumber} />
            <BillingLine label="Tax office (ΔΟΥ)" value={customer.business?.taxOffice} />
            <BillingLine label="Business activity" value={customer.business?.businessActivity} />
          </BillingGroup>}
        </div>
      </> : <p className="mt-3 text-sm text-[#817b89]">No billing details were recorded for this purchase. Older purchases and free or admin-assigned plans may not include billing information.</p>}
    </section>
  );
}

function BillingGroup({ title, children }: { title: string; children: ReactNode }) {
  return <div className="min-w-0"><h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#817b89]">{title}</h4><dl className="space-y-2.5">{children}</dl></div>;
}

function BillingLine({ label, value }: { label: string; value?: string }) {
  return <div className="grid min-w-0 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-3 text-sm"><dt className="text-[#817b89]">{label}</dt><dd className={`min-w-0 break-words [overflow-wrap:anywhere] ${value ? "font-medium text-[#393340]" : "text-[#9b95a3]"}`}>{value || "Not provided"}</dd></div>;
}
