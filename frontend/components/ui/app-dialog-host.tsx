"use client";

import { useEffect, useRef, useSyncExternalStore, type FormEvent } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { getAppDialog, getServerAppDialog, resolveAppDialog, subscribeAppDialog, type AppDialogRequest } from "@/lib/app-dialog";

function ActiveDialog({ request }: { request: AppDialogRequest }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const focusRef = useRef<{ element: HTMLElement | null; range: Range | null } | null>(null);
  const finished = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const selection = window.getSelection();
    focusRef.current = {
      element: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      range: selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null,
    };
    if (!dialog.open) dialog.showModal();
    if (request.kind === "prompt") {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (request.kind === "confirm") {
      cancelRef.current?.focus();
    } else {
      actionRef.current?.focus();
    }
    return () => { if (dialog.open) dialog.close(); };
  }, [request.kind]);

  function finish(value: boolean | string | null) {
    if (finished.current) return;
    finished.current = true;
    dialogRef.current?.close();
    // Keep editor selection intact for link prompts and return focus to the opener.
    const previous = focusRef.current;
    if (previous?.element?.isConnected) previous.element.focus({ preventScroll: true });
    if (request.kind === "prompt" && previous?.range?.commonAncestorContainer.isConnected) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(previous.range);
    }
    resolveAppDialog(request.id, value);
  }
  function cancel() { finish(request.kind === "confirm" ? false : null); }
  function submit(event: FormEvent) {
    event.preventDefault();
    finish(request.kind === "prompt" ? inputRef.current?.value ?? "" : true);
  }
  return (
    <dialog ref={dialogRef} aria-labelledby="app-dialog-title" aria-describedby="app-dialog-description"
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[430px] max-h-[calc(100%-2rem)] overflow-auto rounded-xl border border-[#ebe7f1] bg-white p-0 text-[#292532] shadow-[0_24px_80px_rgba(20,13,36,.28)] outline-none pointer-events-auto backdrop:bg-[#191322]/50"
      onCancel={event=>{event.preventDefault();cancel();}}>
      <form onSubmit={submit} className="p-6 sm:p-7">
        <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-[#f3effc] text-[#6337d8]">
          {request.destructive?<AlertTriangle className="size-5"/>:<Info className="size-5"/>}
        </div>
        <h2 id="app-dialog-title" className="text-lg font-semibold tracking-tight">{request.title}</h2>
        <p id="app-dialog-description" className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#77717f]">{request.message}</p>
        {request.kind==="prompt"&&<input ref={inputRef} aria-label={request.title} type={/email/i.test(request.message)?"email":"text"} defaultValue={request.initialValue}
          className="mt-4 h-11 w-full rounded-md border border-[#e5e1e9] bg-white px-3 text-sm outline-none focus:border-[#6337d8] focus:ring-2 focus:ring-[#6337d8]/15" />}
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          {request.kind!=="alert"&&<button ref={cancelRef} type="button" onClick={cancel}
            className="min-h-10 rounded-md border border-[#e7e3ed] bg-white px-4 text-sm font-medium text-[#514b59] hover:bg-[#f8f6fb] focus-visible:ring-2 focus-visible:ring-[#6337d8]/35">{request.cancelLabel}</button>}
          <button ref={actionRef} type="submit" className={"min-h-10 rounded-md px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-[#6337d8]/35 "+(request.destructive?"bg-[#c03948] hover:bg-[#a72f3b]":"bg-[#6337d8] hover:bg-[#532ac2]")}>{request.actionLabel}</button>
        </div>
      </form>
    </dialog>
  );
}

export function AppDialogHost() {
  const request = useSyncExternalStore(subscribeAppDialog, getAppDialog, getServerAppDialog);
  return request ? <ActiveDialog key={request.id} request={request}/> : null;
}
