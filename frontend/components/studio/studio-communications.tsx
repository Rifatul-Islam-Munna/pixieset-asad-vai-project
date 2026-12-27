"use client";
import { useCallback,useEffect,useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Phone, Plus, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { studioCreate,studioUpdate,studioDelete,studioList,studioGetWorkflowOptions,type StudioRecord,type StudioList } from "@/actions/studio";
import { useStudioLanguage } from "./studio-language-provider";
import { EVENT_TYPES,eventTypeLabel,localDay } from "./studio-event-workflow";
import { confirmAction } from "@/lib/app-dialog";
const BASE="/dashboard/studio-management";
const input="h-10 w-full rounded border border-[#dfe2e7] bg-white px-3 text-sm outline-none focus:border-[#6337d8]";
const button="inline-flex h-9 items-center justify-center gap-2 rounded border border-[#dfe2e7] bg-white px-3 text-xs font-semibold hover:bg-[#f3f5f6] disabled:opacity-40";
const primary=button+" !border-[#6337d8] !bg-[#6337d8] !text-white hover:!bg-[#5124bf]";
const dayAfter=(date:string)=>{const d=new Date(date+"T12:00:00");d.setDate(d.getDate()+1);return localDay(d);};
type Range="all"|"today"|"week"|"month"|"year"|"custom";
function getRange(range:Range,from:string,to:string){
  const now=new Date(),today=localDay(now);
  if(range==="all")return {};
  if(range==="custom")return {from:from?new Date(from+"T00:00:00").toISOString():undefined,to:to?new Date(dayAfter(to)+"T00:00:00").toISOString():undefined};
  let start=today,end=dayAfter(today);
  if(range==="week"){const d=new Date(now);d.setDate(d.getDate()-6);start=localDay(d);}
  if(range==="month"){start=localDay(new Date(now.getFullYear(),now.getMonth(),1));end=localDay(new Date(now.getFullYear(),now.getMonth()+1,1));}
  if(range==="year"){start=localDay(new Date(now.getFullYear(),0,1));end=localDay(new Date(now.getFullYear()+1,0,1));}
  return {from:new Date(start+"T00:00:00").toISOString(),to:new Date(end+"T00:00:00").toISOString()};
}
export function StudioCommunicationsPage({contacts,initialNew=false}:{contacts:StudioRecord[];initialNew?:boolean}){
  const {t,locale}=useStudioLanguage();
  const [range,setRange]=useState<Range>("month");
  const [from,setFrom]=useState(""),[to,setTo]=useState("");
  const [query,setQuery]=useState(""),[search,setSearch]=useState("");
  const [status,setStatus]=useState(""),[sort,setSort]=useState<"newest"|"oldest">("newest");
  const [page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [data,setData]=useState<StudioList|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
  const [editing,setEditing]=useState<StudioRecord|"new"|null>(initialNew?"new":null);
  const refresh=()=>setRevision(v=>v+1);
  useEffect(()=>{
    let active=true;setLoading(true);setError("");
    studioList("communications",{...getRange(range,from,to),search,status,sort,page,limit:20}).then(result=>{if(active)setData(result);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not load communications");}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[range,from,to,search,status,sort,page,revision]);
  const remove=async(item:StudioRecord)=>{if(!await confirmAction("Delete this communication?",t))return;try{await studioDelete("communications",item._id);refresh();}catch(e){toast.error(t(e instanceof Error?e.message:"Could not delete communication"));}};
  const ranges:[Range,string][]=[["all","All"],["today","Today"],["week","Last 7 days"],["month","This month"],["year","This year"],["custom","Custom date range"]];
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">{t("Communications")}</h1><p className="mt-1 text-xs text-[#68727e]">{t("Track inquiries, conversations and their next steps.")}</p></div><button type="button" className={primary} onClick={()=>setEditing("new")}><Plus className="size-4"/>{t("New Communication")}</button></div>
    <div className="rounded-md border border-[#e1e4e8] bg-white p-4">
      <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setSearch(query.trim());setPage(1);}}><input className={input} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t("Search communications by title or name")} aria-label={t("Search communications")}/><button type="submit" className={primary}><Search className="size-4"/>{t("Search")}</button></form>
      <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs text-[#68727e]">{t("Period")}</span>{ranges.map(([id,label])=><button type="button" key={id} aria-pressed={range===id} className={range===id?primary:button} onClick={()=>{setRange(id);setPage(1);}}>{t(label)}</button>)}</div>
      {range==="custom"&&<div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="space-y-1 text-xs">{t("From")}<input type="date" className={input} value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label><label className="space-y-1 text-xs">{t("To")}<input type="date" min={from||undefined} className={input} value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label></div>}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2"><select aria-label={t("Filter by status")} className={input+" max-w-44"} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>{[["","All statuses"],["open","Open"],["follow-up","Follow up"],["closed","Closed"]].map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select><select aria-label={t("Sort")} className={input+" max-w-44"} value={sort} onChange={e=>{setSort(e.target.value as typeof sort);setPage(1);}}><option value="newest">{t("Newest first")}</option><option value="oldest">{t("Oldest first")}</option></select></div>
    <div className="overflow-hidden rounded-md border border-[#e1e4e8] bg-white" aria-busy={loading}>
      {error?<div role="alert" className="p-5 text-sm text-red-700">{t(error)} <button type="button" className={button} onClick={refresh}>{t("Retry")}</button></div>:loading?<p className="p-8 text-center text-xs text-[#68727e]">{t("Loading...")}</p>:data?.items.length?<div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-[#f3f5f6] text-[#68727e]"><tr>{["Date","Title","Client","Contact method","Status","Actions"].map(label=><th key={label} className="px-3 py-3 font-semibold">{t(label)}</th>)}</tr></thead><tbody className="divide-y">{data.items.map(item=><tr key={item._id}><td className="whitespace-nowrap px-3 py-3">{new Date(item.date||item.createdAt).toLocaleString(locale,{dateStyle:"short",timeStyle:"short"})}</td><td className="px-3 py-3"><button type="button" className="text-left font-semibold hover:underline" onClick={()=>setEditing(item)}>{item.title}</button>{item.details?.eventType&&<p className="mt-1 text-[#68727e]">{t(eventTypeLabel(item.details.eventType))}</p>}</td><td className="px-3 py-3">{contacts.find(c=>c._id===item.contactId)?.title||item.details?.clientName||"—"}</td><td className="px-3 py-3">{item.details?.contactMethod?t(String(item.details.contactMethod)):"—"}</td><td className="px-3 py-3"><span className="rounded bg-[#eef2f3] px-2 py-1">{t(item.status==="follow-up"?"Follow up":item.status==="closed"?"Closed":"Open")}</span></td><td className="px-3 py-3"><div className="flex items-center gap-2"><Link href={BASE+"/appointments?communicationId="+encodeURIComponent(item._id)} className={button}><CalendarDays className="size-3.5"/>{t("New Appointment")}</Link><button type="button" aria-label={t("Delete")} className="p-2 text-[#a54448]" onClick={()=>void remove(item)}><Trash2 className="size-4"/></button></div></td></tr>)}</tbody></table></div>:<div className="p-12 text-center text-[#68727e]"><Phone className="mx-auto mb-3 size-7 opacity-40"/><p className="text-sm">{t("No communications found.")}</p></div>}
      {Boolean(data&&data.total>20)&&<footer className="flex items-center justify-between border-t p-3 text-xs"><button type="button" className={button} disabled={loading||page<=1} onClick={()=>setPage(v=>v-1)}><ChevronLeft className="size-4"/>{t("Previous")}</button><span>{page} / {Math.ceil(data!.total/20)}</span><button type="button" className={button} disabled={loading||page>=Math.ceil(data!.total/20)} onClick={()=>setPage(v=>v+1)}>{t("Next")}<ChevronRight className="size-4"/></button></footer>}
    </div>
    {editing&&<CommunicationEditor key={editing==="new"?"new":editing._id} initial={editing==="new"?null:editing} contacts={contacts} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);refresh();}}/>}
  </section>;
}
function CommunicationEditor({initial,contacts,onClose,onSaved}:{initial:StudioRecord|null;contacts:StudioRecord[];onClose:()=>void;onSaved:()=>void}){
  const {t}=useStudioLanguage();
  const now=initial?.date?new Date(initial.date):new Date();
  const [title,setTitle]=useState(initial?.title||"");
  const [contactId,setContactId]=useState(initial?.contactId||"");
  const [clientName,setClientName]=useState(String(initial?.details?.clientName||""));
  const [email,setEmail]=useState(initial?.email||"");
  const [phone,setPhone]=useState(initial?.phone||"");
  const [day,setDay]=useState(localDay(now)),[time,setTime]=useState(String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0"));
  const [method,setMethod]=useState(String(initial?.details?.contactMethod||""));
  const [eventType,setEventType]=useState(String(initial?.details?.eventType||""));
  const [eventDate,setEventDate]=useState(String(initial?.details?.eventDate||""));
  const [status,setStatus]=useState(initial?.status||"open"),[notes,setNotes]=useState(initial?.description||"");
  const [methods,setMethods]=useState(["Phone","Email","Walk-in","Website","Social media","Referral","Instagram","Facebook","Friend / acquaintance"]);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{let active=true;void studioGetWorkflowOptions().then(o=>{if(active)setMethods([...new Set([...o.contactMethods,...methods])]);}).catch(()=>{});return()=>{active=false;};},[]);
  const save=async()=>{setBusy(true);setError("");try{const payload={title:title.trim(),contactId,email,phone,status,date:new Date(day+"T"+time).toISOString(),description:notes,details:{clientName,contactMethod:method,eventType,eventDate}};if(initial)await studioUpdate("communications",initial._id,payload);else await studioCreate("communications",payload);onSaved();toast.success(t("Communication saved"));}catch(e){setError(e instanceof Error?e.message:"Could not save communication");}finally{setBusy(false);}};
  const fields=[["Client name",clientName,setClientName,"text"],["Email",email,setEmail,"email"],["Phone",phone,setPhone,"tel"],["Date",day,setDay,"date"],["Time",time,setTime,"time"],["Intended event date",eventDate,setEventDate,"date"]] as const;
  return <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:py-8" role="dialog" aria-modal="true" aria-label={t(initial?"Edit communication":"New Communication")}>
    <form onSubmit={e=>{e.preventDefault();void save();}} className="w-full max-w-2xl overflow-hidden rounded-md bg-white shadow-xl"><header className="flex items-center justify-between bg-[#19232e] px-5 py-3 text-white"><h2 className="font-semibold">{t(initial?"Edit communication":"New Communication")}</h2><button type="button" aria-label={t("Close")} onClick={onClose}><X className="size-4"/></button></header>
    <div className="grid gap-4 p-5 sm:grid-cols-2">
      <label className="space-y-1 text-xs font-semibold sm:col-span-2">{t("Title")} *<input required maxLength={220} className={input} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="space-y-1 text-xs font-semibold sm:col-span-2">{t("Client / contact")}<select className={input} value={contactId} onChange={e=>{const c=contacts.find(x=>x._id===e.target.value);setContactId(e.target.value);if(c){setClientName(c.title);setEmail(c.email||"");setPhone(c.phone||"");}}}><option value="">{t("No linked contact")}</option>{contacts.map(c=><option key={c._id} value={c._id}>{c.title}</option>)}</select></label>
      {fields.map(([label,value,set,type])=><label key={label} className="space-y-1 text-xs font-semibold">{t(label)}<input type={type} className={input} value={value} required={label==="Date"||label==="Time"} onChange={e=>set(e.target.value)}/></label>)}
      <label className="space-y-1 text-xs font-semibold">{t("Contact method")}<input list="studio-communication-methods" className={input} value={method} maxLength={80} onChange={e=>setMethod(e.target.value)}/><datalist id="studio-communication-methods">{methods.map(m=><option key={m} value={m}>{t(m)}</option>)}</datalist></label>
      <label className="space-y-1 text-xs font-semibold">{t("Event type")}<select className={input} value={eventType} onChange={e=>setEventType(e.target.value)}><option value="">{t("Other")}</option>{eventType&&!EVENT_TYPES.some(([v])=>v===eventType)&&<option value={eventType}>{t(eventType)}</option>}{EVENT_TYPES.map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select></label>
      <label className="space-y-1 text-xs font-semibold">{t("Status")}<select className={input} value={status} onChange={e=>setStatus(e.target.value)}>{[["open","Open"],["follow-up","Follow up"],["closed","Closed"]].map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select></label>
      <label className="space-y-1 text-xs font-semibold sm:col-span-2">{t("Notes")}<textarea rows={4} maxLength={12000} className={input+" h-auto py-2"} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    </div>{error&&<p role="alert" className="mx-5 mb-4 text-xs text-red-700">{t(error)}</p>}<footer className="flex justify-end gap-2 border-t p-4"><button type="button" className={button} onClick={onClose}>{t("Cancel")}</button><button type="submit" disabled={busy||!title.trim()||!day||!time} className={primary}>{t(busy?"Saving…":"Save")}</button></footer></form>
  </div>;
}
