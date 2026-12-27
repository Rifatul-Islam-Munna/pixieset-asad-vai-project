"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushBrowserStorage } from "@/lib/browser-storage.mjs";
import { ArrowLeft, CheckCircle2, ChevronDown, CreditCard, Download, ImageIcon, Loader2, LockKeyhole, Trash2 } from "lucide-react";
import {
  cartItemPrice,
  publicImageSrc,
  storeCartKey,
  savePendingStoreCheckout,
  storeProductImages,
  formatMoney,
  type PublicStoreCartItem,
  type PublicStoreData,
} from "@/lib/public-store";
import { FallbackImage } from "@/components/ui/fallback-image";
import { imageDisplayName } from "@/lib/image-display-name";
import { CountryPicker } from "@/components/ui/country-picker";
import { Field as FormField, FieldLabel } from "@/components/ui/field";

export function StoreOrderPanel({
  items,
  data,
  identifier,
  siteSlug,
  printRequestMode = false,
  backLabel = "Back to cart",
  layout = "drawer",
  onRemove,
  onQuantityChange,
  onBack,
  onClear,
}: {
  items: PublicStoreCartItem[];
  data?: PublicStoreData | null;
  identifier: string;
  siteSlug?: string;
  printRequestMode?: boolean;
  backLabel?: string;
  layout?: "drawer" | "page";
  onRemove?: (id: string) => void;
  onQuantityChange?: (id: string, quantity: number) => void;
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
  const [couponDraft, setCouponDraft] = useState("");
  const [pricing, setPricing] = useState<any>(null);
  const [pricingPending, setPricingPending] = useState(true);
  const [pricingError, setPricingError] = useState("");
  const pricingController = useRef<AbortController | null>(null);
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
    pricingController.current?.abort();
    const controller = new AbortController();
    pricingController.current = controller;
    setPricingPending(true);
    setPricingError("");
    const response = await fetch("/api/public-print-store/" + encodeURIComponent(identifier) + "/cart/price" + siteQuery, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody()),
      signal: controller.signal,
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => null) : null;
    if (controller.signal.aborted) return;
    if (response?.ok && payload?.data) setPricing(payload.data);
    else {
      setPricing(null);
      setPricingError(payload?.message ?? "Unable to calculate order totals.");
    }
    setPricingPending(false);
  };

  useEffect(() => {
    setPricingPending(true);
    setPricing(null);
    const timer = window.setTimeout(() => void refreshPricing(), 250);
    return () => {
      window.clearTimeout(timer);
      pricingController.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, shippingMethodId, couponCode, customer.country, siteSlug, identifier]);

  const submit = async () => {
    if (placingOrder || pricingPending || !pricing || pricingError) return;
    if (!customer.name.trim() || !/^\S+@\S+\.\S+$/.test(customer.email.trim())) {
      setMessage("Enter your name and a valid email address.");
      return;
    }
    if (!printRequestMode && requiresShipping && (!customer.phone.trim() || !customer.country.trim() || !customer.line1.trim() || !customer.city.trim())) {
      setMessage("Enter your phone number, country, delivery address and city.");
      return;
    }
    if (!printRequestMode && !customer.country) {
      setMessage("Choose your billing country so tax can be calculated.");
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
    const orderId = payload.data.order?._id || payload.data.order?.id;
    if (orderId) savePendingStoreCheckout(orderId, storeCartKey(data?.collection?._id ?? identifier), items);
    await flushBrowserStorage();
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

  const total = pricing?.total ?? localSubtotal;
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const page = layout === "page";
  const canPay = printRequestMode ? data?.store?.printRequestsEnabled : data?.store?.canCheckout;
  const couponField = !printRequestMode && (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Field placeholder="Discount code" value={couponDraft} onChange={(value) => setCouponDraft(value.toUpperCase())} hideLabel />
        <button type="button" className="h-11 shrink-0 rounded-lg border border-[#dcd8e4] px-4 text-sm font-semibold disabled:opacity-50" disabled={pricingPending || placingOrder} onClick={() => {
          const next = couponDraft.trim();
          if (next === couponCode) void refreshPricing();
          else setCouponCode(next);
        }}>Apply</button>
      </div>
      {couponCode && pricing && !pricing.discount && <p className="text-xs text-[#777]">No discount was applied to this order.</p>}
    </div>
  );
  const priceBreakdown = (
    <div className="grid gap-2.5 text-sm">
      <PriceRow label="Subtotal" value={pricing?.subtotal ?? localSubtotal} currency={currency} />
      {requiresShipping ? <PriceRow label="Shipping" value={pricing?.shipping ?? 0} currency={currency} /> : <div className="flex justify-between text-[#666]"><span>Delivery</span><span>Digital download</span></div>}
      <PriceRow label={pricing?.taxRate > 0 ? `Tax (${pricing.taxRate}%)` : "Tax"} value={pricing?.tax ?? 0} currency={currency} />
      {Number(pricing?.discount ?? 0) > 0 && <PriceRow label="Discount" value={-pricing.discount} currency={currency} />}
    </div>
  );

  return (
    <div className={page ? "w-full" : "min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-7"}>
      <button type="button" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-[#666] transition hover:text-[#222]" onClick={onBack}>
        <ArrowLeft className="size-4" /> {backLabel}
      </button>
      <div className={page ? "grid items-start gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-9" : "grid gap-6"}>
        <aside className={page ? "rounded-2xl border border-[#e8e6e2] bg-white p-4 shadow-sm sm:p-6 lg:sticky lg:top-6" : "rounded-xl border bg-[#faf9f7] p-4"}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[#222]">Order summary</h2>
              <p className="mt-1 text-sm text-[#777]">{count} {count === 1 ? "item" : "items"} from {data?.collection?.name || "this gallery"}</p>
            </div>
            <div className="rounded-full bg-[#f3f0fb] px-3 py-1.5 text-xs font-semibold text-[#6337d8]">{printRequestMode ? "Request" : requiresShipping ? "Print order" : "Digital order"}</div>
          </div>
          <div className="mt-3 max-h-[min(46vh,440px)] sm:mt-5 divide-y divide-[#eeece9] overflow-y-auto pr-1">
            {items.map((item) => <OrderItem key={item.id} item={item} data={data} currency={currency} printRequestMode={printRequestMode} disabled={placingOrder} onRemove={onRemove} onQuantityChange={onQuantityChange} />)}
          </div>
          <div className="hidden sm:block">
            {!printRequestMode && (
              <details className="group border-t border-[#e8e6e2] py-3.5">
                <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-[#555]">
                  {couponCode ? "Discount code: " + couponCode : "Have a discount code?"}
                  <ChevronDown className="size-4 transition group-open:rotate-180" />
                </summary>
                <div className="mt-3">{couponField}</div>
              </details>
            )}
            <div className="border-t border-[#e8e6e2] pt-4">{priceBreakdown}</div>
          </div>
          <details className="group border-t border-[#e8e6e2] py-2.5 sm:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[#555]">
              {printRequestMode ? "Price breakdown" : couponCode ? "Price breakdown ? " + couponCode : "Price breakdown & discount code"}
              <ChevronDown className="size-4 transition group-open:rotate-180" />
            </summary>
            <div className="mt-3 grid gap-3">{priceBreakdown}{couponField}</div>
          </details>
          <div className="mt-1 flex items-baseline justify-between border-t border-[#e8e6e2] pt-3 sm:mt-4 sm:pt-4">
            <span className="text-base font-semibold">{printRequestMode ? "Payment" : "Total"}</span>
            <span className="text-2xl font-semibold tracking-tight tabular-nums">{printRequestMode ? "Free" : formatMoney(total, currency)}</span>
          </div>
          {pricingPending && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-[#777]"><Loader2 className="size-3 animate-spin" /> Updating total...</p>}
          {!printRequestMode && !customer.country && <p className="mt-3 text-xs text-muted-foreground">Select your country to calculate tax.</p>}
          {pricingError && <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-xs leading-5 text-red-700">{pricingError} <button type="button" className="font-semibold underline" onClick={() => void refreshPricing()}>Retry</button></div>}
        </aside>

        <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }} className={page ? "min-w-0 rounded-2xl border border-[#e8e6e2] bg-white p-5 shadow-sm sm:p-7 lg:p-8" : "min-w-0"}>
          <div className="mb-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#6337d8]"><LockKeyhole className="size-3.5" /> Secure checkout</div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight">{printRequestMode ? "Request details" : "Contact & payment"}</h2>
          </div>
          <Section title="Contact details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field placeholder="Full name" value={customer.name} onChange={(name) => setCustomer((v) => ({ ...v, name }))} autoComplete="name" required />
              <Field type="email" placeholder="Email address" value={customer.email} onChange={(email) => setCustomer((v) => ({ ...v, email }))} autoComplete="email" required />
              {requiresShipping && <Field type="tel" placeholder="Phone number" value={customer.phone} onChange={(phone) => setCustomer((v) => ({ ...v, phone }))} autoComplete="tel" wide required />}
            </div>
            {data?.marketing?.optIn?.storeCheckout && (
              <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#666]">
                <input type="checkbox" checked={marketingOptIn} onChange={(event) => setMarketingOptIn(event.target.checked)} className="mt-1 accent-[#6337d8]" />
                <span>Send me updates and special offers.</span>
              </label>
            )}
          </Section>
          <Section title={requiresShipping ? "Delivery address" : "Billing country"}>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField className="sm:col-span-2">
                <FieldLabel htmlFor="store-billing-country">Country{!printRequestMode && " *"}</FieldLabel>
                <CountryPicker
                  id="store-billing-country"
                  value={customer.country}
                  required={!printRequestMode}
                  disabled={placingOrder}
                  className="h-11"
                  onChange={(country) => {
                    if (country === customer.country) return;
                    pricingController.current?.abort();
                    setPricingPending(true);
                    setPricing(null);
                    setPricingError("");
                    setMessage("");
                    setCustomer((value) => ({ ...value, country }));
                  }}
                />
              </FormField>
              {requiresShipping && <>
                <Field placeholder="Street address" value={customer.line1} onChange={(line1) => setCustomer((v) => ({ ...v, line1 }))} autoComplete="address-line1" wide required />
                <Field placeholder="Apartment, suite (optional)" value={customer.line2} onChange={(line2) => setCustomer((v) => ({ ...v, line2 }))} autoComplete="address-line2" wide />
                <Field placeholder="City" value={customer.city} onChange={(city) => setCustomer((v) => ({ ...v, city }))} autoComplete="address-level2" required />
                <Field placeholder="State / region" value={customer.state} onChange={(state) => setCustomer((v) => ({ ...v, state }))} autoComplete="address-level1" />
                <Field placeholder="Postal code" value={customer.postalCode} onChange={(postalCode) => setCustomer((v) => ({ ...v, postalCode }))} autoComplete="postal-code" />
              </>}
            </div>
            {!requiresShipping && <p className="mt-2 flex items-center gap-2 text-xs leading-5 text-[#666]"><Download className="size-3.5 shrink-0" /> No shipping address or delivery fee required.</p>}
          </Section>

          {requiresShipping && availableShipping.length > 0 && (
            <Section title="Shipping method">
              <div className="grid gap-2">
                {availableShipping.map((method) => (
                  <label key={method._id} className={"flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm " + (shippingMethodId === method._id ? "border-[#6337d8] bg-[#f8f5ff]" : "border-[#e3e1de]")}>
                    <span className="flex items-center gap-3">
                      <input type="radio" name="shipping" checked={shippingMethodId === method._id} onChange={() => setShippingMethodId(method._id)} className="accent-[#6337d8]" />
                      <span><span className="block font-medium">{method.name}</span>{method.region && <span className="mt-1 block text-xs text-[#777]">{method.region}</span>}</span>
                    </span>
                    <span className="shrink-0 font-medium">{printRequestMode ? "Free" : formatMoney(method.price, currency)}</span>
                  </label>
                ))}
              </div>
            </Section>
          )}
          {data?.store?.requireProfessionalInfo && (
            <Section title="Professional information">
              <div className="grid gap-3">
                <Field placeholder="Company / studio" value={professional.company} onChange={(company) => setProfessional((v) => ({ ...v, company }))} required />
                <Field placeholder="Tax ID" value={professional.taxId} onChange={(taxId) => setProfessional((v) => ({ ...v, taxId }))} />
                <textarea className="min-h-20 rounded-lg border p-3 text-sm outline-none focus:border-[#6337d8]" value={professional.invoiceNote} onChange={(event) => setProfessional((v) => ({ ...v, invoiceNote: event.target.value }))} placeholder="Invoice note (optional)" aria-label="Invoice note" />
              </div>
            </Section>
          )}
          <details className="group mt-4 border-t border-[#e8e6e2] pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-[#555]">{requiresShipping ? "Add an order note (optional)" : "Add phone or order note (optional)"}<ChevronDown className="size-4 group-open:rotate-180" /></summary>
            {!requiresShipping && <div className="mt-3"><Field type="tel" placeholder="Phone number (optional)" value={customer.phone} onChange={(phone) => setCustomer((v) => ({ ...v, phone }))} autoComplete="tel" /></div>}
            <textarea maxLength={1000} rows={2} value={buyerNote} onChange={(event) => setBuyerNote(event.target.value)} className="mt-3 w-full resize-y rounded-lg border p-3 text-sm outline-none focus:border-[#6337d8]" placeholder="Note for the seller" aria-label="Note for the seller" />
          </details>

          {!printRequestMode && canPay && (
            <Section title="Payment method">
              <div className="grid gap-2 sm:grid-cols-2">
                {stripeEnabled && (
                  <button type="button" aria-pressed={paymentProvider === "stripe"} onClick={() => setPaymentProvider("stripe")} className={"flex items-center gap-3 rounded-lg border px-4 py-3.5 text-left transition " + (paymentProvider === "stripe" ? "border-[#6337d8] bg-[#f8f5ff] ring-1 ring-[#6337d8]/20" : "border-[#e3e1de] hover:border-[#999]")}>
                    <CreditCard className="size-5 shrink-0 text-[#6337d8]" /><span><span className="block text-sm font-semibold">Credit / debit card</span><span className="mt-1 block text-xs text-[#777]">Stripe</span></span>
                  </button>
                )}
                {paypalEnabled && (
                  <button type="button" aria-pressed={paymentProvider === "paypal"} onClick={() => setPaymentProvider("paypal")} className={"rounded-lg border px-4 py-3.5 text-left transition " + (paymentProvider === "paypal" ? "border-[#0070ba] bg-[#f3f9ff] ring-1 ring-[#0070ba]/20" : "border-[#e3e1de] hover:border-[#999]")}>
                    <span className="block text-sm font-semibold text-[#003087]">PayPal</span><span className="mt-1 block text-xs text-[#777]">Pay with your account</span>
                  </button>
                )}
              </div>
            </Section>
          )}
          {message && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</p>}
          {!canPay && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{data?.store?.checkoutMessage || "The collection owner has not finished payment setup."}</p>}
          <button type="submit" className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#6337d8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#5429c4] disabled:opacity-45" disabled={!canPay || placingOrder || pricingPending || !pricing || Boolean(pricingError)}>
            {placingOrder ? <Loader2 className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
            {placingOrder ? (printRequestMode ? "Submitting request..." : "Opening secure payment...") : printRequestMode ? "Submit print request" : "Pay " + formatMoney(total, currency)}
          </button>
          <p className="mt-3 text-center text-xs leading-5 text-[#777]">{printRequestMode ? "No payment required." : "You will be redirected to " + (paymentProvider === "paypal" ? "PayPal" : "Stripe") + " to complete your payment securely."}</p>
        </form>
      </div>
    </div>
  );
}

function OrderItem({ item, data, currency, printRequestMode, disabled, onRemove, onQuantityChange }: {
  item: PublicStoreCartItem; data?: PublicStoreData | null; currency: string; printRequestMode: boolean; disabled: boolean;
  onRemove?: (id: string) => void; onQuantityChange?: (id: string, quantity: number) => void;
}) {
  const product = item.product;
  const covers = storeProductImages(product);
  const picture = covers[0] || item.image?.thumbnailUrl || (product.downloadType === "all-photos" ? data?.collection?.coverImage : undefined);
  const fullGallery = product.type === "digital-download" && product.downloadType === "all-photos";
  const digital = product.type === "digital-download";
  const image = item.image;
  return (
    <article className="py-3 first:pt-0 sm:py-4">
      <div className="flex items-start gap-3 sm:gap-4">
        <div className="flex size-[84px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#eeece9] bg-[#f4f3f0] sm:size-[100px]">
          {picture ? <FallbackImage src={publicImageSrc(picture)} fallbackSources={covers.map(publicImageSrc)} alt={product.name} className="h-full w-full object-contain" /> : digital ? <Download className="size-7 text-[#999]" /> : <ImageIcon className="size-7 text-[#999]" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="break-words text-[15px] font-semibold leading-5">{product.name}</h3>
            {onRemove && <button type="button" disabled={disabled} onClick={() => onRemove(item.id)} aria-label={"Remove " + product.name} className="shrink-0 rounded p-1 text-[#888] hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Trash2 className="size-4" /></button>}
          </div>
          {item.variant?.label && <p className="mt-1 break-words text-xs text-[#666]">{item.variant.label}</p>}
          {digital && product.downloadSize && <p className="mt-1 break-words text-xs leading-5 text-[#777]">{product.downloadSize}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {onQuantityChange && !digital && !product.limitOnePerCheckout ? <label className="flex items-center gap-2 text-xs text-[#666]">Qty <input type="number" min={1} max={99} value={item.quantity} disabled={disabled} onChange={(event) => onQuantityChange(item.id, Math.min(99, Math.max(1, Math.floor(Number(event.target.value) || 1))))} className="h-8 w-14 rounded border border-[#ddd] px-2 text-sm" aria-label={"Quantity for " + product.name} /></label> : <span className="text-xs text-[#777]">Qty {item.quantity}</span>}
            <p className="text-sm font-semibold tabular-nums">{printRequestMode ? "Free" : formatMoney(cartItemPrice(item) * item.quantity, currency)}</p>
          </div>
        </div>
      </div>
      {fullGallery ? <div className="mt-2 flex items-center gap-2 rounded-lg bg-[#f7f6f3] px-3 py-2 text-xs leading-5 text-[#555]"><Download className="size-4 shrink-0 text-[#6337d8]" /><span>Includes all photos in <strong>{data?.collection?.name || "this gallery"}</strong></span></div> : image ? (
        <div className="mt-3 flex items-center gap-3 rounded-lg bg-[#f7f6f3] p-2.5">
          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded bg-white">
            {image.mediaType === "video" || image.mimetype?.startsWith("video/") ? image.thumbnailUrl ? <FallbackImage src={publicImageSrc(image.thumbnailUrl)} alt="" className="h-full w-full object-cover" /> : <video src={publicImageSrc(image.url)} muted preload="metadata" className="h-full w-full object-contain" /> : <FallbackImage src={publicImageSrc(image.thumbnailUrl || image.url)} fallbackSrc={publicImageSrc(image.url)} alt="" className="h-full w-full object-cover" style={item.crop ? { objectFit: item.crop.fit === "contain" ? "contain" : "cover", transform: "translate(" + item.crop.x / 3 + "%," + item.crop.y / 3 + "%) scale(" + item.crop.zoom + ") rotate(" + item.crop.rotation + "deg)" } : undefined} />}
          </div>
          <div className="min-w-0"><p className="text-xs font-semibold">{image.mediaType === "video" ? "Selected video" : "Selected photo"}</p><p className="mt-1 truncate text-xs text-[#666]" title={imageDisplayName(image)}>{imageDisplayName(image, "Collection photo")}</p>{item.crop && <p className="mt-0.5 text-[11px] text-[#777]">Customized crop</p>}</div>
        </div>
      ) : null}
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-4 border-t border-[#e8e6e2] pt-4 first:mt-0 first:border-0 first:pt-0"><h3 className="mb-3 text-sm font-semibold">{title}</h3>{children}</section>;
}

function Field({ value, onChange, placeholder, type = "text", wide = false, autoComplete, required = false, hideLabel = false }: { value: string; onChange: (value: string) => void; placeholder: string; type?: string; wide?: boolean; autoComplete?: string; required?: boolean; hideLabel?: boolean }) {
  return <label className={"grid min-w-0 flex-1 gap-1.5 " + (wide ? "sm:col-span-2" : "")}>
    <span className={hideLabel ? "sr-only" : "text-xs font-medium text-[#555]"}>{placeholder}{required && " *"}</span>
    <input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={hideLabel ? placeholder : undefined} autoComplete={autoComplete} required={required} className="h-11 w-full min-w-0 rounded-lg border border-[#dfdedb] bg-white px-3 text-sm outline-none transition focus:border-[#6337d8] focus:ring-2 focus:ring-[#6337d8]/10" />
  </label>;
}

function PriceRow({ label, value, currency }: { label: string; value: number; currency: string }) {
  return <div className="flex justify-between gap-2 text-[#666]"><span>{label}</span><span className="tabular-nums">{formatMoney(value, currency)}</span></div>;
}
