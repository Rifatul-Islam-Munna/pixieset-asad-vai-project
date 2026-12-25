"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Filter,
  Package,
  ReceiptText,
  RefreshCw,
  Search,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  getAdminPurchaseHistory,
  type AdminPurchaseHistoryData,
  type AdminPurchaseRecord,
} from "@/actions/admin";
import { AdminResourceShell } from "@/components/dashboard/admin-resource-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const money = (value: number | undefined, currency = "EUR") =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(Number(value || 0));

const dateTime = (value?: string) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

const labelize = (value?: string) =>
  String(value || "unknown").replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const tone = ["paid", "fulfilled", "delivered", "active"].includes(normalized)
    ? "bg-emerald-50 text-emerald-700"
    : ["refunded", "cancelled", "failed"].includes(normalized)
      ? "bg-rose-50 text-rose-700"
      : "bg-amber-50 text-amber-700";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${tone}`}>{labelize(value)}</span>;
}

export function AdminPurchaseHistoryPage({ initialData }: { initialData: AdminPurchaseHistoryData }) {
  const [data, setData] = useState(initialData);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [provider, setProvider] = useState("all");
  const [selected, setSelected] = useState<AdminPurchaseRecord | null>(null);
  const [pending, startTransition] = useTransition();

  const load = (page = 1) => {
    startTransition(async () => {
      try {
        const result = await getAdminPurchaseHistory({
          page,
          limit: data.limit || 25,
          search: search.trim(),
          type,
          status,
          provider,
        });
        setData(result);
        setSelected(null);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not load purchase history");
      }
    });
  };

  const submitFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    load(1);
  };

  const clearFilters = () => {
    setSearch("");
    setType("all");
    setStatus("all");
    setProvider("all");
    startTransition(async () => {
      try {
        setData(await getAdminPurchaseHistory({ page: 1, limit: data.limit || 25 }));
        setSelected(null);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not reset filters");
      }
    });
  };

  return (
    <AdminResourceShell
      active="purchases"
      title="Purchase History"
      subtitle="A unified record of subscription purchases and customer store orders, with account details, payment references, fulfillment information and line items."
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="All purchase records" value={data.stats.totalRecords.toLocaleString()} detail="Subscriptions + store orders" icon={ReceiptText} />
        <SummaryCard label="Plan purchases" value={data.stats.totalPlanPurchases.toLocaleString()} detail="Client Gallery and Studio Manager" icon={BadgeCheck} />
        <SummaryCard label="Store orders" value={data.stats.totalStoreOrders.toLocaleString()} detail="Customer product orders" icon={Package} />
        <SummaryCard label="Recorded paid revenue" value={money(data.stats.totalPaidRevenue)} detail={`Plans ${money(data.stats.paidPlanRevenue)} · Store ${money(data.stats.paidStoreRevenue)}`} icon={CreditCard} />
      </div>

      <form onSubmit={submitFilters} className="mt-6 rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-sm">
        <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_170px_180px_170px_auto]">
          <label className="flex h-11 items-center gap-2 rounded-xl border border-[#e4e0e9] bg-[#fbfafc] px-3">
            <Search className="size-4 shrink-0 text-[#8b8495]" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search user, email, order, plan or payment ID" className="h-10 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" />
          </label>
          <FilterSelect value={type} onChange={setType} ariaLabel="Purchase type">
            <option value="all">All purchases</option>
            <option value="plans">Plan purchases</option>
            <option value="store">Store orders</option>
          </FilterSelect>
          <FilterSelect value={status} onChange={setStatus} ariaLabel="Payment status">
            <option value="all">All statuses</option>
            <option value="paid">Paid</option>
            <option value="active">Active plan</option>
            <option value="unpaid">Unpaid</option>
            <option value="refunded">Refunded</option>
            <option value="not-required">Payment not required</option>
            <option value="pending">Order pending</option>
            <option value="processing">Processing</option>
            <option value="fulfilled">Fulfilled</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </FilterSelect>
          <FilterSelect value={provider} onChange={setProvider} ariaLabel="Payment provider">
            <option value="all">All providers</option>
            <option value="stripe">Stripe</option>
            <option value="paypal">PayPal</option>
            <option value="admin">Admin</option>
            <option value="free">Free</option>
          </FilterSelect>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending} className="h-11 flex-1 rounded-xl bg-[#6337d8] text-white hover:bg-[#542dbd]">
              {pending ? <RefreshCw className="size-4 animate-spin" /> : <Filter className="size-4" />}
              Filter
            </Button>
            <Button type="button" variant="outline" onClick={clearFilters} disabled={pending} className="h-11 rounded-xl px-3">Clear</Button>
          </div>
        </div>
      </form>

      <section className="mt-5 overflow-hidden rounded-2xl border border-[#e9e5ef] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#efedf2] px-5 py-4">
          <div>
            <h2 className="font-semibold text-[#292431]">Transactions</h2>
            <p className="mt-1 text-xs text-[#817b89]">{data.total.toLocaleString()} matching records · newest first</p>
          </div>
          <span className="text-xs font-semibold text-[#817b89]">Page {data.page} of {data.totalPages}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-[#faf9fc] text-[10px] font-bold uppercase tracking-[0.13em] text-[#8b8495]">
              <tr>
                <th className="px-5 py-3">Purchase</th>
                <th className="px-5 py-3">User / customer</th>
                <th className="px-5 py-3">Amount</th>
                <th className="px-5 py-3">Payment</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0edf4]">
              {data.items.map((item) => (
                <tr key={item.id} className="transition hover:bg-[#fcfbfe]">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#f2effa] text-[#6337d8]">
                        {item.recordType === "plan" ? <BadgeCheck className="size-4" /> : <Package className="size-4" />}
                      </span>
                      <div>
                        <p className="font-semibold text-[#2c2733]">{item.recordType === "plan" ? item.details.planName : `Order ${item.details.orderNumber || item.id.slice(-8)}`}</p>
                        <p className="mt-1 text-[11px] text-[#8c8693]">{item.recordType === "plan" ? labelize(item.details.productType) : `${Array.isArray(item.details.items) ? item.details.items.length : 0} line items · ${labelize(item.source)}`}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <p className="font-semibold text-[#393340]">{item.details.billingCustomer?.name || item.user?.name || item.details.customer?.name || "Unknown user"}</p>
                    <p className="mt-1 text-xs text-[#817b89]">
                      {item.recordType === "store-order" && item.details.customer?.name
                        ? `Buyer: ${item.details.customer.name} · ${item.details.customer.email || "No buyer email"}`
                        : item.details.billingCustomer?.email || item.user?.email || item.details.customer?.email || item.user?.phoneNumber || "No contact details"}
                    </p>
                  </td>
                  <td className="px-5 py-4 font-semibold tabular-nums text-[#292431]">{money(item.amount, item.currency)}</td>
                  <td className="px-5 py-4">
                    <p className="font-medium text-[#393340]">{labelize(item.paymentProvider)}</p>
                    <p className="mt-1 text-[11px] text-[#8c8693]">{labelize(item.source)}</p>
                  </td>
                  <td className="px-5 py-4"><StatusPill value={item.paymentStatus} /></td>
                  <td className="px-5 py-4 text-xs text-[#77717f]">{dateTime(item.createdAt)}</td>
                  <td className="px-5 py-4 text-right">
                    <Button type="button" variant="outline" onClick={() => setSelected(item)} className="h-9 rounded-lg px-3 text-xs">View details <ExternalLink className="ml-1 size-3" /></Button>
                  </td>
                </tr>
              ))}
              {!data.items.length && (
                <tr><td colSpan={7} className="px-5 py-16 text-center">
                  <ReceiptText className="mx-auto size-8 text-[#c2bdca]" />
                  <p className="mt-3 font-semibold text-[#514b59]">No purchase records found</p>
                  <p className="mt-1 text-xs text-[#8b8492]">Try clearing the filters or searching by a different user or order detail.</p>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[#efedf2] px-5 py-4">
          <p className="text-xs text-[#817b89]">Showing {data.items.length ? (data.page - 1) * data.limit + 1 : 0}–{Math.min(data.page * data.limit, data.total)} of {data.total}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={pending || data.page <= 1} onClick={() => load(data.page - 1)} className="h-9 rounded-lg"><ChevronLeft className="size-4" />Previous</Button>
            <Button type="button" variant="outline" disabled={pending || data.page >= data.totalPages} onClick={() => load(data.page + 1)} className="h-9 rounded-lg">Next<ChevronRight className="size-4" /></Button>
          </div>
        </div>
      </section>

      {selected && <PurchaseDetails item={selected} onClose={() => setSelected(null)} />}
    </AdminResourceShell>
  );
}

function SummaryCard({ label, value, detail, icon: Icon }: {
  label: string;
  value: string;
  detail: string;
  icon: typeof ReceiptText;
}) {
  return (
    <div className="rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8d8794]">{label}</p>
        <span className="grid size-9 place-items-center rounded-xl bg-[#f2effa] text-[#6337d8]"><Icon className="size-4" /></span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-[#292431]">{value}</p>
      <p className="mt-1 text-[11px] text-[#8d8794]">{detail}</p>
    </div>
  );
}

function FilterSelect({ value, onChange, ariaLabel, children }: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={ariaLabel} className="h-11 min-w-0 rounded-xl border border-[#e4e0e9] bg-white px-3 text-sm text-[#514b59] outline-none focus:border-[#9b83e5]">
      {children}
    </select>
  );
}

function DetailLine({ label, value }: { label: string; value: ReactNode }) {
  if (value === undefined || value === null || value === "") return null;
  return <div className="flex flex-wrap justify-between gap-2 border-b border-[#f0edf4] py-2.5 text-sm"><span className="text-[#817b89]">{label}</span><span className="max-w-[65%] break-all text-right font-medium text-[#393340]">{value}</span></div>;
}

function PurchaseDetails({ item, onClose }: { item: AdminPurchaseRecord; onClose: () => void }) {
  const details = item.details ?? {};
  const address = details.customer?.address;
  const billing = details.billingCustomer;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#17121f]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="Purchase details" className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#eeeaf3] bg-white/95 px-5 py-4 backdrop-blur sm:px-7">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#6337d8]">{item.recordType === "plan" ? "Subscription purchase" : "Store order"}</p>
            <h2 className="mt-1 text-xl font-semibold text-[#292431]">{item.recordType === "plan" ? details.planName : `Order ${details.orderNumber || item.id.slice(-8)}`}</h2>
            <p className="mt-1 text-xs text-[#817b89]">{dateTime(item.createdAt)} · Record {item.id}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f5f3f8] text-[#625c6a] hover:bg-[#ebe7f2]"><X className="size-4" /></button>
        </header>
        <div className="grid gap-5 p-5 sm:p-7 lg:grid-cols-2">
          <div className="space-y-4">
            <DetailCard title="User account" icon={UserRound}>
              <DetailLine label="Name" value={item.user?.name || details.customer?.name || "Unknown"} />
              <DetailLine label="Email" value={item.user?.email || details.customer?.email} />
              <DetailLine label="Phone" value={item.user?.phoneNumber || details.customer?.phone} />
              <DetailLine label="Role" value={item.user?.role} />
              <DetailLine label="Current gallery plan" value={item.user?.planName} />
              <DetailLine label="Gallery plan expiry" value={dateTime(item.user?.planExpiresAt)} />
              <DetailLine label="Current Studio Manager plan" value={item.user?.studioPlanName} />
              <DetailLine label="Studio plan expiry" value={dateTime(item.user?.studioPlanExpiresAt)} />
              <DetailLine label="Business name" value={item.user?.businessName} />
              <DetailLine label="Username" value={item.user?.username} />
              <DetailLine label="Website" value={item.user?.website} />
              <DetailLine label="Business address" value={item.user?.businessAddress} />
              <DetailLine label="Storage used" value={`${(Number(item.user?.storageUsedBytes ?? 0) / 1024 / 1024 / 1024).toFixed(2)} GB`} />
              <DetailLine label="Storage limit" value={`${Number(item.user?.storageLimitGb ?? 0)} GB`} />
              <DetailLine label="Gallery limit" value={item.user?.galleryLimit} />
              <DetailLine label="User ID" value={item.user?._id || item.userId} />
              <DetailLine label="Account created" value={dateTime(item.user?.createdAt)} />
            </DetailCard>
            <DetailCard title="Payment" icon={CreditCard}>
              <DetailLine label="Amount" value={money(item.amount, item.currency)} />
              <DetailLine label="Provider" value={labelize(item.paymentProvider)} />
              <DetailLine label="Payment status" value={<StatusPill value={item.paymentStatus} />} />
              <DetailLine label="Record status" value={labelize(item.status)} />
              <DetailLine label="Source" value={labelize(item.source)} />
              <DetailLine label="Stripe session" value={details.stripeSessionId || details.stripeCheckoutSessionId} />
              <DetailLine label="Stripe payment intent" value={details.stripePaymentIntentId} />
              <DetailLine label="PayPal order" value={details.paypalOrderId} />
              <DetailLine label="PayPal capture" value={details.paypalCaptureId} />
            </DetailCard>
          </div>
          <div className="space-y-4">
            {item.recordType === "plan" && (
              <DetailCard title="Checkout contact & billing" icon={UserRound}>
                {billing ? <>
                  <DetailLine label="Full name" value={billing.name} />
                  <DetailLine label="Email" value={billing.email} />
                  <DetailLine label="Phone" value={billing.phone} />
                  <DetailLine label="Country" value={billing.address.country} />
                  <DetailLine label="Street address" value={billing.address.street} />
                  <DetailLine label="Apartment / suite" value={billing.address.apartment} />
                  <DetailLine label="City" value={billing.address.city} />
                  <DetailLine label="State / region" value={billing.address.state} />
                  <DetailLine label="Postal code" value={billing.address.postalCode} />
                </> : <p className="py-2 text-sm text-[#817b89]">No checkout billing details were recorded for this purchase.</p>}
              </DetailCard>
            )}
            {item.recordType === "plan" ? (
              <DetailCard title="Subscription details" icon={BadgeCheck}>
                <DetailLine label="Product" value={labelize(details.productType)} />
                <DetailLine label="Plan" value={details.planName} />
                <DetailLine label="Plan ID" value={details.planId} />
                <DetailLine label="Billing interval" value={labelize(details.billingInterval)} />
                <DetailLine label="Valid until" value={dateTime(details.expiresAt)} />
              </DetailCard>
            ) : (
              <>
                <DetailCard title="Order details" icon={Package}>
                  <DetailLine label="Order number" value={details.orderNumber} />
                  <DetailLine label="Collection ID" value={details.collectionId} />
                  <DetailLine label="Price sheet ID" value={details.priceSheetId} />
                  <DetailLine label="Subtotal" value={money(details.subtotal)} />
                  <DetailLine label="Tax" value={money(details.tax)} />
                  <DetailLine label="Shipping" value={money(details.shipping)} />
                  <DetailLine label="Discount" value={money(details.discount)} />
                  <DetailLine label="Shipping method" value={details.shippingMethodName} />
                  <DetailLine label="Shipping method ID" value={details.shippingMethodId} />
                  <DetailLine label="Shipping note" value={details.shippingNote} />
                  <DetailLine label="Order note" value={details.note} />
                  <DetailLine label="Coupon ID" value={details.couponId} />
                  <DetailLine label="Stripe account mode" value={details.stripeAccountMode} />
                  <DetailLine label="Customer ID" value={details.customerId} />
                  <DetailLine label="Activity log IDs" value={details.activityLogIds?.join(", ")} />
                </DetailCard>
                <DetailCard title="Items" icon={ReceiptText}>
                  {Array.isArray(details.items) && details.items.length ? details.items.map((entry, index) => (
                    <div key={`${entry.productId || entry.imageId || entry.name}-${index}`} className="border-b border-[#f0edf4] py-3 last:border-0">
                      <p className="font-semibold text-[#393340]">{entry.name || "Item"}</p>
                      <p className="mt-1 text-xs text-[#817b89]">{entry.type || "Product"} · Qty {entry.quantity ?? 1} · {entry.variantLabel || "Standard"}</p>
                      <p className="mt-1 text-xs font-semibold text-[#514b59]">{money(entry.total ?? (Number(entry.unitPrice || 0) * Number(entry.quantity || 1)))}</p>
                      {entry.options && <p className="mt-1 text-[11px] text-[#817b89]">{Object.entries(entry.options).map(([key, value]) => `${key}: ${value}`).join(" · ")}</p>}
                    </div>
                  )) : <p className="text-sm text-[#817b89]">No line items were recorded.</p>}
                </DetailCard>
                <DetailCard title="Customer & delivery" icon={Truck}>
                  <DetailLine label="Customer" value={details.customer?.name} />
                  <DetailLine label="Email" value={details.customer?.email} />
                  <DetailLine label="Phone" value={details.customer?.phone} />
                  <DetailLine label="Company" value={details.professionalInfo?.company} />
                  <DetailLine label="Tax ID" value={details.professionalInfo?.taxId} />
                  <DetailLine label="Invoice note" value={details.professionalInfo?.invoiceNote} />
                  {address && Object.entries(address).map(([key, value]) => <DetailLine key={key} label={labelize(key)} value={String(value ?? "")} />)}
                  <DetailLine label="Tracking number" value={details.trackingNumber} />
                  {details.trackingUrl && <DetailLine label="Tracking URL" value={<a href={details.trackingUrl} target="_blank" rel="noreferrer" className="text-[#6337d8] underline">Open tracking</a>} />}
                  <DetailLine label="Print notification" value={labelize(details.printLabNotificationStatus)} />
                  <DetailLine label="Owner notification" value={labelize(details.ownerNotificationStatus)} />
                </DetailCard>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function DetailCard({ title, icon: Icon, children }: { title: string; icon: typeof UserRound; children: ReactNode }) {
  return <section className="rounded-xl border border-[#ece8f2] p-4"><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#332d3b]"><Icon className="size-4 text-[#6337d8]" />{title}</h3><div>{children}</div></section>;
}
