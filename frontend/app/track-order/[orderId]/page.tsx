import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CheckCircle2, Circle, Clock, Package, Truck, XCircle, RefreshCw } from "lucide-react";
import { apiBaseUrl } from "@/lib/api-base-url";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Track your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type TrackingOrder = {
  orderNumber: string;
  status: "pending" | "processing" | "fulfilled" | "shipped" | "delivered" | "cancelled";
  paymentStatus: string;
  printRequest: boolean;
  currency: string;
  subtotal: number;
  shipping: number;
  tax: number;
  discount: number;
  total: number;
  shippingMethodName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  items: { name: string; variantLabel?: string; quantity: number; total: number }[];
  createdAt?: string;
};

const stages = [
  { status: "pending", title: "Order received", description: "Your order has been recorded.", icon: Clock },
  { status: "processing", title: "Processing", description: "Your photographer is preparing the order.", icon: Package },
  { status: "fulfilled", title: "Fulfilled", description: "Your order has been prepared.", icon: CheckCircle2 },
  { status: "shipped", title: "Shipped", description: "Your order has been dispatched.", icon: Truck },
  { status: "delivered", title: "Delivered", description: "Your order has been marked as delivered.", icon: CheckCircle2 },
] as const;

function money(value: number, currency: string) {
  try { return new Intl.NumberFormat("en", { style: "currency", currency: currency || "EUR" }).format(Number(value || 0)); }
  catch { return Number(value || 0).toFixed(2) + " " + currency; }
}

export default async function TrackOrderPage({ params }: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  const token = (await cookies()).get("order_tracking_" + orderId)?.value;
  let order: TrackingOrder | null = null;
  if (typeof token === "string" && /^[a-fA-F0-9]{24}$/.test(orderId) && token.length <= 80) {
    const response = await fetch(apiBaseUrl() + "/public/customer-orders/" + encodeURIComponent(orderId) + "?token=" + encodeURIComponent(token), { cache: "no-store" }).catch(() => null);
    if (response?.ok) order = (await response.json().catch(() => null))?.data ?? null;
  }
  if (!order) return <main className="grid min-h-screen place-items-center bg-[#f5f4f1] px-5 text-[#292929]">
    <section className="w-full max-w-md rounded-xl border bg-white p-8 text-center">
      <XCircle className="mx-auto size-10 text-[#777]" />
      <h1 className="mt-4 text-2xl font-semibold">Order unavailable</h1>
      <p className="mt-3 text-sm leading-6 text-[#666]">Your tracking link may be invalid or expired. Please use the link from your order email or contact your photographer.</p>
    </section>
  </main>;

  const index = stages.findIndex(stage => stage.status === order.status);
  const cancelled = order.status === "cancelled";
  const label = cancelled ? "Cancelled" : stages[index]?.title || order.status;
  const payment = order.paymentStatus === "not-required" ? "No payment required" : order.paymentStatus === "paid" ? "Paid" : order.paymentStatus === "refunded" ? "Refunded" : "Unpaid";
  const refreshHref = "/track-order/" + encodeURIComponent(orderId);
  return (
    <main className="min-h-screen bg-[#f5f4f1] px-4 py-10 text-[#292929] sm:px-7 sm:py-16">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-black/10 pb-6">
          <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#777]">Gallerista / Orders</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Track your order</h1>
            <p className="mt-2 text-sm text-[#666]">{order.orderNumber}{order.createdAt ? " · " + new Date(order.createdAt).toLocaleDateString("en", { dateStyle: "medium" }) : ""}</p>
          </div>
          <a href={refreshHref} className="inline-flex items-center gap-2 rounded-md border bg-white px-4 py-2.5 text-sm font-semibold"><RefreshCw className="size-4" /> Refresh status</a>
        </header>
        <section className="mt-6 rounded-xl border border-black/10 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div><p className="text-xs font-semibold uppercase tracking-widest text-[#777]">Current status</p><h2 className="mt-2 text-2xl font-semibold">{label}</h2></div>
            <span className="rounded-full bg-[#f3f3f1] px-4 py-2 text-sm font-semibold">{payment}</span>
          </div>
          {cancelled ? <div className="mt-6 flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"><XCircle className="size-5 shrink-0" /><p>This order was cancelled. Contact your photographer if you have questions about payment or refunds.</p></div> :
          <ol className="mt-8 space-y-5">
            {stages.map((stage, i) => {
              const done = i < index || order.status === "delivered";
              const current = i === index && order.status !== "delivered";
              const Icon = done ? CheckCircle2 : current ? stage.icon : Circle;
              return <li key={stage.status} className="flex items-start gap-4">
                <span className={"grid size-10 shrink-0 place-items-center rounded-full " + (done || current ? "bg-[#e5f6f1] text-[#108573]" : "bg-[#f2f2f0] text-[#aaa]")}><Icon className="size-5" /></span>
                <div className="pt-0.5"><p className={"font-semibold " + (done || current ? "text-[#292929]" : "text-[#999]")}>{stage.title}{current ? " (current)" : ""}</p><p className="mt-1 text-sm text-[#777]">{stage.description}</p></div>
              </li>;
            })}
          </ol>}
          {(order.shippingMethodName || order.trackingNumber || order.trackingUrl) && <div className="mt-7 border-t pt-5">
            <h3 className="font-semibold">Shipping</h3>
            {order.shippingMethodName && <p className="mt-2 text-sm text-[#666]">{order.shippingMethodName}</p>}
            {order.trackingNumber && <p className="mt-2 text-sm">Tracking number: <strong>{order.trackingNumber}</strong></p>}
            {order.trackingUrl && <a href={order.trackingUrl} rel="noreferrer noopener" target="_blank" className="mt-3 inline-block text-sm font-semibold underline">Track shipment with carrier</a>}
          </div>}
        </section>
        <section className="mt-5 rounded-xl border border-black/10 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-semibold">Order summary</h2>
          <p className="mt-1 text-sm text-[#777]">{order.printRequest ? "Free print request" : "Store purchase"}</p>
          <div className="mt-4 divide-y">{order.items.map((item, i) => <div key={i} className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0"><p className="break-words font-medium">{item.name}</p><p className="mt-1 text-sm text-[#666]">{item.variantLabel ? item.variantLabel + " · " : ""}Qty {item.quantity}</p></div>
            <p className="shrink-0 text-sm font-semibold tabular-nums">{money(item.total, order.currency)}</p>
          </div>)}</div>
          <div className="mt-2 space-y-2 border-t pt-5 text-sm text-[#666]">
            {([["Subtotal", order.subtotal], ["Shipping", order.shipping], ["Tax", order.tax], ["Discount", -order.discount]] as [string, number][]).map(([label, value]) => <div key={label} className="flex justify-between"><span>{label}</span><span>{money(value, order.currency)}</span></div>)}
            <div className="flex justify-between border-t pt-3 text-lg font-semibold text-[#292929]"><span>Total</span><span>{money(order.total, order.currency)}</span></div>
          </div>
        </section>
        <p className="mt-6 text-center text-xs text-[#777]">Private order tracking link. Contact your photographer for assistance.</p>
      </div>
    </main>
  );
}
