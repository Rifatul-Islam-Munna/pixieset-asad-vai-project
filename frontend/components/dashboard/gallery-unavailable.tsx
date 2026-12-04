"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function GalleryUnavailable() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f8f7f4] px-6 text-center text-[#151515]">
      <div className="max-w-md space-y-4" role="status">
        <h1 className="text-2xl font-semibold">Gallery temporarily unavailable</h1>
        <p className="text-sm text-[#666]">We could not connect to the gallery service. Your photos have not been changed.</p>
        <button type="button" disabled={pending} className="rounded-lg bg-[#222] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60" onClick={() => startTransition(() => router.refresh())}>{pending ? "Retrying..." : "Try again"}</button>
      </div>
    </main>
  );
}
