"use client";

import { invalidateRelated, cacheTarget } from "@/lib/cache-invalidation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DeleteRequestAxios,
  GetRequestNormal,
  PostRequestAxios,
} from "./api-hooks";

export type DashboardSettingType = "watermark" | "preset" | "email-template" | "branding" | "preference" | "integration" | "marketing" | "album-design" | "blog-post";

export type DashboardSettingRecord<T = unknown> = {
  _id: string;
  userId: string;
  type: DashboardSettingType;
  localId: string;
  name: string;
  data: T;
  createdAt?: string;
  updatedAt?: string;
};

type DashboardSettingsResponse<T = unknown> = {
  data: DashboardSettingRecord<T>[];
};

type SaveSettingPayload<T = unknown> = {
  localId: string;
  name: string;
  collectionId?: string;
  data: T;
};

export function useDashboardSettings<T = unknown>(
  type: DashboardSettingType,
  collectionId?: string,
  enabled = true,
) {
  const queryClient = useQueryClient();
  const queryKey = ["dashboard-settings", type, collectionId ?? "all"] as const;
  const queryString = collectionId ? `?collectionId=${encodeURIComponent(collectionId)}` : "";

  const query = useQuery({
    enabled,
    staleTime: 60_000,
    queryKey,
    queryFn: () =>
      GetRequestNormal<DashboardSettingsResponse<T>>(`/settings/${type}${queryString}`),
  });

  const refresh = () => {
    const targets = [cacheTarget(["dashboard-settings", type])];
    if (type === "watermark" || type === "preset") {
      targets.push(cacheTarget(["collection-images"]), cacheTarget(["image-metadata"]));
      // A preset or watermark can affect multiple galleries. Refresh list and detail only, not all status/activity queries.
      for (const query of queryClient.getQueryCache().findAll({ queryKey: ["collections"] })) {
        if (query.queryKey.length <= 2) targets.push(cacheTarget(query.queryKey, true));
      }
    }
    if (type === "branding" || type === "preference") targets.push(cacheTarget(["homepage-settings"]), cacheTarget(["account-profile"]));
    return invalidateRelated(queryClient, targets);
  };
  const saveSetting = useMutation({
    mutationFn: async (payload: SaveSettingPayload<T>) => {
      const [data, error] = await PostRequestAxios<{
        message: string;
        data: DashboardSettingRecord<T>;
      }>(`/settings/${type}`, payload);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (type === "email-template" && response?.data) {
        const saved = response.data;
        queryClient.setQueryData<DashboardSettingsResponse<T>>(queryKey, (previous) => ({
          data: [saved, ...(previous?.data ?? []).filter((row) => row.localId !== saved.localId)],
        }));
      }
      void refresh();
    },
  });

  const deleteSetting = useMutation({
    mutationFn: async (localId: string) => {
      const [data, error] = await DeleteRequestAxios<{
        message: string;
        data: DashboardSettingRecord<T>;
      }>(`/settings/${type}/${encodeURIComponent(localId)}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_response, localId) => {
      if (type === "email-template") {
        queryClient.setQueryData<DashboardSettingsResponse<T>>(queryKey, (previous) => previous ? ({
          data: previous.data.filter((row) => row.localId !== localId),
        }) : previous);
      }
      void refresh();
    },
  });

  return { query, saveSetting, deleteSetting };
}
