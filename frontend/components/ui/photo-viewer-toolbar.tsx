"use client";

import type { ReactNode } from "react";
import { ArrowLeft, Download, Ellipsis, Printer, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type PhotoViewerToolbarProps = {
  filename?: string;
  mediaType: "photo" | "video";
  position?: string;
  positionLabel?: string;
  onBack: () => void;
  onPrintOrder?: () => void;
  onPrintRequest?: () => void;
  onDownload?: () => void;
  menuKey: string;
  menuItems?: ReactNode;
};

const control = "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border px-3 text-[13px] font-semibold leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6337d8] active:scale-[0.98] md:px-4";
const secondary = "border-[#e3e3e7] bg-white text-[#26262a] hover:border-[#c4c4ca] hover:bg-[#f8f8fa]";
const iconControl = "inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-[#29292e] transition-colors hover:border-[#e4e4e8] hover:bg-[#f4f4f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6337d8] active:scale-[0.98]";

/** A consistent visual toolbar for stills, videos, and slideshows.
 * The caller decides which actions are allowed; this component never bypasses gallery settings. */
export function PhotoViewerToolbar({
  filename, mediaType, position, positionLabel, onBack, onPrintOrder,
  onPrintRequest, onDownload, menuKey, menuItems,
}: PhotoViewerToolbarProps) {
  const mediaLabel = mediaType === "video" ? "Video" : "Photo";
  return (
    <header
      data-photo-viewer-toolbar
      className="absolute inset-x-0 top-0 z-40 grid h-[calc(64px+env(safe-area-inset-top))] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 border-b border-[#e9e9ec] bg-white pt-[env(safe-area-inset-top)] pr-[max(8px,env(safe-area-inset-right))] pl-[max(8px,env(safe-area-inset-left))] font-sans text-[#202326] shadow-[0_3px_16px_rgba(0,0,0,0.08)] sm:h-[calc(72px+env(safe-area-inset-top))] sm:gap-4 sm:px-5 lg:px-7 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.45fr)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 items-center">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to gallery"
          title="Back to gallery"
          className={cn(control, secondary, "w-11 px-0 md:w-auto md:gap-2.5 md:px-4")}
        >
          <ArrowLeft className="size-[19px] shrink-0" strokeWidth={1.8} />
          <span className="hidden md:inline">Back to gallery</span>
        </button>
      </div>

      <div className="min-w-0 px-0.5 text-center sm:px-2" aria-live="polite" aria-atomic="true">
        <p className="truncate text-xs font-semibold leading-5 text-[#27272d] sm:text-[14px]" title={filename || mediaLabel}>{filename || mediaLabel}</p>
        {position && (
          <p className="truncate text-[11px] font-medium leading-4 tabular-nums text-[#76767f] sm:text-xs" aria-label={positionLabel || position}>{position}</p>
        )}
      </div>

      <nav aria-label="Photo actions" className="flex shrink-0 items-center gap-1 md:gap-2.5 justify-self-end">
        {onPrintOrder && (
          <button type="button" onClick={onPrintOrder} aria-label="Print order" title="Print order" className={cn(control, "w-11 border-[#252328] bg-[#252328] px-0 text-white shadow-sm hover:border-[#414045] hover:bg-[#414045] min-[380px]:w-auto min-[380px]:px-2.5 md:px-4")}>
            <ShoppingBag className="size-[18px] shrink-0" strokeWidth={1.8} />
            <span className="hidden min-[380px]:inline md:hidden">Print</span>
            <span className="hidden md:inline">Print order</span>
          </button>
        )}
        {onPrintRequest && (
          <button
            type="button"
            onClick={onPrintRequest}
            aria-label="Request print"
            title="Request print"
            className={cn(control, onPrintOrder ? secondary : "border-[#252328] bg-[#252328] text-white shadow-sm hover:bg-[#414045]", "w-11 px-0 md:w-auto md:px-4", !onPrintOrder && "min-[380px]:w-auto min-[380px]:px-2.5")}
          >
            <Printer className="size-[18px] shrink-0" strokeWidth={1.8} />
            {!onPrintOrder && <span className="hidden min-[380px]:inline md:hidden">Request</span>}
            <span className="hidden md:inline">Request print</span>
          </button>
        )}
        {onDownload && (
          <button type="button" onClick={onDownload} aria-label={"Download " + mediaType} title={"Download " + mediaType} className={cn(control, secondary, "w-11 px-0 md:w-auto md:px-4")}>
            <Download className="size-[18px] shrink-0" strokeWidth={1.8} />
            <span className="hidden md:inline">Download</span>
          </button>
        )}
        {menuItems && (
          <>
            {(onPrintOrder || onPrintRequest || onDownload) && <span aria-hidden="true" className="hidden h-6 w-px bg-[#e7e7eb] lg:block" />}
            <DropdownMenu key={menuKey}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="More photo options" title="More photo options" className={cn(iconControl, "bg-[#f5f5f7] hover:bg-[#ebebef] data-[state=open]:border-[#dfdfe5] data-[state=open]:bg-[#ebebef]")}>
                  <Ellipsis className="size-5" strokeWidth={2} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={10} className="z-[80] w-56 rounded-xl border-[#e4e4e8] bg-white p-1.5 font-sans text-[#202326] shadow-[0_12px_35px_rgba(0,0,0,0.16)]">
                {menuItems}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </nav>
    </header>
  );
}
