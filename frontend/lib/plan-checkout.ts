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
  source: "plans" | "pricing" | "storage" = "plans",
) {
  const query = new URLSearchParams({ billingInterval, paymentProvider, source });
  return `/plans/checkout/${encodeURIComponent(planId)}?${query}`;
}
