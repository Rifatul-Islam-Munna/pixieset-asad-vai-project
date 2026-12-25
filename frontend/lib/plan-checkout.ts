export type PlanCheckoutCustomer = {
  name: string;
  email: string;
  phone: string;
  address: {
    country: string;
    street: string;
    apartment: string;
    city: string;
    state: string;
    postalCode: string;
  };
};

export function planCheckoutHref(
  planId: string,
  billingInterval: "month" | "year",
  paymentProvider: "stripe" | "paypal",
  source: "plans" | "pricing" | "storage" = "plans",
) {
  const query = new URLSearchParams({ billingInterval, paymentProvider, source });
  return `/plans/checkout/${encodeURIComponent(planId)}?${query}`;
}
