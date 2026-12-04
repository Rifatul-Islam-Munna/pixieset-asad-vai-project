"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { photoPreviewNeighbors } from "@/lib/photo-preview-navigation";

type Props<T extends { _id: string }> = {
  items: readonly T[];
  activeId: string;
  onSelect: (image: T) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMore?: () => Promise<unknown>;
  keyboardEnabled?: boolean;
};

export function PhotoViewerArrows<T extends { _id: string }>({
  items, activeId, onSelect, hasMore = false, loadingMore = false, loadMore,
  keyboardEnabled = true,
}: Props<T>) {
  const { index, previous, next } = photoPreviewNeighbors(items, activeId);
  const pendingRef = useRef<{ anchor: string } | null>(null);
  const [completed, setCompleted] = useState<{ anchor: string } | null>(null);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => () => { pendingRef.current = null; }, []);

  const cancelPending = useCallback(() => {
    pendingRef.current = null;
    setWaiting(false);
    setCompleted(null);
  }, []);

  // Use the updated, filtered/sorted list after pagination, not a stale index.
  useEffect(() => {
    if (!completed || pendingRef.current !== completed) return;
    pendingRef.current = null;
    if (completed.anchor === activeId && next) onSelect(next);
    // The matching request has completed; the next click can request another page.
  }, [completed, activeId, next, onSelect]);

  const goPrevious = useCallback(() => {
    if (!previous) return;
    cancelPending();
    onSelect(previous);
  }, [previous, cancelPending, onSelect]);

  const goNext = useCallback(async () => {
    if (next) {
      cancelPending();
      onSelect(next);
      return;
    }
    if (index < 0 || !hasMore || !loadMore || loadingMore || pendingRef.current) return;
    const request = { anchor: activeId };
    pendingRef.current = request;
    setWaiting(true);
    try {
      await loadMore();
    } finally {
      if (pendingRef.current === request) {
        setCompleted(request);
        setWaiting(false);
      }
    }
  }, [next, index, hasMore, loadMore, loadingMore, activeId, cancelPending, onSelect]);

  useEffect(() => {
    if (!keyboardEnabled) return;
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.isContentEditable || target?.closest("input, textarea, select, video, [role=menu], [role=listbox], [contenteditable=true]")) return;
      const dialog = target?.closest('[role="dialog"]');
      if (dialog && !dialog.hasAttribute("data-photo-viewer")) return;
      if (event.key === "ArrowLeft" && previous) {
        event.preventDefault();
        goPrevious();
      } else if (event.key === "ArrowRight" && (next || (hasMore && !loadingMore && !waiting && index >= 0))) {
        event.preventDefault();
        void goNext().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [keyboardEnabled, previous, next, hasMore, loadingMore, waiting, index, goPrevious, goNext]);

  if (index < 0 || (!previous && !next && !hasMore)) return null;
  const busy = !next && (waiting || loadingMore);
  const button = "absolute top-1/2 z-30 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/20 backdrop-blur-sm transition hover:bg-black/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-30 sm:size-12";
  return (
    <>
      <button type="button" className={button + " left-2 sm:left-4"} aria-label="Previous image" title="Previous image (Left arrow)" disabled={!previous} onClick={goPrevious}>
        <ChevronLeft className="size-6" />
      </button>
      <button type="button" className={button + " right-2 sm:right-4"} aria-label="Next image" title="Next image (Right arrow)" aria-busy={busy} disabled={busy || (!next && (!hasMore || !loadMore))} onClick={() => void goNext().catch(() => undefined)}>
        {busy ? <Loader2 className="size-5 animate-spin" /> : <ChevronRight className="size-6" />}
      </button>
      <span className="sr-only" aria-live="polite">Image {index + 1} of {items.length}{hasMore ? " loaded" : ""}</span>
    </>
  );
}
