"use client";

import { invalidateRelated, invalidateBilling, cacheTarget } from "@/lib/cache-invalidation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DeleteRequestAxios, GetRequestNormal, PatchRequestAxios, PostRequestAxios } from "./api-hooks";
import {
  batches,
  directUploadMetadata,
  uploadFilesDirectlyToS3,
  type DirectUploadStats,
  type DirectUploadTicket,
} from "@/lib/direct-s3-upload";

function notifyStorageChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("storage-usage-changed"));
}

export type MobileGalleryImage = {
  _id: string;
  appId: string;
  url: string;
  thumbnailUrl?: string;
  originalName?: string;
  sizeBytes?: number;
  mimetype?: string;
  mediaType?: "image" | "video";
  durationSeconds?: number;
  width?: number;
  height?: number;
  order?: number;
};

export type ImagesPage<T> = { items: T[]; total: number; limit: number; offset: number; hasMore: boolean };

export type MobileGalleryCoverText = {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  showDate?: boolean;
  dateLabel?: string;
  alignment?: "left" | "center" | "right";
  verticalPosition?: "top" | "center" | "bottom";
  positionX?: number;
  positionY?: number;
  fontPreset?: "theme" | "serif" | "sans" | "mono" | "script" | "custom";
  customFontUrl?: string;
  customFontName?: string;
  titleSize?: number;
  subtitleSize?: number;
  letterSpacing?: number;
  uppercase?: boolean;
  showDivider?: boolean;
  contentWidth?: number;
  textColor?: string;
  overlayColor?: string;
  overlayOpacity?: number;
  shadowStrength?: number;
};

export type MobileGalleryDesign = {
  coverStyle?: "full" | "third" | "none";
  focal?: { x: number; y: number };
  theme?: "echo" | "spring" | "lark" | "sage";
  layout?: "vertical" | "horizontal";
  gridStyle?: "masonry" | "grid";
  backgroundColor?: string;
  textColor?: string;
  coverText?: MobileGalleryCoverText;
};

export type MobileGalleryApp = {
  _id: string;
  name: string;
  slug: string;
  eventDate?: string;
  coverImage?: string;
  iconUrl?: string;
  imageCount?: number;
  status?: "published" | "draft";
  design?: MobileGalleryDesign;
  settings?: {
    callToAction?: { enabled?: boolean; label?: string; url?: string };
  };
  images?: MobileGalleryImage[];
  imagesPage?: ImagesPage<MobileGalleryImage>;
};

export type MobileGalleryProfile = {
  logoUrl?: string;
  biography?: string;
  socialLinks?: Record<string, string>;
  contactEmail?: string;
  phoneNumber?: string;
  businessAddress?: string;
  website?: string;
};

export type MobileGalleryInvitePayload = {
  to: string;
  subject: string;
  message: string;
  templateTitle: string;
  link: string;
  sendCopy?: boolean;
};

export type MobileGalleryInviteResult = {
  sent: boolean;
  skipped?: boolean;
  reason?: "SMTP_NOT_CONFIGURED" | "SMTP_SEND_FAILED";
  messageId?: string;
};

type Data<T> = { data: T; message?: string };

export type MobileGalleryAppsPage = {
  items: MobileGalleryApp[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
};

export function useMobileGalleryApps(params?: { search?: string; page?: number; limit?: number }) {
  const client = useQueryClient();
  const search = params?.search?.trim() ?? "";
  const page = Math.max(1, params?.page ?? 1);
  const limit = Math.max(1, params?.limit ?? 6);
  const appsQuery = useQuery({
    queryKey: ["mobile-gallery-apps", search, page, limit],
    queryFn: () => GetRequestNormal<Data<MobileGalleryAppsPage>>(`/mobile-gallery/apps?search=${encodeURIComponent(search)}&page=${page}&limit=${limit}`),
  });
  const createApp = useMutation({
    mutationFn: async (payload: { name: string; eventDate?: string }) => {
      const [data, error] = await PostRequestAxios<Data<MobileGalleryApp>>("/mobile-gallery/apps", payload);
      if (error || !data) throw new Error(error?.message || "Could not create app");
      return data;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["mobile-gallery-apps"] }),
  });
  const updateApp = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Pick<MobileGalleryApp, "name" | "eventDate"> }) => {
      const [data, error] = await PatchRequestAxios<Data<MobileGalleryApp>>(`/mobile-gallery/apps/${id}`, payload as any);
      if (error || !data) throw new Error(error?.message || "Could not update app");
      return data;
    },
    onSuccess: (_data, variables) => invalidateRelated(client, [cacheTarget(["mobile-gallery-apps"]), cacheTarget(["mobile-gallery-app", variables.id])]),
  });
  const deleteApp = useMutation({
    mutationFn: async (id: string) => {
      const [data, error] = await DeleteRequestAxios<Data<{ deleted: boolean }>>(`/mobile-gallery/apps/${id}`);
      if (error || !data) throw new Error(error?.message || "Could not delete app");
      return data;
    },
    onSuccess: (_data, id) => {
      client.removeQueries({ queryKey: ["mobile-gallery-app", id] });
      void invalidateRelated(client, [cacheTarget(["mobile-gallery-apps"])]);
      void invalidateBilling(client);
      notifyStorageChanged();
    },
  });
  return { appsQuery, createApp, updateApp, deleteApp };
}

export function useMobileGalleryApp(appId?: string) {
  const client = useQueryClient();
  const appQuery = useQuery({
    enabled: Boolean(appId),
    queryKey: ["mobile-gallery-app", appId],
    queryFn: () => GetRequestNormal<Data<MobileGalleryApp>>(`/mobile-gallery/apps/${appId}?limit=60&offset=0`),
  });
  const refresh = () => invalidateRelated(client, [cacheTarget(["mobile-gallery-app", appId]), cacheTarget(["mobile-gallery-apps"])]);
  const refreshStorage = () => {
    void refresh();
    void invalidateBilling(client);
    notifyStorageChanged();
  };
  const updateApp = useMutation({
    mutationFn: async (payload: Partial<MobileGalleryApp>) => {
      const [data, error] = await PatchRequestAxios<Data<MobileGalleryApp>>(`/mobile-gallery/apps/${appId}`, payload as any);
      if (error || !data) throw new Error(error?.message || "Could not update app");
      return data;
    },
    onSuccess: refreshStorage,
  });
  const uploadImages = useMutation({
    mutationFn: async (
      input:
        | FileList
        | File[]
        | {
            files: FileList | File[];
            onProgress?: (percent: number) => void;
            onStats?: (stats: DirectUploadStats) => void;
          },
    ) => {
      if (!appId) throw new Error("App is required");
      const files = "files" in input ? input.files : input;
      const selected = Array.from(files);
      const metadata = await directUploadMetadata(selected);
      const [authorization, authorizationError] = await PostRequestAxios<Data<DirectUploadTicket[]>>(`/mobile-gallery/apps/${appId}/images/direct-upload`, { files: metadata });
      if (authorizationError || !authorization) throw new Error(authorizationError?.message || "Could not authorize upload");
      const completed = await uploadFilesDirectlyToS3(
        selected,
        authorization.data,
        "files" in input ? input.onProgress : undefined,
        undefined,
        undefined,
        undefined,
        "files" in input ? input.onStats : undefined,
      );
      const uploaded: MobileGalleryImage[] = [];
      for (const batch of batches(completed, 10)) {
        const [result, error] = await PostRequestAxios<Data<MobileGalleryImage[]>>(`/mobile-gallery/apps/${appId}/images/direct-upload/complete`, { files: batch });
        if (error || !result) throw new Error(error?.message || "Could not finalize upload");
        uploaded.push(...(result.data ?? []));
      }
      return { data: uploaded } as Data<MobileGalleryImage[]>;
    },
    onSettled: refreshStorage,
  });
  const reorderImages = useMutation({
    mutationFn: async (imageIds: string[]) => {
      const [data, error] = await PatchRequestAxios<Data<{ updated: number }>>(
        `/mobile-gallery/apps/${appId}/images/reorder`,
        { imageIds } as any,
      );
      if (error || !data) throw new Error(error?.message || "Could not reorder photos");
      return data;
    },
    onSuccess: refresh,
  });
  const deleteImage = useMutation({
    mutationFn: async (imageId: string) => {
      const [data, error] = await DeleteRequestAxios<Data<MobileGalleryImage>>(
        `/mobile-gallery/apps/${appId}/images/${imageId}`,
      );
      if (error || !data) throw new Error(error?.message || "Could not delete photo");
      return data;
    },
    onSuccess: refreshStorage,
  });
  const sendInvite = useMutation({
    mutationFn: async (payload: MobileGalleryInvitePayload) => {
      if (!appId) throw new Error("App is required");
      const [data, error] = await PostRequestAxios<Data<MobileGalleryInviteResult>>(
        `/mobile-gallery/apps/${appId}/share-email`,
        payload as any,
      );
      if (error || !data) throw new Error(error?.message || "Could not process invitation");
      return data;
    },
    onSuccess: () => invalidateBilling(client),
  });
  return { appQuery, updateApp, uploadImages, reorderImages, deleteImage, sendInvite };
}

export function fetchMobileGalleryImagesPage(appId: string, offset: number, limit = 60) {
  return GetRequestNormal<Data<ImagesPage<MobileGalleryImage>>>(
    `/mobile-gallery/apps/${appId}/images?limit=${limit}&offset=${offset}`,
  );
}

export function useMobileGalleryProfile() {
  const client = useQueryClient();
  const profileQuery = useQuery({
    queryKey: ["mobile-gallery-profile"],
    queryFn: () => GetRequestNormal<Data<MobileGalleryProfile>>("/mobile-gallery/settings/profile"),
  });
  const updateProfile = useMutation({
    mutationFn: async (payload: MobileGalleryProfile) => {
      const [data, error] = await PatchRequestAxios<Data<MobileGalleryProfile>>(
        "/mobile-gallery/settings/profile",
        payload as any,
      );
      if (error || !data) throw new Error(error?.message || "Could not update settings");
      return data;
    },
    onSuccess: () => invalidateRelated(client, [cacheTarget(["mobile-gallery-profile"]), cacheTarget(["mobile-gallery-app"])]),
  });
  return { profileQuery, updateProfile };
}

export async function uploadMobileGalleryAsset(file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/mobile-gallery/assets", { method: "POST", body: form });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.message || "Upload failed");
  return String(data?.data?.url || "");
}
