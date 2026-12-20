"use client";
import { invalidateGallery, invalidateRelated, cacheTarget } from "@/lib/cache-invalidation";

import { useEffect, useRef } from "react";
import { validFaceIndexProgress, type FaceIndexProgress } from "@/lib/face-index-progress";
import { customerFacingStorageMessage } from "@/lib/customer-facing-storage-message";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { DeleteRequestAxios, GetRequestNormal, PatchRequestAxios, PostRequestAxios } from "./api-hooks";
import {
  batches,
  beginDirectUploadSessionGuard,
  directUploadMetadata,
  endDirectUploadSessionGuard,
  uploadFilesDirectlyToS3,
  type CompletedDirectUpload,
  type DirectUploadEvent,
  type DirectUploadStats,
  type DirectUploadTicket,
} from "@/lib/direct-s3-upload";

function notifyStorageChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("storage-usage-changed"));
}

export type CollectionRecord = {
  _id: string;
  name: string;
  slug?: string;
  eventDate?: string;
  presetId?: string;
  coverImage?: string;
  coverThumbnailUrl?: string;
  imageCount?: number;
  setImageCounts?: Record<string, number>;
  sets?: CollectionSetRecord[];
  tags?: string[];
  clientEmails?: string[];
  watermarkId?: string;
  expiresAt?: string;
  design?: Record<string, any>;
  settings?: Record<string, any>;
  status?: string;
  showOnHomepage?: boolean;
  homepageSiteIds?: string[];
  faceReindexRequestedAt?: string;
  faceReindexCompletedAt?: string;
  faceReindexStatus?: "preparing" | "queued" | "processing" | "completed" | "";
  imageCacheStatus?: "" | "warming" | "ready";
  imageCacheVersion?: number;
  imageCacheReadyAt?: string;
  createdAt?: string;
};

export type CollectionSetRecord = {
  id: string;
  name: string;
  watermarkId?: string;
  createdAt?: string;
};

export type CollectionImageRecord = {
  _id: string;
  collectionId: string;
  setId?: string;
  url: string;
  thumbnailUrl?: string;
  fallbackUrl?: string;
  fallbackThumbnailUrl?: string;
  fallbackWatermarked?: boolean;
  responsive?: {
    small?: string;
    medium?: string;
    large?: string;
  };
  blurDataUrl?: string;
  originalName?: string;
  mimetype?: string;
  mediaType?: "image" | "video";
  durationSeconds?: number;
  width?: number;
  height?: number;
  watermarked?: boolean;
  watermark?: {
    type: "text" | "image";
    text?: string;
    font?: string;
    color?: string;
    scale?: number;
    opacity?: number;
    position?: { x?: number; y?: number };
    image?: string;
  };
  metadata?: Record<string, any>;
  order?: number;
  createdAt?: string;
  collectionName?: string;
  setName?: string;
};

export type CollectionFavoriteActivityRecord = {
  id: string;
  email: string;
  name: string;
  photos: number;
  filenames: string[];
  images?: Array<{ imageId: string; name: string; url: string }>;
  createdAt?: string;
  updatedAt?: string;
};

export type CollectionDownloadActivityRecord = {
  _id: string;
  email: string;
  imageId?: string;
  imageName: string;
  imageUrl?: string;
  downloadType: "single" | "all";
  count: number;
  createdAt?: string;
  updatedAt?: string;
};

export type CollectionEmailRegistrationRecord = {
  _id: string;
  email: string;
  collectionId: string;
  collectionName: string;
  source: string;
  sources?: string[];
  marketingOptIn: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type CollectionPrivatePhotoActivityRecord = {
  _id: string;
  email: string;
  imageId: string;
  imageName: string;
  imageUrl?: string;
  status?: "pending" | "approved" | "declined";
  createdAt?: string;
  updatedAt?: string;
};

type ListResponse<T> = { data: T };
export type DirectUploadProcessingStatus = {
  queued: number;
  processing: number;
  failed: number;
  pending: number;
  optimized: number;
  rawFallback: number;
  current: {
    name: string;
    status: "queued" | "processing";
    attempts: number;
    message: string;
  } | null;
  imageCount?: number;
  setImageCounts?: Record<string, number>;
  completedImages?: CollectionImageRecord[];
};

export type CollectionUploadActivity = {
  stage:
    | "preparing"
    | "authorizing"
    | "uploading"
    | "retrying"
    | "finalizing"
    | "queued";
  message: string;
  fileName?: string;
};
export type ImagesPage<T> = { items: T[]; total: number; limit: number; offset: number; hasMore: boolean };

export function useCollections() {
  const queryClient = useQueryClient();
  const collectionsQuery = useQuery({
    queryKey: ["collections"],
    staleTime: 30_000,
    queryFn: () => GetRequestNormal<ListResponse<CollectionRecord[]>>("/collections?thumbnails=1"),
  });

  const createCollection = useMutation({
    mutationFn: async (payload: {
      name: string;
      eventDate?: string;
      presetId?: string;
      tags?: string[];
      clientEmails?: string[];
      status?: "draft" | "published";
      design?: Record<string, any>;
      settings?: Record<string, any>;
    }) => {
      const [data, error] = await PostRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >("/collections", payload);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => invalidateGallery(queryClient, [], { contacts: true }),
  });

  const updateCollection = useMutation({
    mutationFn: async ({
      collectionId,
      payload,
    }: {
      collectionId: string;
      payload: Partial<CollectionRecord>;
    }) => {
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >(`/collections/${collectionId}`, payload as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateGallery(queryClient, [variables.collectionId], { activity: true, contacts: true });
    },
  });

  const deleteCollection = useMutation({
    mutationFn: async (collectionId: string) => {
      const [data, error] = await DeleteRequestAxios<
        { data: { deleted: boolean; collectionId: string }; message: string }
      >(`/collections/${collectionId}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onMutate: async (collectionId) => {
      await queryClient.cancelQueries({ queryKey: ["collections"], exact: true });
      const previous = queryClient.getQueryData<ListResponse<CollectionRecord[]>>(["collections"]);
      queryClient.setQueryData<ListResponse<CollectionRecord[]>>(["collections"], (current) => current ? { ...current, data: current.data.filter((item) => item._id !== collectionId) } : current);
      return { previous };
    },
    onError: (_error, _collectionId, context) => {
      if (context?.previous) queryClient.setQueryData(["collections"], context.previous);
    },
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: ["collections", id] });
      queryClient.removeQueries({ queryKey: ["image-metadata", id] });
      void invalidateGallery(queryClient, [], { media: true, storage: true, contacts: true });
      notifyStorageChanged();
    },
  });

  const duplicateCollection = useMutation({
    mutationFn: async (collectionId: string) => {
      const [data, error] = await PostRequestAxios<
        { data: { collection: CollectionRecord; copied: number }; message: string }
      >(`/collections/${collectionId}/duplicate`, {});

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [], { media: true, storage: true, contacts: true });
      notifyStorageChanged();
    },
  });

  return { collectionsQuery, createCollection, updateCollection, deleteCollection, duplicateCollection };
}

export function useCollectionDetail(collectionId?: string, includeFaceReindexStatus = false) {
  const queryClient = useQueryClient();
  type CollectionDetailRecord = CollectionRecord & {
    images: CollectionImageRecord[];
    imagesPage?: ImagesPage<CollectionImageRecord>;
  };
  const upsertCollectionInCaches = (collection: CollectionRecord) => {
    queryClient.setQueryData<ListResponse<CollectionDetailRecord>>(
      ["collections", collectionId],
      (current) =>
        current
          ? { ...current, data: { ...current.data, ...collection } }
          : current,
    );
    queryClient.setQueryData<ListResponse<CollectionRecord[]>>(
      ["collections"],
      (current) =>
        current
          ? {
              ...current,
              data: current.data.map((item) =>
                item._id === collection._id ? { ...item, ...collection } : item,
              ),
            }
          : current,
    );
  };
  const appendSetInCaches = (set: CollectionSetRecord) => {
    const addSetOnce = (sets: CollectionSetRecord[] = []) =>
      sets.some((item) => item.id === set.id) ? sets : [...sets, set];
    queryClient.setQueryData<ListResponse<CollectionDetailRecord>>(
      ["collections", collectionId],
      (current) =>
        current
          ? {
              ...current,
              data: {
                ...current.data,
                sets: addSetOnce(current.data.sets ?? []),
              },
            }
          : current,
    );
    queryClient.setQueryData<ListResponse<CollectionRecord[]>>(
      ["collections"],
      (current) =>
        current
          ? {
              ...current,
              data: current.data.map((item) =>
                item._id === collectionId
                  ? { ...item, sets: addSetOnce(item.sets ?? []) }
                  : item,
              ),
            }
          : current,
    );
  };
  const collectionQuery = useQuery({
    enabled: Boolean(collectionId),
    queryKey: ["collections", collectionId],
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const response = await GetRequestNormal<ListResponse<CollectionDetailRecord>>(`/collections/${collectionId}?limit=60&offset=0&compact=1`);
      const page = response.data?.imagesPage;
      return page && !Array.isArray(page.items) ? { ...response, data: { ...response.data, imagesPage: { ...page, items: response.data.images } } } : response;
    },
    staleTime: 20_000,
    refetchInterval: (query) => {
      const data = query.state.data?.data;
      const faceStatus = data?.faceReindexStatus;
      return data?.imageCacheStatus === "warming" || faceStatus === "preparing" || faceStatus === "queued" || faceStatus === "processing" ? 10_000 : false;
    },
    refetchIntervalInBackground: false,
  });

  const faceReindexStatusQuery = useQuery({
    enabled: Boolean(collectionId) && includeFaceReindexStatus,
    queryKey: ["collections", collectionId, "face-reindex-status"],
    queryFn: async () => {
      const id = collectionId || "";
      const response = await GetRequestNormal<ListResponse<FaceIndexProgress & {
        completedAt?: string;
        nextAllowedAt: string | null;
        cooldownMinutes: number;
      }>>("/collections/" + encodeURIComponent(id) + "/face-reindex-status", 0);
      if (!validFaceIndexProgress(response?.data, id)) throw new Error("Invalid collection indexing progress");
      return response;
    },
    staleTime: 10_000,
    refetchInterval: (query) => query.state.data?.data?.indexing ? 2000 : 15_000,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false,
  });

  const processingStatusQuery = useQuery({
    enabled: Boolean(collectionId),
    staleTime: 15_000,
    queryKey: ["collections", collectionId, "upload-processing"],
    queryFn: () =>
      GetRequestNormal<ListResponse<DirectUploadProcessingStatus>>(
        `/collections/${collectionId}/images/direct-upload/status`,
      ),
    refetchInterval: (query) => {
      const status = (
        query.state.data as ListResponse<DirectUploadProcessingStatus> | undefined
      )?.data;
      return status?.pending ? 3000 : false;
    },
    refetchIntervalInBackground: false,
  });

  const previousUploadStatus = useRef<{ id?: string; pending: number } | null>(null);
  useEffect(() => {
    const status = processingStatusQuery.data?.data;
    if (!status) return;
    const previous = previousUploadStatus.current;
    previousUploadStatus.current = { id: collectionId, pending: status.pending };
    if (previous && previous.id === collectionId && previous.pending > 0 && status.pending === 0) {
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true });
      notifyStorageChanged();
    }
  }, [collectionId, processingStatusQuery.data?.data, queryClient]);

  const previousFaceStatus = useRef<{ id?: string; indexing: boolean; indexedImages?: number; lastIndexedAt?: string } | null>(null);
  useEffect(() => {
    const status = faceReindexStatusQuery.data?.data;
    if (!status) return;
    const previous = previousFaceStatus.current;
    previousFaceStatus.current = { id: collectionId, indexing: status.indexing, indexedImages: status.indexedImages, lastIndexedAt: status.lastIndexedAt };
    if (previous?.id === collectionId && previous && !status.indexing && (previous.indexing || previous.indexedImages !== status.indexedImages || previous.lastIndexedAt !== status.lastIndexedAt)) {
      void invalidateRelated(queryClient, [cacheTarget(["collections", collectionId], true), cacheTarget(["face-identities"])]);
    }
  }, [collectionId, faceReindexStatusQuery.data?.data, queryClient]);

  const updateCollection = useMutation({
    mutationFn: async (payload: Partial<CollectionRecord>) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >(`/collections/${collectionId}`, payload as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (response?.data) upsertCollectionInCaches(response.data);
      void invalidateGallery(queryClient, [collectionId], { activity: true, contacts: true });
    },
  });

  const addSet = useMutation({
    mutationFn: async (name: string) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<
        ListResponse<CollectionSetRecord> & { message: string }
      >(`/collections/${collectionId}/sets`, { name });

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (response?.data) appendSetInCaches(response.data);
      void invalidateGallery(queryClient, [collectionId], {});
    },
  });

  const renameCollectionSet = useMutation({
    mutationFn: async ({ setId, name }: { setId: string; name: string }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >(`/collections/${collectionId}/sets/${encodeURIComponent(setId)}`, { name });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (response?.data) upsertCollectionInCaches(response.data);
      void invalidateGallery(queryClient, [collectionId], {});
    },
  });

  const reorderCollectionSets = useMutation({
    mutationFn: async (setIds: string[]) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >(`/collections/${collectionId}/sets/reorder`, { setIds });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (response?.data) upsertCollectionInCaches(response.data);
      void invalidateGallery(queryClient, [collectionId], {});
    },
  });

  const deleteCollectionSet = useMutation({
    mutationFn: async (setId: string) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await DeleteRequestAxios<
        ListResponse<CollectionRecord> & { message: string }
      >(`/collections/${collectionId}/sets/${encodeURIComponent(setId)}`);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (response) => {
      if (response?.data) upsertCollectionInCaches(response.data);
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true });
      notifyStorageChanged();
    },
  });

  const uploadImages = useMutation({
    mutationFn: async ({
      files,
      setId,
      watermarkId,
      replaceImageId,
      targetCollectionId,
      onProgress,
      onNetworkActivity,
      onActivity,
      onStats,
      onRawUploaded,
      onRawTransferComplete,
    }: {
      files: FileList | File[];
      setId?: string;
      watermarkId?: string;
      replaceImageId?: string;
      targetCollectionId?: string;
      onProgress?: (percent: number) => void;
      onNetworkActivity?: () => void;
      onActivity?: (activity: CollectionUploadActivity) => void;
      onStats?: (stats: DirectUploadStats) => void;
      onRawUploaded?: (uploads: CompletedDirectUpload[]) => void;
      onRawTransferComplete?: () => void;
    }) => {
      const uploadCollectionId = targetCollectionId || collectionId;
      if (!uploadCollectionId) throw new Error("Collection is required");
      const selected = Array.from(files);
      const totalBytes = selected.reduce((sum, file) => sum + file.size, 0);
      const uploaded: CollectionImageRecord[] = [];
      const completedDirectUploads: CompletedDirectUpload[] = [];
      let transferredBytes = 0;
      let uploadGuardActive = false;
      // The backend intentionally caps a single authorization request at 500 files.
      // Keep each request comfortably below that guard while allowing the user to
      // select any number of files in one action. Network concurrency remains bounded
      // inside direct-s3-upload.ts, so a huge selection does not create huge parallelism.
      const uploadBatchSize = 200;

      beginDirectUploadSessionGuard();
      uploadGuardActive = true;
      try {
        for (const uploadBatch of batches(selected, uploadBatchSize)) {
        onActivity?.({
          stage: "preparing",
          message: `Preparing ${uploadBatch.length} file${uploadBatch.length === 1 ? "" : "s"} without changing the originals`,
        });
        const metadata = await directUploadMetadata(uploadBatch);
        onActivity?.({
          stage: "authorizing",
          message: "Getting secure upload permission from Gallerista server",
        });
        const [authorization, authorizationError] = await PostRequestAxios<{
          data: DirectUploadTicket[];
        }>(
          `/collections/${uploadCollectionId}/images/direct-upload`,
          {
            files: metadata,
            setId,
            watermarkId,
            replaceImageId,
          },
          { timeoutMs: 20_000 },
        );
        if (authorizationError || !authorization) {
          throw new Error(
            customerFacingStorageMessage(authorizationError?.message, "Could not start upload to Gallerista server. Please try again."),
          );
        }

        onActivity?.({
          stage: "uploading",
          message: `Uploading to Gallerista server (${uploadBatch.length} file${uploadBatch.length === 1 ? "" : "s"})`,
        });
        const batchBytes = uploadBatch.reduce(
          (sum, file) => sum + file.size,
          0,
        );
        const batchStartBytes = transferredBytes;
        const completed = await uploadFilesDirectlyToS3(
          uploadBatch,
          authorization.data,
          (percent) => {
            const batchTransferred = (batchBytes * percent) / 100;
            const overall = totalBytes
              ? Math.round(
                  ((batchStartBytes + batchTransferred) / totalBytes) * 100,
                )
              : 100;
            onProgress?.(Math.min(99, overall));
          },
          undefined,
          onNetworkActivity,
          (event: DirectUploadEvent) => {
            onActivity?.({
              stage: event.type === "retrying" ? "retrying" : "uploading",
              message: event.message,
              fileName: event.fileName,
            });
          },
          onStats,
        );
        transferredBytes += batchBytes;
        completedDirectUploads.push(...completed);
        onRawUploaded?.([...completedDirectUploads]);


      }

      onProgress?.(100);
      onRawTransferComplete?.();
      endDirectUploadSessionGuard();
      uploadGuardActive = false;

      const completionBatches = batches(completedDirectUploads, 100);
      for (const completionWave of batches(completionBatches, 4)) {
        const results = await Promise.all(
          completionWave.map(async (completionBatch) => {
            const [result] = await PostRequestAxios<
              ListResponse<CollectionImageRecord[]> & {
                message: string;
                queued?: number;
              }
            >(
              `/collections/${uploadCollectionId}/images/direct-upload/complete`,
              {
                files: completionBatch,
                setId,
                watermarkId,
                replaceImageId,
              },
              { timeoutMs: 12_000 },
            );
            return result;
          }),
        );

        for (const result of results) {
          if (result) uploaded.push(...(result.data ?? []));
        }
      }

      return {
        data: uploaded,
        message: "Upload complete. Originals are ready in your Gallerista gallery.",
        queued: 0,
      } as ListResponse<CollectionImageRecord[]> & {
        message: string;
        queued: number;
      };
      } finally {
        if (uploadGuardActive) endDirectUploadSessionGuard();
      }
    },
    onSettled: (_response, _error, variables) => {
      const uploadedCollectionId =
        variables.targetCollectionId || collectionId;
      void invalidateGallery(queryClient, [uploadedCollectionId], { media: true, storage: true });
      notifyStorageChanged();
    },
  });

  const deleteImage = useMutation({
    mutationFn: async (imageId: string) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await DeleteRequestAxios<
        ListResponse<CollectionImageRecord> & { message: string }
      >(`/collections/${collectionId}/images/${imageId}`);

      if (error) throw new Error(error.message);
      return data;
    },
    onMutate: async (imageId) => {
      const queryKey = ["collections", collectionId] as const;
      await queryClient.cancelQueries({ queryKey });
      const previous =
        queryClient.getQueryData<ListResponse<CollectionDetailRecord>>(queryKey);
      queryClient.setQueryData<ListResponse<CollectionDetailRecord>>(
        queryKey,
        (current) =>
          current
            ? {
                ...current,
                data: {
                  ...current.data,
                  images: current.data.images.filter(
                    (image) => image._id !== imageId,
                  ),
                },
              }
            : current,
      );
      return { previous };
    },
    onError: (_error, _imageId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["collections", collectionId], context.previous);
      }
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true });
      notifyStorageChanged();
    },
  });

  const deleteImages = useMutation({
    mutationFn: async (imageIds: string[]) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<{
        data: { deleted: number; imageIds: string[] };
        message: string;
      }>(`/collections/${collectionId}/images/delete`, { imageIds });
      if (error) throw new Error(error.message);
      return data;
    },
    onMutate: async (imageIds) => {
      const queryKey = ["collections", collectionId] as const;
      await queryClient.cancelQueries({ queryKey });
      const previous =
        queryClient.getQueryData<ListResponse<CollectionDetailRecord>>(queryKey);
      const deletedIds = new Set(imageIds);
      queryClient.setQueryData<ListResponse<CollectionDetailRecord>>(
        queryKey,
        (current) =>
          current
            ? {
                ...current,
                data: {
                  ...current.data,
                  images: current.data.images.filter(
                    (image) => !deletedIds.has(image._id),
                  ),
                },
              }
            : current,
      );
      return { previous };
    },
    onError: (_error, _imageIds, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["collections", collectionId], context.previous);
      }
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true });
      notifyStorageChanged();
    },
  });

  const reorderImages = useMutation({
    mutationFn: async (imageIds: string[]) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<
        { data: { updated: number }; message: string }
      >(`/collections/${collectionId}/images/reorder`, { imageIds } as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true });
    },
  });

  const updateImage = useMutation({
    mutationFn: async ({
      imageId,
      payload,
    }: {
      imageId: string;
      payload: { originalName?: string; setId?: string; watermarkId?: string };
    }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionImageRecord> & { message: string }
      >(`/collections/${collectionId}/images/${imageId}`, payload as any);
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true });
    },
  });

  const moveImages = useMutation({
    mutationFn: async ({
      imageIds,
      targetCollectionId,
      targetSetId,
    }: {
      imageIds: string[];
      targetCollectionId: string;
      targetSetId?: string;
    }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<{
        data: {
          moved: number;
          imageIds: string[];
          targetCollectionId: string;
          targetSetId: string;
        };
        message: string;
      }>(`/collections/${collectionId}/images/move`, {
        imageIds,
        targetCollectionId,
        targetSetId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateGallery(queryClient, [collectionId, variables.targetCollectionId], { media: true, activity: true });
    },
  });

  const reindexFaces = useMutation({
    mutationFn: async () => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<{
        data: FaceIndexProgress & {
          collectionId: string;
          queued: boolean;
          images: number;
          requestedAt: string;
          nextAllowedAt: string;
          cooldownMinutes: number;
          ready: boolean;
        };
        message: string;
      }>(`/collections/${collectionId}/reindex-faces`, {});
      if (error) throw new Error(error.message);
      return data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["collections", collectionId, "face-reindex-status"] });
    },
    onSuccess: (response) => {
      if (response?.data) {
        queryClient.setQueryData(["collections", collectionId, "face-reindex-status"], { data: response.data });
      }
      void invalidateRelated(queryClient, [cacheTarget(["collections", collectionId], true), cacheTarget(["face-identities"])]);
    },
  });

  const copyMoveImage = useMutation({
    mutationFn: async ({
      imageId,
      mode,
      targetCollectionId,
      targetSetId,
    }: {
      imageId: string;
      mode: "copy" | "move";
      targetCollectionId: string;
      targetSetId?: string;
    }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<
        { data: unknown; message: string }
      >(`/collections/${collectionId}/images/${imageId}/copy-move`, {
        mode,
        targetCollectionId,
        targetSetId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateGallery(queryClient, [collectionId, variables.targetCollectionId], { media: true, storage: true });
      notifyStorageChanged();
    },
  });

  return {
    collectionQuery,
    processingStatusQuery,
    faceReindexStatusQuery,
    updateCollection,
    addSet,
    renameCollectionSet,
    reorderCollectionSets,
    deleteCollectionSet,
    uploadImages,
    deleteImage,
    deleteImages,
    reorderImages,
    updateImage,
    moveImages,
    copyMoveImage,
    reindexFaces,
  };
}

export function fetchCollectionImagesPage(
  collectionId: string,
  offset: number,
  limit = 60,
  setId?: string,
) {
  const setQuery = setId
    ? `&setId=${encodeURIComponent(setId)}`
    : "";
  return GetRequestNormal<ListResponse<ImagesPage<CollectionImageRecord>>>(
    `/collections/${collectionId}/images?limit=${limit}&offset=${offset}${setQuery}`,
  );
}

export function useCollectionActivity(collectionId?: string, enabled = true) {
  return useQuery({
    enabled: Boolean(collectionId) && enabled,
    staleTime: 30_000,
    queryKey: ["collections", collectionId, "activity"],
    queryFn: () =>
      GetRequestNormal<
        ListResponse<{
          favoriteLists: CollectionFavoriteActivityRecord[];
          downloads: CollectionDownloadActivityRecord[];
          emailRegistrations: CollectionEmailRegistrationRecord[];
          privatePhotos: CollectionPrivatePhotoActivityRecord[];
        }>
      >(`/collections/${collectionId}/activity`),
  });
}

export function useCollectionActivities(collectionIds: string[]) {
  return useQueries({
    queries: collectionIds.map((collectionId) => ({
      enabled: Boolean(collectionId),
      queryKey: ["collections", collectionId, "activity"],
      queryFn: () =>
        GetRequestNormal<
          ListResponse<{
            favoriteLists: CollectionFavoriteActivityRecord[];
            downloads: CollectionDownloadActivityRecord[];
          }>
        >(`/collections/${collectionId}/activity`),
    })),
  });
}

export function useCollectionActivityActions(collectionId?: string) {
  const queryClient = useQueryClient();
  const refresh = () => invalidateRelated(queryClient, [cacheTarget(["collections", collectionId, "activity"], true), cacheTarget(["dashboard-notifications"], true), cacheTarget(["marketing-contacts"]), cacheTarget(["client-contacts"])]);
  const deleteFavoriteInfo = useMutation({
    mutationFn: async (favoriteUserId: string) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await DeleteRequestAxios<{ data: { deleted: number }; message: string }>(
        `/collections/${collectionId}/activity/favorites/${favoriteUserId}`,
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: refresh,
  });
  const deleteFavoriteImageInfo = useMutation({
    mutationFn: async ({ favoriteUserId, imageId }: { favoriteUserId: string; imageId: string }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await DeleteRequestAxios<{ data: { deleted: number }; message: string }>(
        `/collections/${collectionId}/activity/favorites/${favoriteUserId}/images/${imageId}`,
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: refresh,
  });

  const copyFavoriteListToSet = useMutation({
    mutationFn: async ({ favoriteUserId, name }: { favoriteUserId: string; name?: string }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<{ data: { set: CollectionSetRecord; copied: number }; message: string }>(
        `/collections/${collectionId}/activity/favorites/${favoriteUserId}/copy-to-set`,
        { name },
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true, activity: true });
      notifyStorageChanged();
    },
  });

  const copyFavoriteListToCollection = useMutation({
    mutationFn: async ({ favoriteUserId, name }: { favoriteUserId: string; name?: string }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PostRequestAxios<{ data: { collection: CollectionRecord; copied: number }; message: string }>(
        `/collections/${collectionId}/activity/favorites/${favoriteUserId}/copy-to-collection`,
        { name },
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void invalidateGallery(queryClient, [collectionId], { media: true, storage: true, activity: true });
      notifyStorageChanged();
    },
  });

  const updatePrivatePhotoRequest = useMutation({
    mutationFn: async ({ privatePhotoId, status }: { privatePhotoId: string; status: "pending" | "approved" | "declined" }) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await PatchRequestAxios<{ data: CollectionPrivatePhotoActivityRecord; message: string }>(
        `/collections/${collectionId}/activity/private-photos/${privatePhotoId}`,
        { status },
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: refresh,
  });

  const deletePrivatePhotoRequest = useMutation({
    mutationFn: async (privatePhotoId: string) => {
      if (!collectionId) throw new Error("Collection is required");
      const [data, error] = await DeleteRequestAxios<{ data: { deleted: number }; message: string }>(
        `/collections/${collectionId}/activity/private-photos/${privatePhotoId}`,
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: refresh,
  });

  return { deleteFavoriteInfo, deleteFavoriteImageInfo, copyFavoriteListToSet, copyFavoriteListToCollection, updatePrivatePhotoRequest, deletePrivatePhotoRequest };
}

export function useCollectionImages() {
  return useQuery({
    queryKey: ["collection-images"],
    queryFn: () =>
      GetRequestNormal<ListResponse<CollectionImageRecord[]>>("/collections/images"),
  });
}

export function useImageMetadata(collectionId?: string, imageId?: string) {
  return useQuery({
    enabled: Boolean(collectionId && imageId),
    queryKey: ["image-metadata", collectionId, imageId],
    queryFn: () =>
      GetRequestNormal<ListResponse<CollectionImageRecord>>(
        `/collections/${collectionId}/images/${imageId}/metadata`,
      ),
    staleTime: 5_000,
    refetchInterval: (query) => {
      const status = query.state.data?.data?.metadata?.ai?.status;
      return status === "queued" || status === "processing" ? 5_000 : false;
    },
    refetchIntervalInBackground: false,
  });
}

export function useImageActions() {
  const queryClient = useQueryClient();

  const starImage = useMutation({
    mutationFn: async ({
      collectionId,
      imageId,
      starred,
    }: {
      collectionId: string;
      imageId: string;
      starred: boolean;
    }) => {
      const [data, error] = await PatchRequestAxios<
        ListResponse<CollectionImageRecord> & { message: string }
      >(`/collections/${collectionId}/images/${imageId}/star`, { starred } as any);

      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_data, variables) => {
      void invalidateRelated(queryClient, [cacheTarget(["collection-images"], true), cacheTarget(["collections", variables.collectionId], true), cacheTarget(["image-metadata", variables.collectionId, variables.imageId], true)]);
    },
  });

  return { starImage };
}
