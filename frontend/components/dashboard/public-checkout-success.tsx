"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";

type VerifyState = {
  loading: boolean;
  success?: boolean;
  message: string;
};

export function PublicCheckoutSuccess({
  sessionId,
  paypalOrderId,
  backHref,
}: {
  sessionId?: string;
  paypalOrderId?: string;
  backHref: string;
}) {
  const paymentId = paypalOrderId || sessionId;
  const [state, setState] = useState<VerifyState>(() => ({
    loading: Boolean(paymentId),
    success: paymentId ? undefined : false,
    message: paymentId ? "Verifying payment..." : "Missing payment reference.",
  }));

  useEffect(() => {
    if (!paymentId) return;
    const paypal = Boolean(paypalOrderId);
    const url = paypal
      ? `/api/public-print-store/paypal-order/${encodeURIComponent(paymentId)}`
      : `/api/public-print-store/checkout-session/${encodeURIComponent(paymentId)}`;
    fetch(url, paypal ? { method: "POST" } : undefined)
      .then((response) => response.json().then((payload) => ({ ok: response.ok, payload })))
      .then(({ ok, payload }) => {
        if (!ok) {
          setState({ loading: false, success: false, message: payload?.message ?? "Payment verification failed." });
          return;
        }
        if (payload?.data?.success && payload.data.orderId) {
          try {
            const key = "pixieset-store-pending:" + payload.data.orderId;
            const pending = JSON.parse(window.localStorage.getItem(key) || "null") as { cartKey: string; items: { id: string; quantity: number }[] } | null;
            if (pending?.cartKey.startsWith("pixieset-store-cart:")) {
              const cart = JSON.parse(window.localStorage.getItem(pending.cartKey) || "[]") as { id: string; quantity: number }[];
              const remaining = cart.map((item) => ({ ...item, quantity: item.quantity - (pending.items.find((p) => p.id === item.id)?.quantity ?? 0) })).filter((item) => item.quantity > 0);
              window.localStorage.setItem(pending.cartKey, JSON.stringify(remaining));
              window.localStorage.removeItem(key);
            }
          } catch { /* the verified payment result does not depend on local storage */ }
        }
        setState({
          loading: false,
          success: Boolean(payload?.data?.success),
          message: payload?.data?.success ? "Payment successful." : "Payment not completed.",
        });
      })
      .catch(() => setState({ loading: false, success: false, message: "Payment verification failed." }));
  }, [paypalOrderId, paymentId]);

  const Icon = state.success ? CheckCircle2 : XCircle;
  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-5 text-[#111]">
      <div className="max-w-[440px] text-center">
        {state.loading ? <Loader2 className="mx-auto size-12 animate-spin" /> : <Icon className="mx-auto size-12" />}
        <h1 className="mt-5 text-3xl font-semibold">{state.message}</h1>
        <p className="mt-3 text-sm leading-6 text-[#666]">
          {state.success ? "Your order is now visible to the collection owner." : "No paid order was confirmed."}
        </p>
        <Link href={backHref} className="mt-8 inline-flex bg-[#111] px-6 py-3 text-sm font-bold text-white">
          Back to store
        </Link>
      </div>
    </main>
  );
}
