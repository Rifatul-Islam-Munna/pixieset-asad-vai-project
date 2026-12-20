"use client";

import { invalidateRelated, cacheTarget } from "@/lib/cache-invalidation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCollectionDetail } from "./use-collections";
import {
  addCollectionStoreProduct,
  editCollectionStoreProduct,
  ensureCollectionStoreCatalog,
  getCollectionStoreCatalog,
  hideCollectionStoreProduct,
} from "./collection-store-api";
import type { StoreSettingsForm } from "@/components/dashboard/collection-store-settings-panel";
import { collectionStoreSheetId, editedCollectionStoreSettings } from "@/lib/collection-store-assignment";
import { validatePrintLabSettings } from "@/lib/print-lab-settings";

const defaults: StoreSettingsForm = {
  enabled: false,
  printRequestsEnabled: false,
  freePrintSizes: ["4 x 6", "5 x 7", "8 x 10", "8 x 12"],
  freePrintPapers: ["Glossy", "Matte"],
  printLabEmail: "",
  notifyPrintLabForFreeRequests: false,
  notifyPrintLabForPaidOrders: false,
  priceSheetId: "",
  showPrintStoreNav: true,
  showBuyPhotoButton: true,
  allowBulkBuy: true,
  minimumOrderAmount: "0",
  currency: "EUR",
  requireProfessionalInfo: false,
};

export function useCollectionStoreAdmin(collectionId: string, enabled = true) {
  const client = useQueryClient();
  const { collectionQuery, updateCollection } = useCollectionDetail(collectionId);
  const collection = collectionQuery.data?.data;
  const store = (collection?.settings?.store ?? {}) as Record<string, unknown>;
  const savedSheet = collectionStoreSheetId(store);
  const [draft, setDraft] = useState<{ id: string; patch: Partial<StoreSettingsForm> }>();
  const [busy, setBusy] = useState(false);
  const catalogQuery = useQuery({
    enabled: Boolean(collectionId && collection) && enabled,
    queryKey: ["collection-store-catalog", collectionId, savedSheet],
    queryFn: () => getCollectionStoreCatalog(collectionId),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    retry: 1,
  });

  const resolvedCatalog = catalogQuery.data?.data;
  // Do not briefly show the previous sheet while its replacement is loading.
  const catalog = savedSheet && resolvedCatalog?._id !== savedSheet ? undefined : resolvedCatalog;
  const pending = draft?.id === collectionId ? draft.patch : {};
  const patchForm = (patch: Partial<StoreSettingsForm>) => setDraft((current) => ({
    id: collectionId,
    patch: { ...(current?.id === collectionId ? current.patch : {}), ...patch },
  }));
  const form = {

      ...defaults,
      enabled: Boolean(store.enabled || store.storeStatus),
      printRequestsEnabled: Boolean(store.printRequestsEnabled),
      freePrintSizes: optionList(store.freePrintSizes, catalog?.freePrintSizes, defaults.freePrintSizes),
      freePrintPapers: optionList(store.freePrintPapers, catalog?.freePrintPapers, defaults.freePrintPapers),
      printLabEmail: String(store.printLabEmail ?? ""),
      notifyPrintLabForFreeRequests: Boolean(store.notifyPrintLabForFreeRequests),
      notifyPrintLabForPaidOrders: Boolean(store.notifyPrintLabForPaidOrders),
      priceSheetId: collectionStoreSheetId(store, catalog?._id),
      showPrintStoreNav: typeof store.showPrintStoreNav === "boolean" ? store.showPrintStoreNav : defaults.showPrintStoreNav,
      showBuyPhotoButton: typeof store.showBuyPhotoButton === "boolean" ? store.showBuyPhotoButton : defaults.showBuyPhotoButton,
      allowBulkBuy: typeof store.allowBulkBuy === "boolean" ? store.allowBulkBuy : defaults.allowBulkBuy,
      minimumOrderAmount: String(store.minimumOrderAmount ?? 0),
      currency: String(store.currency ?? "EUR").toUpperCase(),
      requireProfessionalInfo: Boolean(store.requireProfessionalInfo),
      ...pending,
  };

  const refresh = () => invalidateRelated(client, [cacheTarget(["collection-store-catalog", collectionId]), cacheTarget(["store-activity", collectionId]), cacheTarget(["store-price-sheets"]), cacheTarget(["store-price-sheet"]), cacheTarget(["store-dashboard"])]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      const result = await action();
      await refresh();
      toast.success(message);
      return result;
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async (patch: Partial<StoreSettingsForm> = {}) => {
    if (!collection) return;
    const changes = { ...pending, ...patch };
    if (!Object.keys(changes).length) return;
    const nextForm = { ...form, ...patch };
    if (nextForm.enabled && (changes.enabled === true || changes.priceSheetId !== undefined) && !nextForm.priceSheetId) {
      toast.error("Choose a price sheet before turning on paid sales.");
      return;
    }
    nextForm.freePrintSizes = cleanOptions(nextForm.freePrintSizes);
    nextForm.freePrintPapers = cleanOptions(nextForm.freePrintPapers);
    const validationError = validatePrintLabSettings(nextForm);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setBusy(true);
    try {
      await updateCollection.mutateAsync({ settings: { store: editedCollectionStoreSettings(nextForm, changes) } });
      setDraft((current) => {
        if (current?.id !== collectionId) return current;
        const remaining = { ...current.patch };
        for (const key of Object.keys(changes) as Array<keyof StoreSettingsForm>) {
          if (Object.is(remaining[key], changes[key])) delete remaining[key];
        }
        return Object.keys(remaining).length ? { ...current, patch: remaining } : undefined;
      });
      await refresh();
      toast.success("Collection store settings saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save store settings");
    } finally {
      setBusy(false);
    }
  };

  const createCatalog = async () => {
    if (!collectionId) return null;
    setBusy(true);
    try {
      const result = await ensureCollectionStoreCatalog(
        collectionId,
        Number(form.minimumOrderAmount || 0),
      );
      await Promise.all([refresh(), collectionQuery.refetch()]);
      toast.success("Price sheet created and assigned");
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create price sheet");
      return null;
    } finally {
      setBusy(false);
    }
  };

  return {
    collection,
    collectionLoading: collectionQuery.isLoading,
    form,
    patchForm,
    catalog: catalogQuery.data?.data,
    sheet: catalogQuery.data?.data,
    catalogLoading: catalogQuery.isLoading,
    sheetLoading: catalogQuery.isLoading,
    catalogError: catalogQuery.error instanceof Error ? catalogQuery.error.message : "",
    retryCatalog: catalogQuery.refetch,
    busy,
    createCatalog,
    saveSettings,
    createProduct: (payload: Record<string, unknown>) => run(
      () => addCollectionStoreProduct(collectionId, payload),
      "Product added",
    ),
    saveProduct: (id: string, patch: Record<string, unknown>) => run(
      () => editCollectionStoreProduct(collectionId, id, patch),
      "Product updated",
    ),
    removeProduct: (id: string) => run(
      () => hideCollectionStoreProduct(collectionId, id),
      "Product hidden",
    ),
  };
}

function cleanOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.map((item) => String(item ?? "").trim().slice(0, 80)).filter((item) => { const key = item.toLowerCase(); if (!item || seen.has(key)) return false; seen.add(key); return true; }).slice(0, 50);
}

function optionList(...sources: unknown[]): string[] {
  for (const source of sources) { const options = cleanOptions(source); if (options.length) return options; }
  return [];
}
