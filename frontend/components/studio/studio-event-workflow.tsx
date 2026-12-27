"use client";
import { useStudioLanguage } from "./studio-language-provider";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Check, ChevronLeft, ChevronRight, ListChecks, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { confirmAction } from "@/lib/app-dialog";
import {
  studioCreateBookingCoworker, studioUpdateBookingCoworker, studioNotifyTaskAssignment, studioGetWorkflowOptions, studioUpdateWorkflowOptions, studioGetWorkflowReport, studioCreate, studioDelete, studioList, studioUpdate, studioListBookingEvents,
  type StudioClientPayment, type StudioEventDetails, type StudioEventPerson, type StudioEventLocation,
  type StudioRecord, type StudioSession, type StudioSessionList, type StudioWorkflowOptions, type StudioWorkflowReport, type StudioSessionType, type StudioCoworker,
} from "@/actions/studio";
import { toast } from "sonner";
import { StudioEventPersonPicker } from "./studio-event-person-picker";
import { StudioVenuePicker } from "./studio-venue-picker";
import { EVENT_TYPES, suggestedEventPeopleRoles, moveStudioEventPerson } from "@/lib/studio-event-people";

const INPUT = "min-h-10 w-full rounded-sm border border-[#e7e5eb] bg-white px-3 py-2 text-sm outline-none focus:border-[#6337d8]";
const OUT = "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-[#e6e3ea] bg-white px-3 text-xs font-semibold hover:bg-[#f8f7fa] disabled:opacity-50";
const BTN = "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm bg-[#6337d8] px-4 text-xs font-semibold text-white hover:bg-[#5124bf] disabled:opacity-50";
export { EVENT_TYPES } from "@/lib/studio-event-people";
export function eventTypeLabel(value?:string) {
  return EVENT_TYPES.find(([id]) => id === value)?.[1] || value || "Other";
}
export function localDay(date = new Date()) {
  return date.getFullYear() + "-" + String(date.getMonth()+1).padStart(2,"0") + "-" + String(date.getDate()).padStart(2,"0");
}
export function emptyEventDetails(): StudioEventDetails {
  return { bookingDate:"", intendedEventDate:"", contactMethod:"", meetingMethod:"", additionalInformation:"", people:[], locations:[], notes:[] };
}
const emptyPerson = (role:string):StudioEventPerson => ({ id:crypto.randomUUID(), role,firstName:"",lastName:"",mobile:"",phone:"",email:"",address:"",number:"",postcode:"",city:"" });
const emptyLocation = (role:string):StudioEventLocation => ({ role,name:"",address:"",city:"",area:"",mapsUrl:"" });
function Field({ label, children }: {label:string;children:ReactNode}) {
  const {t:__studioT}=useStudioLanguage();
  return <label className="block min-w-0 space-y-2 text-xs font-semibold text-[#514b59]">{__studioT(label)}{children}</label>;
}
function TextField({ label, value, onChange, type="text", maxLength=240 }: {label:string;value:string;onChange:(v:string)=>void;type?:string;maxLength?:number}) {
  return <Field label={label}><input className={INPUT} type={type} step={type==="number"?"0.01":undefined} value={value} maxLength={maxLength} onChange={e=>onChange(e.target.value)}/></Field>;
}
export function StudioEventTypeSelect({value,onChange}:{value:string;onChange:(value:string)=>void}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const known=EVENT_TYPES.some(([id])=>id===value);
  return <div className="space-y-2"><select aria-label={__studioT("Event type")} className={INPUT} value={known?value:value?"custom":""} onChange={e=>onChange(e.target.value==="custom"?"Custom":e.target.value)}>
    <option value="">{__studioT("Select event type")}</option>{EVENT_TYPES.map(([id,label])=><option key={id} value={id}>{__studioT(label)}</option>)}<option value="custom">{__studioT("Custom type")}</option>
  </select>{!known&&value!==""&&<input aria-label={__studioT("Custom event type")} className={INPUT} maxLength={100} value={value} onChange={e=>onChange(e.target.value)}/>}</div>;
}
export function StudioMethodSelect({kind,value,onChange}:{kind:keyof StudioWorkflowOptions;value:string;onChange:(v:string)=>void}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [options,setOptions]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [managing,setManaging]=useState(false);
  const [draft,setDraft]=useState("");
  const [editingOption,setEditingOption]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const load=async()=>{setLoading(true);setError("");try{setOptions((await studioGetWorkflowOptions())[kind]);}catch(e){setError(e instanceof Error?e.message:"Could not load methods");}finally{setLoading(false);}};
  useEffect(()=>{let active=true;void studioGetWorkflowOptions().then(data=>{if(active)setOptions(data[kind]);}).catch(()=>{if(active)setError("Could not load methods");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[kind]);
  const update=async(next:string[])=>{setBusy(true);setError("");try{const result=await studioUpdateWorkflowOptions({[kind]:next});setOptions(result[kind]);setDraft("");setEditingOption(null);}catch(e){setError(e instanceof Error?e.message:"Could not save methods");}finally{setBusy(false);}};
  const label=kind==="taskRoles"?"Task service *":kind==="contactMethods"?"Contact method":"Way of meeting";
  return <div className="space-y-2">
    <div className="flex items-center justify-between"><span className="text-xs font-semibold text-[#514b59]">{__studioT(label)}</span><button type="button" className="text-xs font-semibold text-[#6337d8]" onClick={()=>{setManaging(v=>!v);if(error)void load();}}>{__studioT("Manage")}</button></div>
    <select aria-label={__studioT(label)} className={INPUT} value={value} onChange={e=>onChange(e.target.value)} disabled={loading}><option value="">{loading?__studioT("Loading methods"):kind==="taskRoles"?__studioT("Choose a role"):__studioT("Select method")}</option>{Array.from(new Set([...options,...(value?[value]:[])])).map(option=><option key={option} value={option}>{__studioT(option)}</option>)}</select>
    {managing&&<div className="space-y-3 rounded border bg-[#faf9fc] p-3">
      <p className="text-xs font-medium text-[#777]">{__studioT("Saved for this studio. Removing an option does not erase past records.")}</p>
      <div className="flex gap-2"><input className={INPUT} maxLength={80} value={draft} onChange={e=>setDraft(e.target.value)} placeholder={__studioT("New method")}/><button type="button" className={BTN} disabled={busy||loading||!draft.trim()||options.some(x=>x!==editingOption&&x.toLowerCase()===draft.trim().toLowerCase())} onClick={()=>void update(editingOption?options.map(x=>x===editingOption?draft.trim():x):[...options,draft.trim()])}><Plus className="size-4"/>{__studioT(editingOption?"Save":"Add")}</button></div>
      {options.map(option=><div key={option} className="flex items-center justify-between gap-2 border-b pb-2 text-xs"><span className="flex-1">{__studioT(option)}</span><button type="button" className="p-1 text-xs font-semibold text-[#6337d8]" disabled={busy} onClick={()=>{setEditingOption(option);setDraft(option);}}>{__studioT("Edit")}</button><button type="button" className="p-1 text-[#999] hover:text-red-600" disabled={busy||loading} aria-label={"Remove "+option} onClick={()=>void update(options.filter(x=>x!==option))}><Trash2 className="size-4"/></button></div>)}
      <button type="button" className={OUT} onClick={()=>setManaging(false)}>{__studioT("Close")}</button>
    </div>}
    {error&&<p role="alert" className="text-xs text-red-600">{__studioT(error)}</p>}
  </div>;
}

export function StudioEventMainFields({details,onChange,appointment,eventType,section="main",includeLocations=true,includeScheduleFields=true}:{details:StudioEventDetails;onChange:(value:StudioEventDetails)=>void;appointment:boolean;eventType:string;section?:"main"|"people"|"locations";includeLocations?:boolean;includeScheduleFields?:boolean}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const patch=(value:Partial<StudioEventDetails>)=>onChange({...details,...value});
  const roles=suggestedEventPeopleRoles(eventType);
  const primaryRoles=roles.filter(role=>["Groom","Bride","Child","Parent / Guardian"].includes(role));
  const people=[...details.people,...primaryRoles.filter(role=>!details.people.some(p=>p.role===role)).slice(0,Math.max(0,30-details.people.length)).map(role=>({...emptyPerson(role),id:"preset-"+role}))];
  const addPerson=(role:string)=>{if(people.length<30)patch({people:[...people,emptyPerson(role)]});};
  const primaryLocations=["wedding","civil-wedding","wedding-baptism","baptism"].includes(eventType)?["Event Center","Church"]:[];
  const locations=[...details.locations,...primaryLocations.filter(role=>!details.locations.some(l=>l.role===role)).slice(0,Math.max(0,20-details.locations.length)).map(emptyLocation)];
  const addLocation=(role:string)=>patch({locations:[...locations,emptyLocation(role)]});
  const personChange=(index:number,key:keyof StudioEventPerson,value:string)=>patch({people:people.map((p,i)=>i===index?{...p,...(key!=="role"?{contactId:undefined}:{}),[key]:value}:p)});
  const movePerson=(index:number,role:string)=>patch({people:moveStudioEventPerson(people,index,role)});
  const locationChange=(index:number,key:keyof StudioEventLocation,value:string)=>patch({locations:locations.map((p,i)=>i===index?{...p,[key]:value}:p)});
  return <div className="space-y-6">
    {section==="main"&&<div className="grid gap-4 border-t border-[#eeeaf1] pt-5 sm:grid-cols-2">
      {includeScheduleFields&&(appointment?<><TextField label={__studioT("Intended event date")} type="date" value={details.intendedEventDate} onChange={intendedEventDate=>patch({intendedEventDate})}/><TextField label={__studioT("Intended event period")} value={details.intendedPeriod||""} maxLength={160} onChange={intendedPeriod=>patch({intendedPeriod})}/></>:<TextField label={__studioT("Booking date")} type="date" value={details.bookingDate} onChange={bookingDate=>patch({bookingDate})}/>)}
      {appointment&&<StudioMethodSelect kind="meetingMethods" value={details.meetingMethod} onChange={meetingMethod=>patch({meetingMethod})}/>}
      <StudioMethodSelect kind="contactMethods" value={details.contactMethod} onChange={contactMethod=>patch({contactMethod})}/>
    </div>}
    <>
      {(section==="people"||(section==="main"&&!appointment))&&<section className="space-y-3 rounded border border-[#dfe2e7] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">{__studioT("People")}</h3><p className="mt-1 text-xs text-[#898391]">{__studioT("Choose a suggested role or add a person with any custom role. You can add multiple people with the same role.")}</p></div><button type="button" className={OUT} onClick={()=>addPerson("Other")} disabled={people.length>=30}><Plus className="size-4"/>{__studioT("Add person")}</button></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium text-[#898391]">{__studioT("Suggested roles for ")}{__studioT(eventTypeLabel(eventType))}</span><span className="text-xs text-[#898391]">{__studioT("{0}/30 people",[people.length])}</span></div>
        <div className="flex flex-wrap gap-2">{roles.filter(role=>!primaryRoles.includes(role)).map(role=><button type="button" key={role} className={OUT} disabled={people.length>=30} onClick={()=>addPerson(role)} aria-label={__studioT("Add {0}",[__studioT(role)])}><Plus className="size-3"/> {__studioT(role)}</button>)}</div>
        {people.map((person,index)=><details key={person.id||index} className="rounded-sm border border-[#eeeaf1] bg-white">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold">{__studioT(person.role||"Person")}{person.firstName||person.lastName?" - "+[person.firstName,person.lastName].filter(Boolean).join(" "):""}</summary>
          <div className="grid gap-3 border-t p-4 sm:grid-cols-2">
            {([["lastName","Surname"],["firstName","First name"],["mobile","Mobile"],["email","Email"]] as [keyof StudioEventPerson,string][]).map(([key,label])=><TextField key={key} label={label} value={person[key]??""} type={key==="email"?"email":key==="mobile"?"tel":"text"} onChange={v=>personChange(index,key,v)}/>)}
            <details className="sm:col-span-2 rounded border border-[#eeeaf1] p-3"><summary className="cursor-pointer text-xs font-semibold">{__studioT("More person details")}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{([["phone","Phone"],["address","Address"],["number","House number"],["postcode","Postal code"],["city","City"]] as [keyof StudioEventPerson,string][]).map(([key,label])=><TextField key={key} label={label} value={person[key]??""} onChange={v=>personChange(index,key,v)}/>)}<TextField label="Role" value={person.role} onChange={value=>personChange(index,"role",value)}/></div></details>
            <div className="sm:col-span-2"><StudioEventPersonPicker person={person} onSelect={selected=>patch({people:people.map((p,i)=>i===index?selected:p)})}/></div>
            <label className="block space-y-1 text-xs font-semibold text-[#514b59]">{__studioT("Move to role")}<select className={INPUT} value="" onChange={e=>movePerson(index,e.target.value)}><option value="">{__studioT("Choose a role")}</option>{[...new Set([...roles,...people.map(p=>p.role),"Other"])].filter(role=>role!==person.role).map(role=><option key={role} value={role}>{__studioT(role)}</option>)}</select></label>
            <button type="button" className="self-end justify-self-start text-xs font-semibold text-red-600" onClick={()=>patch({people:people.filter((_,i)=>i!==index)})}>{__studioT(primaryRoles.includes(person.role)?"Clear person":"Remove person")}</button>
          </div>
        </details>)}
      </section>}
      {(section==="locations"||(section==="main"&&!appointment&&includeLocations))&&<section className="space-y-3 rounded border border-[#dfe2e7] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{__studioT("Locations")}</h3><button type="button" className={OUT} onClick={()=>addLocation("Venue")} disabled={locations.length>=20}><Plus className="size-4"/>{__studioT("Add location")}</button></div>
        <div className="flex flex-wrap gap-2">{["Event Center","Church","Wedding venue","Party venue"].filter(role=>!locations.some(l=>l.role===role)).map(role=><button type="button" className={OUT} key={role} disabled={locations.length>=20} onClick={()=>addLocation(role)}><Plus className="size-3"/> {__studioT(role)}</button>)}</div>
        {locations.map((location,index)=><details key={index} className="rounded-sm border border-[#eeeaf1]"><summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{__studioT(location.role||"Location")}{location.name?" - "+location.name:""}</summary>
          <div className="grid gap-3 border-t p-4 sm:grid-cols-2"><div className="sm:col-span-2"><StudioVenuePicker location={location} onChange={selected=>patch({locations:locations.map((p,i)=>i===index?selected:p)})}/></div>{([["role","Location type"],["name","Name"],["address","Address"],["city","City"],["area","Area"],["mapsUrl","Google Maps link"]] as [keyof StudioEventLocation,string][]).map(([key,label])=><TextField key={key} label={label} value={location[key]??""} maxLength={key==="mapsUrl"?1000:240} type={key==="mapsUrl"?"url":"text"} onChange={v=>locationChange(index,key,v)}/>)}
            {(location.mapsUrl&&/^https?:\/\//i.test(location.mapsUrl)||location.address||location.name)&&<a className="text-xs font-semibold text-[#39786e] underline" target="_blank" rel="noopener noreferrer" href={location.mapsUrl&&/^https?:\/\//i.test(location.mapsUrl)?location.mapsUrl:"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent([location.name,location.address,location.city,location.area].filter(Boolean).join(", "))}>{__studioT("Open in Google Maps")}</a>}
            <button type="button" className="justify-self-start text-xs font-semibold text-red-600" onClick={()=>patch({locations:locations.filter((_,i)=>i!==index)})}>{__studioT(primaryLocations.includes(location.role)?"Clear location":"Remove location")}</button>
          </div></details>)}
      </section>}
      {section==="main"&&<Field label={__studioT("Additional information")}><textarea rows={4} className={INPUT} maxLength={4000} value={details.additionalInformation} onChange={e=>patch({additionalInformation:e.target.value})}/></Field>}
    </>
  </div>;
}

export function StudioEventNotes({details,onChange}:{details:StudioEventDetails;onChange:(value:StudioEventDetails)=>void}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [draft,setDraft]=useState("");
  return <section className="space-y-3 border-t pt-5">
    <h3 className="text-sm font-semibold">{__studioT("Notes history")}</h3>
    <div className="flex flex-col gap-2 sm:flex-row"><textarea rows={3} maxLength={2000} className={INPUT} value={draft} onChange={e=>setDraft(e.target.value)} placeholder={__studioT("Write a new note")}/><button type="button" className={BTN+" self-start"} disabled={!draft.trim()||details.notes.length>=100} onClick={()=>{onChange({...details,notes:[...details.notes,{id:crypto.randomUUID(),text:draft.trim(),createdAt:new Date().toISOString()}]});setDraft("");}}><Plus className="size-4"/>{__studioT("Add note")}</button></div>
    <p className="text-xs text-[#898391]">{__studioT("Notes are private and saved when you save the event.")}</p>
    {details.notes.slice().reverse().map((note,index)=><div key={note.id||index} className="border border-[#eeeaf1] p-3"><div className="flex justify-between gap-2"><span className="text-[11px] text-[#898391]">{note.createdAt?new Date(note.createdAt).toLocaleString(__studioLocale):__studioT("Note")}</span><button type="button" className="text-[#999] hover:text-red-600" aria-label={__studioT("Remove note")} onClick={()=>onChange({...details,notes:details.notes.filter(n=>n!==note)})}><Trash2 className="size-4"/></button></div><p className="mt-2 whitespace-pre-wrap break-words text-sm">{note.text}</p></div>)}
  </section>;
}

export function StudioEventPayments({payments,onChange,amount,currency,legacyPaid}:{payments:StudioClientPayment[]|undefined;onChange:(value:StudioClientPayment[])=>void;amount:number;currency:string;legacyPaid:number}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [draft,setDraft]=useState({amount:"",date:localDay(),status:"paid" as StudioClientPayment["status"],method:"",note:""});
  const [adding,setAdding]=useState(false);
  const paid=payments===undefined?legacyPaid:payments.filter(p=>p.status==="paid").reduce((sum,p)=>sum+Math.round(p.amount*100),0)/100;
  const balance=Math.round((amount-paid)*100)/100;
  const money=(value:number)=>currency+" "+value.toFixed(2);
  const add=()=>{
    const amount=Number(draft.amount);
    if(!Number.isFinite(amount)||amount<=0||amount>100000000||!draft.date)return;
    const existing=payments??(legacyPaid>0?[{id:crypto.randomUUID(),amount:legacyPaid,date:"",openingBalance:true,status:"paid" as const,method:"Previous balance",note:"Migrated from legacy event payment summary; original date not recorded"}]:[]);
    onChange([...existing,{...draft,amount:Math.round(amount*100)/100,id:crypto.randomUUID()}]);
    setDraft({amount:"",date:localDay(),status:"paid",method:"",note:""});setAdding(false);
  };
  return <div className="space-y-4">
    <div className="grid grid-cols-1 gap-3 rounded border border-[#eeeaf1] bg-[#faf9fc] p-4 sm:grid-cols-3">
      {[["Amount",amount],["Paid amount",paid],["Balance",balance]].map(([label,value])=><div key={label}><p className="text-xs text-[#898391]">{__studioT(label)}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(Number(value))}</p></div>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{__studioT("Payments")}</h3><button type="button" className={BTN} disabled={(payments?.length||0)>=100} onClick={()=>setAdding(v=>!v)}><Plus className="size-4"/>{__studioT("New payment")}</button></div>
    {payments===undefined&&legacyPaid>0&&<p className="text-xs text-[#898391]">{__studioT("Previous received total: ")}{money(legacyPaid)}{__studioT(". Adding a payment preserves this as an opening balance.")}</p>}
    {adding&&<div className="space-y-3 rounded border border-[#e7e5eb] bg-[#faf9fc] p-4">
      <div className="grid gap-3 sm:grid-cols-2"><TextField label={__studioT("Amount ({0})",[currency])} value={draft.amount} type="number" onChange={amount=>setDraft({...draft,amount})}/><TextField label={__studioT("Payment date")} value={draft.date} type="date" onChange={date=>setDraft({...draft,date})}/><Field label={__studioT("Status")}><select className={INPUT} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as StudioClientPayment["status"]})}><option value="paid">{__studioT("Paid")}</option><option value="pending">{__studioT("Pending")}</option><option value="cancelled">{__studioT("Cancelled")}</option></select></Field><TextField label={__studioT("Payment method")} value={draft.method} onChange={method=>setDraft({...draft,method})}/></div>
      <TextField label={__studioT("Note")} value={draft.note} maxLength={500} onChange={note=>setDraft({...draft,note})}/>
      <div className="flex justify-end gap-2"><button type="button" className={OUT} onClick={()=>setAdding(false)}>{__studioT("Cancel")}</button><button type="button" className={BTN} disabled={!Number.isFinite(Number(draft.amount))||Number(draft.amount)<=0||Number(draft.amount)>100000000||!draft.date} onClick={add}><Check className="size-4"/>{__studioT("Add payment")}</button></div>
    </div>}
    {payments?.length?<div className="divide-y rounded border border-[#eeeaf1]">{payments.map(payment=><div key={payment.id} className="flex flex-wrap items-center gap-3 p-3">
      <div className="min-w-[120px] flex-1"><p className="font-semibold text-sm">{money(payment.amount)}</p><p className="mt-1 text-xs text-[#898391]">{payment.openingBalance?__studioT("Date not recorded"):payment.date}{payment.method?" - "+payment.method:""}</p>{payment.note&&<p className="mt-1 text-xs break-words">{payment.note}</p>}</div>
      <select aria-label={__studioT("Payment status")} className={INPUT+" max-w-[130px]"} value={payment.status} onChange={e=>onChange(payments.map(p=>p.id===payment.id?{...p,status:e.target.value as StudioClientPayment["status"]}:p))}><option value="paid">{__studioT("Paid")}</option><option value="pending">{__studioT("Pending")}</option><option value="cancelled">{__studioT("Cancelled")}</option></select>
      <button type="button" className="p-2 text-[#999] hover:text-red-600" aria-label={__studioT("Remove payment")} onClick={async()=>{if(await confirmAction("Remove this payment record? This changes the recorded balance.", __studioT))onChange(payments.filter(p=>p.id!==payment.id));}}><Trash2 className="size-4"/></button>
    </div>)}</div>:<p className="text-xs text-[#898391]">{__studioT("No individual payments recorded.")}</p>}
    <p className="text-xs text-[#898391]">{__studioT("Only Paid records count toward the balance. Save the event to persist changes. This records payments; it does not charge or refund the client or create invoice transactions.")}</p>
  </div>;
}

export function StudioEventTasks({eventId,projectId,services,coworkers,eventStart,onCoworkerSaved}:{eventId?:string;projectId?:string;services:StudioSessionType[];coworkers:StudioCoworker[];eventStart?:string;onCoworkerSaved?:(person:StudioCoworker)=>void}) {
  const {t:__studioT,locale:__studioLocale,language}=useStudioLanguage();
  const [items,setItems]=useState<StudioRecord[]>([]);
  const [title,setTitle]=useState("");
  const [due,setDue]=useState("");
  const [priority,setPriority]=useState("medium");
  const [startDate,setStartDate]=useState("");
  const [startTime,setStartTime]=useState("");
  const [serviceId,setServiceId]=useState("");
  const [taskRole,setTaskRole]=useState("");
  const [coworkerEditor,setCoworkerEditor]=useState<{id?:string;name:string;email:string;phone:string;role:string}|null>(null);
  const [coworkerBusy,setCoworkerBusy]=useState(false);
  const [coworkerId,setCoworkerId]=useState("");
  const [description,setDescription]=useState("");
  const [editing,setEditing]=useState<string|null>(null);
  const [showForm,setShowForm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(Boolean(eventId));
  const [page,setPage]=useState(1);
  const [total,setTotal]=useState(0);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{if(!eventId)return;let live=true;setLoading(true);void studioList("todos",{eventId,page,limit:20}).then(r=>{if(live){setItems(r.items);setTotal(r.total);}}).catch(e=>{if(live)toast.error(__studioT(e instanceof Error?e.message:"Could not load event tasks"));}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[eventId,page,revision]);
  if(!eventId)return <p className="rounded border border-dashed p-5 text-sm text-[#898391]">{__studioT("Save the event first, then reopen it to manage tasks.")}</p>;
  const run=async(action:()=>Promise<unknown>)=>{setBusy(true);try{await action();setRevision(v=>v+1);}catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not save task"));}finally{setBusy(false);}};
  const reset=()=>{const start=eventStart?new Date(eventStart):null;const day=start&&Number.isFinite(start.getTime())?localDay(start):"";const time=start&&day?String(start.getHours()).padStart(2,"0")+":"+String(start.getMinutes()).padStart(2,"0"):"";setTitle("");setDue(day);setPriority("medium");setStartDate(day);setStartTime(time);setServiceId("");setTaskRole("");setCoworkerId("");setDescription("");setEditing(null);setShowForm(false);setCoworkerEditor(null);};
  const beginEdit=(task:StudioRecord)=>{setTitle(task.title);setDue(task.dueDate?.slice(0,10)||"");setPriority(String(task.details?.priority||"medium"));setStartDate(String(task.details?.startDate||""));setStartTime(String(task.details?.startTime||""));setServiceId(String(task.details?.serviceId||""));setTaskRole(String(task.details?.taskRole||""));setCoworkerId(String(task.details?.coworkerId||""));setDescription(task.description||"");setEditing(task._id);setShowForm(true);};
  return <div className="space-y-4">
    <div className="flex justify-between gap-2"><div><h3 className="text-sm font-semibold">{__studioT("Event tasks")}</h3><p className="mt-1 text-xs text-[#898391]">{__studioT("Tasks are saved immediately and also appear in your existing To-dos.")}</p></div><button type="button" className={OUT} disabled={busy} onClick={()=>{reset();setShowForm(true);}}><Plus className="size-4"/>{__studioT("New task")}</button></div>
    {showForm&&createPortal(<div className="fixed inset-0 z-[115] flex items-start justify-center overflow-y-auto bg-black/45 p-3 sm:p-8" role="dialog" aria-modal="true" aria-label={__studioT(editing?"Edit task":"New task")} onKeyDown={e=>{if(e.key==="Escape"&&!busy&&!coworkerBusy){e.stopPropagation();reset();}}}><section className="w-full max-w-lg overflow-hidden rounded-md border bg-white shadow-xl"><header className="flex items-center justify-between bg-[#19232e] px-4 py-3 text-sm font-semibold text-white"><h4><ListChecks className="mr-2 inline size-4 text-[#e3a245]"/>{__studioT(editing?"Edit task":"New task")}</h4><button type="button" disabled={busy||coworkerBusy} onClick={reset} aria-label={__studioT("Close")}><X className="size-4"/></button></header><div className="grid gap-3 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><TextField label={__studioT("Task name")} value={title} onChange={setTitle} maxLength={220}/></div>
      <TextField label={__studioT("Start date")} type="date" value={startDate} onChange={setStartDate}/>
      <TextField label={__studioT("Start time")} type="time" value={startTime} onChange={setStartTime}/>
      <div className="sm:col-span-2"><TextField label={__studioT("Due date")} type="date" value={due} onChange={setDue}/></div>
      <div className="sm:col-span-2 border-t pt-3 text-center text-[10px] font-semibold uppercase tracking-widest text-[#68727e]">{__studioT("Assignment")}</div>
      <div className="sm:col-span-2"><StudioMethodSelect kind="taskRoles" value={taskRole} onChange={setTaskRole}/></div>
      <div className="sm:col-span-2 space-y-2"><Field label={__studioT("Assigned collaborator")}><select className={INPUT} value={coworkerId} onChange={e=>setCoworkerId(e.target.value)}><option value="">{__studioT("Unassigned")}</option>{coworkerId&&!coworkers.some(c=>c._id===coworkerId&&c.active)&&<option value={coworkerId}>{__studioT("Unavailable collaborator")}</option>}{coworkers.filter(c=>c.active).map(c=><option key={c._id} value={c._id}>{c.name} · {__studioT(c.role)}</option>)}</select></Field>
      <div className="flex flex-wrap gap-2"><button type="button" className="text-xs font-semibold text-[#6337d8]" disabled={busy||coworkerBusy} onClick={()=>setCoworkerEditor({name:"",email:"",phone:"",role:taskRole||"Photographer"})}>{__studioT("Add collaborator")}</button>{coworkers.some(c=>c._id===coworkerId)&&<button type="button" className="text-xs font-semibold text-[#6337d8]" disabled={busy||coworkerBusy} onClick={()=>{const c=coworkers.find(c=>c._id===coworkerId);if(c)setCoworkerEditor({id:c._id,name:c.name,email:c.email||"",phone:c.phone||"",role:c.role});}}>{__studioT("Edit collaborator")}</button>}</div>
      {coworkerEditor&&<div className="space-y-3 rounded border bg-[#f5f6f7] p-3">{(["name","email","phone","role"] as const).map(key=><TextField key={key} label={key==="name"?"Name":key==="email"?"Email":key==="phone"?"Phone":"Role"} value={coworkerEditor[key]} type={key==="email"?"email":"text"} onChange={value=>setCoworkerEditor(current=>current?{...current,[key]:value}:null)}/>)}<div className="flex justify-end gap-2"><button type="button" className={OUT} disabled={coworkerBusy} onClick={()=>setCoworkerEditor(null)}>{__studioT("Cancel")}</button><button type="button" className={BTN} disabled={coworkerBusy||!coworkerEditor.name.trim()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(coworkerEditor.email.trim())} onClick={async()=>{setCoworkerBusy(true);try{const {id,...payload}=coworkerEditor;const saved=id?await studioUpdateBookingCoworker(id,payload):await studioCreateBookingCoworker(payload);onCoworkerSaved?.(saved);setCoworkerId(saved._id);setCoworkerEditor(null);toast.success(__studioT("Collaborator saved"));}catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not save collaborator"));}finally{setCoworkerBusy(false);}}}>{__studioT("Save")}</button></div></div>}
      </div>
      <details className="sm:col-span-2 rounded border p-3"><summary className="cursor-pointer text-xs font-semibold">{__studioT("Additional task settings")}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label={__studioT("Priority")}><select className={INPUT} value={priority} onChange={e=>setPriority(e.target.value)}>{["low","medium","high","urgent"].map(p=><option key={p} value={p}>{__studioT(p)}</option>)}</select></Field><Field label={__studioT("Booking service")}><select className={INPUT} value={serviceId} onChange={e=>setServiceId(e.target.value)}><option value="">{__studioT("No service assigned")}</option>{serviceId&&!services.some(s=>s._id===serviceId)&&<option value={serviceId}>{__studioT("Unavailable service")}</option>}{services.map(s=><option key={s._id} value={s._id}>{s.name}</option>)}</select></Field></div></details>
      <div className="sm:col-span-2"><Field label={__studioT("Description")}><textarea className={INPUT} maxLength={2000} rows={3} value={description} onChange={e=>setDescription(e.target.value)}/></Field></div>
      {startDate&&due&&due<startDate&&<p className="text-xs text-red-600 sm:col-span-2">{__studioT("Due date cannot be before the task start date.")}</p>}
      <p className="text-xs text-[#898391] sm:col-span-2">{__studioT("Task name, start date, start time, deadline and assignment role are required.")}</p>
      <p className="text-xs text-[#898391] sm:col-span-2">{__studioT("Saving a new or changed assignment automatically sends an email to the assigned collaborator.")}</p>
      <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className={OUT} disabled={busy} onClick={reset}>{__studioT("Cancel")}</button><button type="button" className={BTN} disabled={busy||coworkerBusy||Boolean(coworkerEditor)||!title.trim()||!startDate||!startTime||!due||!taskRole.trim()||Boolean(startDate&&due&&due<startDate)} onClick={()=>void run(async()=>{
        const payload={title:title.trim(),description:description.trim(),dueDate:due||null,projectId:projectId||"",details:{eventId,priority,startDate,startTime,serviceId,coworkerId,taskRole,assignmentLanguage:language}};
        const saved=editing?await studioUpdate("todos",editing,payload):await studioCreate("todos",{...payload,status:"todo"});
        window.dispatchEvent(new Event("studio-notifications-changed"));
        if(saved.assignmentNotification?.sent===true)toast.success(__studioT("Task assignment email sent"));
        else if(saved.assignmentNotification?.sent===false)toast.warning(__studioT("Task saved, but the assignment email could not be sent. Use Notify collaborator to retry."));
        reset();setPage(1);
      })}><Check className="size-4"/>{__studioT("Save")}</button></div>
    </div></section></div>,document.body)}
    {loading?<p className="text-xs text-[#898391]">{__studioT("Loading tasks...")}</p>:items.length?items.map(task=><div key={task._id} className="flex flex-wrap items-center gap-3 rounded border p-3">
      <div className="min-w-[140px] flex-1"><p className="text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-[#898391]">{task.dueDate?.slice(0,10)||__studioT("No due date")} - {__studioT(String(task.details?.priority||"medium"))}</p>{task.details?.startDate&&<p className="mt-1 text-xs text-[#898391]">{__studioT("Starts")}: {String(task.details.startDate)} {String(task.details.startTime||"")}</p>}{task.details?.taskRole&&<p className="mt-1 text-xs">{__studioT("Assignment role")}: {__studioT(String(task.details.taskRole))}</p>}{task.details?.serviceId&&<p className="mt-1 text-xs">{__studioT("Service")}: {services.find(s=>s._id===task.details.serviceId)?.name||__studioT("Unavailable service")}</p>}{task.details?.coworkerId&&<p className="mt-1 text-xs">{__studioT("Assigned collaborator")}: {coworkers.find(c=>c._id===task.details.coworkerId)?.name||__studioT("Unavailable collaborator")}</p>}{task.description&&<p className="mt-1 whitespace-pre-wrap text-xs">{task.description}</p>}</div><button type="button" className={OUT} disabled={busy} onClick={()=>beginEdit(task)}>{__studioT("Edit")}</button>{task.details?.coworkerId&&<button type="button" disabled={busy} className={OUT} onClick={async()=>{if(await confirmAction("Send this task assignment to the selected collaborator?",__studioT))void run(async()=>{await studioNotifyTaskAssignment(task._id);toast.success(__studioT("Task assignment email sent"));});}}>{__studioT("Notify collaborator")}</button>}
      <select aria-label={"Status for "+task.title} className={INPUT+" max-w-[140px]"} disabled={busy} value={task.status} onChange={e=>void run(()=>studioUpdate("todos",task._id,{status:e.target.value}))}><option value="todo">{__studioT("To do")}</option><option value="in-progress">{__studioT("In progress")}</option><option value="done">{__studioT("Completed")}</option></select>
      <button type="button" disabled={busy} aria-label={"Delete "+task.title} className="p-2 text-[#999] hover:text-red-600" onClick={async()=>{if(await confirmAction("Delete this task?", __studioT))void run(()=>studioDelete("todos",task._id));}}><Trash2 className="size-4"/></button>
    </div>):<p className="text-xs text-[#898391]">{__studioT("No tasks added.")}</p>}
    {total>20&&<div className="flex items-center justify-between text-xs"><button type="button" className={OUT} disabled={page<=1||loading} onClick={()=>setPage(p=>p-1)}>{__studioT("Previous")}</button><span>{__studioT("Page ")}{page}{__studioT("of ")}{Math.ceil(total/20)}</span><button type="button" className={OUT} disabled={page>=Math.ceil(total/20)||loading} onClick={()=>setPage(p=>p+1)}>{__studioT("Next")}</button></div>}
  </div>;
}

export function StudioEventDirectory({kind,workflow=false,revision,onNew,onOpen}:{kind:"booking"|"event";workflow?:boolean;revision:number;onNew:()=>void;onOpen:(id:string,convert?:boolean)=>void}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [page,setPage]=useState(1);
  const [data,setData]=useState<StudioSessionList|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const label=workflow?"Event Workflow":kind==="booking"?"Appointments":"Events";
  const reset=(fn:()=>void)=>{fn();setPage(1);};
  useEffect(()=>{let active=true;const timer=setTimeout(()=>{
    setLoading(true);setError("");
    let end:string|undefined;
    if(to){const date=new Date(to+"T00:00:00");date.setDate(date.getDate()+1);end=date.toISOString();}
    void studioListBookingEvents({kind,workflow,page,limit:20,search:search.trim(),status,from:from?new Date(from+"T00:00:00").toISOString():undefined,to:end}).then(result=>{if(active)setData(result);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not load records");}).finally(()=>{if(active)setLoading(false);});
  },200);return()=>{active=false;clearTimeout(timer);};},[kind,workflow,page,search,status,from,to,revision]);
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">{__studioT(label)}</h1><p className="mt-1 text-xs text-[#898391]">{workflow?__studioT("Track event status and task completion."):kind==="booking"?__studioT("Schedule meetings, review inquiries and create events from appointments."):__studioT("Manage booked events, people, venues and finances.")}</p></div><button type="button" className={BTN} onClick={onNew}><Plus className="size-4"/> {kind==="booking"?__studioT("New Appointment"):__studioT("New Event")}</button></div>
    <div className="grid gap-3 rounded border bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
      <TextField label={__studioT("Search")} value={search} onChange={v=>reset(()=>setSearch(v))}/>
      <Field label={__studioT("Status")}><select className={INPUT} value={status} onChange={e=>reset(()=>setStatus(e.target.value))}><option value="">{__studioT("All statuses")}</option>{["pending","awaiting-client","confirmed","in-progress","completed","cancelled"].map(s=><option key={s} value={s}>{__studioT(s.replace("-"," "))}</option>)}</select></Field>
      <TextField label={__studioT("From")} type="date" value={from} onChange={v=>reset(()=>setFrom(v))}/><TextField label={__studioT("To")} type="date" value={to} onChange={v=>reset(()=>setTo(v))}/>
    </div>
    {error&&<p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{__studioT(error)}</p>}
    <div className="overflow-x-auto rounded border bg-white"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b bg-[#faf9fc] text-xs text-[#777]"><tr>{["Name","Client","Date / time","Event type","Status",workflow?"Tasks":"Value","Actions"].map(h=><th className="px-4 py-3 font-semibold" key={h}>{__studioT(h)}</th>)}</tr></thead><tbody className="divide-y">
      {(data?.items||[]).map(event=><tr key={event._id}><td className="px-4 py-3 font-medium">{event.title}</td><td className="px-4 py-3">{event.clientName||"-"}</td><td className="px-4 py-3 text-xs">{new Date(event.startAt).toLocaleString(__studioLocale)}{kind==="booking"&&event.studioDetails?.intendedEventDate&&<p className="mt-1 text-[#777]">{__studioT("Event: ")}{event.studioDetails.intendedEventDate}</p>}</td><td className="px-4 py-3">{__studioT(eventTypeLabel(event.eventType))}</td><td className="px-4 py-3 capitalize">{__studioT(event.status.replace("-"," "))}</td><td className="px-4 py-3">{workflow?<div className="min-w-[90px]"><p className="text-xs">{event.taskProgress?.done||0} / {event.taskProgress?.total||0}</p><div className="mt-1 h-1.5 bg-[#eeeaf1]"><div className="h-full bg-[#6337d8]" style={{width:((event.taskProgress?.done||0)/Math.max(1,event.taskProgress?.total||0)*100)+"%"}}/></div></div>:(event.currency||"EUR")+" "+Number(event.amount||0).toFixed(2)}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-2"><button type="button" className={OUT} onClick={()=>onOpen(event._id)}>{__studioT("Open")}</button>{kind==="booking"&&event.status!=="cancelled"&&<button type="button" className={OUT} onClick={()=>onOpen(event._id,true)}>{__studioT("Create event")}</button>}</div></td></tr>)}
      {!data?.items.length&&<tr><td colSpan={7} className="p-10 text-center text-[#898391]">{loading?__studioT("Loading..."):__studioT("No records found.")}</td></tr>}
    </tbody></table></div>
    <div className="flex items-center justify-between gap-3 text-xs text-[#777]"><span>{loading?__studioT("Updating..."):(data?.total||0)+" records"}</span><div className="flex items-center gap-2"><button type="button" className={OUT} disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}><ChevronLeft className="size-4"/>{__studioT("Previous")}</button><span>{__studioT("Page ")}{page}</span><button type="button" className={OUT} disabled={loading||page*20>=(data?.total||0)} onClick={()=>setPage(p=>p+1)}>{__studioT("Next ")}<ChevronRight className="size-4"/></button></div></div>
  </div>;
}

export function StudioEventReport() {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [report,setReport]=useState<StudioWorkflowReport|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{let live=true;void studioGetWorkflowReport().then(data=>{if(live)setReport(data);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not load event report");});return()=>{live=false;};},[]);
  return <section className="mt-10 space-y-4 rounded border border-[#eae8ee] bg-white p-5 sm:p-7">
    <div><h2 className="text-lg font-semibold">{__studioT("Event and client report")}</h2><p className="mt-1 text-xs text-[#898391]">{__studioT("All-time confirmed and completed events. Booked value is separate from invoice revenue; repeat clients count only linked contacts.")}</p></div>
    {error?<p className="text-sm text-red-600">{__studioT(error)}</p>:!report?<p className="text-sm text-[#898391]">{__studioT("Loading event report...")}</p>:<>
      <div className="grid gap-3 sm:grid-cols-2">{[["Linked clients",report.linkedClients],["Returning clients",report.returningClients]].map(([label,value])=><div className="rounded border bg-[#faf9fc] p-4" key={label}><p className="text-xs text-[#898391]">{__studioT(label)}</p><p className="mt-1 text-2xl font-semibold">{value}</p></div>)}</div>
      <h3 className="text-sm font-semibold">{__studioT("Event types")}</h3><div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-sm"><thead className="border-b text-xs text-[#898391]"><tr>{["Type","Events","Completed","Booked value"].map(label=><th className="p-2" key={label}>{__studioT(label)}</th>)}</tr></thead><tbody className="divide-y">{report.types.map(row=><tr key={row.eventType+"-"+row.currency}><td className="p-2">{__studioT(eventTypeLabel(row.eventType))}</td><td className="p-2">{row.events}</td><td className="p-2">{row.completed}</td><td className="p-2">{row.currency} {row.bookedValue.toFixed(2)}</td></tr>)}</tbody></table>{!report.types.length&&<p className="p-3 text-xs text-[#898391]">{__studioT("No confirmed events yet.")}</p>}</div>
      <h3 className="text-sm font-semibold">{__studioT("How clients contact you")}</h3><div className="divide-y">{report.sources.map(row=><div key={row.method} className="flex justify-between gap-3 py-2 text-sm"><span>{__studioT(row.method)}</span><strong>{row.count}</strong></div>)}{!report.sources.length&&<p className="text-xs text-[#898391]">{__studioT("No contact methods recorded yet.")}</p>}</div>
    </>}
  </section>;
}
