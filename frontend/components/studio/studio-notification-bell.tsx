"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { Bell, CheckCheck, Mail, CalendarDays, X, RefreshCw, ListChecks } from "lucide-react";
import Link from "next/link";
import { studioGetNotifications,studioUpdateNotifications,type StudioNotifications } from "@/actions/studio";
import { useStudioLanguage } from "./studio-language-provider";
const BASE="/dashboard/studio-management";

export function StudioNotificationBell(){
  const {t,locale}=useStudioLanguage();
  const [data,setData]=useState<StudioNotifications>({items:[],unread:0});
  const [open,setOpen]=useState(false);
  const [error,setError]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const wrap=useRef<HTMLDivElement>(null);
  const sequence=useRef(0);
  const refresh=useCallback(async()=>{
    const current=++sequence.current;
    try{const result=await studioGetNotifications();if(current===sequence.current){setData(result);setError(false);}}
    catch{if(current===sequence.current)setError(true);}
    finally{if(current===sequence.current)setLoaded(true);}
  },[]);
  useEffect(()=>{
    void refresh();
    const timer=setInterval(()=>{if(document.visibilityState==="visible")void refresh();},30000);
    const onFocus=()=>void refresh();
    window.addEventListener("focus",onFocus);
    window.addEventListener("studio-notifications-changed",onFocus);
    return()=>{clearInterval(timer);window.removeEventListener("focus",onFocus);window.removeEventListener("studio-notifications-changed",onFocus);sequence.current++;};
  },[refresh]);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{if(wrap.current&&!wrap.current.contains(e.target as Node))setOpen(false);};
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false);};
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
  },[open]);
  const change=async(action:"read"|"read-all"|"clear-all",item?:StudioNotifications["items"][number])=>{
    if(busy)return;
    setBusy(true);
    try{await studioUpdateNotifications({action,...(item?{id:item.id,kind:item.kind}:{})});await refresh();}
    catch{setError(true);}
    finally{setBusy(false);}
  };
  return <div ref={wrap} className="relative shrink-0">
    <button type="button" title={t("Notifications")} aria-label={t("Notifications")} aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void refresh();}} className={"relative grid size-9 place-items-center rounded-full transition hover:bg-[#eef0f2] focus-visible:outline-2 focus-visible:outline-[#a96b1c] "+(open?"bg-[#e8ebed]":"text-[#19232e]")}>
      <Bell className="size-[19px]"/>
      {data.unread>0&&<span aria-label={t("{0} unread notifications",[data.unread])} className="absolute right-0 top-0 grid min-h-4 min-w-4 place-items-center rounded-full bg-[#c83439] px-1 text-[10px] font-bold leading-none text-white">{data.unread>99?"99+":data.unread}</span>}
    </button>
    {open&&<section role="dialog" aria-label={t("Notifications")} className="fixed inset-x-3 top-[58px] z-[75] overflow-hidden rounded-lg border border-[#e0e4e7] bg-white text-[#19232e] shadow-[0_12px_32px_rgba(25,35,46,.18)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[360px]">
      <header className="flex items-center gap-2 border-b border-[#e6e9eb] px-4 py-3"><h2 className="flex-1 text-sm font-bold">{t("Notifications")}</h2><button type="button" onClick={()=>void change("read-all")} disabled={busy||!data.unread} className="text-[11px] font-semibold hover:underline disabled:opacity-40">{t("Mark all read")}</button><button type="button" aria-label={t("Close")} className="grid size-7 place-items-center hover:bg-[#f0f2f3]" onClick={()=>setOpen(false)}><X className="size-4"/></button></header>
      {error&&<div role="alert" className="flex items-center justify-between gap-2 bg-red-50 px-4 py-2 text-xs text-red-800"><span>{t("Could not load or update notifications")}</span><button type="button" onClick={()=>void refresh()} aria-label={t("Retry")}><RefreshCw className="size-4"/></button></div>}
      <div className="max-h-[min(440px,62vh)] overflow-y-auto">
        {!loaded&&!error?<p className="px-4 py-8 text-center text-xs text-[#68727e]">{t("Loading...")}</p>:data.items.length?data.items.map(item=><article key={item.kind+item.id} className={"border-b border-[#e6e9eb] border-l-[3px] px-3 py-3 "+(item.read?"border-l-transparent bg-white":"border-l-[#428ab9] bg-[#e4f2fa]")}>
          <div className="flex items-start gap-2.5"><div className="pt-1 text-[#337fb0]">{item.category==="assignment"?<ListChecks className="size-4"/>:item.kind==="invitation"?<CalendarDays className="size-4"/>:<Mail className="size-4"/>}</div><div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2"><h3 className="text-xs font-bold">{t(item.category==="assignment"?"New task assignment":item.kind==="invitation"?"Collaboration invitation":"New message")}</h3><span className="text-[9px] font-semibold uppercase text-[#337fb0]">{t("Personal")}</span></div>
          <p className="mt-1 break-words text-xs font-medium">{item.title}</p>{item.eventTitle&&<p className="mt-1 text-xs text-[#57636d]">{item.eventTitle}{item.taskRole?" · "+t(item.taskRole):""}</p>}{item.startDate&&<p className="mt-1 text-xs text-[#57636d]">{t("Starts")}: {item.startDate} {item.startTime||""}</p>}{item.dueDate&&<p className="mt-1 text-xs text-[#57636d]">{t("Due date")}: {item.dueDate}</p>}{item.description&&<p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-[#57636d]">{item.description}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#68727e]"><time dateTime={item.at}>{item.at?new Date(item.at).toLocaleString(locale,{dateStyle:"short",timeStyle:"short"}):""}</time>{!item.read&&<button type="button" disabled={busy} onClick={()=>void change("read",item)} className="inline-flex items-center gap-1 text-[#245d84]"><CheckCheck className="size-3.5"/>{t("Mark read")}</button>}</div>
          {item.kind==="invitation"&&<Link className="mt-2 inline-flex text-xs font-semibold text-[#245d84] underline" href={BASE+"/collaborations"} onClick={()=>setOpen(false)}>{t("View invitation")}</Link>}
        </div></div></article>):<div className="px-4 py-10 text-center text-[#68727e]"><Bell className="mx-auto mb-2 size-6 opacity-40"/><p className="text-xs">{t("No notifications")}</p></div>}
      </div>
      <footer className="flex items-center justify-between gap-2 px-4 py-3"><Link href={BASE+"/inbox"} onClick={()=>setOpen(false)} className="text-xs font-semibold text-[#68727e] hover:underline">{t("Inbox")}</Link><button type="button" disabled={busy||!data.items.length} onClick={()=>void change("clear-all")} className="text-xs font-bold text-[#b3353b] hover:underline disabled:opacity-40">{t("Clear all")}</button></footer>
    </section>}
  </div>;
}
