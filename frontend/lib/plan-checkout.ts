export type PlanCheckoutCustomer = {
  customerType: "individual" | "business";
  name: string;
  email: string;
  invoiceEmail: string;
  phone: string;
  business?: {
    companyName: string;
    vatNumber: string;
    taxOffice: string;
    businessActivity: string;
  };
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
  source: "plans" | "pricing" | "storage" | "studio-pricing" = "plans",
) {
  const query = new URLSearchParams({ billingInterval, paymentProvider, source });
  return `/plans/checkout/${encodeURIComponent(planId)}?${query}`;
}


export function planCheckoutBackHref(source: unknown, product: "client-gallery" | "studio-manager", interval: "month" | "year", provider: "stripe" | "paypal") {
  if (source === "storage") return "/dashboard/client-gallery/storage";
  const query = new URLSearchParams({ interval, provider });
  if (source === "studio-pricing" && product === "studio-manager") return `/pricing/studio-manager?${query}`;
  query.set("product", product);
  return `${source === "pricing" ? "/pricing" : "/plans"}?${query}`;
}
