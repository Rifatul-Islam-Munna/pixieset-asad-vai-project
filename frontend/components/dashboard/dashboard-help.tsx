"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dashboardHelpForPath, type DashboardHelpContent } from "@/lib/dashboard-help";
import { useDashboardStore } from "@/lib/dashboard-store";
import { cn } from "@/lib/utils";

export function PageHelp({ content, floating = false }: { content: DashboardHelpContent; floating?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={"Help: " + content.title} aria-label={"How to use " + content.title} className={cn("grid shrink-0 place-items-center rounded-full border border-[#ded8ed] bg-white text-[#6337d8] transition hover:bg-[#f1ebff] focus-visible:ring-2 focus-visible:ring-[#6337d8]", floating ? "fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-40 size-10 shadow-lg sm:right-6" : "size-9")}>
        <CircleHelp className={floating ? "size-6" : "size-5"} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>How to use {content.title}</DialogTitle><DialogDescription>{content.description}</DialogDescription></DialogHeader>
          <ol className="grid gap-4">{content.steps.map((step, index) => <li key={step} className="flex items-start gap-3 text-sm leading-6"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f0eaff] text-xs font-semibold text-[#6337d8]">{index + 1}</span><span>{step}</span></li>)}</ol>
          <Button className="w-full bg-[#6337d8] text-white hover:bg-[#542bc2]" onClick={() => setOpen(false)}>Got it</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DashboardHelp() {
  const pathname = usePathname();
  const campaignOpen = useDashboardStore((state) => state.campaignBuilderOpen);
  const content = dashboardHelpForPath(pathname, campaignOpen);
  // The collection editor and campaign editor have their own in-flow help buttons.
  const parts = pathname.split("/").filter(Boolean);
  if (campaignOpen || (parts[0] === "dashboard" && parts[2] === "collections" && parts.length === 4)) return null;
  return <PageHelp key={pathname + ":" + content.title} content={content} floating />;
}
