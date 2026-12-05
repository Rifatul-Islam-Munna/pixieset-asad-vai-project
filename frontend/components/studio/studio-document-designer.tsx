"use client";
import { useStudioLanguage } from "./studio-language-provider";

import { confirmAction } from "@/lib/app-dialog";
import {useEffect,useMemo,useRef,useState} from "react";
import {
  ArrowLeft,CheckCircle2,ChevronDown,Copy,Eye,FileCheck2,
  LayoutList,Loader2,Mail,Plus,Save,Settings2,Trash2,X,
} from "lucide-react";
import {toast} from "sonner";
import {StudioPublic} from "./studio-public";
import {copyStudioPublicLink,previewStudioPublicDraft} from "./studio-public-links";
import {studioCreate,studioDelete,studioDetail,studioSendContract,studioUpdate,type StudioRecord,type StudioSession} from "@/actions/studio";
import {
  createQuoteItem,displayQuoteMoney,newQuoteId,quoteTotals,
  type QuoteItem,type QuoteItemType,type QuoteSelections,
} from "./studio-quote-model";

const EVENT_LOOKBACK_START = Date.now() - 20 * 86400000;

type Kind="quote"|"questionnaire";
type QuestionType="radio"|"checkbox"|"text"|"textarea"|"date"|"select";
type Question={
  name:string;label:string;type:QuestionType;required:boolean;
  options:string[];allowOther:boolean;
};
type Props={
  kind:Kind;initial?:StudioRecord|null;templateMode?:boolean;
  contacts:StudioRecord[];projects:StudioRecord[];
  contextClient?:StudioRecord|null;
  defaultContactId?:string;defaultProjectId?:string;defaultEmail?:string;
  events?:StudioSession[];
  onClose:()=>void;onSaved:()=>Promise<void>;
};
const field="h-11 w-full border border-[#e4e4e4] bg-white px-3 text-sm outline-none focus:border-[#14b8a6] disabled:bg-[#f7f7f7]";
const textarea="min-h-20 w-full resize-y border border-[#e4e4e4] bg-white px-3 py-3 text-sm outline-none focus:border-[#14b8a6] disabled:bg-[#f7f7f7]";
const green="inline-flex min-h-11 items-center justify-center gap-2 bg-[#19bca5] px-5 text-xs font-semibold text-white hover:bg-[#14a891] disabled:cursor-not-allowed disabled:opacity-50";
const outline="inline-flex min-h-10 items-center justify-center gap-2 border border-[#e7e5e9] bg-white px-4 text-xs font-semibold text-[#49454c] hover:bg-[#f8f7f9] disabled:opacity-50";
const kinds:[QuestionType,string][]=[
  ["radio","Multiple Choice"],["checkbox","Checkboxes"],
  ["text","Short Answer"],["textarea","Paragraph"],["date","Date"],["select","Dropdown"],
];
const question=(type:QuestionType):Question=>({
  name:"q_"+newQuoteId(),label:"",type,required:false,
  options:["radio","checkbox","select"].includes(type)?["Option 1"]:[],allowOther:false,
});
function initialQuestions(raw:unknown):Question[]{
  if(!Array.isArray(raw))return [];
  return raw.map((field)=>{
    const q=(field&&typeof field==="object"?field:{} ) as Record<string,unknown>;
    const type=kinds.some(x=>x[0]===q.type)?q.type as QuestionType:"text";
    return {name:String(q.name||("q_"+newQuoteId())),label:String(q.label||""),
      type,required:q.required===true,
      options:Array.isArray(q.options)?q.options.map(String):
        String(q.options||"").split(",").map(x=>x.trim()).filter(Boolean),
      allowOther:q.allowOther===true};
  });
}
function initialQuote(raw:unknown):QuoteItem[]{
  if(!Array.isArray(raw))return [];
  return raw.filter(v=>v&&typeof v==="object").map(v=>({
    id:String(v.id||newQuoteId()),type:(["standard","selection","optional"].includes(v.type)?v.type:"standard") as QuoteItemType,
    title:String(v.title||""),description:String(v.description||""),
    quantity:Number(v.quantity||1),unitPrice:Number(v.unitPrice||0),
    options:Array.isArray(v.options)?v.options.map((o:Record<string,unknown>)=>({
      id:String(o.id||newQuoteId()),name:String(o.name||""),description:String(o.description||""),
      quantity:Number(o.quantity||1),unitPrice:Number(o.unitPrice||0),
    })):[],
  }));
}
function initialism(value:string){return value.split(/\s+/).map(x=>x.charAt(0)).join("").slice(0,2).toUpperCase()||"CL";}

export function StudioDocumentDesigner({
  kind,initial,templateMode=false,contacts,projects,contextClient=null,
  defaultContactId="",defaultProjectId="",defaultEmail="",events=[],onClose,onSaved,
}:Props){
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const details=initial?.details||{};
  const isTemplate=templateMode||initial?.kind==="templates";
  const [saved,setSaved]=useState<StudioRecord|null>(initial||null);
  const [step,setStep]=useState<"choose"|"editor">(
    kind==="quote"&&!initial&&!defaultContactId&&!isTemplate?"choose":"editor");
  const [title,setTitle]=useState(initial?.title||(kind==="quote"?"New Quote":"New Questionnaire"));
  const [description,setDescription]=useState(initial?.description||"");
  const [contactId,setContactId]=useState(initial?.contactId||defaultContactId||"");
  const [extraContacts,setExtraContacts]=useState<StudioRecord[]>(contextClient?[contextClient]:[]);
  const [projectId,setProjectId]=useState(initial?.projectId||defaultProjectId||"");
  const [eventId,setEventId]=useState(String(details.eventId||""));
  const [linkType,setLinkType]=useState<"none"|"project"|"event">(
    details.eventId?"event":(initial?.projectId||defaultProjectId)?"project":"none",
  );
  const availableEvents=events.filter(event=>!event.shared&&new Date(event.startAt).getTime()>=EVENT_LOOKBACK_START)
    .sort((a,b)=>new Date(a.startAt).getTime()-new Date(b.startAt).getTime());
  const [email,setEmail]=useState(initial?.email||defaultEmail||"");
  const [currency,setCurrency]=useState(initial?.currency||"EUR");
  const [questions,setQuestions]=useState<Question[]>(()=>initialQuestions(details.fields));
  const [items,setItems]=useState<QuoteItem[]>(()=>initialQuote(details.quoteItems));
  const [discount,setDiscount]=useState<number>(Number(details.discountPercent)||0);
  const [tax,setTax]=useState<number>(Number(details.taxPercent)||0);
  const [notes,setNotes]=useState<string>(details.notes||"Thank you for your business.");
  const [autoInvoice,setAutoInvoice]=useState(details.autoCreateInvoice!==false);
  const [expiry,setExpiry]=useState(initial?.dueDate?new Date(initial.dueDate).toISOString().slice(0,10):"");
  const [accent,setAccent]=useState(/^#[a-f0-9]{6}$/i.test(details.accentColor||"")?details.accentColor:"#19bca5");
  const [preview,setPreview]=useState(Boolean(initial&&initial.status!=="draft"&&initial.kind!=="templates"));
  const [design,setDesign]=useState(false);
  const [addQuestion,setAddQuestion]=useState(false);
  const [addQuoteItem,setAddQuoteItem]=useState(false);
  const [actions,setActions]=useState(false);
  const [busy,setBusy]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [error,setError]=useState("");
  const [draftStatus,setDraftStatus]=useState<"idle"|"saving"|"saved">("idle");
  const [previewResponses,setPreviewResponses]=useState<Record<string,string>>({});
  const [previewSelections,setPreviewSelections]=useState<QuoteSelections>({});
  const savingRef=useRef(false);
  const locked=!!saved&&saved.status!=="draft"&&!isTemplate;
  const contactOptions=useMemo(()=>Array.from(new Map(
    [...contacts,...extraContacts].map(c=>[c._id,c]),
  ).values()),[contacts,extraContacts]);
  const client=contactOptions.find(x=>x._id===contactId)||null;
  useEffect(()=>{
    if(!contactId||contactOptions.some(c=>c._id===contactId))return;
    let active=true;
    void studioDetail("contacts",contactId).then(record=>{
      if(active)setExtraContacts(current=>current.some(c=>c._id===record._id)?current:[...current,record]);
    }).catch(()=>undefined);
    return ()=>{active=false;};
  },[contactId,contactOptions]);
  const project=projects.find(x=>x._id===projectId)||null;
  const money=(n:number)=>displayQuoteMoney(n,currency);
  const totals=useMemo(()=>quoteTotals(items,{},discount,tax,true),[items,discount,tax]);
  const previewTotals=useMemo(()=>quoteTotals(items,previewSelections,discount,tax),[items,previewSelections,discount,tax]);
  const markDirty=()=>{setDirty(true);setDraftStatus("idle");};
  const changeClient=(id:string)=>{
    setContactId(id);const c=contactOptions.find(x=>x._id===id);
    setEmail(c?.email||"");markDirty();
  };
  const changeProject=(id:string)=>{
    setProjectId(id);
    setLinkType(id?"project":"none");
    setEventId("");
    const proj=projects.find(x=>x._id===id);
    if(proj?.contactId)changeClient(proj.contactId);
    markDirty();
  };
  const changeEvent=(id:string)=>{
    const selected=availableEvents.find(event=>event._id===id);
    setEventId(id);setProjectId("");setLinkType(id?"event":"none");
    if(selected?.contactId)changeClient(selected.contactId);
    else if(selected?.clientEmail){setContactId("");setEmail(selected.clientEmail);}
    markDirty();
  };
  const changeLinkType=(next:"none"|"project"|"event")=>{
    setLinkType(next);
    if(next!=="project")setProjectId("");
    if(next!=="event")setEventId("");
    markDirty();
  };
  const setQuestion=(index:number,patch:Partial<Question>)=>{
    setQuestions(old=>old.map((q,i)=>i===index?{...q,...patch}:q));markDirty();
  };
  const setQuote=(index:number,patch:Partial<QuoteItem>)=>{
    setItems(old=>old.map((item,i)=>i===index?{...item,...patch}:item));markDirty();
  };
  const setOption=(index:number,optionIndex:number,patch:Partial<QuoteItem["options"][number]>)=>{
    setItems(old=>old.map((item,i)=>i===index?{...item,options:item.options.map((o,j)=>j===optionIndex?{...o,...patch}:o)}:item));
    markDirty();
  };
  const savePayload=()=>{
    const base={
      title:title.trim(),description:description.trim(),type:kind,
      ...(isTemplate?{}:{contactId,projectId:linkType==="project"?projectId:"",email:email.trim(),dueDate:expiry||null}),
      currency,amount:kind==="quote"?totals.total:0,
      ...(isTemplate?{status:"active"}:{}),
    };
    return kind==="questionnaire"?{
      ...base,details:{
        ...(isTemplate?{}:{eventId:linkType==="event"?eventId:""}),
        fields:questions.map(q=>({...q,options:q.options.map(x=>x.trim()).filter(Boolean).join(",")})),
        content:"",accentColor:accent,
      },
    }:{
      ...base,details:{
        ...(isTemplate?{}:{eventId:linkType==="event"?eventId:""}),
        quoteItems:items,notes,discountPercent:discount,taxPercent:tax,
        autoCreateInvoice:autoInvoice,accentColor:accent,content:"",
      },
    };
  };
  const validate=(forTemplate=false)=>{
    if(!title.trim())return "Add a document title";
    if(!forTemplate&&(!contactId||!email.trim()))return "Select a client with an email address before saving";
    if(!forTemplate&&linkType==="project"&&!projectId)return "Choose the project to link to this document";
    if(!forTemplate&&linkType==="event"&&!eventId)return "Choose the session or event to link to this document";
    if(!forTemplate&&!projectId&&!eventId&&kind==="quote")return "Link this quote to a project or session/event before saving";
    if(kind==="questionnaire"){
      if(!questions.length)return "Add at least one questionnaire question";
      if(questions.some(q=>!q.label.trim()))return "Every questionnaire question needs a title";
      if(questions.some(q=>["radio","checkbox","select"].includes(q.type)&&
        (!q.options.length||q.options.some(v=>!v.trim())||new Set(q.options.map(x=>x.trim())).size!==q.options.length)))
        return "Choice questions need distinct, nonempty options";
    }
    if(kind==="quote"){
      if(!items.length)return "Add at least one quote item";
      if(items.some(item=>item.type==="standard"&&!item.title.trim()))return "Name each standard quote item";
      if(items.some(item=>item.type!=="standard"&&
        (!item.options.length||item.options.some(o=>!o.name.trim()))))
        return "Every client selection or optional item needs at least one named option";
      if(items.some(item=>item.type==="standard"&&(!Number.isFinite(item.unitPrice)||item.unitPrice<0||
        !Number.isFinite(item.quantity)||item.quantity<=0))||
        items.some(item=>item.options.some(o=>!Number.isFinite(o.unitPrice)||o.unitPrice<0||
          !Number.isFinite(o.quantity)||o.quantity<=0)))
        return "Use nonnegative prices and positive quantities";
      if(discount<0||discount>100||tax<0||tax>100)return "Discount and tax must be between 0 and 100%";
    }
    return "";
  };
  const persist=async(silent=false):Promise<StudioRecord|null>=>{
    if(savingRef.current)return null;
    if(locked)return saved;
    const issue=validate(isTemplate);
    if(issue){if(!silent)setError(issue);return null;}
    savingRef.current=true;setBusy(true);setDraftStatus("saving");setError("");
    try{
      const record=saved?
        await studioUpdate(isTemplate?"templates":"documents",saved._id,savePayload()):
        await studioCreate(isTemplate?"templates":"documents",savePayload());
      setSaved(record);setDirty(false);setDraftStatus("saved");
      if(!silent)toast.success(__studioT(isTemplate?(kind==="quote"?"Quote template saved":"Questionnaire template saved"):(kind==="quote"?"Quote saved":"Questionnaire saved")));
      await onSaved();
      return record;
    }catch(e){
      setError(e instanceof Error?e.message:"Could not save document");setDraftStatus("idle");
      return null;
    }finally{savingRef.current=false;setBusy(false);}
  };
  // Only already-saved drafts auto-save. New documents require explicit Save.
  useEffect(()=>{
    if(!saved||(!isTemplate&&saved.status!=="draft")||!dirty||busy||step!=="editor")return;
    const id=window.setTimeout(()=>{void persist(true)},1300);
    return ()=>window.clearTimeout(id);
    // Persist deliberately captures the latest editor state on each dirty update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[saved?._id,dirty,title,description,contactId,projectId,eventId,email,currency,questions,items,discount,tax,
    notes,autoInvoice,expiry,accent,busy,step,isTemplate]);
  const saveAsTemplate=async()=>{
    if(busy||locked)return;
    const issue=validate(true);
    if(issue){setError(issue);return;}
    setBusy(true);setError("");
    try{
      const payload=savePayload();
      const templatePayload={...payload,status:"active",contactId:"",projectId:"",email:"",dueDate:null,
        details:{...payload.details,eventId:""}};
      const record=isTemplate&&saved
        ?await studioUpdate("templates",saved._id,templatePayload)
        :await studioCreate("templates",templatePayload);
      if(isTemplate){setSaved(record);setDirty(false);setDraftStatus("saved");}
      toast.success(__studioT(isTemplate?(kind==="quote"?"Quote template updated":"Questionnaire template updated"):(kind==="quote"?"Quote template saved":"Questionnaire template saved")));
      await onSaved();
    }catch(e){setError(e instanceof Error?e.message:"Could not save reusable template");}
    finally{setBusy(false);}
  };
  const send=async()=>{
    if(isTemplate){toast.info(__studioT("Save the template, then use it to create a client document."));return;}
    if(locked){toast.info(__studioT("The document was already sent"));return;}
    if(savingRef.current||busy)return;
    const record=(!saved||dirty)?await persist():saved;
    if(!record)return;
    if(!(await confirmAction("Send this "+kind+" to "+email+"? The client will receive a secure link.", __studioT)))return;
    setBusy(true);setError("");
    try{
      const result=await studioSendContract(record._id);
      setSaved(result.record);setDirty(false);setPreview(true);
      toast.success(__studioT(kind==="quote"?"Quote sent to client":"Questionnaire sent to client"));
      await onSaved();
    }catch(e){setError(e instanceof Error?e.message:"Could not send document")}
    finally{setBusy(false);}
  };
  const copy=async()=>{
    if(isTemplate){toast.info(__studioT("Templates do not have client links. Create a document from the template first."));return;}
    if(!saved?._id){toast.error(__studioT("Save the draft before copying a public link"));return;}
    try{await copyStudioPublicLink("documents",saved._id);
      toast.success(__studioT(saved.status==="draft"?"Shareable draft preview link copied":"Client link copied"));}
    catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not copy public link"));}
  };
  const remove=async()=>{
    setActions(false);
    if(!saved||locked||!(await confirmAction("Delete this "+(isTemplate?"template":"draft")+"? This cannot be undone.", __studioT)))return;
    setBusy(true);
    try{
      await studioDelete(isTemplate?"templates":"documents",saved._id);
      toast.success(__studioT(isTemplate?"Template deleted":"Draft deleted"));
      await onSaved();onClose();
    }catch(e){setError(e instanceof Error?e.message:"Delete failed");setBusy(false);}
  };
  const close=async ()=>{
    if(busy)return;
    if(dirty&&!(await confirmAction("Discard unsaved changes?", __studioT)))return;
    onClose();
  };
  const changePreviewChoice=(id:string,value:string,multiple=false)=>{
    setPreviewSelections(old=>{
      if(!multiple)return {...old,[id]:value};
      const selected=Array.isArray(old[id])?old[id] as string[]:[];
      return {...old,[id]:selected.includes(value)?selected.filter(x=>x!==value):[...selected,value]};
    });
  };

  const label=(text:string)=> <span className="text-xs font-semibold text-[#242424]">{text}</span>;
  const questionBody=(q:Question,readonlyPreview=false)=>{
    const value=previewResponses[q.name]||"";
    const choose=(val:string)=>setPreviewResponses(old=>({...old,[q.name]:val}));
    return <div className="mt-4 space-y-2">
      {["radio","checkbox","select"].includes(q.type)?
        (q.type==="select"?
          <select className={field} value={value} onChange={e=>choose(e.target.value)}>
            <option value="">{__studioT("Choose an option")}</option>
            {q.options.filter(Boolean).map((opt,i)=><option key={i}>{opt}</option>)}
          </select>:
          <div className="space-y-3">
            {q.options.filter(Boolean).map((opt,i)=><label key={i} className="flex items-center gap-3 text-[13px] text-[#515151]">
              <input type={q.type==="radio"?"radio":"checkbox"} name={q.type==="radio"?q.name+"-preview":undefined}
                checked={q.type==="radio"?value===opt:value.split(" | ").includes(opt)}
                onChange={()=>{
                  if(q.type==="radio")choose(opt);
                  else{
                    const next=value?value.split(" | "):[];
                    choose((next.includes(opt)?next.filter(x=>x!==opt):[...next,opt]).join(" | "));
                  }
                }}/>
              {opt}
            </label>)}
            {q.allowOther&&<label className="flex items-center gap-3 text-xs text-[#555]">
              <input type={q.type==="radio"?"radio":"checkbox"} name={q.type==="radio"?q.name+"-preview":undefined}
                checked={value.includes("Other: ")} onChange={()=>choose("Other: Please specify")}/>{__studioT("Other")}</label>}
          </div>
        ):
      q.type==="textarea"?<textarea className={textarea} placeholder={__studioT("Your answer")} value={value} onChange={e=>choose(e.target.value)}/>:
      <input type={q.type==="date"?"date":"text"} className={field} placeholder={__studioT("Your answer")}
        value={value} onChange={e=>choose(e.target.value)}/>}
      {readonlyPreview&&q.required&&<p className="text-[11px] text-[#999]">{__studioT("Required")}</p>}
    </div>;
  };

  const clientPreviewData=kind==="questionnaire"?{
    title,description,status:saved?.status==="completed"?"completed":"in-progress",
    content:"",type:"questionnaire" as const,fields:questions.map(q=>({
      ...q,options:q.options.filter(Boolean).join(","),
    })),responses:saved?.details?.responses||{},amount:0,currency,
    accentColor:accent,
  }:{
    title,description,status:saved?.status==="completed"?"completed":"in-progress",
    content:"",type:"quote" as const,fields:[],responses:{},amount:totals.total,
    currency,quoteItems:items,discountPercent:discount,taxPercent:tax,notes,
    acceptedTotal:saved?.details?.acceptedTotal??null,
    acceptedSelections:saved?.details?.acceptedSelections||{},
    signerName:String(saved?.details?.signerName||""),
    acceptedAt:String(saved?.details?.acceptedAt||""),
    accentColor:accent,
  };
  const openClientPreview=()=>{
    if(busy)return;
    if(isTemplate){setPreview(true);return;}
    void previewStudioPublicDraft("documents",async()=>{
      if(saved&&!dirty)return saved;
      return persist();
    }).catch(e=>toast.error(__studioT(e instanceof Error?e.message:"Could not open the public preview.")));
  };

  if(step==="choose"){
    return <main className="fixed inset-0 z-[110] overflow-y-auto bg-white text-[#222]" role="dialog" aria-modal="true">
      <header className="flex h-16 items-center gap-4 border-b border-[#eee] px-6">
        <button aria-label={__studioT("Close quote wizard")} type="button" onClick={close}><X className="size-5"/></button>
        <span className="text-sm font-medium">{__studioT("New Quote")}</span>
      </header>
      <section className="mx-auto w-full max-w-[880px] px-6 pt-20 sm:pt-32">
        <h1 className="mb-6 text-2xl font-medium">{__studioT("Create a new quote")}</h1>
        <label className="block space-y-2">
          {label(__studioT("Client"))}
          <select className={field} value={contactId} onChange={e=>changeClient(e.target.value)}>
            <option value="">{__studioT("Choose a client")}</option>{contactOptions.map(c=><option key={c._id} value={c._id}>{c.title} · {c.email}</option>)}
          </select>
        </label>
        <label className="mt-7 block space-y-2">
          {label(__studioT("Link to"))}
          <select className={field} value={linkType} onChange={e=>changeLinkType(e.target.value as "none"|"project"|"event")}>
            <option value="none">{__studioT("Choose a link type")}</option><option value="project">{__studioT("Project")}</option><option value="event">{__studioT("Session / Event")}</option>
          </select>
        </label>
        {linkType==="project"&&<label className="mt-4 block space-y-2">
          {label(__studioT("Project"))}
          <select className={field} value={projectId} onChange={e=>changeProject(e.target.value)}>
            <option value="">{__studioT("Choose a project")}</option>
            {projects.filter(p=>!contactId||!p.contactId||p.contactId===contactId).map(p=><option key={p._id} value={p._id}>{p.title}</option>)}
          </select>
        </label>}
        {linkType==="event"&&<label className="mt-4 block space-y-2">
          {label(__studioT("Session / Event"))}
          <select className={field} value={eventId} onChange={e=>changeEvent(e.target.value)}>
            <option value="">{__studioT("Choose a session or event")}</option>
            {availableEvents.map(event=><option key={event._id} value={event._id}>{event.title} · {new Date(event.startAt).toLocaleDateString(__studioLocale)}</option>)}
          </select>
          <span className="block text-[10px] text-[#999]">{__studioT("Upcoming sessions/events and the previous 20 days")}</span>
        </label>}
        {error&&<p className="mt-5 bg-red-50 p-3 text-xs text-red-700">{__studioT(error)}</p>}
        <button type="button" className={green+" mt-7 min-w-[105px]"} onClick={()=>{
          if(!contactId){setError("Select a client");return;}
          if(linkType==="none"||(linkType==="project"&&!projectId)||(linkType==="event"&&!eventId)){setError("Choose a project or session/event");return;}
          setError("");setStep("editor");
        }}>{__studioT("Next")}</button>
      </section>
    </main>;
  }

  return <main className="fixed inset-0 z-[110] flex flex-col overflow-hidden bg-[#f5f5f5] text-[#262626]"
    role="dialog" aria-modal="true" aria-label={kind==="quote"?__studioT("Quote editor"):__studioT("Questionnaire editor")}>
    <header className="flex min-h-[64px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#e8e8e8] bg-white px-4 py-2 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button aria-label={__studioT("Back to Studio Manager")} type="button" onClick={close}><ArrowLeft className="size-5 text-[#777]"/></button>
        <div className="min-w-0">
          <input className="block max-w-[260px] border-0 bg-transparent text-[15px] font-semibold outline-none focus:border-b"
            value={title} onChange={e=>{setTitle(e.target.value);markDirty();}} disabled={locked}
            aria-label={kind==="quote"?__studioT("Quote title"):__studioT("Questionnaire title")} maxLength={220}/>
          <p className="mt-1 truncate text-[11px] text-[#19a995]">{linkType==="event"?(availableEvents.find(event=>event._id===eventId)?.title||__studioT("No session/event selected")):project?.title||(isTemplate?__studioT("Reusable template"):__studioT("No project selected"))}</p>
        </div>
        <span className="rounded-full bg-[#f4f3f3] px-3 py-2 text-[10px] font-bold uppercase text-[#888]">
          {isTemplate?__studioT("Template"):saved?.status||__studioT("draft")}</span>
        <p role="status" className="hidden text-[11px] text-[#aaa] lg:block">
          {draftStatus==="saving"?__studioT("Saving changes…"):dirty?__studioT("Unsaved changes"):saved?__studioT("All changes saved"):__studioT("New draft")}</p>
      </div>
      <div className="flex items-center gap-2 sm:gap-4">
        <div className="relative hidden sm:block">
          <button type="button" className="flex items-center gap-1 px-2 text-xs" onClick={()=>setActions(!actions)}>{__studioT("Actions ")}<ChevronDown className="size-3"/></button>
          {actions&&<div className="absolute right-0 top-7 z-30 min-w-[145px] border bg-white py-2 shadow-lg">
            {!isTemplate&&<button type="button" className="block w-full px-4 py-2 text-left text-xs hover:bg-[#eee]" onClick={()=>{setActions(false);void copy()}}>{__studioT("Copy Link")}</button>}
            {!locked&&saved&&<button type="button" className="block w-full px-4 py-2 text-left text-xs text-red-600 hover:bg-red-50" onClick={()=>void remove()}>{isTemplate?__studioT("Delete Template"):__studioT("Delete Draft")}</button>}
          </div>}
        </div>
        <button type="button" className="hidden px-2 text-xs sm:block" onClick={()=>{setDesign(!design);setPreview(false);}}>{__studioT("Edit Design")}</button>
        {preview&&!locked&&<button type="button" className={outline}
          onClick={()=>{setPreview(false);setDesign(false);}}>{__studioT("Edit ")}{kind==="quote"?__studioT("Quote"):__studioT("Questions")}</button>}
        <button type="button" disabled={busy} onClick={openClientPreview}
          className={outline+(preview?" bg-[#f5f0ff] text-[#6337d8]":"")}>
          <Eye className="size-4"/>{__studioT("Preview")}</button>
        {!locked&&!isTemplate&&<button type="button" className={outline} disabled={busy} onClick={()=>void saveAsTemplate()}>
          <Save className="size-4"/>{__studioT("Save as Template")}</button>}
        {!locked&&<button type="button" className={outline+(isTemplate?"":" hidden sm:inline-flex")} disabled={busy} onClick={()=>void persist()}>
          <Save className="size-4"/>{isTemplate?__studioT("Save Template"):__studioT("Save Draft")}</button>}
        {!locked&&!isTemplate&&<button type="button" className={green} disabled={busy} onClick={()=>void send()}>
          {busy?<Loader2 className="size-4 animate-spin"/>:<Mail className="size-4"/>}
          <span className="hidden sm:inline">{__studioT("Send ")}{kind==="quote"?__studioT("Quote"):__studioT("Questionnaire")}</span>
          <span className="sm:hidden">{__studioT("Send")}</span>
        </button>}
        {locked&&!isTemplate&&<button type="button" className={outline} onClick={()=>void copy()}><Copy className="size-4"/>{__studioT("Copy Link")}</button>}
      </div>
    </header>
    <div className="flex min-h-0 flex-1">
      <aside className="hidden w-[265px] shrink-0 overflow-y-auto border-r border-[#e7e7e7] bg-white px-6 py-7 md:block lg:w-[295px]">
        {!isTemplate&&<>
          <h2 className="text-sm font-semibold">{__studioT("Client")}</h2>
          <div className="mt-5 flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f1eef8] text-xs font-medium text-[#423856]">
              {initialism(client?.title||"Client")}</div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold">{client?.title||__studioT("Select client")}</p>
              <p className="truncate text-[11px] text-[#888]">{client?.email||__studioT("Email required to send")}</p>
            </div>
          </div>
          <label className="mt-6 block space-y-2">
            {label(__studioT("Client"))}
            <select className={field} disabled={locked} value={contactId} onChange={e=>changeClient(e.target.value)}>
              <option value="">{__studioT("Choose a client")}</option>
              {contactOptions.map(c=><option key={c._id} value={c._id}>{c.title}</option>)}
            </select>
          </label>
          <label className="mt-5 block space-y-2">
            {label(__studioT("Link to"))}
            <select className={field} disabled={locked} value={linkType} onChange={e=>changeLinkType(e.target.value as "none"|"project"|"event")}>
              <option value="none">{__studioT("No linked record")}</option><option value="project">{__studioT("Project")}</option><option value="event">{__studioT("Session / Event")}</option>
            </select>
          </label>
          {linkType==="project"&&<label className="mt-4 block space-y-2">
            {label(__studioT("Project"))}
            <select className={field} disabled={locked} value={projectId} onChange={e=>changeProject(e.target.value)}>
              <option value="">{__studioT("Choose a project")}</option>
              {projects.map(p=><option key={p._id} value={p._id}>{p.title}</option>)}
            </select>
          </label>}
          {linkType==="event"&&<label className="mt-4 block space-y-2">
            {label(__studioT("Session / Event"))}
            <select className={field} disabled={locked} value={eventId} onChange={e=>changeEvent(e.target.value)}>
              <option value="">{__studioT("Choose a session or event")}</option>
              {availableEvents.map(event=><option key={event._id} value={event._id}>{event.title} · {new Date(event.startAt).toLocaleDateString(__studioLocale)}</option>)}
            </select>
            <span className="block text-[10px] text-[#999]">{__studioT("Upcoming sessions/events and the previous 20 days")}</span>
          </label>}
        </>}
        <h3 className="mt-9 text-sm font-semibold">{__studioT("Settings")}</h3>
        {kind==="quote"&&<>
          <label className="mt-6 flex items-center justify-between gap-3 text-xs font-semibold">{__studioT("Auto create invoice")}<input type="checkbox" disabled={locked} checked={autoInvoice} onChange={e=>{setAutoInvoice(e.target.checked);markDirty();}}
              className="size-4 accent-[#19bca5]"/></label>
          <p className="mt-2 text-[11px] leading-5 text-[#999]">{__studioT("Generate a draft invoice when the client accepts the quote.")}</p>
          <label className="mt-7 block space-y-2">{label(__studioT("Currency"))}
            <select className={field} disabled={locked} value={currency} onChange={e=>{setCurrency(e.target.value);markDirty();}}>
              {["BDT","EUR","USD","GBP","SGD","INR"].map(c=><option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </>}
        <label className="mt-7 block space-y-2">{label(__studioT("Document expiry"))}
          <input type="date" disabled={locked} className={field} value={expiry} onChange={e=>{setExpiry(e.target.value);markDirty();}}/></label>
        <p className="mt-3 text-[11px] leading-5 text-[#999]">{__studioT("The recipient should respond before this date. Keep a copy for your records.")}</p>
        <p className="mt-10 border-t pt-5 text-[11px] leading-6 text-[#999]">{__studioT("Drafts can be edited. After sending, clients receive a link and the document is locked from further changes.")}</p>
      </aside>
      <section className={"min-w-0 flex-1 overflow-y-auto bg-[#f5f5f5] "+(preview?"py-3 sm:px-5":"px-4 py-8 sm:px-8 lg:py-12")}>
        {preview?<StudioPublic kind={kind} token="" ownerPreview data={clientPreviewData}/>:
          <div className="mx-auto w-full max-w-[740px]">
          <div className="mb-5 grid gap-4 border border-[#e5e5e5] bg-white p-5 md:hidden">
            {!isTemplate&&<>
              <label className="space-y-2">{label(__studioT("Client"))}
                <select className={field} disabled={locked} value={contactId}
                  onChange={e=>changeClient(e.target.value)}>
                  <option value="">{__studioT("Choose a client")}</option>
                  {contactOptions.map(c=><option key={c._id} value={c._id}>{c.title}</option>)}
                </select></label>
              <label className="space-y-2">{label(__studioT("Link to"))}
                <select className={field} disabled={locked} value={linkType} onChange={e=>changeLinkType(e.target.value as "none"|"project"|"event")}>
                  <option value="none">{__studioT("No linked record")}</option><option value="project">{__studioT("Project")}</option><option value="event">{__studioT("Session / Event")}</option>
                </select></label>
              {linkType==="project"&&<label className="space-y-2">{label(__studioT("Project"))}
                <select className={field} disabled={locked} value={projectId} onChange={e=>changeProject(e.target.value)}>
                  <option value="">{__studioT("Choose a project")}</option>
                  {projects.map(p=><option key={p._id} value={p._id}>{p.title}</option>)}
                </select></label>}
              {linkType==="event"&&<label className="space-y-2">{label(__studioT("Session / Event"))}
                <select className={field} disabled={locked} value={eventId} onChange={e=>changeEvent(e.target.value)}>
                  <option value="">{__studioT("Choose a session or event")}</option>
                  {availableEvents.map(event=><option key={event._id} value={event._id}>{event.title} · {new Date(event.startAt).toLocaleDateString(__studioLocale)}</option>)}
                </select></label>}
            </>}
            {kind==="quote"&&<>
              <label className="flex items-center gap-3 text-xs font-semibold">
                <input type="checkbox" disabled={locked} checked={autoInvoice}
                  onChange={e=>{setAutoInvoice(e.target.checked);markDirty();}}/>{__studioT("Auto-create draft invoice when quote is accepted")}</label>
              <label className="space-y-2">{label(__studioT("Currency"))}
                <select className={field} disabled={locked} value={currency}
                  onChange={e=>{setCurrency(e.target.value);markDirty();}}>
                  {["BDT","EUR","USD","GBP","SGD","INR"].map(c=><option key={c}>{c}</option>)}
                </select></label>
            </>}
          </div>
          {error&&<p role="alert" className="mb-5 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{__studioT(error)}</p>}
          {design&&<div className="mb-5 flex items-center gap-4 border border-[#e2e2e2] bg-white p-5 text-sm">
            <Settings2 className="size-5 text-[#777]"/>{__studioT("Accent colour")}<input aria-label={__studioT("Document accent colour")} type="color" disabled={locked} value={accent}
              onChange={e=>{setAccent(e.target.value);markDirty();}}/>
            <button type="button" onClick={()=>setDesign(false)} className="ml-auto text-xs text-[#777]">{__studioT("Done")}</button>
          </div>}
          <div className="border border-[#e7e7e7] bg-white px-6 py-7 sm:px-8">
            <h2 className="text-[16px] font-semibold">{title||__studioT("Untitled document")}</h2>
            {preview?
              description&&<p className="mt-5 whitespace-pre-wrap text-sm leading-7 text-[#555]">{description}</p>:
              <textarea className={textarea+" mt-5 min-h-[105px]"} disabled={locked}
                placeholder={__studioT("Add description (optional)")} value={description}
                onChange={e=>{setDescription(e.target.value);markDirty();}}/>}
            {kind==="quote"&&<p className="mt-6 text-[11px] text-[#888]">{__studioT("Prepared for ")}{client?.title||__studioT("your client")} · {project?.title||__studioT("No project")}</p>}
          </div>
          {kind==="questionnaire"?<div className="mt-8 space-y-6">
            {!questions.length&&!preview&&<div className="border border-dashed border-[#ddd] bg-white px-6 py-10 text-center text-xs text-[#888]">{__studioT("No questions yet. Click the green plus to add your first question.")}</div>}
            {questions.map((q,index)=><div key={q.name} className="border border-[#e8e8e8] bg-white px-6 py-7 sm:px-8">
              {preview?<>
                <h3 className="text-sm font-semibold">{q.label||"Question "+(index+1)}{q.required&&" *"}</h3>
                {questionBody(q,true)}
              </>:<>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-3 text-xs font-semibold">
                    <span className="grid size-7 place-items-center bg-[#ecf8f0] text-[#358e79]"><CheckCircle2 className="size-4"/></span>
                    <select aria-label={"Question type "+(index+1)} value={q.type} disabled={locked}
                      className="bg-white text-xs font-semibold outline-none"
                      onChange={e=>{
                        const type=e.target.value as QuestionType;
                        setQuestion(index,{type,options:["radio","checkbox","select"].includes(type)?(q.options.length?q.options:["Option 1"]):[],allowOther:false});
                      }}>
                      {kinds.map(([value,name])=><option key={value} value={value}>{name}</option>)}
                    </select>
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-[11px] text-[#777]">
                      <input type="checkbox" disabled={locked} checked={q.required}
                        onChange={e=>setQuestion(index,{required:e.target.checked})}/>{__studioT("Required")}</label>
                    {!locked&&<button type="button" className="p-2 text-[#999] hover:text-red-600"
                      title={__studioT("Delete question")} onClick={()=>{setQuestions(old=>old.filter((_,i)=>i!==index));markDirty();}}><Trash2 className="size-4"/></button>}
                  </div>
                </div>
                <input className={field+" mt-5"} disabled={locked} value={q.label}
                  placeholder={__studioT("Type your question here")} onChange={e=>setQuestion(index,{label:e.target.value})}/>
                {["radio","checkbox","select"].includes(q.type)?<div className="mt-5 space-y-3">
                  {q.options.map((value,i)=><div key={i} className="flex items-center gap-3">
                    <input type={q.type==="checkbox"?"checkbox":"radio"} disabled aria-label={__studioT("Option marker")}/>
                    <input className="min-h-9 flex-1 border-b border-[#eee] bg-white text-[13px] outline-none focus:border-[#19bca5]"
                      disabled={locked} placeholder={"Option "+(i+1)} value={value}
                      onChange={e=>setQuestion(index,{options:q.options.map((x,j)=>j===i?e.target.value:x)})}/>
                    {!locked&&q.options.length>1&&<button type="button" title={__studioT("Remove option")} onClick={()=>
                      setQuestion(index,{options:q.options.filter((_,j)=>i!==j)})}><X className="size-4 text-[#aaa]"/></button>}
                  </div>)}
                  {!locked&&q.options.length<25&&<button type="button" className="flex items-center gap-2 text-xs" style={{color:accent}}
                    onClick={()=>setQuestion(index,{options:[...q.options,"Option "+(q.options.length+1)]})}>
                    <Plus className="size-4"/>{__studioT("Add option")}</button>}
                  {["radio","checkbox"].includes(q.type)&&<label className="mt-2 flex items-center gap-2 text-xs text-[#777]">
                    <input type="checkbox" disabled={locked} checked={q.allowOther} onChange={e=>setQuestion(index,{allowOther:e.target.checked})}/>{__studioT("Include an \"Other\" answer")}</label>}
                </div>:<div className="mt-5 border-b border-[#ddd] px-1 py-3 text-xs text-[#aaa]">
                  {q.type==="textarea"?__studioT("Client writes a paragraph here"):q.type==="date"?__studioT("Client selects a date"):__studioT("Client types a short answer")}</div>}
              </>}
            </div>)}
            {!preview&&!locked&&<div className="relative flex justify-center">
              <button type="button" aria-label={__studioT("Add question")} className="grid size-9 place-items-center rounded-full text-white"
                style={{backgroundColor:accent}} onClick={()=>setAddQuestion(!addQuestion)}><Plus className="size-5"/></button>
              {addQuestion&&<div className="absolute top-11 z-10 min-w-[220px] border border-[#ddd] bg-white p-2 shadow-xl">
                {kinds.map(([type,name])=><button key={type} type="button" className="block w-full px-4 py-3 text-left text-xs hover:bg-[#f3f3f3]"
                  onClick={()=>{setQuestions(old=>[...old,question(type)]);setAddQuestion(false);markDirty();}}>{name}</button>)}
              </div>}
            </div>}
          </div>:<div className="mt-8 border border-[#e8e8e8] bg-white px-6 py-8 sm:px-8">
            <h2 className="text-lg font-semibold">{__studioT("Items")}</h2>
            {!items.length&&!preview?<div className="mt-6 bg-[#f7f7f7] px-5 py-6">
              <p className="mb-5 text-center text-sm font-semibold">{__studioT("Select quote item type to begin")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(["standard","selection","optional"] as const).map(type=><button type="button" key={type}
                  className="min-h-[130px] border border-transparent bg-white p-3 text-center hover:border-[#19bca5]"
                  onClick={()=>{setItems([createQuoteItem(type)]);markDirty();}}>
                  <span className="mx-auto grid size-9 place-items-center bg-[#eaf5f0] text-[#408d7d]">
                    {type==="standard"?<LayoutList className="size-4"/>:type==="selection"?<CheckCircle2 className="size-4"/>:<FileCheck2 className="size-4"/>}
                  </span>
                  <span className="mt-4 block text-xs font-semibold">{type==="standard"?__studioT("Standard Item"):type==="selection"?__studioT("Client Selection"):__studioT("Optional Items")}</span>
                  <span className="mt-2 block text-[11px] text-[#888]">{type==="standard"?__studioT("Included in quote"):type==="selection"?__studioT("Client selects one"):__studioT("Client chooses any")}</span>
                </button>)}
              </div>
            </div>:<>
              <div className="mt-6 grid grid-cols-[minmax(0,1fr)_55px_100px] gap-2 border-b pb-2 text-[10px] font-semibold uppercase tracking-wider text-[#aaa] sm:grid-cols-[minmax(0,1fr)_70px_115px]">
                <span>{__studioT("Items")}</span><span>{__studioT("Qty")}</span><span>{__studioT("Price")}</span>
              </div>
              {items.map((item,index)=><div key={item.id} className="mt-4 bg-[#f7f7f7] px-4 py-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold">
                    {item.type==="standard"?__studioT("Standard Item"):item.type==="selection"?__studioT("Client Selection"):__studioT("Optional Items")}</span>
                  {!preview&&!locked&&<button type="button" title={__studioT("Remove item")} className="text-[#999] hover:text-red-600"
                    onClick={()=>{setItems(old=>old.filter((_,i)=>i!==index));markDirty();}}><Trash2 className="size-4"/></button>}
                </div>
                {item.type==="standard"?<div className="grid grid-cols-[minmax(0,1fr)_55px_100px] gap-2 sm:grid-cols-[minmax(0,1fr)_70px_115px]">
                  <div className="space-y-2">
                    {preview?<p className="text-xs font-semibold">{item.title||__studioT("Service")}</p>:
                      <input className={field} disabled={locked} placeholder={__studioT("Item name")} value={item.title}
                        onChange={e=>setQuote(index,{title:e.target.value})}/>}
                    {preview?<p className="text-xs text-[#777]">{item.description}</p>:
                      <input className={field} disabled={locked} placeholder={__studioT("Item description")} value={item.description}
                        onChange={e=>setQuote(index,{description:e.target.value})}/>}
                  </div>
                  {preview?<span className="text-xs">{item.quantity}</span>:<input className={field} type="number" min=".01" step=".01" aria-label={__studioT("Item quantity")} disabled={locked}
                    value={item.quantity} onChange={e=>setQuote(index,{quantity:Number(e.target.value)})}/>}
                  {preview?<span className="text-xs">{money(item.unitPrice)}</span>:<input className={field} type="number" min="0" step=".01" aria-label={__studioT("Unit price")} disabled={locked}
                    value={item.unitPrice} onChange={e=>setQuote(index,{unitPrice:Number(e.target.value)})}/>}
                </div>:<>
                  {preview?<p className="mb-4 text-sm font-semibold">{item.title}</p>:<input className={field+" mb-4 max-w-sm"} disabled={locked}
                    aria-label={__studioT("Selection group title")} placeholder={__studioT("e.g. Packages")} value={item.title}
                    onChange={e=>setQuote(index,{title:e.target.value})}/>}
                  <p className="mb-4 text-[11px] text-[#888]">{item.type==="selection"?__studioT("Client must select one option"):__studioT("Client may select any options")}</p>
                  {item.options.map((option,optionIndex)=><div className="mb-3 grid grid-cols-[22px_minmax(0,1fr)_55px_100px] items-start gap-2 sm:grid-cols-[22px_minmax(0,1fr)_70px_115px]" key={option.id}>
                    <input type={item.type==="selection"?"radio":"checkbox"} disabled={!preview||locked}
                      checked={item.type==="selection"?previewSelections[item.id]===option.id:
                        Array.isArray(previewSelections[item.id])&&(previewSelections[item.id] as string[]).includes(option.id)}
                      name={item.type==="selection"?item.id:undefined}
                      onChange={()=>changePreviewChoice(item.id,option.id,item.type==="optional")} className="mt-3 accent-[#19bca5]"/>
                    <div className="space-y-2">
                      {preview?<><p className="text-xs font-semibold">{option.name||__studioT("Item")}</p><p className="text-[11px] text-[#777]">{option.description}</p></>:
                        <><input className={field} disabled={locked} value={option.name} placeholder={__studioT("Option name")}
                          onChange={e=>setOption(index,optionIndex,{name:e.target.value})}/>
                        <input className={field} disabled={locked} value={option.description} placeholder={__studioT("Option description")}
                          onChange={e=>setOption(index,optionIndex,{description:e.target.value})}/></>}
                    </div>
                    {preview?<span className="mt-3 text-xs">{option.quantity}</span>:
                      <input className={field} type="number" min=".01" step=".01" disabled={locked}
                        aria-label={__studioT("Option quantity")} value={option.quantity}
                        onChange={e=>setOption(index,optionIndex,{quantity:Number(e.target.value)})}/>}
                    <div className="flex items-center gap-1">
                      {preview?<span className="mt-3 text-xs">{money(option.unitPrice)}</span>:
                        <><input className={field} type="number" min="0" step=".01" disabled={locked}
                          aria-label={__studioT("Option unit price")} value={option.unitPrice}
                          onChange={e=>setOption(index,optionIndex,{unitPrice:Number(e.target.value)})}/>
                        {!locked&&item.options.length>1&&<button type="button" aria-label={__studioT("Remove option")} onClick={()=>
                          setQuote(index,{options:item.options.filter((_,j)=>j!==optionIndex)})}><X className="size-4 text-[#aaa]"/></button>}</>}
                    </div>
                  </div>)}
                  {!preview&&!locked&&item.options.length<25&&<button type="button"
                    className="flex items-center gap-2 text-xs text-[#17ad99]" onClick={()=>setQuote(index,{options:[
                      ...item.options,{id:newQuoteId(),name:"",description:"",quantity:1,unitPrice:0},
                    ]})}><Plus className="size-4"/>{__studioT("Add option")}</button>}
                </>}
              </div>)}
            </>}
            {!preview&&!locked&&items.length>0&&<div className="relative mt-5">
              <button type="button" onClick={()=>setAddQuoteItem(!addQuoteItem)}
                className="flex items-center gap-1 text-xs font-semibold text-[#18ad99]">
                <Plus className="size-4"/>{__studioT("Add Item ")}<ChevronDown className="size-3"/></button>
              {addQuoteItem&&<div className="absolute top-7 z-10 min-w-[200px] border bg-white p-2 shadow-lg">
                {(["standard","selection","optional"] as const).map(type=><button type="button" key={type}
                  className="block w-full px-4 py-3 text-left text-xs hover:bg-[#f3f3f3]"
                  onClick={()=>{setItems(old=>[...old,createQuoteItem(type)]);setAddQuoteItem(false);markDirty();}}>
                  {type==="standard"?__studioT("Standard Item"):type==="selection"?__studioT("Client Selection"):__studioT("Optional Items")}
                </button>)}
              </div>}
            </div>}
            <div className="mt-6 ml-auto max-w-[275px] space-y-4 text-xs">
              <div className="flex justify-between"><span>{__studioT("Subtotal")}</span>
                <span>{items.some(x=>x.type!=="standard")&&!preview?__studioT("From "):""}{money(preview?previewTotals.subtotal:totals.subtotal)}</span></div>
              {!preview&&<div className="grid grid-cols-[1fr_75px] items-center gap-2">
                <label htmlFor="quote-discount">{__studioT("Add discount %")}</label><input id="quote-discount" className={field} disabled={locked}
                  min="0" max="100" step=".01" type="number" value={discount} onChange={e=>{setDiscount(Number(e.target.value));markDirty();}}/>
                <label htmlFor="quote-tax">{__studioT("Add tax %")}</label><input id="quote-tax" className={field} disabled={locked}
                  min="0" max="100" step=".01" type="number" value={tax} onChange={e=>{setTax(Number(e.target.value));markDirty();}}/>
              </div>}
              {(discount>0||preview)&&<div className="flex justify-between"><span>{__studioT("Discount ")}{discount}%</span><span>-{money(preview?previewTotals.discount:totals.discount)}</span></div>}
              {(tax>0||preview)&&<div className="flex justify-between"><span>{__studioT("Tax ")}{tax}%</span><span>{money(preview?previewTotals.tax:totals.tax)}</span></div>}
              <div className="flex justify-between border-t border-[#ddd] pt-4 text-sm font-semibold">
                <span>{__studioT("Total")}</span><span>{items.some(x=>x.type!=="standard")&&!preview?__studioT("From "):""}{money(preview?previewTotals.total:totals.total)}</span>
              </div>
            </div>
            <div className="mt-12">
              <h3 className="text-xs font-semibold">{__studioT("Notes")}</h3>
              {preview?<p className="mt-3 whitespace-pre-wrap text-xs leading-6 text-[#777]">{notes}</p>:
                <textarea className={textarea+" mt-3 max-w-[340px]"} disabled={locked} value={notes}
                  onChange={e=>{setNotes(e.target.value);markDirty();}}/>}
            </div>
          </div>}
          {kind==="questionnaire"&&preview&&
            <p className="mt-7 text-center text-xs text-[#888]">{__studioT("Preview only · The client completes these questions through the secure shared link.")}</p>}
        </div>}
      </section>
    </div>
  </main>;
}
