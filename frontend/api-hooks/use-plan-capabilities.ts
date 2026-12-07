"use client";

import { useQuery } from "@tanstack/react-query";

export type PlanFeatureKey =
  | "aiFaceSearch"
  | "aiImageMetadata"
  | "downloads"
  | "mobileGallery"
  | "beautifulGalleries"
  | "passwordProtection"
  | "multipleGalleryStores"
  | "advancedFaceSearch"
  | "basicAnalytics"
  | "advancedBranding"
  | "pinSet"
  | "downloadLimit"
  | "coverImage"
  | "layouts"
  | "advancedDesign"
  | "customCover"
  | "store"
  | "marketingEmails";

export type PlanCapabilities = {
  planName: string;
  storageLimitGb: number;
  galleryLimit?: number;
  aiImageMetadataLimit?: number;
  aiImageMetadataUsed?: number;
  monthlyEmailLimit: number;
  videoUploadLimitMinutes?: number;
  videoUploadQuality?: "hd" | "4k";
  features: Partial<Record<PlanFeatureKey, boolean>>;
};



export function usePlanCapabilities() {
  return useQuery<{ data: PlanCapabilities }>({
    queryKey: ["billing-capabilities"],
    queryFn: async () => {
      const response = await fetch("/api/billing/capabilities", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message ?? "Could not load plan features");
      return payload;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function usePlanFeatureAccess(feature: PlanFeatureKey) {
  const query = usePlanCapabilities();
  const loading = query.isLoading;
  const enabled =
    loading ||
    Boolean(query.data?.data?.features?.[feature]);
  return { enabled, locked: !loading && !enabled, loading, capabilities: query.data?.data };
}
