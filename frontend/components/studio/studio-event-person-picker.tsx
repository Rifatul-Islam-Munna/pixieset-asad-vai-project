"use client";

import { useEffect, useState } from "react";
import { Link2, Search, X } from "lucide-react";
import { studioList, studioMatchContacts, studioCreate, type StudioRecord, type StudioEventPerson } from "@/actions/studio";
import { useStudioLanguage } from "./studio-language-provider";
import { confirmAction } from "@/lib/app-dialog";
import { toast } from "sonner";
const normalizeEmail=(v:string)=>v.trim().toLowerCase();
const normalizePhone=(v:string)=>v.replace(/\D/g,"");
const field="h-9 w-full rounded border border-[#dfe2e7] bg-white px-3 text-sm outline-none focus:border-[#6337d8]";
function toPerson(person:StudioEventPerson,contact:StudioRecord):StudioEventPerson {
  const names=contact.title.trim().split(/\s+/);
  const d=contact.details||{};
  return {...person, contactId:contact._id, firstName:String(d.firstName||names[0]||""), lastName:String(d.lastName||names.slice(1).join(" ")), email:contact.email||"", mobile:contact.phone||"", phone:String(d.phone||""), address:String(d.address||""), number:String(d.number||""), postcode:String(d.postcode||""), city:String(d.city||"")};
}
export function StudioEventPersonPicker({person,onSelect}:{person:StudioEventPerson;onSelect:(person:StudioEventPerson)=>void}) {
  const {t}=useStudioLanguage();
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const [results,setResults]=useState<StudioRecord[]>([]);
  const [matches,setMatches]=useState<StudioRecord[]>([]);
  const [loading,setLoading]=useState(false);
  const [creating,setCreating]=useState(false);
  const [error,setError]=useState("");
  const email=normalizeEmail(person.email);
  const phone=normalizePhone(person.mobile||person.phone);
  const rawPhone=(person.mobile||person.phone).trim();
  useEffect(()=>{
    let live=true;
    if(person.contactId){setMatches([]);return;}
    const terms=[...(email.includes("@")?[email]:[]),...(phone.length>=7?[rawPhone,...(phone!==rawPhone?[phone]:[])]:[])];
    if(!terms.length){setMatches([]);return;}
    const timer=setTimeout(()=>{void studioMatchContacts(email,rawPhone).then(found=>{if(live)setMatches(found);}).catch(()=>{if(live)setMatches([]);});},350);
    return()=>{live=false;clearTimeout(timer);};
  },[email,phone,rawPhone,person.contactId]);
  useEffect(()=>{
    let live=true;const term=query.trim();
    if(!open||term.length<2){setResults([]);setLoading(false);return;}
    setLoading(true);setError("");
    const timer=setTimeout(()=>void studioList("contacts",{search:term,limit:20}).then(page=>{if(live)setResults(page.items);}).catch(e=>{if(live){setResults([]);setError(e instanceof Error?e.message:"Could not load contacts");}}).finally(()=>{if(live)setLoading(false);}),250);
    return()=>{live=false;clearTimeout(timer);};
  },[open,query]);
  const select=(contact:StudioRecord)=>{onSelect(toPerson(person,contact));setOpen(false);setQuery("");setMatches([]);};
  const createContact=async()=>{
    if(creating)return;
    setCreating(true);
    try{
      const existing=await studioMatchContacts(person.email,person.mobile||person.phone);
      if(existing.length){
        setMatches(existing);
        if(!(await confirmAction("A contact with this email or phone already exists. Create a separate contact anyway?",t)))return;
      }
      const record=await studioCreate("contacts",{title:[person.firstName,person.lastName].filter(Boolean).join(" ").trim(),email:person.email,phone:person.mobile||person.phone,status:"client",type:"client",details:{firstName:person.firstName,lastName:person.lastName,address:person.address,number:person.number,postcode:person.postcode,city:person.city}});
      onSelect({...person,contactId:record._id});setMatches([]);toast.success(t("Contact created"));
    }catch(e){toast.error(t(e instanceof Error?e.message:"Could not save contact"));}finally{setCreating(false);}
  };
  return <div className="space-y-2">
    {person.contactId&&<p className="flex items-center gap-2 text-xs font-medium text-[#39786e]"><Link2 className="size-4"/>{t("Linked to existing contact")}<button type="button" className="ml-auto text-[#777] underline" onClick={()=>onSelect({...person,contactId:undefined})}>{t("Unlink")}</button></p>}
    {!person.contactId&&matches.length>0&&<div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">{t("Possible duplicate contact")}</p><p className="text-xs text-amber-900">{t("This email or phone matches an existing contact. Select it to reuse the record, or keep the current person details.")}</p>{matches.map(c=><button key={c._id} type="button" className="block w-full rounded border border-amber-200 bg-white p-2 text-left text-xs" onClick={()=>{onSelect({...person,contactId:c._id});setMatches([]);setOpen(false);}}><strong>{c.title}</strong><span className="ml-2 text-[#68727e]">{c.email||c.phone}</span><span className="float-right text-[#39786e]">{t("Use contact")}</span></button>)}</div>}
    <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="inline-flex items-center gap-2 rounded border bg-white px-3 py-2 text-xs font-medium"><Search className="size-3.5"/>{t("Find existing contact")}{open&&<X className="size-3.5"/>}</button>
    {!person.contactId&&<button type="button" className="ml-2 inline-flex items-center rounded border bg-white px-3 py-2 text-xs font-medium disabled:opacity-40" disabled={creating||!person.firstName.trim()||!((person.email||"").trim()||(person.mobile||person.phone).trim())} onClick={()=>void createContact()}>{t(creating?"Saving…":"Create contact")}</button>}
    {open&&<div className="space-y-2 rounded border bg-[#f8f9fa] p-3">
      <input className={field} aria-label={t("Search contacts")} placeholder={t("Search by name, email or phone")} value={query} onChange={e=>setQuery(e.target.value)}/>
      {error&&<p role="alert" className="text-xs text-red-600">{t(error)}</p>}
      {loading?<p className="text-xs text-[#68727e]">{t("Loading...")}</p>:query.trim().length>=2&&!results.length&&!error?<p className="text-xs text-[#68727e]">{t("No contacts found.")}</p>:results.map(c=><button key={c._id} type="button" onClick={()=>select(c)} className="block w-full rounded border bg-white p-2 text-left text-xs hover:bg-[#edf3f4]"><strong>{c.title}</strong><span className="ml-2 text-[#68727e]">{[c.email,c.phone].filter(Boolean).join(" · ")}</span></button>)}
    </div>}
  </div>;
}
