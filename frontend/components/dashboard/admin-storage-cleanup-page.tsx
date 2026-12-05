"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckCircle2, HardDrive, Loader2, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AdminResourceShell } from "@/components/dashboard/admin-resource-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getAdminThumbnailCleanup, startAdminThumbnailCleanup, type AdminThumbnailCleanup } from "@/actions/admin";

function formatBytes(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(2) + " KB";
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(2) + " MB";
  return (bytes / 1024 ** 3).toFixed(2) + " GB";
}

export function AdminStorageCleanupPage({ initialStatus }: { initialStatus: AdminThumbnailCleanup }) {
  const [job, setJob] = useState(initialStatus);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [pollError, setPollError] = useState("");
  const active = job.status === "queued" || job.status === "running";

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await getAdminThumbnailCleanup();
        if (cancelled) return;
        setJob(next);
        setPollError("");
        if (next.status === "queued" || next.status === "running") timer = setTimeout(poll, 3000);
      } catch {
        if (!cancelled) {
          setPollError("Could not refresh progress. The background job is not stopped.");
          timer = setTimeout(poll, 5000);
        }
      }
    };
    timer = setTimeout(poll, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active]);

  const refresh = () => startTransition(async () => {
    try { setJob(await getAdminThumbnailCleanup()); setPollError(""); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not refresh"); }
  });

  const start = () => startTransition(async () => {
    try {
      const next = await startAdminThumbnailCleanup();
      setJob(next);
      setConfirmOpen(false);
      setPollError("");
      toast.success("Background thumbnail cleanup queued");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not start cleanup"); }
  });

  return (
    <AdminResourceShell active="storage" title="Storage Cleanup" subtitle="Reclaim object storage occupied by redundant legacy thumbnail files, without deleting original photos or Imagor cache objects."
      action={<Button variant="outline" onClick={refresh} disabled={pending}><RefreshCw className="size-4" /> Refresh</Button>}>
      <section className="rounded-2xl border border-[#e9e5ef] bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#f2effa] text-[#6337d8]"><HardDrive className="size-6" /></span>
            <div>
              <h2 className="text-lg font-semibold">Duplicate legacy thumbnails</h2>
              <p className="mt-1 max-w-xl text-sm leading-6 text-[#77717f]">Reuses the existing gallery photo URL before deleting a verified, separate thumbnail object. Shared, missing, or uncertain references are skipped.</p>
            </div>
          </div>
          <Button disabled={active || pending} onClick={() => setConfirmOpen(true)} variant="destructive">
            {active ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            {active ? "Cleanup running" : job.status === "failed" ? "Resume cleanup" : "Delete duplicate thumbnails"}
          </Button>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Scanned", job.scanned.toLocaleString()],
            ["Deleted", job.deleted.toLocaleString()],
            ["Skipped / protected", job.skipped.toLocaleString()],
            ["Space reclaimed", formatBytes(job.reclaimedBytes)],
          ].map(([label, value]) => <div key={label} className="rounded-xl border border-[#efedf2] bg-[#faf9fc] p-4">
            <p className="text-xs font-medium text-[#817b89]">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
          </div>)}
        </div>
        <div aria-live="polite" className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#efedf2] pt-4 text-sm">
          <div className="flex items-center gap-2">
            {active ? <Loader2 className="size-4 animate-spin text-[#6337d8]" /> : job.status === "completed" ? <CheckCircle2 className="size-4 text-emerald-700" /> : <span className="size-2 rounded-full bg-[#a39ba9]" />}
            <span className="font-medium capitalize">{job.status}</span>
          </div>
          <span className="text-[#817b89]">Up to {job.batchSize} candidates per batch</span>
        </div>
        {active && <p className="mt-3 text-sm text-[#817b89]">You can close this page. Progress is saved in the database and resumes after a backend restart.</p>}
        {job.lastError && <p className="mt-3 break-words text-sm text-red-700">Cleanup paused: {job.lastError}. Resume to retry from the saved checkpoint.</p>}
        {pollError && <p className="mt-3 text-sm text-[#817b89]">{pollError}</p>}
        {job.finishedAt && <p className="mt-3 text-xs text-[#817b89]">Finished {new Date(job.finishedAt).toLocaleString()}</p>}
      </section>
      <section className="mt-5 flex items-start gap-3 rounded-2xl border border-[#e9e5ef] bg-white p-5 text-sm leading-6 text-[#77717f]">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-[#6337d8]" />
        <div><p className="font-semibold text-[#393340]">Safety rules</p>
          <p className="mt-1">Only known legacy thumbnail keys in the configured public bucket are eligible. The replacement gallery image must exist, and other saved references must not depend on the thumbnail. Private originals, gallery files, videos and Imagor cache are excluded. This job reports physical object storage reclaimed; it does not rewrite historical account quota totals.</p>
        </div>
      </section>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{job.status === "failed" ? "Resume thumbnail cleanup?" : "Delete duplicate thumbnails?"}</DialogTitle>
            <DialogDescription>This permanently removes eligible legacy thumbnail objects across all collections after safety checks. Original photos and Imagor cache are not touched. The job runs in the background.</DialogDescription>
          </DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={pending}>Cancel</Button>
            <Button variant="destructive" onClick={start} disabled={pending}>{pending ? "Queuing..." : "Confirm cleanup"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminResourceShell>
  );
}
