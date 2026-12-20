"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Download, Loader2, Package } from "lucide-react";
import {
  cartItemPrice,
  publicImageSrc,
  storeCartKey,
  formatMoney,
  type PublicStoreCartItem,
  type PublicStoreData,
} from "@/lib/public-store";

export function StoreOrderPanel({
  items,
  data,
  identifier,
  siteSlug,
  printRequestMode = false,
  backLabel = "Back to cart",
  onBack,
  onClear,
}: {
  items: PublicStoreCartItem[];
  data?: PublicStoreData | null;
  identifier: string;
  siteSlug?: string;
  printRequestMode?: boolean;
  backLabel?: string;
  onBack: () => void;
  onClear: () => void;
}) {
  const currency = data?.store?.currency ?? "EUR";
  const siteQuery = siteSlug ? "?" + new URLSearchParams({ siteSlug }).toString() : "";
  const stripeEnabled = Boolean(data?.store?.paymentMethods?.stripe?.enabled);
  const paypalEnabled = Boolean(data?.store?.paymentMethods?.paypal?.enabled);
  const [paymentProvider, setPaymentProvider] = useState<"stripe" | "paypal">(
    paypalEnabled && !stripeEnabled ? "paypal" : "stripe",
  );
  const [customer, setCustomer] = useState({
    name: "", email: "", phone: "", country: "", line1: "", line2: "",
    city: "", state: "", postalCode: "",
  });
  const [buyerNote, setBuyerNote] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [professional, setProfessional] = useState({ company: "", taxId: "", invoiceNote: "" });
  const [shippingMethodId, setShippingMethodId] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [pricing, setPricing] = useState<any>(null);
  const [pricingPending, setPricingPending] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [message, setMessage] = useState("");
  const [requestSubmitted, setRequestSubmitted] = useState("");
  const localSubtotal = printRequestMode ? 0 : items.reduce((sum, item) => sum + cartItemPrice(item) * item.quantity, 0);
  const requiresShipping = useMemo(
    () => items.some((item) => item.product.type !== "digital-download"),
    [items],
  );
  const availableShipping = useMemo(() => {
    if (!requiresShipping) return [];
    const country = customer.country.trim().toLowerCase();
    return (data?.shipping ?? []).filter((method) => {
      const region = String(method.region ?? "").trim().toLowerCase();
      if (!country || !region || region === "all" || region === "worldwide") return true;
      return region === country || Boolean(method.shipInternational);
    });
  }, [customer.country, data?.shipping, requiresShipping]);

  useEffect(() => {
    if (!requiresShipping) setShippingMethodId("");
    else if (shippingMethodId && !availableShipping.some((method) => method._id === shippingMethodId)) {
      setShippingMethodId("");
    }
  }, [availableShipping, requiresShipping, shippingMethodId]);

  const requestBody = () => ({
    checkoutSource: printRequestMode ? "print-request" : "public-store",
    printRequest: printRequestMode,
    paymentProvider: printRequestMode ? undefined : paymentProvider,
    customer: {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: {
        country: customer.country,
        line1: customer.line1,
        line2: customer.line2,
        city: customer.city,
        state: customer.state,
        postalCode: customer.postalCode,
      },
    },
    professionalInfo: professional,
    marketingOptIn,
    shippingMethodId: requiresShipping && shippingMethodId ? shippingMethodId : undefined,
    couponCode,
    items: items.map((item) => ({
      productId: item.product._id,
      variantId: item.variant?.id,
      imageId: item.image?._id,
      imageUrl: item.image?.url,
      crop: item.crop,
      quantity: item.quantity,
    })),
  });

  const refreshPricing = async () => {
    if (!items.length) return;
    setPricingPending(true);
    setMessage("");
    const response = await fetch(`/api/public-print-store/${encodeURIComponent(identifier)}/cart/price${siteQuery}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody()),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    if (response?.ok) setPricing(payload?.data ?? null);
    else {
      setPricing(null);
      setMessage(payload?.message ?? "Unable to calculate order totals.");
    }
    setPricingPending(false);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshPricing(), 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, shippingMethodId, couponCode, customer.country, siteSlug]);

  const submit = async () => {
    if (!customer.name.trim() || !/^\S+@\S+\.\S+$/.test(customer.email.trim())) {
      setMessage("Enter your name and a valid email address.");
      return;
    }
    if (!printRequestMode && requiresShipping && (!customer.phone.trim() || !customer.country.trim() || !customer.line1.trim() || !customer.city.trim())) {
      setMessage("Enter your phone number, country, delivery address and city.");
      return;
    }
    if (data?.store?.requireProfessionalInfo && !professional.company.trim()) {
      setMessage("Company or professional information is required.");
      return;
    }
    if (requiresShipping && availableShipping.length > 0 && !shippingMethodId) {
      setMessage("Choose a shipping method.");
      return;
    }
    setPlacingOrder(true);
    setMessage("");
    const currentUrl = window.location.href.split("?")[0].replace(/\/$/, "");
    const galleryUrl = currentUrl.endsWith("/checkout")
      ? currentUrl.replace(/\/checkout$/, "")
      : currentUrl;
    const successBase = galleryUrl.endsWith("/store")
      ? `${galleryUrl}/success`
      : `${galleryUrl}/store/success`;
    const successUrl = `${successBase}?session_id={CHECKOUT_SESSION_ID}`;
    const paypalSuccessUrl = `${successBase}?provider=paypal`;
    const response = await fetch(`/api/public-print-store/${encodeURIComponent(identifier)}/checkout${siteQuery}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...requestBody(),
        note: buyerNote.trim(),
        successUrl,
        paypalSuccessUrl,
        cancelUrl: currentUrl,
      }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    if (!response?.ok) {
      setMessage(payload?.message ?? (printRequestMode ? "Print request could not be submitted." : "Checkout could not be created."));
      setPlacingOrder(false);
      return;
    }
    if (printRequestMode && payload?.data?.completed) {
      onClear();
      setRequestSubmitted(String(payload.data.order?.orderNumber ?? "submitted"));
      setPlacingOrder(false);
      return;
    }
    if (!payload?.data?.checkoutUrl) {
      setMessage("Checkout could not be created.");
      setPlacingOrder(false);
      return;
    }
    // Preserve the cart on cancellation. Only remove purchased items after the
    // payment provider confirms this exact order on the success page.
    try {
      const orderId = payload.data.order?._id || payload.data.order?.id;
      if (orderId) window.localStorage.setItem("pixieset-store-pending:" + orderId, JSON.stringify({
        cartKey: storeCartKey(data?.collection?._id ?? identifier),
        items: items.map((item) => ({ id: item.id, quantity: item.quantity })),
      }));
    } catch { /* payment must remain available if local storage is restricted */ }
    window.location.href = payload.data.checkoutUrl;
  };

  if (requestSubmitted) {
    return (
      <div className="flex min-h-[520px] flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-[#eaf8f4] text-[#159d8b]"><CheckCircle2 className="size-8" /></span>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-[#159d8b]">Print request received</p>
        <h2 className="mt-3 text-2xl font-semibold">Your request was sent to the photographer.</h2>
        <p className="mt-3 max-w-[430px] text-sm leading-6 text-[#666]">No payment was charged. The photographer can now see this request in their Orders and process your selected prints.</p>
        {requestSubmitted !== "submitted" && <p className="mt-4 border bg-[#fafafa] px-4 py-2 text-xs text-[#666]">Order {requestSubmitted}</p>}
        <button type="button" className="mt-7 h-11 bg-[#303030] px-7 text-sm font-semibold text-white" onClick={onBack}>Back to gallery</button>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-7">
      <button className="mb-6 inline-flex items-center gap-2 text-sm" onClick={onBack}>
        <ArrowLeft className="size-4" /> {backLabel}
      </button>
      <Section title="Your order">
        <div className="divide-y border">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-3 p-3 text-sm">
              {(item.image?.thumbnailUrl || item.image?.url || item.product.images?.[0]) && <img alt="" src={publicImageSrc(item.image?.thumbnailUrl || item.image?.url || item.product.images?.[0])} className="size-16 shrink-0 object-cover" />}
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{item.product.name}</p>
                <p className="mt-1 text-xs text-[#666]">{item.variant?.label || "Standard"} - Qty {item.quantity}</p>
                {item.image?.originalName && <p className="mt-1 truncate text-xs text-[#777]">{item.image.originalName}</p>}
              </div>
              <p className="shrink-0 font-medium">{formatMoney(cartItemPrice(item) * item.quantity, currency)}</p>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Contact">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field placeholder="Full name" value={customer.name} onChange={(name) => setCustomer((v) => ({ ...v, name }))} />
          <Field type="email" placeholder="Email" value={customer.email} onChange={(email) => setCustomer((v) => ({ ...v, email }))} />
          <Field placeholder="Phone" value={customer.phone} onChange={(phone) => setCustomer((v) => ({ ...v, phone }))} wide />
        </div>
        {data?.marketing?.optIn?.storeCheckout && (
          <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#666]">
            <input type="checkbox" checked={marketingOptIn} onChange={(event) => setMarketingOptIn(event.target.checked)} className="mt-1" />
            <span>Send me updates and special offers.</span>
          </label>
        )}
      </Section>

      <Section title="Order instructions">
        <label className="grid gap-2 text-sm font-medium">
          Note for the seller <span className="text-xs font-normal text-[#666]">Optional. Please do not include payment details.</span>
          <textarea maxLength={1000} rows={3} value={buyerNote} onChange={(event) => setBuyerNote(event.target.value)} className="w-full resize-y border p-3 text-sm" placeholder="Anything we should know about your order?" />
        </label>
      </Section>

      <div className="mt-7 flex items-start gap-3 border bg-[#f8f8f6] p-4 text-sm">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white">
          {requiresShipping ? <Package className="size-4" /> : <Download className="size-4" />}
        </span>
        <div>
          <p className="font-semibold">{requiresShipping ? "Physical delivery" : "Digital delivery"}</p>
          <p className="mt-1 leading-5 text-[#666]">{printRequestMode ? (requiresShipping ? "Choose delivery details for the request. No shipping or product payment is collected here." : "This request is free and no payment is collected.") : (requiresShipping ? "Shipping is calculated from the selected shipping method and product settings." : "No shipping fee is charged for a cart containing only digital products.")}</p>
        </div>
      </div>

      <Section title={requiresShipping ? "Shipping address" : "Billing / tax location"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field placeholder="Country" value={customer.country} onChange={(country) => setCustomer((v) => ({ ...v, country }))} wide />
          {requiresShipping && (
            <>
              <Field placeholder="Address line 1" value={customer.line1} onChange={(line1) => setCustomer((v) => ({ ...v, line1 }))} wide />
              <Field placeholder="Address line 2" value={customer.line2} onChange={(line2) => setCustomer((v) => ({ ...v, line2 }))} wide />
              <Field placeholder="City" value={customer.city} onChange={(city) => setCustomer((v) => ({ ...v, city }))} />
              <Field placeholder="State / region" value={customer.state} onChange={(state) => setCustomer((v) => ({ ...v, state }))} />
              <Field placeholder="Postal code" value={customer.postalCode} onChange={(postalCode) => setCustomer((v) => ({ ...v, postalCode }))} />
            </>
          )}
        </div>
      </Section>
      {data?.store?.requireProfessionalInfo && (
        <Section title="Professional information">
          <div className="grid gap-3">
            <Field placeholder="Company / studio" value={professional.company} onChange={(company) => setProfessional((v) => ({ ...v, company }))} />
            <Field placeholder="Tax ID" value={professional.taxId} onChange={(taxId) => setProfessional((v) => ({ ...v, taxId }))} />
            <textarea className="min-h-24 border p-3 text-sm outline-none" value={professional.invoiceNote} onChange={(event) => setProfessional((v) => ({ ...v, invoiceNote: event.target.value }))} placeholder="Invoice note" />
          </div>
        </Section>
      )}
      {requiresShipping && availableShipping.length > 0 && (
        <Section title="Shipping method">
          <div className="grid gap-2">
            {availableShipping.map((method) => (
              <label key={method._id} className="flex cursor-pointer items-center justify-between border px-4 py-4 text-sm">
                <span className="flex items-center gap-3">
                  <input type="radio" name="shipping" checked={shippingMethodId === method._id} onChange={() => setShippingMethodId(method._id)} />
                  <span><span className="block font-medium">{method.name}</span>{method.region && <span className="mt-1 block text-xs text-[#777]">{method.region}</span>}</span>
                </span>
                <span>{printRequestMode ? "Free" : formatMoney(method.price, currency)}</span>
              </label>
            ))}
          </div>
        </Section>
      )}
      {!printRequestMode && data?.store?.canCheckout && (
        <Section title="Payment method">
          <div className="grid gap-2 sm:grid-cols-2">
            {stripeEnabled && (
              <button type="button" onClick={() => setPaymentProvider("stripe")} className={`border px-4 py-4 text-left ${paymentProvider === "stripe" ? "border-[#635bff] bg-[#f7f6ff] ring-1 ring-[#635bff]" : "border-[#ddd]"}`}>
                <span className="block text-sm font-semibold">Stripe</span>
                <span className="mt-1 block text-xs text-[#777]">Pay securely by card</span>
              </button>
            )}
            {paypalEnabled && (
              <button type="button" onClick={() => setPaymentProvider("paypal")} className={`border px-4 py-4 text-left ${paymentProvider === "paypal" ? "border-[#0070ba] bg-[#f3f9ff] ring-1 ring-[#0070ba]" : "border-[#ddd]"}`}>
                <span className="block text-sm font-semibold text-[#003087]">PayPal</span>
                <span className="mt-1 block text-xs text-[#777]">Continue to PayPal to approve payment</span>
              </button>
            )}
          </div>
        </Section>
      )}
      {!printRequestMode && (
        <Section title="Coupon">
          <div className="flex gap-2">
            <Field placeholder="Code" value={couponCode} onChange={(value) => setCouponCode(value.toUpperCase())} />
            <button className="h-11 border px-5 text-sm" onClick={() => void refreshPricing()}>Apply</button>
          </div>
        </Section>
      )}
      <Section title={printRequestMode ? "Print request — no payment required" : "Order total"}>
        <div className="grid gap-2 text-sm">
          <PriceRow label="Subtotal" value={pricing?.subtotal ?? localSubtotal} currency={currency} />
          {(requiresShipping || Number(pricing?.shipping ?? 0) > 0) && <PriceRow label="Shipping" value={pricing?.shipping ?? 0} currency={currency} />}
          <PriceRow label="Tax" value={pricing?.tax ?? 0} currency={currency} />
          {(pricing?.discount ?? 0) > 0 && <PriceRow label="Discount" value={-pricing.discount} currency={currency} />}
          <div className="mt-2 flex justify-between border-t pt-4 text-base font-semibold">
            <span>{printRequestMode ? "Payment" : "Total"}</span><span>{printRequestMode ? "Free" : formatMoney(pricing?.total ?? localSubtotal, currency)}</span>
          </div>
        </div>
        {pricingPending && <p className="mt-3 flex items-center gap-2 text-xs text-[#777]"><Loader2 className="size-3 animate-spin" /> Recalculating totals</p>}
      </Section>
      {message && <p className="mt-5 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</p>}
      {!printRequestMode && !data?.store?.canCheckout && <p className="mt-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{data?.store?.checkoutMessage || "The collection owner has not finished payment setup."}</p>}
      <button className="mt-6 flex h-12 w-full items-center justify-center gap-2 bg-[#303030] text-sm font-semibold text-white disabled:opacity-45" disabled={(printRequestMode ? !data?.store?.printRequestsEnabled : !data?.store?.canCheckout) || placingOrder || pricingPending} onClick={() => void submit()}>
        {placingOrder && <Loader2 className="size-4 animate-spin" />}
        {placingOrder ? (printRequestMode ? "Submitting print request..." : "Opening secure checkout...") : (printRequestMode ? "Submit print request" : `Pay with ${paymentProvider === "paypal" ? "PayPal" : "Stripe"}`)}
      </button>
      <p className="mt-3 text-center text-[11px] text-[#888]">{printRequestMode ? "No card or payment details are required." : `Payment goes directly through the collection owner's ${paymentProvider === "paypal" ? "PayPal" : "Stripe"} account.`}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-7 border-t pt-6 first:mt-0 first:border-0 first:pt-0"><h3 className="mb-3 text-sm font-semibold">{title}</h3>{children}</section>;
}

function Field({ value, onChange, placeholder, type = "text", wide = false }: { value: string; onChange: (value: string) => void; placeholder: string; type?: string; wide?: boolean }) {
  return <input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`h-11 min-w-0 border px-3 text-sm outline-none ${wide ? "sm:col-span-2" : ""}`} />;
}

function PriceRow({ label, value, currency }: { label: string; value: number; currency: string }) {
  return <div className="flex justify-between text-[#555]"><span>{label}</span><span>{formatMoney(value, currency)}</span></div>;
}
