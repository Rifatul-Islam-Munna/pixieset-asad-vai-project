"use client";
import { useStudioLanguage } from "./studio-language-provider";

import { confirmAction, promptAction } from "@/lib/app-dialog";
import { useMemo, useState } from "react";
import { ArrowLeft, Copy, Eye, Mail, Plus, Printer, Save, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { studioCreate,studioRecordPayment,studioSendInvoice,studioUpdate,type StudioRecord,type StudioSession } from "@/actions/studio";
import {StudioPublic} from "./studio-public";
import {copyStudioPublicLink,previewStudioPublicDraft} from "./studio-public-links";

type Line = { name:string;description:string;quantity:number;unitPrice:number };
const INPUT="h-11 w-full border border-[#e4e1e9] bg-white px-3 text-sm outline-none focus:border-[#6337d8]";
const CTA="inline-flex min-h-10 items-center justify-center gap-2 bg-[#6337d8] px-5 text-xs font-bold text-white hover:bg-[#5427be] disabled:opacity-50";
const OUT="inline-flex min-h-10 items-center justify-center gap-2 border border-[#e6e3e9] bg-white px-4 text-xs font-semibold hover:bg-[#f7f4fa] disabled:opacity-50";
const EVENT_LOOKBACK_START = Date.now() - 20 * 86400000;
function money(v:number,currency:string){return currency+" "+Number(v||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});}
function safeDate(input?:string){return input?new Date(input).toISOString().slice(0,10):"";}
function inColor(value:string){return /^#[a-f0-9]{6}$/i.test(value)?value:"#6337d8";}
export function StudioInvoiceDesigner({
  initial,contacts,projects,events=[],templateMode=false,onClose,onSaved,defaultContactId="",defaultProjectId="",
}:{
  initial?:StudioRecord|null;contacts:StudioRecord[];projects:StudioRecord[];events?:StudioSession[];templateMode?:boolean;
  onClose:()=>void;onSaved:()=>Promise<void>;defaultContactId?:string;defaultProjectId?:string;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const details=initial?.details||{};
  const isTemplate=templateMode||initial?.kind==="templates";
  const [title,setTitle]=useState(initial?.title||"Photography Invoice");
  const [contactId,setContactId]=useState(initial?.contactId||defaultContactId);
  const [projectId,setProjectId]=useState(initial?.projectId||defaultProjectId);
  const [eventId,setEventId]=useState(String(details.eventId||""));
  const [linkType,setLinkType]=useState<"none"|"project"|"event">(
    details.eventId?"event":(initial?.projectId||defaultProjectId)?"project":"none",
  );
  const availableEvents=events.filter(event=>!event.shared&&new Date(event.startAt).getTime()>=EVENT_LOOKBACK_START)
    .sort((a,b)=>new Date(a.startAt).getTime()-new Date(b.startAt).getTime());
  const [email,setEmail]=useState(initial?.email||"");
  const [description,setDescription]=useState(initial?.description||"");
  const [currency,setCurrency]=useState(initial?.currency||"EUR");
  const [lines,setLines]=useState<Line[]>(details.lines?.length?details.lines.map((x:Line)=>({...x})):[{name:"",description:"",quantity:1,unitPrice:0}]);
  const [discount,setDiscount]=useState(Number(details.discountPercent)||0);
  const [tax,setTax]=useState(Number(details.taxPercent)||0);
  const [dueDate,setDueDate]=useState(safeDate(initial?.dueDate));
  const [notes,setNotes]=useState(details.notes||"Thank you for your business.");
  const [businessName,setBusinessName]=useState(details.businessName||"Gallerista Studio");
  const [brandColor,setBrandColor]=useState(inColor(details.brandColor||"#6337d8"));
  const [footerText,setFooterText]=useState(details.footerText||"Thank you for choosing our studio.");
  const [design,setDesign]=useState(false);
  const [preview,setPreview]=useState(Boolean(initial&&["paid","cancelled"].includes(initial.status)));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState<StudioRecord|null>(initial||null);
  const locked=saved?.status==="paid"||saved?.status==="cancelled";
  const total=useMemo(()=>{
    const subtotal=Math.round(lines.reduce((sum,row)=>sum+Math.max(0,row.quantity||0)*Math.max(0,row.unitPrice||0),0)*100)/100;
    const discountAmount=Math.round(subtotal*Math.min(100,Math.max(0,discount))/100*100)/100;
    const taxAmount=Math.round((subtotal-discountAmount)*Math.min(100,Math.max(0,tax))/100*100)/100;
    return {subtotal,discountAmount,taxAmount,total:Math.round((subtotal-discountAmount+taxAmount)*100)/100};
  },[lines,discount,tax]);
  const client=contacts.find(x=>x._id===contactId);
  const project=projects.find(x=>x._id===projectId);
  const setLine=(index:number,field:keyof Line,value:string|number)=>setLines(prev=>prev.map((line,i)=>i===index?{...line,[field]:value}:line));
  const data=()=>({
    title:title.trim(),type:"invoice",description,
    ...(isTemplate?{}:{contactId,projectId:linkType==="project"?projectId:"",email,currency}),
    currency,amount:total.total,status:isTemplate?"active":undefined,
    ...(!isTemplate&&dueDate?{dueDate}:{}),
    details:{
      ...(isTemplate?{}:{eventId:linkType==="event"?eventId:""}),
      lines:lines.map(l=>({name:l.name.trim()||"Service",description:l.description,quantity:Number(l.quantity),unitPrice:Number(l.unitPrice)})),
      discountPercent:Number(discount),taxPercent:Number(tax),notes,businessName,brandColor,footerText,
    },
  });
  async function save(send=false):Promise<StudioRecord|null>{
    if(!title.trim()){setError("Please name this invoice.");return null;}
    if(!isTemplate&&!contactId&&!email.trim()){setError("Choose a client or provide an email address.");return null;}
    if(!isTemplate&&linkType==="project"&&!projectId){setError("Choose the project to link to this invoice.");return null;}
    if(!isTemplate&&linkType==="event"&&!eventId){setError("Choose the session or event to link to this invoice.");return null;}
    if(isTemplate&&send){setError("Save the template first, then use it to create a client invoice.");return null;}
    if(lines.some(x=>!Number.isFinite(x.quantity)||x.quantity<=0||!Number.isFinite(x.unitPrice)||x.unitPrice<0)){setError("All invoice items need valid quantities and prices.");return null;}
    if(locked){setError("Paid or cancelled invoices cannot be modified.");return null;}
    setBusy(true);setError("");
    try{
      const kind=isTemplate?"templates":"invoices";
      let record=saved?await studioUpdate(kind,saved._id,data()):await studioCreate(kind,data());
      setSaved(record);
      if(send&&!isTemplate){
        try{const result=await studioSendInvoice(record._id);record=result.record;setSaved(record);
          toast.success(__studioT("SMTP accepted the invoice email. Check Inbox for its send log."));}
        catch(e){toast.error(__studioT("Invoice saved, but email could not be sent"));throw e;}
      }else toast.success(__studioT(isTemplate?"Invoice template saved":record.status==="draft"?"Invoice saved as a draft":"Invoice changes saved"));
      await onSaved();
      return record;
    }catch(e){setError(e instanceof Error?e.message:"Unable to save invoice");return null;}
    finally{setBusy(false);}
  }
  const handleCopy=async()=>{
    if(!saved?._id){setError("Save this invoice first.");return;}
    try{await copyStudioPublicLink("invoices",saved._id);
      toast.success(__studioT(saved.status==="draft"?"Shareable draft preview link copied":"Client invoice link copied"));}
    catch(e){setError(e instanceof Error?e.message:"Could not copy the invoice link");}
  };
  const clientPreviewData={
    title,description,status:saved?.status||"draft",
    number:String(saved?.details?.number||"Draft"),clientName:client?.title||"Client",clientEmail:email||client?.email||"",
    amount:total.total,currency,dueDate:dueDate||undefined,notes,businessName,
    brandColor,footerText,lines,
    subtotal:total.subtotal,discount:total.discountAmount,tax:total.taxAmount,
  };
  const openClientPreview=()=>{
    if(busy)return;
    if(isTemplate){setPreview(true);return;}
    void previewStudioPublicDraft("invoices",async()=>{
      if(locked)return saved;
      return save();
    }).catch(e=>toast.error(__studioT(e instanceof Error?e.message:"Could not open invoice preview.")));
  };
  const saveAsTemplate=async()=>{
    if(!title.trim()){setError("Name the invoice before saving it as a template.");return;}
    if(lines.some(line=>!Number.isFinite(line.quantity)||line.quantity<=0||!Number.isFinite(line.unitPrice)||line.unitPrice<0)){
      setError("All invoice items need valid quantities and prices.");return;
    }
    setBusy(true);setError("");
    try{
      const templateData={
        title:title.trim(),type:"invoice",status:"active",description,currency,amount:total.total,
        details:{
          lines:lines.map(line=>({...line})),discountPercent:discount,taxPercent:tax,
          notes,businessName,brandColor,footerText,
        },
      };
      const record=isTemplate&&saved
        ?await studioUpdate("templates",saved._id,templateData)
        :await studioCreate("templates",templateData);
      if(isTemplate)setSaved(record);
      toast.success(__studioT(isTemplate?"Invoice template updated":"Invoice template saved"));
      await onSaved();
    }catch(e){setError(e instanceof Error?e.message:"Could not save invoice template");}
    finally{setBusy(false);}
  };
  const recordManualPayment=async()=>{
    if(!saved||saved.status==="paid"||saved.status==="cancelled")return;
    const method=(await promptAction("How did the client pay? (Cash, bank transfer, etc.)", "Bank transfer", __studioT));
    if(!method||!(await confirmAction("Confirm that "+money(saved.amount,saved.currency)+" has actually been received?", __studioT)))return;
    setBusy(true);setError("");
    try{const result=await studioRecordPayment(saved._id,method);
      setSaved(result.invoice);toast.success(__studioT("Invoice marked paid and transaction recorded"));
      await onSaved();
    }catch(e){setError(e instanceof Error?e.message:"Could not record payment");}
    finally{setBusy(false);}
  };
  return <main className="fixed inset-0 z-[100] overflow-y-auto bg-[#faf9fb] text-[#28232e] print:static print:bg-white">
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-[#edeaf0] bg-white px-6 py-3 print:hidden sm:px-10">
      <div className="flex items-center gap-4"><button onClick={onClose} aria-label={__studioT("Back to invoices")}><ArrowLeft className="size-5"/></button>
        <div><h1 className="text-sm font-semibold">{saved?.details?.number?"Invoice #"+saved.details.number:title}</h1>
          <p className="mt-1 text-xs text-[#6337d8]">{linkType==="event"?(availableEvents.find(event=>event._id===eventId)?.title||__studioT("Session / Event")):project?.title||(isTemplate?__studioT("Reusable invoice template"):__studioT("Studio invoice"))} <span className="ml-2 bg-[#f0eef2] px-2 py-1 text-[10px] font-semibold uppercase text-[#8a8491]">{isTemplate?__studioT("Template"):saved?.status==="sent"?__studioT("In Progress · Sent"):saved?.status||__studioT("draft")}</span></p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={OUT} onClick={()=>setDesign(v=>!v)}><SlidersHorizontal className="size-4"/>{design?__studioT("Edit Items"):__studioT("Edit Design")}</button>
        {preview&&!locked&&<button type="button" className={OUT} onClick={()=>setPreview(false)}>{__studioT("Edit Invoice")}</button>}
        <button type="button" className={OUT} onClick={openClientPreview}>
          <Eye className="size-4"/>{__studioT("Preview")}</button>
        {saved&&!isTemplate&&<button type="button" className={OUT} onClick={()=>void handleCopy()}><Copy className="size-4"/>{__studioT("Copy link")}</button>}
        <button type="button" className={OUT} onClick={()=>window.print()}><Printer className="size-4"/>{__studioT("Print")}</button>
        {saved&&!locked&&!isTemplate&&<select aria-label={__studioT("Invoice status actions")} className={OUT} disabled={busy} value=""
          onChange={async e=>{
            const action=e.target.value;
            e.target.value="";
            if(action==="paid"){void recordManualPayment();return;}
            if(action==="cancel"&&!(await confirmAction("Cancel this invoice? The client will no longer be able to pay online.", __studioT)))return;
            if(action==="draft"&&!(await confirmAction("Revert to draft? The payment button will stop working until you send it again.", __studioT)))return;
            if(!["cancel","draft"].includes(action))return;
            setBusy(true);
            void studioUpdate("invoices",saved._id,{status:action==="cancel"?"cancelled":"draft"})
              .then(next=>{setSaved(next);toast.success(__studioT("Invoice status updated"));return onSaved();})
              .catch(err=>setError(err instanceof Error?err.message:"Cannot change invoice status"))
              .finally(()=>setBusy(false));
          }}>
          <option value="">{__studioT("Status Actions")}</option>
          <option value="paid">{__studioT("Record Manual Payment")}</option>
          {saved.status==="sent"&&<option value="draft">{__studioT("Move Back to Draft")}</option>}
          <option value="cancel">{__studioT("Cancel Invoice")}</option>
        </select>}
        {!locked&&<><button type="button" className={OUT} disabled={busy} onClick={()=>isTemplate?void save():void saveAsTemplate()}><Save className="size-4"/>{isTemplate?__studioT("Save Template"):__studioT("Save as Template")}</button>
        {!isTemplate&&<><button type="button" className={OUT} disabled={busy} onClick={()=>void save()}><Save className="size-4"/>{__studioT("Save ")}{saved?.status==="sent"?__studioT("Changes"):__studioT("Draft")}</button>
        <button type="button" className={CTA} disabled={busy} onClick={()=>void save(true)}><Mail className="size-4"/>{busy?__studioT("Saving…"):__studioT("Send Invoice")}</button></>}</>}
      </div>
    </header>
    {error&&<div role="alert" className="mx-auto mt-5 max-w-3xl bg-red-50 px-5 py-4 text-sm text-red-700 print:hidden">{__studioT(error)}</div>}
    {preview||locked?<div className="mx-auto max-w-[1000px] print:max-w-none">
      <StudioPublic kind="invoice" token="" ownerPreview data={clientPreviewData}/>
      {locked&&<p className="my-7 text-center text-xs text-[#777] print:hidden">{__studioT("This invoice is closed. Paid invoice amounts are read-only.")}</p>}
    </div>:<div className="mx-auto grid max-w-[1280px] gap-12 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-10">
      <section className="mx-auto w-full max-w-[800px] space-y-10">
        {design?<div className="space-y-8">
          <h2 className="text-xl font-semibold">{__studioT("Invoice Design")}</h2>
          <p className="text-xs leading-6 text-[#888]">{__studioT("These details appear on the printable invoice and shared invoice page.")}</p>
          <label className="block space-y-2 text-xs font-semibold">{__studioT("Business name ")}<input className={INPUT} value={businessName} onChange={e=>setBusinessName(e.target.value)}/></label>
          <label className="flex items-center justify-between text-sm font-semibold">{__studioT("Accent color ")}<input type="color" value={brandColor} onChange={e=>setBrandColor(e.target.value)} className="h-12 w-20"/></label>
          <label className="block space-y-2 text-xs font-semibold">{__studioT("Footer message")}<textarea className="min-h-24 w-full border border-[#e4e1e9] p-3 text-sm" value={footerText} onChange={e=>setFooterText(e.target.value)}/></label>
          <p className="border-l-2 border-[#6337d8] bg-[#f1edfc] p-4 text-xs leading-6 text-[#72628a]">{__studioT("Sent invoices offer Stripe and/or PayPal checkout using the same payment accounts connected in Store Settings. Payment is marked Paid after provider verification. Automated reminders are not enabled.")}</p>
        </div>:<>
          <div className="space-y-5">
            <h2 className="text-2xl font-medium">{__studioT("Invoice details")}</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="space-y-2 text-xs font-semibold">{__studioT("Invoice title ")}<input className={INPUT} value={title} onChange={e=>setTitle(e.target.value)}/></label>
              {!isTemplate&&<>
                <label className="space-y-2 text-xs font-semibold">{__studioT("Client ")}<select className={INPUT} value={contactId} onChange={e=>{setContactId(e.target.value);if(e.target.value)setEmail("");}}><option value="">{__studioT("Choose a client")}</option>{contacts.map(x=><option key={x._id} value={x._id}>{x.title}</option>)}</select></label>
                <label className="space-y-2 text-xs font-semibold">{__studioT("Email (if no client selected)")}<input type="email" className={INPUT} value={email} onChange={e=>setEmail(e.target.value)} placeholder={__studioT("client@example.com")}/></label>
                <label className="space-y-2 text-xs font-semibold">{__studioT("Link to")}<select className={INPUT} value={linkType} onChange={e=>{
                    const next=e.target.value as "none"|"project"|"event";
                    setLinkType(next);
                    if(next!=="project")setProjectId("");
                    if(next!=="event")setEventId("");
                  }}>
                    <option value="none">{__studioT("No linked record")}</option><option value="project">{__studioT("Project")}</option><option value="event">{__studioT("Session / Event")}</option>
                  </select>
                </label>
                {linkType==="project"&&<label className="space-y-2 text-xs font-semibold">{__studioT("Project")}<select className={INPUT} value={projectId} onChange={e=>{
                    const id=e.target.value;setProjectId(id);
                    const project=projects.find(item=>item._id===id);
                    if(project?.contactId){setContactId(project.contactId);setEmail("");}
                  }}><option value="">{__studioT("Choose a project")}</option>{projects.map(x=><option key={x._id} value={x._id}>{x.title}</option>)}</select>
                </label>}
                {linkType==="event"&&<label className="space-y-2 text-xs font-semibold">{__studioT("Session / Event")}<select className={INPUT} value={eventId} onChange={e=>{
                    const id=e.target.value;setEventId(id);
                    const selected=availableEvents.find(item=>item._id===id);
                    if(selected?.contactId){setContactId(selected.contactId);setEmail("");}
                    else if(selected?.clientEmail){setContactId("");setEmail(selected.clientEmail);}
                  }}><option value="">{__studioT("Choose a session or event")}</option>{availableEvents.map(event=><option key={event._id} value={event._id}>{event.title} · {new Date(event.startAt).toLocaleDateString(__studioLocale)}</option>)}</select>
                  <span className="block text-[10px] font-normal text-[#999]">{__studioT("Upcoming sessions/events and the previous 20 days")}</span>
                </label>}
              </>}
            </div>
            <label className="block space-y-2 text-xs font-semibold">{__studioT("Description ")}<textarea className="min-h-20 w-full border p-3 text-sm" value={description} onChange={e=>setDescription(e.target.value)} placeholder={__studioT("Description of work")}/></label>
          </div>
          <div>
            <h2 className="mb-5 text-xl font-medium">{__studioT("Items")}</h2>
            <div className="grid grid-cols-[minmax(0,2fr)_65px_115px_100px_30px] gap-2 text-[10px] font-bold uppercase tracking-[.08em] text-[#a29da6]"><span>{__studioT("Items")}</span><span>{__studioT("Qty")}</span><span>{__studioT("Price")}</span><span>{__studioT("Amount")}</span><span/></div>
            <div className="mt-3 space-y-3">{lines.map((line,i)=><div key={i} className="grid grid-cols-[minmax(0,2fr)_65px_115px_100px_30px] items-start gap-2 bg-[#f4f3f6] p-3">
              <div className="space-y-2"><input className={INPUT} placeholder={__studioT("Item name")} value={line.name} onChange={e=>setLine(i,"name",e.target.value)}/>
                <input className={INPUT} placeholder={__studioT("Item description")} value={line.description} onChange={e=>setLine(i,"description",e.target.value)}/></div>
              <input type="number" aria-label={__studioT("Quantity")} min=".01" step=".01" className={INPUT} value={line.quantity} onChange={e=>setLine(i,"quantity",Number(e.target.value))}/>
              <input type="number" aria-label={__studioT("Price")} min="0" step=".01" className={INPUT} value={line.unitPrice} onChange={e=>setLine(i,"unitPrice",Number(e.target.value))}/>
              <p className="py-3 text-right text-[11px]">{money(line.quantity*line.unitPrice,currency)}</p>
              <button type="button" className="mt-2 text-[#a19aa8] hover:text-red-600" aria-label={__studioT("Remove item")} onClick={()=>setLines(rows=>rows.length>1?rows.filter((_,j)=>i!==j):rows)}><Trash2 className="size-4"/></button>
            </div>)}</div>
            <button type="button" className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#6337d8]" onClick={()=>setLines(rows=>[...rows,{name:"",description:"",quantity:1,unitPrice:0}])}><Plus className="size-4"/>{__studioT("Add Item")}</button>
            <div className="mt-8 ml-auto max-w-[360px] space-y-4 text-sm">
              <div className="flex justify-between"><span>{__studioT("Subtotal")}</span><strong>{money(total.subtotal,currency)}</strong></div>
              <label className="flex items-center justify-between gap-3 text-xs">{__studioT("Discount %")}<input className={INPUT+" !w-24"} type="number" min="0" max="100" step=".1" value={discount} onChange={e=>setDiscount(Number(e.target.value))}/></label>
              <label className="flex items-center justify-between gap-3 text-xs">{__studioT("Tax %")}<input className={INPUT+" !w-24"} type="number" min="0" max="100" step=".1" value={tax} onChange={e=>setTax(Number(e.target.value))}/></label>
              <div className="flex justify-between border-t pt-4 text-lg font-semibold"><span>{__studioT("Total")}</span><strong>{money(total.total,currency)}</strong></div>
            </div>
          </div>
          <div className="grid gap-6 sm:grid-cols-2">
            <label className="block space-y-2 text-xs font-semibold">{__studioT("Payment due on")}<input type="date" className={INPUT} value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>
            <label className="block space-y-2 text-xs font-semibold">{__studioT("Currency")}<select className={INPUT} value={currency} onChange={e=>setCurrency(e.target.value)}>{["BDT","USD","EUR","GBP","SGD","INR"].map(x=><option key={x}>{x}</option>)}</select></label>
          </div>
          <label className="block space-y-2 text-xs font-semibold">{__studioT("Notes and payment instructions")}<textarea className="min-h-[130px] w-full border border-[#e4e1e9] p-4 text-sm" value={notes} onChange={e=>setNotes(e.target.value)}/></label>
          <div className="border border-[#eeeaf1] bg-white p-5 text-xs leading-6 text-[#8f8795]"><strong>{__studioT("Manual payment workflow")}</strong><p>{__studioT("When the studio receives payment, use “Record payment” from the Invoices list. Sending an invoice does not charge a card.")}</p></div>
        </>}
      </section>
      <aside className="self-start lg:sticky lg:top-28">
        <h3 className="mb-4 text-xs font-semibold uppercase tracking-[.15em] text-[#928b99]">{__studioT("Live preview")}</h3>
        <div className="pointer-events-none origin-top scale-[.93] border border-[#e4e0ea] bg-white shadow-sm">
          <InvoicePreview title={title} clientName={client?.title||"Client"} clientEmail={email||client?.email||""} number={saved?.details?.number||"Draft"} businessName={businessName}
            currency={currency} color={brandColor} notes={notes} footerText={footerText} dueDate={dueDate}
            lines={lines} subtotal={total.subtotal} discount={total.discountAmount} tax={total.taxAmount} total={total.total} compact/>
        </div>
      </aside>
    </div>}
  </main>;
}
function InvoicePreview({
  title,clientName,clientEmail,number,businessName,currency,color,notes,footerText,dueDate,lines,subtotal,discount,tax,total,compact,
}:{
  title:string;clientName:string;clientEmail?:string;number:string;businessName:string;currency:string;color:string;notes:string;footerText:string;dueDate:string;
  lines:Line[];subtotal:number;discount:number;tax:number;total:number;compact?:boolean;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  return <article className={"bg-white shadow-sm "+(compact?"p-5 text-[10px]":"p-9 text-sm sm:p-14")} aria-label={__studioT("Invoice preview")}>
    <div className="flex items-start justify-between border-b pb-8" style={{borderColor:color}}>
      <div><p className="font-bold" style={{color}}>{businessName}</p><h1 className={"mt-4 font-semibold "+(compact?"text-lg":"text-3xl")}>{title}</h1></div>
      <div className="text-right text-[#888]"><p className="font-bold uppercase">{__studioT("Invoice")}</p><p className="mt-2">#{number}</p></div>
    </div>
    <div className="mt-9 flex justify-between gap-5"><div><p className="text-[#999]">{__studioT("Bill to")}</p><p className="mt-2 font-bold">{clientName}</p>{clientEmail&&<p className="mt-1 break-all text-[10px] text-[#888]">{clientEmail}</p>}</div><div className="text-right"><p className="text-[#999]">{__studioT("Due date")}</p><p className="mt-2 font-semibold">{dueDate||__studioT("Upon receipt")}</p></div></div>
    <div className="mt-12 border-t text-left"><div className="grid grid-cols-[1fr_45px_90px] border-b py-4 font-semibold"><span>{__studioT("Item")}</span><span>{__studioT("Qty")}</span><span className="text-right">{__studioT("Total")}</span></div>
      {lines.map((line,i)=><div key={i} className="grid grid-cols-[1fr_45px_90px] gap-2 border-b py-4"><span>{line.name||__studioT("Service")}</span><span>{line.quantity}</span><span className="text-right">{money(line.quantity*line.unitPrice,currency)}</span></div>)}
    </div>
    <div className="ml-auto mt-6 max-w-xs space-y-3"><div className="flex justify-between"><span>{__studioT("Subtotal")}</span><span>{money(subtotal,currency)}</span></div>{discount>0&&<div className="flex justify-between"><span>{__studioT("Discount")}</span><span>-{money(discount,currency)}</span></div>}
      {tax>0&&<div className="flex justify-between"><span>{__studioT("Tax")}</span><span>{money(tax,currency)}</span></div>}
      <div className="flex justify-between border-t pt-4 font-bold"><span>{__studioT("Total")}</span><span>{money(total,currency)}</span></div></div>
    <div className="mt-12 border-t pt-6"><h3 className="font-semibold">{__studioT("Notes & payment information")}</h3><p className="mt-3 whitespace-pre-wrap leading-6 text-[#888]">{notes}</p></div>
    <footer className="mt-12 border-t pt-5 text-center text-[#aaa]">{footerText}</footer>
  </article>;
}
