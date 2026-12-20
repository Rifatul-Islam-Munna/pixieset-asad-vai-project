"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Check, ChevronLeft, ChevronRight, ImagePlus, Images, Loader2, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAssignPriceSheet, usePriceSheetGalleries, type PriceSheetGallery, type StorePriceSheetRecord } from "@/api-hooks/use-store";
import { usePlanFeatureAccess } from "@/api-hooks/use-plan-capabilities";
import { customerFacingStorageMessage } from "@/lib/customer-facing-storage-message";

function assetUrl(url: string) {
  return url.startsWith("/") ? (process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000") + url : url;
}

export function PriceSheetCover({ url, name }: { url?: string; name: string }) {
  const [failedUrl, setFailedUrl] = useState("");
  return <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#f1eef9]">
    {url && failedUrl !== url ? <Image unoptimized src={assetUrl(url)} alt={name + " cover"} fill sizes="(max-width: 640px) 100vw, 480px" className="object-cover" onError={() => setFailedUrl(url)} /> : <div className="flex flex-col items-center gap-2 text-[#71658c]"><Images className="size-9" /><span className="text-xs font-medium">No cover image</span></div>}
  </div>;
}

export function PriceSheetCoverUpload({ onChange, disabled, onBusyChange, className, label = "Upload cover" }: { onChange: (url: string) => void | Promise<void>; disabled?: boolean; onBusyChange?: (busy: boolean) => void; className?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file?: File) => {
    if (!file || busy || disabled) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].includes(file.type)) { toast.error("Choose a JPG, PNG, WEBP, GIF or AVIF image"); return; }
    setBusy(true); onBusyChange?.(true);
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch("/api/mobile-gallery/assets", { method: "POST", body: form });
      const payload = await response.json().catch(() => null);
      if (!response.ok || typeof payload?.data?.url !== "string" || !payload.data.url) throw new Error(customerFacingStorageMessage(payload?.message, "Cover upload failed"));
      await onChange(payload.data.url);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Cover upload failed"); }
    finally { setBusy(false); onBusyChange?.(false); }
  };
  return <>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="hidden" onChange={event => { void upload(event.target.files?.[0]); event.currentTarget.value = ""; }} />
    <Button type="button" size="sm" variant="outline" className={className} disabled={disabled || busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}{busy ? "Uploading..." : label}</Button>
  </>;
}

export function PriceSheetCoverField({ value, name, onChange, disabled, onBusyChange }: { value: string; name: string; onChange: (url: string) => void; disabled?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const [uploading, setUploading] = useState(false);
  return <div className="grid gap-2">
    <p className="text-sm font-semibold">Cover image</p>
    <div className="relative aspect-[2.1] w-full max-w-[360px] overflow-hidden rounded-lg border"><PriceSheetCover url={value} name={name} /></div>
    <div className="flex flex-wrap items-center gap-2">
      <PriceSheetCoverUpload disabled={disabled} label={value ? "Change image" : "Upload image"} onChange={onChange} onBusyChange={busy => { setUploading(busy); onBusyChange?.(busy); }} />
      {value && <Button type="button" size="sm" variant="ghost" disabled={disabled || uploading} onClick={() => onChange("")}><X className="size-4" />Remove</Button>}
    </div>
    <p className="text-xs text-muted-foreground">An optional image to help you recognize this price sheet in your dashboard.</p>
  </div>;
}

export function PriceSheetGalleryDialog({ sheet, onClose }: { sheet: StorePriceSheetRecord; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Record<string, PriceSheetGallery>>({});
  const [activateStore, setActivateStore] = useState(true);
  const storeAccess = usePlanFeatureAccess("store");
  const multiAccess = usePlanFeatureAccess("multipleGalleryStores");
  const assignment = useAssignPriceSheet();
  useEffect(() => { const timer = window.setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1); }, 300); return () => window.clearTimeout(timer); }, [search]);
  const query = usePriceSheetGalleries(sheet._id, page, debouncedSearch);
  const result = query.data?.data;
  const items = result?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 12)));
  const actualPage = result?.page ?? page;
  const selectedRows = Object.values(selected);
  const allPageSelected = items.length > 0 && items.every(item => selected[item._id]);
  const replacementCount = selectedRows.filter(row => row.currentSheetId && row.currentSheetId !== sheet._id).length;
  const canActivate = !storeAccess.locked && !storeAccess.loading && (selectedRows.length <= 1 || (!multiAccess.locked && !multiAccess.loading));
  const turnOnSales = canActivate && activateStore;
  const toggle = (item: PriceSheetGallery) => setSelected(current => { const next = { ...current }; if (next[item._id]) delete next[item._id]; else if (Object.keys(next).length < 1000) next[item._id] = item; return next; });
  const togglePage = () => setSelected(current => { const next = { ...current }; for (const row of items) { if (allPageSelected) delete next[row._id]; else if (Object.keys(next).length < 1000) next[row._id] = row; } return next; });
  const apply = async () => {
    if (!selectedRows.length || assignment.isPending || storeAccess.loading) return;
    try {
      const response = await assignment.mutateAsync({ sheetId: sheet._id, collectionIds: Object.keys(selected), activateStore: turnOnSales });
      if (!response?.data) throw new Error("Assignment could not be confirmed");
      toast.success("Price sheet applied to " + response.data.assigned + (response.data.assigned === 1 ? " gallery" : " galleries"), {
        description: !turnOnSales && selectedRows.some(row => !row.storeEnabled)
          ? "Galleries with paid sales turned off won’t show these products until their store is enabled."
          : undefined,
      });
      onClose();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not apply price sheet"); }
  };
  const busy = assignment.isPending;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="flex max-h-[92dvh] flex-col gap-4 overflow-y-auto sm:max-w-2xl" showCloseButton={!busy}>
      <DialogHeader className="pr-7"><DialogTitle>Use in galleries</DialogTitle><DialogDescription>Choose which collections should use the products and prices from <strong>{sheet.name}</strong>. You can select galleries across multiple pages.</DialogDescription></DialogHeader>
      <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search galleries" value={search} onChange={e => setSearch(e.target.value)} disabled={busy} placeholder="Search galleries by name..." className="pl-9" /></div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-xs">
        <button type="button" className="inline-flex items-center gap-2 font-semibold text-[#6337d8] disabled:opacity-50" disabled={busy || !items.length || query.isFetching} onClick={togglePage}><span className={"grid size-4 place-items-center rounded border " + (allPageSelected ? "border-[#6337d8] bg-[#6337d8] text-white" : "bg-white")}>{allPageSelected && <Check className="size-3" />}</span>{allPageSelected ? "Deselect this page" : "Select this page"}</button>
        <div className="flex items-center gap-3"><span className="font-semibold">{selectedRows.length} selected{selectedRows.length >= 1000 ? " (maximum)" : ""}</span>{selectedRows.length > 0 && <button type="button" disabled={busy} className="text-[#6337d8]" onClick={() => setSelected({})}>Clear selection</button>}</div>
      </div>
      <div className="min-h-[120px] max-h-[min(360px,40dvh)] flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1">
        {query.isLoading ? <div className="grid min-h-36 place-items-center"><Loader2 className="size-6 animate-spin text-[#6337d8]" /></div> : query.isError ? <div className="grid gap-2 py-5 text-center"><p>Could not load galleries.</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>Try again</Button></div> : !items.length ? <div className="grid gap-2 py-8 text-center text-muted-foreground"><Images className="mx-auto size-8" /><p>{debouncedSearch ? "No matching galleries" : "You have no galleries yet"}</p></div> : items.map(item => <button key={item._id} type="button" aria-pressed={Boolean(selected[item._id])} disabled={busy || (!selected[item._id] && selectedRows.length >= 1000)} onClick={() => toggle(item)} className={"flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition " + (selected[item._id] ? "border-[#6337d8] bg-[#f5f1ff]" : "border-[#e9e9e9] hover:bg-[#fafafa]")}>
          <span className={"grid size-5 shrink-0 place-items-center rounded border " + (selected[item._id] ? "border-[#6337d8] bg-[#6337d8] text-white" : "bg-white")}>{selected[item._id] && <Check className="size-3.5" />}</span>
          <span className="relative block size-12 shrink-0 overflow-hidden rounded-md bg-[#f1eef9]">{item.coverImage ? <Image unoptimized src={assetUrl(item.coverImage)} alt="" fill sizes="48px" className="object-cover" /> : <ImagePlus className="m-3 size-6 text-[#998bb8]" />}</span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.name}</span><span className="block truncate text-xs text-muted-foreground">{item.status === "published" ? "Published" : "Draft"} ? {item.storeEnabled ? "Store on" : "Store off"}{item.currentSheetName ? " ? " + item.currentSheetName : ""}</span></span>
          {item.currentSheetId === sheet._id && <span className="shrink-0 text-[11px] font-semibold text-emerald-700">Already using</span>}
        </button>)}
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground"><span>{result?.total ?? 0} galleries ? Page {actualPage} of {totalPages}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={busy || query.isFetching || actualPage <= 1} onClick={() => setPage(actualPage - 1)}><ChevronLeft className="size-4" />Previous</Button><Button type="button" variant="outline" size="sm" disabled={busy || query.isFetching || actualPage >= totalPages} onClick={() => setPage(actualPage + 1)}>Next<ChevronRight className="size-4" /></Button></div></div>
      <label className="flex items-start gap-2 rounded-lg border bg-[#fafafa] p-3 text-sm"><input type="checkbox" className="mt-1 size-4 accent-[#6337d8]" checked={turnOnSales} disabled={busy || !canActivate} onChange={e => setActivateStore(e.target.checked)} /><span><span className="block font-semibold">Turn on paid sales in selected galleries</span><span className="mt-1 block text-xs text-muted-foreground">Turn this off to assign the sheet without changing which galleries sell products.</span>{!canActivate && <span className="mt-1 block text-xs text-amber-700">Your plan may limit how many gallery stores can be active.</span>}</span></label>
      {replacementCount > 0 && <p className="text-xs text-amber-800">{replacementCount} selected {replacementCount === 1 ? "gallery uses" : "galleries use"} a different price sheet. Applying will replace that assignment only.</p>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button className="bg-[#6337d8] text-white hover:bg-[#542bc2]" disabled={busy || !selectedRows.length || storeAccess.loading} onClick={() => void apply()}>{busy && <Loader2 className="size-4 animate-spin" />}Apply to {selectedRows.length} {selectedRows.length === 1 ? "gallery" : "galleries"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
