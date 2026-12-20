"use client";

import { storePriceSheetAssignmentTargets, invalidateStoreOrders, invalidateStoreCatalog, invalidateRelated, cacheTarget } from "@/lib/cache-invalidation";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DeleteRequestAxios,
  GetRequestNormal,
  PatchRequestAxios,
  PostRequestAxios,
} from "./api-hooks";

export type StoreProductType = "digital-download" | "self-fulfilled" | "package";

export type StoreProductRecord = {
  _id: string;
  priceSheetId: string;
  type: StoreProductType;
  active?: boolean;
  name: string;
  description?: string;
  price: number;
  extraShipping?: number;
  category?: string;
  images?: string[];
  downloadType?: "single-photo" | "all-photos";
  downloadSize?: string;
  options?: StoreProductOption[];
  variants?: StoreProductVariant[];
  noImageRequired?: boolean;
  exemptFromSalesTax?: boolean;
  limitOnePerCheckout?: boolean;
  allowBulkPurchase?: boolean;
  packageItems?: StorePackageItem[];
  estimatedCost?: number;
  labCost?: number;
  singleImageRestriction?: boolean;
  createdAt?: string;
};

export type StoreProductOption = { name: string; values: string[]; displayLayout?: "radio" | "dropdown" };

export type StorePackageItem = {
  productId?: string;
  name: string;
  quantity: number;
  variantId?: string;
  variantLabel?: string;
  unitPrice?: number;
};

export type StoreProductVariant = {
  id: string;
  label: string;
  options: Record<string, string>;
  price: number;
  hidden?: boolean;
  extraShipping?: number;
  sortOrder?: number;
  isDefault?: boolean;
};

export type StorePriceSheetRecord = {
  _id: string;
  name: string;
  coverImage?: string;
  isDefault?: boolean;
  collectionIds?: string[];
  minimumOrderAmount?: number;
  fulfillment?: "self-fulfilled" | "auto";
  freePrintEnabled?: boolean;
  freePrintSizes?: string[];
  freePrintPapers?: string[];
  productCount?: number;
  collectionCount?: number;
  products?: StoreProductRecord[];
  createdAt?: string;
};

export type StoreOrderStatus =
  | "pending"
  | "processing"
  | "fulfilled"
  | "shipped"
  | "delivered"
  | "cancelled";

export type StoreOrderRecord = {
  _id: string;
  collectionId?: string;
  priceSheetId?: string;
  currency?: string;
  orderNumber: string;
  customerId?: string;
  customer: { name: string; email: string; phone?: string; address?: Record<string, any> };
  items: {
    productId?: string;
    collectionId?: string;
    imageId?: string;
    imageUrl?: string;
    name: string;
    type: string;
    variantId?: string;
    variantLabel?: string;
    options?: Record<string, string>;
    crop?: {
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      rotation: number;
      aspectRatio: string;
      fit?: "contain" | "cover";
    };
    quantity: number;
    unitPrice: number;
    extraShipping?: number;
    total: number;
    fulfillmentStatus?: "pending" | "in-production" | "ready" | "shipped" | "delivered";
  }[];
  subtotal: number;
  tax: number;
  shipping: number;
  shippingMethodId?: string;
  shippingMethodName?: string;
  shippingNote?: string;
  discount: number;
  total: number;
  status: StoreOrderStatus;
  paymentStatus: "unpaid" | "paid" | "refunded" | "not-required";
  paymentProvider?: "stripe" | "paypal";
  stripePaymentIntentId?: string;
  stripeCheckoutSessionId?: string;
  paypalOrderId?: string;
  paypalCaptureId?: string;
  checkoutSource?: "public-gallery" | "public-store" | "buy-photo" | "print-request";
  trackingNumber?: string;
  trackingUrl?: string;
  note?: string;
  sellerNote?: string;
  professionalInfo?: { company?: string; taxId?: string; invoiceNote?: string };
  printLabNotificationStatus?: 'not-requested' | 'pending' | 'sent' | 'failed';
  printLabNotificationRecipient?: string;
  printLabNotificationSentAt?: string;
  printLabNotificationError?: string;
  customerTrackingEnabled?: boolean;
  customerConfirmationRequested?: boolean;
  customerCancelledAt?: string;
  customerDeliveredAt?: string;
  customerEmailDelivery?: Partial<Record<'confirmed' | 'cancelled' | 'delivered', { state: 'sending' | 'sent' | 'failed'; sentAt?: string }>>;
  createdAt?: string;
};

export type StoreCustomerRecord = {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  address?: Record<string, any>;
  orderCount: number;
  totalSpent: number;
  lastOrderAt?: string;
  createdAt?: string;
};

export type StoreCouponRecord = {
  _id: string;
  code: string;
  name: string;
  discountType: "percent" | "fixed";
  amount: number;
  active: boolean;
  usageCount?: number;
  expiresAt?: string;
  createdAt?: string;
};

export type StoreTaxRecord = {
  _id: string;
  name: string;
  region?: string;
  rate: number;
  applyShipping?: boolean;
  applyDigitalDownloads?: boolean;
  active: boolean;
  createdAt?: string;
};

export type StoreShippingRecord = {
  _id: string;
  name: string;
  region?: string;
  shipInternational?: boolean;
  price: number;
  freeOver?: number;
  active: boolean;
  createdAt?: string;
};

export type StoreDashboardRecord = {
  revenue: number;
  orderCount: number;
  customerCount: number;
  productCount: number;
  couponCount: number;
  pending: number;
  averageOrderValue: number;
  statusCounts: Record<string, number>;
  recentOrders: StoreOrderRecord[];
};

export type StoreSettingsRecord = {
  _id?: string;
  globalStatus: boolean;
  currency: string;
  orderDelay: string;
  maintainMarkup: boolean;
  roundPricesUpTo: string;
  paymentMethods: {
    stripe?: {
      enabled: boolean;
      publishableKey?: string;
      secretKey?: string;
      accountLink?: string;
      hasSecretKey?: boolean;
    };
    paypal?: {
      enabled: boolean;
      environment?: "sandbox" | "live";
      clientId?: string;
      clientSecret?: string;
      webhookId?: string;
      hasClientSecret?: boolean;
    };
  };
  links: { label: string; url: string }[];
  domain?: { hostname?: string; dnsTarget?: string; verified?: boolean };
  giftCardSharingEmail: string;
  termsOfSale: string;
  digitalImageLicense: string;
};

type ListResponse<T> = { data: T };

export type StoreProductPayload = Omit<
  Partial<StoreProductRecord>,
  "_id" | "priceSheetId" | "createdAt"
> & {
  type: StoreProductType;
  name: string;
  price: number;
};

export function useStorePriceSheets(collectionId?: string, enabled = true) {
  const queryClient = useQueryClient();
  const queryKey = ["store-price-sheets", collectionId ?? "all"] as const;
  const queryString = collectionId
    ? `?collectionId=${encodeURIComponent(collectionId)}`
    : "";
  const priceSheetsQuery = useQuery({
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    queryKey,
    queryFn: () =>
      GetRequestNormal<ListResponse<StorePriceSheetRecord[]>>(
        `/store/catalog/price-sheets${queryString}`,
      ),
  });

  const createPriceSheet = useMutation({
    mutationFn: async (payload: {
      name: string;
      isDefault?: boolean;
      collectionIds?: string[];
      minimumOrderAmount?: number;
      fulfillment?: "self-fulfilled" | "auto";
      coverImage?: string;
    }) => {
      const [data, error] = await PostRequestAxios<
        ListResponse<StorePriceSheetRecord> & { message: string }
      >(payload.fulfillment ? "/store/price-sheets" : "/store/catalog/price-sheets/default", payload);

      if (error || !data?.data?._id) throw new Error(error?.message || "Price sheet creation could not be confirmed.");
      return data;
    },
    onSuccess: async (response, variables) => {
      const key = ["store-price-sheets", "all"] as const;
      const sheet = response.data;
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData<ListResponse<StorePriceSheetRecord[]>>(key, (current) =>
        current ? { ...current, data: [sheet, ...(current.data ?? []).filter((entry) => entry._id !== sheet._id)] } : undefined,
      );
      await invalidateRelated(queryClient, storePriceSheetAssignmentTargets(variables.collectionIds));
    },
  });

  const deletePriceSheet = useMutation({
    mutationFn: async (priceSheetId: string) => {
      const [data, error] = await DeleteRequestAxios<
        ListResponse<StorePriceSheetRecord> & { message: string }
      >(`/store/price-sheets/${priceSheetId}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: ["store-price-sheet", id] });
      void invalidateStoreCatalog(queryClient, id);
      void invalidateRelated(queryClient, [cacheTarget(["collections"], true), ...queryClient.getQueryCache().findAll({ queryKey: ["collections"] }).filter(q => q.queryKey.length === 2).map(q => cacheTarget(q.queryKey, true))]);
    },
  });

  return { priceSheetsQuery, createPriceSheet, deletePriceSheet };
}

export type PriceSheetGallery = {
  _id: string; name: string; coverImage?: string; status?: string;
  currentSheetId: string; currentSheetName: string; storeEnabled: boolean;
};

export function usePriceSheetGalleries(priceSheetId: string, page: number, search: string) {
  const params = new URLSearchParams({ page: String(page), search });
  return useQuery({
    enabled: Boolean(priceSheetId),
    queryKey: ["price-sheet-galleries", priceSheetId, page, search],
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () => GetRequestNormal<ListResponse<{ items: PriceSheetGallery[]; page: number; pageSize: number; total: number }>>("/store/catalog/price-sheets/" + encodeURIComponent(priceSheetId) + "/galleries?" + params.toString()),
  });
}

export function useAssignPriceSheet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ sheetId, collectionIds, activateStore }: { sheetId: string; collectionIds: string[]; activateStore: boolean }) => {
      const [data, error] = await PostRequestAxios<ListResponse<{ assigned: number }>>("/store/catalog/price-sheets/" + encodeURIComponent(sheetId) + "/galleries", { collectionIds, activateStore });
      if (error || typeof data?.data?.assigned !== "number") throw new Error(error?.message || "Price sheet assignment could not be confirmed.");
      return data;
    },
    onSuccess: async (_data, variables) => {
      await invalidateRelated(client, storePriceSheetAssignmentTargets(variables.collectionIds));
    },
  });
}

export function usePriceSheetCoverUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ sheetId, coverImage }: { sheetId: string; coverImage: string }) => {
      const [data, error] = await PatchRequestAxios<ListResponse<StorePriceSheetRecord>>("/store/catalog/price-sheets/" + encodeURIComponent(sheetId), { coverImage });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async (_data, variables) => {
      await invalidateStoreCatalog(client, variables.sheetId);
    },
  });
}

export function useStorePriceSheet(priceSheetId?: string) {
  const queryClient = useQueryClient();
  const priceSheetQuery = useQuery({
    enabled: Boolean(priceSheetId),
    refetchOnWindowFocus: false,
    queryKey: ["store-price-sheet", priceSheetId],
    queryFn: () =>
      GetRequestNormal<
        ListResponse<StorePriceSheetRecord & { products: StoreProductRecord[] }>
      >(`/store/catalog/price-sheets/${priceSheetId}`),
  });

  const updatePriceSheet = useMutation({
    mutationFn: async (payload: Partial<StorePriceSheetRecord>) => {
      if (!priceSheetId) throw new Error("Price sheet is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<StorePriceSheetRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}`, payload as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async (response) => {
      if (response?.data) queryClient.setQueryData<ListResponse<StorePriceSheetRecord & { products: StoreProductRecord[] }>>(["store-price-sheet", priceSheetId], current => current ? { ...current, data: { ...current.data, ...response.data, products: current.data.products } } : current);
      await invalidateStoreCatalog(queryClient, priceSheetId);
    },
  });

  const createProduct = useMutation({
    mutationFn: async (payload: StoreProductPayload) => {
      if (!priceSheetId) throw new Error("Price sheet is required");
      const [data, error] = await PostRequestAxios<
        ListResponse<StoreProductRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}/products`, payload);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreCatalog(queryClient, priceSheetId);
    },
  });

  const updateProduct = useMutation({
    mutationFn: async ({
      productId,
      payload,
    }: {
      productId: string;
      payload: Partial<StoreProductPayload>;
    }) => {
      if (!priceSheetId) throw new Error("Price sheet is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<StoreProductRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}/products/${productId}`, payload as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreCatalog(queryClient, priceSheetId);
    },
  });

  const deleteProduct = useMutation({
    mutationFn: async (productId: string) => {
      if (!priceSheetId) throw new Error("Price sheet is required");
      const [data, error] = await DeleteRequestAxios<
        ListResponse<StoreProductRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}/products/${productId}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreCatalog(queryClient, priceSheetId);
    },
  });

  return {
    priceSheetQuery,
    updatePriceSheet,
    createProduct,
    updateProduct,
    deleteProduct,
  };
}

export function useStorePriceSheetDetails(priceSheetIds: string[]) {
  return useQueries({
    queries: priceSheetIds.map((priceSheetId) => ({
      enabled: Boolean(priceSheetId),
      refetchOnWindowFocus: false,
      queryKey: ["store-price-sheet", priceSheetId],
      queryFn: () =>
        GetRequestNormal<
          ListResponse<StorePriceSheetRecord & { products: StoreProductRecord[] }>
        >(`/store/catalog/price-sheets/${priceSheetId}`),
    })),
  });
}

export function useStoreProductUpdate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      priceSheetId,
      productId,
      payload,
    }: {
      priceSheetId: string;
      productId: string;
      payload: Partial<StoreProductRecord>;
    }) => {
      const [data, error] = await PatchRequestAxios<
        ListResponse<StoreProductRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}/products/${productId}`, payload as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateStoreCatalog(queryClient, variables.priceSheetId);
    },
  });
}

export function useStoreProductDelete() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      priceSheetId,
      productId,
    }: {
      priceSheetId: string;
      productId: string;
    }) => {
      const [data, error] = await DeleteRequestAxios<
        ListResponse<StoreProductRecord> & { message: string }
      >(`/store/catalog/price-sheets/${priceSheetId}/products/${productId}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateStoreCatalog(queryClient, variables.priceSheetId);
    },
  });
}

export function useStoreDashboard() {
  return useQuery({
    queryKey: ["store-dashboard"],
    queryFn: () =>
      GetRequestNormal<ListResponse<StoreDashboardRecord>>("/store/dashboard"),
  });
}

export function useStoreSettings() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["store-settings"],
    queryFn: () =>
      GetRequestNormal<ListResponse<StoreSettingsRecord>>("/store/settings"),
  });

  const saveSettings = useMutation({
    mutationFn: async (payload: StoreSettingsRecord) => {
      const [data, error] = await PatchRequestAxios<
        ListResponse<StoreSettingsRecord> & { message: string }
      >("/store/settings", payload as any);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["store-settings"] }),
  });

  const testPayPal = useMutation({
    mutationFn: async () => {
      const [data, error] = await PostRequestAxios<ListResponse<{
        success: boolean;
        environment: "sandbox" | "live";
        message: string;
      }>>("/store/settings/paypal/test", {});
      if (error) throw new Error(error.message);
      return data;
    },
  });

  return { settingsQuery, saveSettings, testPayPal };
}

export function useStripePayments() {
  const queryClient = useQueryClient();
  const createIntent = useMutation({
    mutationFn: async (payload: { amount: number; currency?: string; orderId?: string }) => {
      const [data, error] = await PostRequestAxios<{
        message: string;
        data: {
          publishableKey: string;
          paymentIntentId: string;
          clientSecret: string;
          status: string;
        };
      }>("/store/payments/stripe-intent", payload);
      if (error) throw new Error(error.message);
      return data;
    },
  });

  const verifyPayment = useMutation({
    mutationFn: async (paymentIntentId: string) => {
      const [data, error] = await PostRequestAxios<{
        message: string;
        data: {
          paymentIntentId: string;
          status: string;
          success: boolean;
          amount: number;
          currency: string;
        };
      }>("/store/payments/stripe-verify", { paymentIntentId });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => { if (response?.data?.success) void invalidateStoreOrders(queryClient); },
  });

  return { createIntent, verifyPayment };
}

export function useStoreOrders(options: { enabled?: boolean; collectionId?: string } = {}) {
  const queryClient = useQueryClient();
  const ordersQuery = useQuery({
    enabled: options.enabled !== false,
    staleTime: 30_000,
    queryKey: options.collectionId ? ["store-orders", options.collectionId] : ["store-orders"],
    queryFn: () => GetRequestNormal<ListResponse<StoreOrderRecord[]>>("/store/orders" + (options.collectionId ? "?collectionId=" + encodeURIComponent(options.collectionId) : "")),
  });

  const createOrder = useMutation({
    mutationFn: async (payload: Partial<StoreOrderRecord>) => {
      const [data, error] = await PostRequestAxios<
        ListResponse<StoreOrderRecord> & { message: string }
      >("/store/orders", payload);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreOrders(queryClient);
    },
  });

  const updateOrder = useMutation({
    mutationFn: async ({
      orderId,
      payload,
    }: {
      orderId: string;
      payload: Partial<StoreOrderRecord>;
    }) => {
      const [data, error] = await PatchRequestAxios<
        ListResponse<StoreOrderRecord> & { message: string }
      >(`/store/orders/${orderId}`, payload as any);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreOrders(queryClient);
    },
  });

  const resendPrintLabOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const [data, error] = await PostRequestAxios<ListResponse<StoreOrderRecord> & { message: string }>(
        `/store/orders/${orderId}/print-lab/resend`,
        {},
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => invalidateStoreOrders(queryClient),
  });

  const deleteOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const [data, error] = await DeleteRequestAxios<
        ListResponse<StoreOrderRecord> & { message: string }
      >(`/store/orders/${orderId}`);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateStoreOrders(queryClient);
    },
  });

  return { ordersQuery, createOrder, updateOrder, resendPrintLabOrder, deleteOrder };
}

export function useStoreCustomers() {
  const queryClient = useQueryClient();
  const customersQuery = useQuery({
    queryKey: ["store-customers"],
    queryFn: () =>
      GetRequestNormal<ListResponse<StoreCustomerRecord[]>>("/store/customers"),
  });

  const createCustomer = useMutation({
    mutationFn: async (payload: Partial<StoreCustomerRecord>) => {
      const [data, error] = await PostRequestAxios<
        ListResponse<StoreCustomerRecord> & { message: string }
      >("/store/customers", payload);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["store-customers"] }),
  });

  return { customersQuery, createCustomer };
}

type StoreRuleKind = "coupons" | "taxes" | "shipping";
type StoreRuleRecord = StoreCouponRecord | StoreTaxRecord | StoreShippingRecord;

export function useStoreRules<T extends StoreRuleRecord>(kind: StoreRuleKind) {
  const queryClient = useQueryClient();
  const rulesQuery = useQuery({
    queryKey: ["store-rules", kind],
    queryFn: () =>
      GetRequestNormal<ListResponse<T[]>>(`/store/${kind}`).catch(() => ({ data: [] as T[] })),
  });

  const saveRule = useMutation({
    mutationFn: async (payload: Partial<T>) => {
      const [data, error] = await PostRequestAxios<
        ListResponse<T> & { message: string }
      >(`/store/${kind}`, payload);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["store-rules", kind] });
      queryClient.invalidateQueries({ queryKey: ["store-dashboard"] });
    },
  });

  const deleteRule = useMutation({
    mutationFn: async (id: string) => {
      const [data, error] = await DeleteRequestAxios<
        ListResponse<T> & { message: string }
      >(`/store/${kind}/${id}`);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["store-rules", kind] });
      queryClient.invalidateQueries({ queryKey: ["store-dashboard"] });
    },
  });

  return { rulesQuery, saveRule, deleteRule };
}
