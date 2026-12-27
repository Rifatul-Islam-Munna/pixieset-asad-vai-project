"use client";
import { useStudioLanguage, StudioLanguageSwitch } from "./studio-language-provider";

import { confirmAction, promptAction } from "@/lib/app-dialog";
import Link from "next/link";
import { DashboardProductSwitcher } from "@/components/dashboard/dashboard-product-switcher";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  Archive, ArrowLeft, ArrowRight, BarChart3, Bell, CalendarDays, Check, ChevronDown,
  CircleDollarSign, ClipboardList, Copy, CreditCard, Ellipsis, ExternalLink, FileCheck2,
  FilePenLine, FilePlus2, FileText, Folder, Inbox, LayoutGrid, List, ListChecks, Loader2,
  Mail, Menu, Plus, Search, Settings, ShieldCheck, SlidersHorizontal, SquareStack,
  Tag, Trash2, Users, WalletCards, X,
} from "lucide-react";
import { toast } from "sonner";
import {
  studioCreate, studioDelete, studioList, studioOverview, studioRecordPayment, studioDetail,
  studioSendContract, studioSendInvoice, studioShareUrl,studioUpdate, studioBookingOverview, studioProjectPayments, studioFinancialReport,
  type StudioKind, type StudioRecord, type StudioOverview, type StudioBookings, type StudioProjectPayment, type StudioFinancialReport,
  type StudioList,
} from "@/actions/studio";
import { StudioEditor } from "./studio-editors";
import { StudioSubscription } from "./studio-subscription";
import { StudioBookingsPage } from "./studio-bookings";
import { StudioYearlyReport } from "./studio-yearly-report";
import { StudioNotificationBell } from "./studio-notification-bell";
import { StudioCommunicationsPage } from "./studio-communications";
import { StudioHeaderSearch, StudioHeaderNew } from "./studio-header-new";
import { StudioFormDesigner } from "./studio-form-designer";
import { StudioInvoiceDesigner } from "./studio-invoice-designer";
import { StudioEmailComposer } from "./studio-email";
import { StudioProjectDetail } from "./studio-project-detail";
import { StudioProjectCreate } from "./studio-project-create";
import { StudioProjectSheet } from "./studio-project-sheet";
import { StudioTodosPage } from "./studio-todos";
import { StudioContractEditor } from "./studio-contract-editor";
import { StudioDocumentDesigner } from "./studio-document-designer";
import { StudioStageDialog } from "./studio-stage-dialog";
import { StudioPaymentSettings } from "./studio-payment-settings";
import { StudioPaymentLinkEditor } from "./studio-payment-link-editor";
import {studioPaymentLinkSites} from "@/actions/studio-payment-links";
import {previewStudioPublicDraft} from "./studio-public-links";

const BASE = "/dashboard/studio-management";
const PRIMARY = "bg-[#6337d8] text-white hover:bg-[#532ac2]";
const BTN = "inline-flex h-10 items-center justify-center gap-2 px-4 text-sm font-semibold transition disabled:opacity-50";
const OUTLINE = "inline-flex h-10 items-center justify-center gap-2 border border-[#e8e5ee] bg-white px-4 text-sm font-medium text-[#44414c] hover:bg-[#f6f4f9]";
const SMALL_HEADING = "text-[10px] font-semibold uppercase tracking-[.13em] text-[#96919e]";
const INK = "#25212d";
type StudioNavItem = { label: string; page: string; icon: LucideIcon; children?: StudioNavItem[] };
const nav: StudioNavItem[] = [
  { label: "Home", page: "home", icon: LayoutGrid },
  { label: "Calendar", page: "calendar", icon: CalendarDays },
  { label: "Communications", page: "communications", icon: Mail },
  { label: "Appointments", page: "appointments", icon: CalendarDays },
  { label: "Events", page: "events", icon: FileCheck2 },
  { label: "Event Workflow", page: "event-workflow", icon: ListChecks },
  { label: "To-dos", page: "todos", icon: ListChecks },
  { label: "Reports", page: "reports", icon: BarChart3 },
  { label: "Projects", page: "projects", icon: Folder },
  { label: "Analytics", page: "analytics", icon: BarChart3 },
  { label: "Inbox", page: "inbox", icon: Inbox },
  { label: "Contacts", page: "contacts", icon: Users, children: [
    { label: "Contacts", page: "contacts", icon: Users },
    { label: "Contact Forms", page: "contact-forms", icon: FilePenLine },
  ] },
  { label: "Payments", page: "invoices", icon: CircleDollarSign, children: [
    { label: "Invoices", page: "invoices", icon: FileText },
    { label: "Payment Links", page: "payment-links", icon: WalletCards },
    { label: "Transactions", page: "transactions", icon: CreditCard },
  ] },
  { label: "Bookings", page: "session-types", icon: CalendarDays, children: [
    { label: "Session Types", page: "session-types", icon: ClipboardList },
    { label: "Sessions", page: "sessions", icon: FileCheck2 },
    { label: "Collaborations", page: "collaborations", icon: Users },
    { label: "Booking Site", page: "booking-site", icon: LayoutGrid },
  ] },
  { label: "Documents", page: "contracts", icon: FileText, children: [
    { label: "Contracts", page: "contracts", icon: FilePenLine },
    { label: "Questionnaires", page: "questionnaires", icon: ClipboardList },
    { label: "Quotes", page: "quotes", icon: FilePlus2 },
  ] },
  { label: "Templates", page: "templates", icon: SquareStack },
  { label: "Subscription", page: "subscription", icon: CreditCard },
  { label: "Settings", page: "settings", icon: Settings },
];
const allPages = nav.flatMap((n) => [n.page, ...(n.children ? [...n.children.map((x) => x.page)] : [])]);
type EditorState = { kind: StudioKind; initial?: StudioRecord | null; subtype?: string; defaults?: {contactId?:string;projectId?:string;email?:string} };
type RecordMap = Partial<Record<StudioKind, StudioRecord[]>>;

const stagesDefault = ["inquiry", "booked", "post-production", "completed"];
const stageColor: Record<string,string> = {
  inquiry: "bg-[#fff8dd] text-[#a77300]", booked: "bg-[#f1edff] text-[#6950b6]",
  "post-production": "bg-[#e8f7fe] text-[#3181a4]", completed: "bg-[#e9f8ec] text-[#40834e]",
  cancelled: "bg-[#fceef1] text-[#c04f63]", sending: "bg-[#fff8e6] text-[#9a6b13]", failed: "bg-[#fff0f0] text-[#bf3f4d]",
};
function badge(status: string) {
  return "inline-flex items-center gap-2 whitespace-nowrap px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.05em] " +
    (stageColor[status] || (status==="paid" || status==="client" || status==="active" || status==="published" ? "bg-[#eaf9ef] text-[#3c9055]" :
      status==="lead" || status==="pending" ? "bg-[#e9f3ff] text-[#3d78af]" : "bg-[#f4f3f6] text-[#797681]"));
}
function money(amount?: number, currency="EUR") {
  return currency + " " + Number(amount||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
}
function dateLabel(value?: string) {
  if(!value)return "TBD";
  const d=new Date(value);return Number.isNaN(d.getTime())?"TBD":d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"});
}
function timeAgo(value?: string) {return value?dateLabel(value):"—";}
function nice(value: string) {return value.split("-").map(x=>x.slice(0,1).toUpperCase()+x.slice(1)).join(" ");}
function initials(value: string) {return value.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()||"CL";}
function array(data: RecordMap, kind: StudioKind) {return data[kind]||[];}
function recordKinds(page:string):StudioKind[] {
  if(page==="analytics")return ["projects","invoices","messages","contacts"];
  if(page==="projects")return ["projects","contacts","settings"];
  if(page==="todos")return ["projects"];
  if(page==="contacts")return ["contacts","projects"];
  if(page==="communications")return ["contacts"];
  if(["calendar","sessions","collaborations","appointments","events","event-workflow"].includes(page))return ["contacts","projects"];
  if(page==="contact-forms")return ["forms"];
  if(page==="inbox")return ["messages","contacts","projects"];
  if(page==="invoices")return ["invoices","contacts","projects"];
  if(page==="payment-links")return ["payment-links","contacts","projects"];
  if(page==="transactions")return ["transactions"];
  if(page==="reports")return ["invoices","transactions","projects"];
  if(page==="templates")return ["templates","contacts","projects"];
  if(["contracts","questionnaires","quotes"].includes(page))return ["documents","contacts","projects","templates"];
  if(page==="discounts")return ["discounts"];
  if(page==="settings")return ["settings"];
  return [];
}
const recordPage = (page: string): StudioKind | null => {
  if(["projects","contacts","invoices","templates","discounts","settings","transactions","payment-links"].includes(page)) return page as StudioKind;
  if(page==="contact-forms")return "forms";
  if(page==="inbox")return "messages";
  if(["contracts","questionnaires","quotes"].includes(page))return "documents";
  return null;
};
const typeForPage = (page:string) => page==="contracts"?"contract":page==="quotes"?"quote":page==="questionnaires"?"questionnaire":undefined;
const titleForPage:Record<string,string> = {
  "home":"Home","communications":"Communications","analytics":"Analytics","projects":"Projects","todos":"To-dos","contacts":"Contacts","contact-forms":"Contact Forms",
  "inbox":"Inbox","invoices":"Invoices","payment-links":"Payment Links","transactions":"Transactions",
  "reports":"Reports","session-types":"Session Types","sessions":"Sessions","calendar":"Calendar","appointments":"Appointments","events":"Events","event-workflow":"Event Workflow",
  "booking-site":"Booking Site","discounts":"Discounts","contracts":"Contracts",
  "questionnaires":"Questionnaires","quotes":"Quotes","collaborations":"Collaborations","templates":"Templates","settings":"Settings","subscription":"Subscription",
};

export function StudioManager({ page: requestedPage = "home", projectId, sessionTypeId, initialContactId, initialCommunicationId, initialEventId, newContact=false }: { page?: string; projectId?: string; sessionTypeId?: string; initialContactId?:string; initialCommunicationId?:string;initialEventId?:string;newContact?:boolean }) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const router=useRouter();
  const page = allPages.includes(requestedPage) ? requestedPage : "calendar";
  const [records, setRecords] = useState<RecordMap>({});
  const [overview,setOverview]=useState<StudioOverview|null>(null);
  const [bookings,setBookings]=useState<StudioBookings|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [mobileOpen,setMobileOpen]=useState(false);
  const [navOpen,setNavOpen]=useState<string[]>([]);
  const [editor,setEditor]=useState<EditorState|null>(newContact&&requestedPage==="contacts"?{kind:"contacts",initial:null}:null);
  const [contractDesigner,setContractDesigner]=useState<{
    initial:StudioRecord|null;
    project:StudioRecord|null;
    client:StudioRecord|null;
    asTemplate:boolean;
  }|null>(null);
  const [designer,setDesigner]=useState<{kind:"forms"|"invoices";initial:StudioRecord|null;defaults?:{contactId?:string;projectId?:string};templateMode?:boolean}|null>(null);
  const [documentDesigner,setDocumentDesigner]=useState<{
    kind:"questionnaire"|"quote";initial:StudioRecord|null;
    defaults?:{contactId?:string;projectId?:string;email?:string};
    contextClient?:StudioRecord|null;
    templateMode?:boolean;
  }|null>(null);
  const [emailComposer,setEmailComposer]=useState<{contactId?:string;email?:string;projectId?:string;template?:StudioRecord|null}|null>(null);
  const [paymentLinkDesigner,setPaymentLinkDesigner]=useState<StudioRecord|"new"|null>(null);
  const [projectPayments,setProjectPayments]=useState<StudioProjectPayment[]>([]);
  const [financialReport,setFinancialReport]=useState<StudioFinancialReport|null>(null);
  const [search,setSearch]=useState("");
  const [tab,setTab]=useState("");
  const [projectView,setProjectView]=useState<"board"|"list"|"archived">("board");
  const [stagePrompt,setStagePrompt]=useState(false);
  const [chosenRecord,setChosenRecord]=useState<StudioRecord|null>(null);
  const [revision,setRevision]=useState(0);

  const refresh=useCallback(async()=>{
    setLoading(true);setError("");
    try {
      const kinds=recordKinds(page);
      const wantsBooking=Boolean(sessionTypeId)||Boolean(emailComposer)||["analytics","session-types","sessions","collaborations","calendar","booking-site","projects","invoices","contracts","questionnaires","quotes","templates","appointments","events","event-workflow"].includes(page);
      const [lists, home, booking, payments, financial] = await Promise.all([
        Promise.all(kinds.map(async (kind)=>[kind,(await studioList(kind,kind==="projects"?{archived:"all",limit:250}:{limit:250})).items] as const)),
        page==="analytics"?studioOverview():Promise.resolve(null),
        wantsBooking?studioBookingOverview():Promise.resolve(null),
        page==="projects"?studioProjectPayments():Promise.resolve([] as StudioProjectPayment[]),
        ["analytics","reports","home"].includes(page)?studioFinancialReport():Promise.resolve(null),
      ]);
      setRecords(Object.fromEntries(lists) as RecordMap);
      setRevision(v=>v+1);
      if(page==="projects")setProjectPayments(payments);
      if(["analytics","reports","home"].includes(page))setFinancialReport(financial);
      if(page==="analytics")setOverview(home);
      setBookings(wantsBooking?booking:null);
    }catch(err){setError(err instanceof Error?err.message:"Studio Manager could not load");}
    finally{setLoading(false);}
  },[page,sessionTypeId,emailComposer]);
  // Refresh server-owned records when the selected page or nested session editor route changes.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{void refresh();},[refresh]);
  // Clear page-specific state when the route changes.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{setSearch("");setTab("");setProjectView("board");setChosenRecord(null);setEditor(newContact&&page==="contacts"?{kind:"contacts",initial:null}:null);setDesigner(null);setContractDesigner(null);setDocumentDesigner(null);setEmailComposer(null);},[page,newContact]);
  useEffect(()=>{if(page!=="contacts"||!initialContactId||newContact)return;let active=true;void studioDetail("contacts",initialContactId).then(record=>{if(active)setChosenRecord(record);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not open contact");});return()=>{active=false;};},[page,initialContactId,newContact]);
  const notify=(message:string)=>toast.success(__studioT(message));
  const openEditor=(item:StudioRecord|null,kind:StudioKind,subtype?:string,
    defaults?:{contactId?:string;projectId?:string;email?:string},
    context?:{project?:StudioRecord|null;client?:StudioRecord|null})=>{
    if(kind==="payment-links"){setPaymentLinkDesigner(item||"new");return;}
    const targetType=subtype||item?.type||"";
    if((kind==="documents"||kind==="templates")&&targetType==="contract"){
      const project=context?.project||array(records,"projects").find(x=>x._id===(item?.projectId||defaults?.projectId))||null;
      const client=context?.client||array(records,"contacts").find(x=>x._id===(item?.contactId||defaults?.contactId||project?.contactId))||null;
      setContractDesigner({initial:item,project,client,asTemplate:kind==="templates"});
      return;
    }
    if((kind==="documents"||kind==="templates")&&
        ["quote","questionnaire"].includes(targetType)){
      setDocumentDesigner({
        kind:targetType as "quote"|"questionnaire",
        initial:item,
        defaults:{
          contactId:item?.contactId||defaults?.contactId||context?.client?._id||"",
          projectId:item?.projectId||defaults?.projectId||context?.project?._id||"",
          email:item?.email||defaults?.email||context?.client?.email||"",
        },
        contextClient:context?.client||null,
        templateMode:kind==="templates",
      });
      return;
    }
    if(kind==="templates"&&targetType==="invoice"){
      setDesigner({kind:"invoices",initial:item,defaults,templateMode:true});
      return;
    }
    if(kind==="forms"||kind==="invoices"){setDesigner({kind,initial:item,defaults});return;}
    setEditor({kind,subtype,initial:item,defaults});
  };
  const updateRecord=async (kind:StudioKind,item:StudioRecord,patch:Record<string,unknown>,message="Updated")=>{
    try{await studioUpdate(kind,item._id,patch);notify(__studioT(message));await refresh();}
    catch(e){toast.error(__studioT(e instanceof Error?e.message:"Update failed"));}
  };
  const save=async(payload:Record<string,unknown>)=>{
    if(!editor)return;
    if(editor.initial)await studioUpdate(editor.kind,editor.initial._id,payload);
    else await studioCreate(editor.kind,payload);
    setEditor(null);notify(__studioT(editor.initial?"Changes saved":"Created successfully"));await refresh();
  };
  const deleteRecord=async(kind:StudioKind,item:StudioRecord)=>{
    if(!(await confirmAction("Delete "+item.title+"? This cannot be undone.", __studioT)))return;
    try{await studioDelete(kind,item._id);notify(__studioT("Deleted"));await refresh();}
    catch(e){toast.error(__studioT(e instanceof Error?e.message:"Unable to delete"));}
  };
  const send=async(item:StudioRecord)=>{
    try{
      const result=item.kind==="invoices"?await studioSendInvoice(item._id):await studioSendContract(item._id);
      notify(__studioT(result.emailSent?"Email sent successfully.":"Record ready"));
      await refresh();
    }catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not send email"));}
  };
  const pay=async(item:StudioRecord)=>{
    const method=(await promptAction("How was this invoice paid? (e.g. bank transfer, cash, bKash)", "Bank transfer", __studioT));
    if(!method)return;
    if(!(await confirmAction("Confirm you have actually received "+money(item.amount,item.currency)+"?", __studioT)))return;
    try{await studioRecordPayment(item._id,method);notify(__studioT("Payment recorded"));await refresh();}
    catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not record payment"));}
  };
  const linkFor=(item:StudioRecord)=>{
    const path=item.kind==="forms"?"form":item.kind==="invoices"?"invoice":item.kind==="documents"?item.type:item.kind==="payment-links"?"payment":"";
    return path&&item.token?window.location.origin+"/studio/"+path+"/"+encodeURIComponent(item.token):"";
  };
  const copy=async(item:StudioRecord)=>{
    if(["forms","documents","invoices"].includes(item.kind)){
      try{
        const {url,preview}=await studioShareUrl(item.kind as "forms"|"documents"|"invoices",item._id);
        await navigator.clipboard.writeText(url);
        notify(__studioT(preview?"Read-only draft preview link copied":"Client link copied"));
      }catch(e){toast.error(__studioT(e instanceof Error?e.message:"Unable to copy the studio link"));}
      return;
    }
    let url=linkFor(item);
    if(item.kind==="payment-links"&&item.details?.siteSlug&&item.details?.slug){
      try{
        const sites=await studioPaymentLinkSites();
        if(sites.rootDomain!=="localhost"&&
          sites.sites.some(s=>s.slug===item.details.siteSlug)){
          url="https://"+item.details.siteSlug+"."+sites.rootDomain+"/payment/"+item.details.slug;
        }
      }catch{ /* Keep the token link as a fallback. */ }
    }
    if(!url)return;
    await navigator.clipboard.writeText(url);
    notify(__studioT("Shareable link copied"));
  };
  const previewRecord=(item:StudioRecord)=>{
    if(!["forms","invoices","documents"].includes(item.kind))return;
    void previewStudioPublicDraft(item.kind as "forms"|"invoices"|"documents",
      async()=>item).catch(e=>toast.error(__studioT(e instanceof Error?e.message:"Cannot open public preview")));
  };
  const activeParent=nav.find((n)=>n.page===page||(n.children&&n.children.some((child)=>child.page===page)));
  const isActive=(pageName:string)=>page===pageName;
  return (
    <main lang={__studioLocale} className="min-h-screen bg-white font-sans text-[#221f29] antialiased">
      {mobileOpen&&<button className="fixed inset-0 z-40 bg-black/40 md:hidden" aria-label={__studioT("Close sidebar")} onClick={()=>setMobileOpen(false)}/>}
      <aside className={"fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col border-r border-[#eceaf0] bg-white transition-transform md:translate-x-0 "+(mobileOpen?"translate-x-0":"-translate-x-full")}>
        <div className="flex h-16 items-center gap-2 border-b border-[#f2f0f4] px-5">
          <div className="min-w-0 flex-1"><DashboardProductSwitcher active="studio-management" translateStudio={__studioT} onNavigate={()=>setMobileOpen(false)} /></div>
          <Link href="/dashboard/overview" title={__studioT("All products")}><LayoutGrid className="size-4 text-[#999]"/></Link>
          <button className="md:hidden" aria-label={__studioT("Close")} onClick={()=>setMobileOpen(false)}><X className="size-4"/></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-8 pt-5 text-sm" aria-label={__studioT("Studio Manager navigation")}>
          {nav.map((n)=>{
            const hasChildren=Boolean(n.children);
            const selected=Boolean(n.page===page||(n.children&&n.children.some((x)=>x.page===page)));
            const expanded=navOpen.includes(n.label);
            const NavIcon=n.icon;
            return <div key={n.label} className={["Calendar","To-dos","Projects","Bookings"].includes(n.label)?"mt-5":""}>
              {(["Calendar","To-dos","Projects","Bookings"].includes(n.label))&&<p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[.10em] text-[#88838d]">{__studioT(n.label==="Calendar"?"Daily":n.label==="To-dos"?"Organization":n.label==="Projects"?"Business tools":"Tools")}</p>}
              <div className={"flex items-center rounded-md "+(selected?"bg-[#f8f5ff]":"")}>
                {hasChildren?<button type="button" aria-expanded={expanded} aria-controls={"studio-nav-"+n.page}
                  title={__studioT(expanded?"Collapse {0}":"Expand {0}",[__studioT(n.label)])}
                  onClick={()=>setNavOpen(old=>old.includes(n.label)?[]:[n.label])}
                  className={"flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-[13px] transition "+(selected?"font-semibold text-[#6239c9] hover:bg-[#f3efff]":"text-[#39363e] hover:bg-[#f8f7fa]")}>
                  <NavIcon className="size-[17px]"/><span className="flex-1">{__studioT(n.label)}</span><ChevronDown className={"size-3 transition-transform "+(expanded?"rotate-180":"")}/>
                </button>:<Link href={BASE+"/"+n.page} onClick={()=>setMobileOpen(false)}
                  className={"flex h-11 flex-1 items-center gap-3 rounded-md px-3 text-[13px] "+(selected?"font-semibold text-[#6239c9]":"text-[#39363e] hover:bg-[#f8f7fa]")}>
                  <NavIcon className="size-[17px]"/><span>{__studioT(n.label)}</span></Link>}
              </div>
              {hasChildren&&expanded&&<div id={"studio-nav-"+n.page} className="ml-5 border-l border-[#eeeaf0] pl-2">
                {n.children?.map((sub)=>{const Icon=sub.icon;return <Link key={sub.page} href={BASE+"/"+sub.page} onClick={()=>setMobileOpen(false)}
                  className={"flex h-10 items-center gap-3 px-3 text-[12px] "+(isActive(sub.page)?"bg-[#f5f2ff] font-semibold text-[#5c32c5]":"text-[#77737f] hover:bg-[#faf9fc]")}>
                  <Icon className="size-4"/>{__studioT(sub.label)}</Link>})}
              </div>}
            </div>;
          })}
        </nav>
        <div className="border-t border-[#f0edf3] p-4 space-y-3">
          <StudioLanguageSwitch/>
          <Link href="/dashboard/client-gallery/collections" className="flex items-center gap-3 text-xs font-semibold text-[#777] hover:text-[#6337d8]"><ArrowLeft className="size-4"/>{__studioT("Back to Client Gallery")}</Link>
        </div>
      </aside>
      <section className="min-h-screen pt-14 md:ml-[260px] md:pt-0">
        <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-2 border-b border-[#e8ebed] bg-white px-3 text-xs text-[#8b8691] sm:gap-3 md:static md:h-16 md:px-6 lg:px-8">
          <button className="shrink-0 md:hidden" onClick={()=>setMobileOpen(true)} aria-label={__studioT("Open navigation")}><Menu className="size-5"/></button>
          <div className="min-w-0 flex-1 md:hidden"><DashboardProductSwitcher active="studio-management" translateStudio={__studioT}/></div>
          <span className="mr-auto hidden min-w-0 truncate font-medium text-[#96919d] md:inline">{__studioT("Gallerista / Studio Manager / ")}<span className="text-[#423c4c]">{__studioT(titleForPage[page])}</span></span>
          <StudioHeaderSearch/>
          <div className="hidden sm:block"><StudioLanguageSwitch compact/></div>
          <StudioHeaderNew/>
          <StudioNotificationBell/>
          <Link className="hidden sm:block" href="/dashboard/client-gallery/account" aria-label={__studioT("Account")}><span className="grid size-8 place-items-center rounded-full bg-[#eee8ff] font-bold text-[#6337d8]">G</span></Link>
        </header>
        <div className={"mx-auto px-5 sm:px-8 "+(page==="projects"&&!projectId&&projectView!=="board"?"w-full max-w-none lg:px-8":"max-w-[1580px] lg:px-12")+" "+(projectId?"py-7 lg:py-8":"py-8 lg:py-10")}>
          {loading && <div className="mb-5 inline-flex items-center gap-2 text-xs text-[#888]"><Loader2 className="size-3 animate-spin"/>{__studioT("Updating Studio Manager…")}</div>}
          {error&&<div role="alert" className="mb-6 flex items-start justify-between gap-4 bg-red-50 px-5 py-4 text-sm text-red-700"><span>{__studioT(error)}</span><button onClick={()=>void refresh()} className="font-semibold underline">{__studioT("Retry")}</button></div>}
          {page==="subscription"&&<StudioSubscription/>}
          {page==="communications"&&<StudioCommunicationsPage contacts={array(records,"contacts")} initialNew={newContact}/>}
          {page==="analytics"&&<><StudioYearlyReport/><AnalyticsPage overview={overview} bookings={bookings} records={records} financial={financialReport}/></>}
          {(page==="home"||page==="reports")&&<StudioYearlyReport financialContent={<ReportsPage financial={financialReport}/>}/>}
          {page==="todos"&&<StudioTodosPage projects={array(records,"projects")} loading={loading} refresh={refresh} notify={notify}/>}
          {["session-types","sessions","collaborations","calendar","booking-site","appointments","events","event-workflow"].includes(page)&&
            <StudioBookingsPage page={page} data={bookings} refresh={refresh} notify={notify} sessionTypeId={sessionTypeId}
              contacts={array(records,"contacts")} projects={array(records,"projects")} initialContactId={initialContactId} initialCommunicationId={initialCommunicationId} initialEventId={initialEventId} initialNew={newContact}/> }
          {page==="projects"&&projectId==="new"&&<StudioProjectCreate onCreated={async project=>{
            await refresh();
            router.push(BASE+"/projects/"+encodeURIComponent(project._id));
          }}/>}
          {page==="projects"&&projectId&&projectId!=="new"&&<StudioProjectDetail projectId={projectId} revision={revision}
            projectStages={Array.isArray(array(records,"settings")[0]?.details?.projectStages)?
              array(records,"settings")[0].details.projectStages:undefined}
            projectStageColors={array(records,"settings")[0]?.details?.projectStageColors}
            projectStageLabels={array(records,"settings")[0]?.details?.projectStageLabels}
            onEditProject={project=>openEditor(project,"projects")}
            onNewDocument={(type,project,client)=>{
              const defaults={projectId:project._id,contactId:project.contactId||"",email:client?.email||""};
              if(type==="invoice")openEditor(null,"invoices",undefined,defaults);
              else openEditor(null,"documents",type,defaults,{project,client});
            }}
            onOpenDocument={document=>document.kind==="invoices"?openEditor(document,"invoices"):
              ["contract","quote","questionnaire"].includes(document.type)?openEditor(document,"documents",document.type):
                setChosenRecord(document)}
            onCompose={(project,client)=>setEmailComposer({contactId:project.contactId||"",projectId:project._id,email:client?.email||""})}
          />}
          {recordPage(page)&&!(page==="projects"&&projectId)&&<RecordsPage
            page={page} records={records} search={search} setSearch={setSearch} tab={tab} setTab={setTab}
            view={projectView} setView={setProjectView} open={openEditor}
            revision={revision}
            onCreateProject={()=>router.push(BASE+"/projects/new")}
            onDelete={deleteRecord} onUpdate={updateRecord} onSend={send} onPay={pay} onCopy={copy} onPreview={previewRecord} loading={loading}
            choose={(item)=>item.kind==="projects"?router.push(BASE+"/projects/"+encodeURIComponent(item._id)):
              item.kind==="templates"?openEditor(item,item.kind,item.type):
              item.kind==="forms"||item.kind==="invoices"||
                (item.kind==="documents"&&["contract","quote","questionnaire"].includes(item.type))?
                openEditor(item,item.kind):setChosenRecord(item)} notify={notify} refresh={refresh}
            projectPayments={projectPayments}
            onCompose={(item)=>setEmailComposer(item?{contactId:item.kind==="contacts"?item._id:item.contactId,email:item.email||"",projectId:item.projectId||""}:{})}
          />}
        </div>
      </section>
      {editor?.kind==="projects"&&editor.initial&&<StudioProjectSheet project={editor.initial}
        contacts={array(records,"contacts")} onClose={()=>setEditor(null)} onSaved={save}/>}
      {editor&&editor.kind!=="projects"&&<StudioEditor kind={editor.kind} subtype={editor.subtype} initial={editor.initial} defaults={editor.defaults} defaultTemplateExists={array(records,"templates").some(t=>t.type===(editor.subtype||editor.initial?.type)&&t.status==="active"&&t.details?.defaultFor===true)} contacts={array(records,"contacts")} projects={array(records,"projects")} onSave={save} onClose={()=>setEditor(null)}/>}
      {contractDesigner&&<StudioContractEditor initial={contractDesigner.initial}
        project={contractDesigner.project} client={contractDesigner.client}
        asTemplate={contractDesigner.asTemplate}
        contacts={array(records,"contacts")} projects={array(records,"projects")}
        studio={array(records,"settings")[0]||null}
        events={bookings?.events.filter(event=>!event.shared)||[]}
        onClose={()=>{setContractDesigner(null);void refresh();}}
        onSaved={async()=>{await refresh();}}/>}
      {documentDesigner&&<StudioDocumentDesigner
        kind={documentDesigner.kind} initial={documentDesigner.initial}
        templateMode={documentDesigner.templateMode}
        contextClient={documentDesigner.contextClient}
        defaultContactId={documentDesigner.defaults?.contactId}
        defaultProjectId={documentDesigner.defaults?.projectId}
        defaultEmail={documentDesigner.defaults?.email}
        contacts={array(records,"contacts")} projects={array(records,"projects")}
        events={bookings?.events.filter(event=>!event.shared)||[]}
        onClose={()=>{setDocumentDesigner(null);void refresh();}}
        onSaved={refresh}/>}
      {designer?.kind==="forms"&&<StudioFormDesigner initial={designer.initial} onClose={()=>setDesigner(null)} onSaved={refresh}/>}
      {designer?.kind==="invoices"&&<StudioInvoiceDesigner initial={designer.initial} templateMode={designer.templateMode} defaultContactId={designer.defaults?.contactId} defaultProjectId={designer.defaults?.projectId} contacts={array(records,"contacts")} projects={array(records,"projects")} events={bookings?.events.filter(event=>!event.shared)||[]} onClose={()=>setDesigner(null)} onSaved={refresh}/>}
      {emailComposer&&<StudioEmailComposer contacts={array(records,"contacts")} projects={array(records,"projects")} events={bookings?.events.filter(event=>!event.shared)||[]} initialContactId={emailComposer.contactId} initialEmail={emailComposer.email} initialProjectId={emailComposer.projectId} initialTemplate={emailComposer.template} onClose={()=>setEmailComposer(null)} onSent={async()=>{setEmailComposer(null);await refresh();}}/>}
      {paymentLinkDesigner!==null&&<StudioPaymentLinkEditor
        initial={paymentLinkDesigner==="new"?null:paymentLinkDesigner}
        onClose={()=>setPaymentLinkDesigner(null)}
        onSaved={async()=>{setPaymentLinkDesigner(null);await refresh();}}/>}
      {chosenRecord&&<RecordDetail record={chosenRecord} onClose={()=>setChosenRecord(null)} onEdit={()=>{openEditor(chosenRecord,chosenRecord.kind);setChosenRecord(null);}} onSend={()=>void send(chosenRecord)} onCopy={()=>void copy(chosenRecord)} onCompose={()=>{setEmailComposer({contactId:chosenRecord.kind==="contacts"?chosenRecord._id:chosenRecord.contactId,email:chosenRecord.email||""});setChosenRecord(null);}}/>}
    </main>
  );
}

function AnalyticsPage({ overview, bookings, records, financial }: { overview:StudioOverview|null; bookings:StudioBookings|null; records:RecordMap; financial:StudioFinancialReport|null }) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [now] = useState(Date.now);
  const hour=new Date(now).getHours();
  const greeting=hour<12?"Good morning":hour<17?"Good afternoon":"Good evening";
  const [selectedCurrency,setSelectedCurrency]=useState("EUR");
  const currency=financial?.currencies.find(x=>x.currency===selectedCurrency)||financial?.currencies[0]||null;
  const currencyLabel=currency?.currency||selectedCurrency;
  const months=Array.from({length:6},(_,index)=>{
    const date=new Date();date.setDate(1);date.setMonth(date.getMonth()-(5-index));
    const key=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0");
    const value=currency?.monthly.find(x=>x.month===key)?.amount||0;
    return {key:date.toLocaleDateString(__studioLocale,{month:"short"}),value};
  });
  const max=Math.max(1,...months.map(x=>x.value));
  const upcoming=(bookings?.events||[]).filter(x=>new Date(x.startAt).getTime()>now&&x.status!=="cancelled").slice(0,4);
  return <div>
    <h1 className="text-3xl font-medium tracking-tight">{__studioT("Analytics")}</h1>
    <p className="mt-1 text-sm text-[#99939e]">{greeting} ? {new Date().toLocaleDateString(__studioLocale,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}</p>
    <div className="mt-14 grid gap-12 xl:grid-cols-[minmax(0,1.7fr)_350px]">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-[15px] font-medium">{__studioT("Payments")}</h2>
          <div className="flex items-center gap-3">{financial&&financial.currencies.length>1&&<select aria-label={__studioT("Revenue currency")} className="h-9 border border-[#eee] px-3 text-xs" value={currencyLabel} onChange={e=>setSelectedCurrency(e.target.value)}>{financial.currencies.map(x=><option key={x.currency}>{x.currency}</option>)}</select>}
          <Link className="text-xs font-semibold text-[#6337d8]" href={BASE+"/reports"}>{__studioT("View report ")}<ArrowRight className="inline size-3"/></Link></div></div>
        <div className="mt-5 border-y border-[#efedf1] py-6">
          <div className="mb-7 flex flex-wrap gap-10"><div><p className={SMALL_HEADING}>{__studioT("Paid revenue")}</p><p className="mt-2 text-2xl font-medium">{money(currency?.paid||0,currencyLabel)}</p></div>
            <div><p className={SMALL_HEADING}>{__studioT("Invoices (")}{currencyLabel})</p><p className="mt-2 text-2xl font-medium">{currency?.invoiceCount||0}</p></div>
            <div><p className={SMALL_HEADING}>{__studioT("Projects")}</p><p className="mt-2 text-2xl font-medium">{overview?.counts?.projects||0}</p></div></div>
          <div className="grid h-44 grid-cols-6 items-end gap-5 border-b border-[#eeeaf2]">
            {months.map((month)=><div key={month.key} className="flex h-full flex-col justify-end text-center">
              <div className="mx-auto w-full max-w-12 bg-[#bfaaf7] transition-all" style={{height:Math.max(2,month.value/max*90)+"%"}} title={money(month.value)} />
              <span className="mt-3 -mb-5 text-[11px] text-[#a29eaa]">{month.key}</span></div>)}
          </div>
          {!currency?.paidCount&&<p className="mt-10 text-center text-sm text-[#999]">{__studioT("No payments yet. Record a paid invoice to see your revenue.")}</p>}
        </div>
        <h2 className="mt-14 border-b border-[#eee] pb-4 text-[15px] font-medium">{__studioT("Recent Projects")}</h2>
        {overview?.recentProjects?.length ? <div>{overview.recentProjects.map((p)=><Link href={BASE+"/projects"} key={p._id} className="flex items-center justify-between gap-2 border-b border-[#eee] py-4 text-sm">
          <span className="font-semibold">{p.title}</span><span className={badge(p.status)}>{__studioT(nice(p.status))}</span></Link>)}</div> :
          <div className="py-14 text-center"><Folder className="mx-auto size-10 text-[#bfb1e9]"/><p className="mt-3 text-sm text-[#8c8793]">{__studioT("No projects yet")}</p><Link href={BASE+"/projects"} className="mt-3 inline-block text-xs font-semibold text-[#6337d8]">{__studioT("Create your first project")}</Link></div>}
        <h2 className="mt-10 border-b border-[#eee] pb-4 text-[15px] font-medium">{__studioT("Upcoming Sessions")}</h2>
        {upcoming.length ? upcoming.map((s)=><div key={s._id} className="flex justify-between gap-3 border-b py-4 text-sm"><span>{s.title}{s.shared&&<span className="ml-2 inline-flex px-2 py-0.5 text-[10px] font-semibold text-white" style={{backgroundColor:s.sharedColor||"#6652bd"}}>{__studioT("Shared by ")}{s.sharedBy}</span>}</span><span className="text-[#888]">{dateLabel(s.startAt)}</span></div>) :
          <div className="py-12 text-center text-sm text-[#9a95a0]">{__studioT("No upcoming sessions. ")}<Link href={BASE+"/sessions"} className="font-medium text-[#6337d8]">{__studioT("Schedule one")}</Link></div>}
      </div>
      <aside className="space-y-5"><p className="text-[15px] font-medium">{__studioT("Get Started with Studio Manager")}</p>
        {[
          {title:"Send invoices & contracts",desc:"Manage projects with professional invoices, questionnaires and contracts.",href:"invoices",icon:FileText},
          {title:"Automate client booking",desc:"Create a booking page with session types and availability.",href:"session-types",icon:CalendarDays},
          {title:"Organize client relationships",desc:"Keep track of inquiries, leads, and all your studio contacts.",href:"contacts",icon:Users},
        ].map((c)=><Link key={c.href} href={BASE+"/"+c.href} className="block border border-[#f0edf5] bg-[#faf9fc] p-6 transition hover:border-[#c8b5f3]">
          <div className="grid h-24 place-items-center bg-gradient-to-br from-[#f2edff] to-[#f8f7fb] text-[#6337d8]"><c.icon className="size-11 stroke-[1.4]"/></div>
          <h3 className="mt-5 text-[14px] font-semibold">{c.title}</h3><p className="mt-2 text-xs leading-6 text-[#8e8994]">{c.desc}</p>
          <p className="mt-5 text-xs font-semibold text-[#6337d8]">{__studioT("Set up now ")}<ArrowRight className="inline size-3"/></p></Link>)}
      </aside>
    </div>
  </div>;
}

function ReportsPage({financial}:{financial:StudioFinancialReport|null}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [selectedCurrency,setSelectedCurrency]=useState("EUR");
  const row=financial?.currencies.find(x=>x.currency===selectedCurrency)||financial?.currencies[0]||null;
  const currency=row?.currency||selectedCurrency;
  const monthly=Array.from({length:6},(_,index)=>{
    const day=new Date();day.setDate(1);day.setMonth(day.getMonth()+index-5);
    const month=day.getFullYear()+"-"+String(day.getMonth()+1).padStart(2,"0");
    return {label:day.toLocaleDateString(__studioLocale,{month:"short",year:"2-digit"}),amount:row?.monthly.find(x=>x.month===month)?.amount||0};
  });
  const max=Math.max(1,...monthly.map(x=>x.amount));
  const transactions=(financial?.recentTransactions||[]).filter(x=>x.currency===currency);
  return <section className="min-h-[75vh]">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-medium">{__studioT("Reports")}</h1><p className="mt-2 text-sm text-[#888]">{__studioT("Revenue and outstanding invoices, calculated from your studio’s records.")}</p></div>
      <label className="flex items-center gap-3 text-xs font-medium">{__studioT("Currency")}<select className="h-10 border border-[#e8e3ee] bg-white px-4 text-xs" value={currency} onChange={e=>setSelectedCurrency(e.target.value)}>
          {(financial?.currencies.length?financial.currencies:[{currency:"EUR"}]).map(x=><option key={x.currency}>{x.currency}</option>)}
        </select>
      </label>
    </div>
    <div className="mt-9 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["Total received",money(row?.paid||0,currency)],
        ["Outstanding invoices",money(row?.unpaid||0,currency)],
        ["Overdue amount",money(row?.overdue||0,currency)],
        ["Paid invoices",String(row?.paidCount||0)],
      ].map(([label,value])=><div className="border border-[#eae8ee] bg-white p-6" key={label}>
        <p className={SMALL_HEADING}>{__studioT(label)}</p>
        <p className="mt-3 text-xl font-medium">{value}</p>
      </div>)}
    </div>
    <div className="mt-11 border border-[#ebe8ef] bg-white p-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-medium">{__studioT("Paid invoices — last six months")}</h2><span className="text-xs text-[#888]">{currency}</span></div>
      <div className="mt-10 grid h-56 grid-cols-6 items-end gap-5 border-b border-[#ede9ef]">
        {monthly.map(x=><div key={x.label} className="flex h-full flex-col justify-end" title={money(x.amount,currency)}>
          <div className="mx-auto w-full max-w-20 bg-[#896ae3]" style={{height:Math.max(2,x.amount/max*85)+"%"}}/>
          <p className="relative top-6 text-center text-xs text-[#888]">{__studioT(x.label)}</p>
        </div>)}
      </div>
      {!row?.paidCount&&<p className="mt-11 text-center text-sm text-[#98929d]">{__studioT("No completed payments in this currency yet.")}</p>}
    </div>
    <h2 className="mt-16 text-lg font-medium">{__studioT("Recent recorded transactions")}</h2>
    <p className="mt-2 text-xs text-[#999]">{__studioT("The last 20 manual payment entries are shown here.")}</p>
    <div className="mt-5">{transactions.length ? transactions.map(x=><div key={x._id} className="flex flex-wrap items-center justify-between gap-2 border-b py-4 text-sm">
      <div><strong>{x.title}</strong><p className="mt-1 text-xs text-[#999]">{dateLabel(x.createdAt)} · {x.details?.method||__studioT("Manual")}</p></div>
      <span className="font-semibold">{money(x.amount,x.currency)}</span>
    </div>):<div className="border-y py-14 text-center text-sm text-[#999]">{__studioT("No recorded transactions yet.")}</div>}</div>
  </section>;
}

type RecordProps = {
  page:string; records:RecordMap; search:string; setSearch:(v:string)=>void; tab:string; setTab:(v:string)=>void;
  view:"board"|"list"|"archived";setView:(v:"board"|"list"|"archived")=>void;
  open:(initial:StudioRecord|null,kind:StudioKind,subtype?:string)=>void;
  onCreateProject:()=>void;
  onDelete:(kind:StudioKind,record:StudioRecord)=>Promise<void>;
  onUpdate:(kind:StudioKind,record:StudioRecord,patch:Record<string,unknown>,message?:string)=>Promise<void>;
  onSend:(record:StudioRecord)=>Promise<void>;
  onPay:(record:StudioRecord)=>Promise<void>;
  onCopy:(record:StudioRecord)=>Promise<void>;
  onPreview:(record:StudioRecord)=>void;
  choose:(record:StudioRecord)=>void;
  loading:boolean;notify:(message:string)=>void;refresh:()=>Promise<void>;
  onCompose:(record:StudioRecord|null)=>void;
  projectPayments:StudioProjectPayment[];
  revision:number;
};
function RecordsPage(props:RecordProps) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [now] = useState(Date.now);
  const {page,records,search,setSearch,tab,setTab,view,setView,open,onCreateProject,onDelete,onUpdate,onSend,onPay,onCopy,onPreview,choose,loading,notify,onCompose,projectPayments,revision}=props;
  const kind=recordPage(page)!;
  const all=array(records,kind);
  const selectedType=typeForPage(page);
  const typed=selectedType?all.filter(x=>x.type===selectedType):all;
  const projects=page==="projects";
  const invoice=page==="invoices";
  const contacts=page==="contacts";
  const templates=page==="templates";
  const messages=page==="inbox";
  const settings=page==="settings";
  const transactions=page==="transactions";
  const forms=page==="contact-forms";
  const readonly=messages||transactions;
  const [sort,setSort]=useState<"newest"|"oldest">("newest");
  const [projectType,setProjectType]=useState("all");
  const [invoiceCurrency,setInvoiceCurrency]=useState("EUR");
  const [invoicePeriod,setInvoicePeriod]=useState("all");
  const [contactActionsOpen,setContactActionsOpen]=useState(false);
  const [exportBusy,setExportBusy]=useState(false);
  const [stageModal,setStageModal]=useState(false);
  const [pageNumber,setPageNumber]=useState(1);
  const [pageSize,setPageSize]=useState(20);
  const [pagedProjects,setPagedProjects]=useState<StudioList|null>(null);
  const [listBusy,setListBusy]=useState(false);
  const [listError,setListError]=useState("");
  const [menuPosition,setMenuPosition]=useState({left:8,top:8});
  useEffect(()=>{
    // Changing filters starts a fresh page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPageNumber(1);
  },[search,projectType,view,sort,pageSize]);
  useEffect(()=>{
    if(!projects||view==="board")return;
    let live=true;
    const timer=window.setTimeout(()=>{
      setListBusy(true);setListError("");
      void studioList("projects",{
        archived:view==="archived"?"true":"false",
        page:pageNumber,limit:pageSize,search:search.trim(),
        ...(projectType!=="all"?{type:projectType}:{}),
        sort,
      }).then(result=>{
        if(!live)return;
        setPagedProjects(result);
        if(result.total>0&&pageNumber>Math.ceil(result.total/pageSize))setPageNumber(Math.ceil(result.total/pageSize));
      }).catch(err=>{
        if(live)setListError(err instanceof Error?err.message:"Could not load project list");
      }).finally(()=>{if(live)setListBusy(false)});
    },search?180:0);
    return ()=>{live=false;window.clearTimeout(timer);};
  },[projects,view,pageNumber,pageSize,search,projectType,sort,revision]);
  const tabs=projects?["Board View","List View","Archived"]:
    contacts?["All Contacts","Clients","Leads","Other"]:
    invoice?["All Invoices","Draft","Upcoming","Past Due","Paid","Canceled"]:
    transactions?["All Payments","Paid","Refunded"]:
    templates?["Emails","Member Invitations","External Collaborators","Contracts","Invoices","Questionnaires","Quotes"]:
    page==="contracts"?["All Contracts","Draft","In Progress","Completed","Canceled"]:
    page==="contact-forms"?["All Forms","Draft","Published"]:
    page==="sessions"?["All Sessions","Upcoming","Inquiry","Past"]:
    page==="inbox"?["All Messages","Unread","Read","Sending","Sent","Failed"]:
    [];
  const effectiveTab=tab||tabs[0]||"";
  const emailTemplateTypes: Record<string,string> = {
    "Emails":"email","Member Invitations":"collaborator-member","External Collaborators":"collaborator-external",
  };
  const emailTemplateType=templates?emailTemplateTypes[effectiveTab]:undefined;
  const currentDefaultInvitation=templates&&emailTemplateType&&emailTemplateType!=="email"
    ?all.find(item=>item.type===emailTemplateType&&item.status==="active"&&item.details?.defaultFor===true)
    :undefined;
  const documentTemplateType=invoice?"invoice":selectedType;
  const canCreate=!readonly&&(!templates||Boolean(emailTemplateType));
  const invoiceCurrencies=Array.from(new Set(["EUR",...all.map(x=>x.currency||"EUR")])).sort((a,b)=>a==="EUR"?-1:b==="EUR"?1:a.localeCompare(b));
  const activeCurrency=invoiceCurrencies.includes(invoiceCurrency)?invoiceCurrency:invoiceCurrencies[0]||"EUR";
  const withinPeriod=(record:StudioRecord)=>{
    if(invoicePeriod==="all")return true;
    const current=new Date(now);
    const created=new Date(record.createdAt);
    if(invoicePeriod==="this-month")return created.getFullYear()===current.getFullYear()&&created.getMonth()===current.getMonth();
    return created.getTime()>now-90*86400000;
  };
  const filtered=(projects&&view!=="board"?(pagedProjects?.items||[]):typed).filter((x)=>{
    const label=(x.title+" "+x.email+" "+x.phone+" "+x.description+" "+x.type+" "+String(x.details?.eventType||"")).toLowerCase();
    if(search&&!(projects&&view!=="board")&&
      !(label+" "+x.status).includes(search.toLowerCase()))return false;
    if(projects&&projectType!=="all"&&x.type!==projectType)return false;
    if(invoice&&(!withinPeriod(x)||x.currency!==activeCurrency))return false;
    if(projects){
      if(view==="archived"&&!x.archived)return false;
      if(view!=="archived"&&x.archived)return false;
      // Board View and List View are presentation modes, never project statuses.
      // Previously every new Inquiry project was incorrectly filtered out as
      // status "board-view" / "list-view" and looked missing after creation.
      return true;
    }
    if(!effectiveTab||effectiveTab.startsWith("All")||tabs.length===0)return true;
    if(contacts)return x.status===effectiveTab.toLowerCase().replace(/s$/,"");
    if(templates){
      const templateTypeByTab:Record<string,string>={
        "Contracts":"contract","Invoices":"invoice","Questionnaires":"questionnaire",
        "Quotes":"quote","Emails":"email","Member Invitations":"collaborator-member",
        "External Collaborators":"collaborator-external",
      };
      return x.type===templateTypeByTab[effectiveTab];
    }
    if(transactions)return effectiveTab==="All Payments"?["paid","refunded"].includes(x.status):
      x.status===effectiveTab.toLowerCase();
    if(invoice){
      if(effectiveTab==="Upcoming")return x.status==="sent"&&(!x.dueDate||new Date(x.dueDate).getTime()>=now);
      if(effectiveTab==="Past Due")return x.status!=="paid"&&x.status!=="cancelled"&&Boolean(x.dueDate)&&new Date(x.dueDate!).getTime()<now;
      return x.status===effectiveTab.toLowerCase().replace("canceled","cancelled");
    }
    return x.status===effectiveTab.toLowerCase().replaceAll(" ","-").replace("canceled","cancelled");
  }).sort((a,b)=>projects&&view!=="board"?0:
    sort==="newest"?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime():
      new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
  const invoicesForSummary=invoice?all.filter(x=>x.currency===activeCurrency&&withinPeriod(x)):[];
  const pending=invoice?invoicesForSummary.filter(x=>x.status==="sent"&&x.dueDate&&new Date(x.dueDate).getTime()>=now).reduce((s,x)=>s+x.amount,0):0;
  const overdue=invoice?invoicesForSummary.filter(x=>!["paid","cancelled"].includes(x.status)&&x.dueDate&&new Date(x.dueDate).getTime()<now).reduce((s,x)=>s+x.amount,0):0;
  const paid=invoice?invoicesForSummary.filter(x=>x.status==="paid").reduce((s,x)=>s+x.amount,0):0;
  const settingsItem=settings?all[0]:array(records,"settings")[0]||null;
  const paymentForProject=(item:StudioRecord)=>{
    const paid=projectPayments.filter(x=>x.projectId===item._id);
    return paid.length?paid.map(x=>money(x.amount,x.currency)).join(" · "):"EUR 0.00";
  };
  const stages=Array.from(new Set([
    ...((array(records,"settings")[0]?.details?.projectStages||stagesDefault) as string[]),
    ...(projects?all.map(item=>item.status).filter(Boolean):[]),
  ]));
  const stageColors=(settingsItem?.details?.projectStageColors||{}) as Record<string,string>;
  const stageLabels=(settingsItem?.details?.projectStageLabels||{}) as Record<string,string>;
  const stageTitle=(stage:string)=>stageLabels[stage]||nice(stage);
  const stageStyle=(stage:string)=>{
    const raw=stageColors[stage];
    const color=raw&&/^#[0-9a-f]{6}$/i.test(raw)?raw:null;
    return color?{backgroundColor:color+"1A",color}:undefined;
  };
  const newLabel=kind==="contacts"?"New Contact":kind==="forms"?"New Contact Form":kind==="invoices"?"New Invoice":
    kind==="projects"?"New Project":kind==="documents"?"New "+nice(page.slice(0,-1)):kind==="templates"?(emailTemplateType==="collaborator-member"?"New Member Invitation":emailTemplateType==="collaborator-external"?"New External Invitation":"New Email Template"):kind==="payment-links"?"New Payment Link":kind==="discounts"?"New Discount":"New";
  const header=page==="inbox"?"Inbox":titleForPage[page]||nice(page);
  const [showActions,setShowActions]=useState<string|null>(null);
  useEffect(()=>{
    if(!showActions)return;
    const close=()=>setShowActions(null);
    window.addEventListener("scroll",close,true);
    window.addEventListener("resize",close);
    return ()=>{window.removeEventListener("scroll",close,true);window.removeEventListener("resize",close);};
  },[showActions]);
  const exportContacts=async()=>{
    setExportBusy(true);
    try {
    const firstPage=await studioList("contacts",{page:1,limit:250});
    const contactsToExport=[...firstPage.items];
    for(let page=2;(page-1)*250<firstPage.total;page++){
      if(page>100)throw new Error("Export limit reached. Contact support for a bulk export.");
      const next=await studioList("contacts",{page,limit:250});
      contactsToExport.push(...next.items);
    }
    const cleanCell=(value:unknown)=>{
      let cell=String(value??"");
      if(/^[\s]*[=+\-@]/.test(cell))cell="'"+cell;
      return '"'+cell.replace(/"/g,'""')+'"';
    };
    const rows=[["Name","Type","Email","Phone","Company","Address","City","State","Postcode","Country"],
      ...contactsToExport.map(x=>[x.title,x.status,x.email,x.phone,x.details?.company,x.details?.address,x.details?.city,x.details?.state,x.details?.postcode,x.details?.country])];
    const file=new Blob([rows.map(row=>row.map(cleanCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(file);
    const a=document.createElement("a");a.href=url;a.download="gallerista-contacts.csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setContactActionsOpen(false);notify(__studioT("Exported "+contactsToExport.length+" contacts"));
    }catch(e){toast.error(__studioT(e instanceof Error?e.message:"Could not export contacts"));}
    finally{setExportBusy(false);}
  };
  const addStage=async(name:string,color:string)=>{
    const slug=name.trim().toLowerCase().replace(/[^a-z0-9\s-]/g,"").replace(/\s+/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"").slice(0,40);
    if(!slug||stages.includes(slug))throw new Error("This stage already exists");
    if(!/^#[0-9a-f]{6}$/i.test(color))throw new Error("Choose a valid stage colour");
    const next={
      ...(settingsItem?.details||{}),
      projectStages:[...stages.filter(s=>s!=="cancelled"),slug],
      projectStageColors:{...stageColors,[slug]:color},
      projectStageLabels:{...stageLabels,[slug]:name.trim()},
    };
    if(settingsItem)await studioUpdate("settings",settingsItem._id,{details:next});
    else await studioCreate("settings",{details:next});
    setStageModal(false);notify(__studioT("Project stage created"));await props.refresh();
  };
  const onDrop=async(event:DragEvent,stage:string)=>{
    event.preventDefault();
    const item=all.find(x=>x._id===event.dataTransfer.getData("text/plain"));
    if(item&&item.status!==stage)await onUpdate("projects",item,{status:stage},"Project moved to "+nice(stage));
  };
  return <div className="min-h-[75vh]">
    <div className="flex flex-wrap items-center justify-between gap-5">
      <div className="flex items-center gap-7"><h1 className="text-[24px] font-medium tracking-tight">{__studioT(header)}</h1>
        {!["settings","templates"].includes(page)&&<div className="relative hidden md:block">
          <Search className="absolute left-2 top-3 size-4 text-[#aaa]"/><input className="h-10 w-64 border-0 bg-white pl-9 text-xs outline-none placeholder:text-[#aaa]" placeholder={__studioT("Search email or contact name")} value={search} onChange={(e)=>setSearch(e.target.value)}/>
        </div>}
      </div>
      <div className="flex items-center gap-4">
        {projects&&<Link href={BASE+"/settings"} className="text-xs text-[#777]">{__studioT("Project Settings")}</Link>}
        {contacts&&<div className="relative"><button className={OUTLINE} onClick={()=>setContactActionsOpen(v=>!v)}>{__studioT("Actions ")}<ChevronDown className="size-3"/></button>
          {contactActionsOpen&&<div className="absolute right-0 top-11 z-30 w-40 border border-[#e8e6ea] bg-white p-1 shadow-lg"><button disabled={exportBusy} className="w-full px-3 py-2 text-left text-xs hover:bg-[#f6f3fc] disabled:opacity-50" onClick={()=>void exportContacts()}>{exportBusy?__studioT("Exporting…"):__studioT("Export CSV")}</button></div>}</div>}
        {(contacts||messages)&&<button className={OUTLINE} onClick={()=>onCompose(null)}><Mail className="size-4"/>{__studioT("Compose Email")}</button>}
        {canCreate&&<button onClick={()=>projects?onCreateProject():open(settingsItem||null,kind,templates?emailTemplateType:selectedType)} className={BTN+" "+PRIMARY}>
          <Plus className="size-4"/>{settings?__studioT("Edit Settings"):newLabel}</button>}
        {documentTemplateType&&<button type="button" onClick={()=>open(null,"templates",documentTemplateType)}
          className="inline-flex h-10 items-center gap-1.5 border border-[#e8e5ee] px-3 text-xs font-medium text-[#77737d] transition hover:bg-[#f6f4f9] hover:text-[#6337d8]">
          <SquareStack className="size-3.5"/>{__studioT("Create Template")}</button>}
      </div>
    </div>
    {!["settings","templates"].includes(page)&&<div className="relative mt-4 md:hidden"><Search className="absolute left-3 top-3 size-4 text-[#aaa]"/><input className="h-10 w-full border px-9 text-sm" placeholder={__studioT("Search records")} value={search} onChange={e=>setSearch(e.target.value)}/></div>}
    {invoice&&<div className="mt-8 flex flex-wrap items-end justify-between gap-5">
      <div className="flex flex-wrap gap-12">{[["Paid",paid,"#1c9d7c"],["Upcoming",pending,"#d8ab28"],["Past due",overdue,"#ce4b62"]].map(([label,amount,color])=><div key={String(label)}><p className="flex items-center gap-2 text-xs"><span className="size-2 rounded-full" style={{backgroundColor:String(color)}}/>{__studioT(label)}</p><p className="mt-3 text-xl font-medium">{money(Number(amount),activeCurrency)}</p></div>)}</div>
      <div className="flex gap-3"><select aria-label={__studioT("Invoice currency")} value={activeCurrency} className="h-10 border border-[#ebe8ef] px-3 text-xs" onChange={e=>setInvoiceCurrency(e.target.value)}>{(invoiceCurrencies.length?invoiceCurrencies:["EUR"]).map(x=><option key={x}>{x}</option>)}</select>
        <select aria-label={__studioT("Invoice time range")} className="h-10 border border-[#ebe8ef] px-3 text-xs" value={invoicePeriod} onChange={e=>setInvoicePeriod(e.target.value)}><option value="all">{__studioT("All time")}</option><option value="this-month">{__studioT("This month")}</option><option value="last-90">{__studioT("Last 90 days")}</option></select></div>
    </div>}
    {tabs.length>0&&<div className="mt-8 flex flex-wrap items-center gap-7 border-b border-[#eceaf0]">
      {tabs.map((name)=><button key={name} onClick={()=>{
        setTab(name);
        if(projects)setView(name==="Board View"?"board":name==="Archived"?"archived":"list");
      }} className={"border-b-2 pb-4 text-xs "+((projects?(name==="Board View"&&view==="board"||name==="List View"&&view==="list"||name==="Archived"&&view==="archived") : (tab||tabs[0])===name)?"border-[#6337d8] font-semibold text-[#211f27]":"border-transparent text-[#77737d]")}>{__studioT(name)}</button>)}
      {projects&&<div className="ml-auto flex gap-3 pb-3">
        <select aria-label={__studioT("Filter project type")} value={projectType} onChange={e=>setProjectType(e.target.value)} className="bg-white text-xs text-[#8a8790]"><option value="all">{__studioT("Project Type")}</option>{Array.from(new Set(all.map(x=>x.type).filter(Boolean))).map(x=><option value={x} key={x}>{__studioT(nice(x))}</option>)}</select>
        <button className="text-xs text-[#8a8790]" onClick={()=>setSort(x=>x==="newest"?"oldest":"newest")}>{__studioT("Project Date ")}{sort==="newest"?"↓":"↑"}</button>
      </div>}
    </div>}
    {templates&&emailTemplateType&&emailTemplateType!=="email"&&<div className="mt-5 flex flex-wrap items-center justify-between gap-2 border border-[#ebe8ef] bg-[#faf9fc] px-4 py-3">
      <div><p className="text-xs font-semibold text-[#302b38]">{__studioT("Default invitation: ")}{currentDefaultInvitation?.title||__studioT("Built-in email")}</p>
        <p className="mt-1 text-[11px] text-[#898391]">{currentDefaultInvitation?__studioT("Automatically used for new events unless overridden."):__studioT("Create an invitation and enable Set as default to customize the automatic email.")}</p></div>
      {currentDefaultInvitation&&<button type="button" className="text-xs font-medium text-[#6337d8] hover:underline" onClick={()=>open(currentDefaultInvitation,"templates",currentDefaultInvitation.type)}>{__studioT("Edit default email")}</button>}
    </div>}
    {projects&&view==="board"?<div className="mt-6 flex gap-3 overflow-x-auto pb-10">
      {[...stages,"cancelled"].filter((v,i,a)=>a.indexOf(v)===i).map((stage)=>
        <div key={stage} className="min-h-[185px] w-[175px] shrink-0" onDragOver={(e)=>e.preventDefault()} onDrop={(e)=>void onDrop(e,stage)}>
          <div className="flex items-center gap-2"><span className={badge(stage)+" max-w-[140px] truncate"} style={stageStyle(stage)} title={stageTitle(stage)}><span className="size-1.5 shrink-0 rounded-full bg-current"/>{__studioT(stageTitle(stage))}</span><span className="text-[11px] text-[#a4a0aa]">{filtered.filter(x=>x.status===stage).length}</span></div>
          <div className="mt-3 space-y-2">{filtered.filter(x=>x.status===stage).map((item)=><button draggable onDragStart={(e)=>e.dataTransfer.setData("text/plain",item._id)} onClick={()=>choose(item)} key={item._id} className="block w-full border border-[#e3e0e8] bg-white px-3 py-2.5 text-left text-[11px] transition hover:border-[#a995df]" style={stageColors[stage]?{borderTopColor:stageColors[stage]}:undefined}>
            <span className="block truncate font-semibold text-[#292334]" title={item.title}>{item.title}</span><span className="mt-1 block truncate text-[#777]" title={array(records,"contacts").find(x=>x._id===item.contactId)?.title||""}>{array(records,"contacts").find(x=>x._id===item.contactId)?.title||__studioT("No client")}</span><span className="mt-1.5 block truncate text-[#aaa]">{__studioT(nice(item.type||"project"))}</span><span className="mt-1.5 block truncate text-[10px] font-semibold text-[#6337d8]">{paymentForProject(item)}{__studioT("paid")}</span></button>)}
            <button onClick={onCreateProject} className="inline-flex items-center gap-1 py-1 text-[11px] text-[#8f8995]"><Plus className="size-3"/>{__studioT("Add Project")}</button>
          </div>
        </div>)}
      <button onClick={()=>setStageModal(true)} className="h-10 w-[115px] shrink-0 text-left text-xs font-semibold text-[#7c60b9]"><Plus className="mr-1 inline size-3"/>{__studioT("Add stage")}</button>
    </div>:null}
    {(!projects||view!=="board")&&(
      settings?<div className="mt-8 max-w-2xl space-y-5 border border-[#ece8f1] p-8"><h2 className="text-lg font-medium">{__studioT("Studio preferences")}</h2><p className="text-sm text-[#888]">{__studioT("Studio name, default currency, contact details and custom project stages.")}</p>
        <dl className="divide-y text-sm">{[["Studio",settingsItem?.details?.company||"Not set"],["Currency",settingsItem?.details?.currency||"EUR"],["Email",settingsItem?.details?.email||"Not set"],["Project stages",stages.map(stageTitle).join(" · ")]].map(([a,b])=><div key={a} className="grid grid-cols-2 gap-4 py-4"><dt className="text-[#777]">{a}</dt><dd>{b}</dd></div>)}</dl>
        <button onClick={()=>open(settingsItem||null,"settings")} className={BTN+" "+PRIMARY}>{__studioT("Edit preferences")}</button></div>
      : projects&&listBusy&&!pagedProjects?(
        <div className="mt-10 flex items-center gap-2 text-xs text-[#888]"><Loader2 className="size-4 animate-spin"/>{__studioT("Loading projects…")}</div>
      ) : projects&&listError?(
        <div role="alert" className="mt-6 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{listError}</div>
      ) : filtered.length? (
        <div className="mt-5 w-full">
          {projects&&<div className="mb-3 flex items-center justify-between gap-3 text-xs text-[#8c8491]">
            <span>{listBusy?__studioT("Updating projects…"):pagedProjects?pagedProjects.total+" projects":""}</span>
            <label className="flex items-center gap-2">{__studioT("Rows per page")}<select aria-label={__studioT("Rows per page")} value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}
                className="h-8 border border-[#e8e3ee] bg-white px-2 text-xs">
                {[10,20,50,100].map(n=><option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>}
          <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-[13px]">
            <thead><tr className="border-b border-[#e9e7eb]">{[
              projects?"Project Name":contacts?"Name":invoice?"Invoice #":templates?"Template Name":messages?"Message":kind==="documents"?"Document":kind==="payment-links"?"Payment Link":kind==="transactions"?"Transaction":"Name",
              projects?"Primary Client":contacts?"Type":invoice?"Amount":templates?"Type":messages?"From / To":kind==="documents"?"Client":kind==="transactions"?"Amount":kind==="payment-links"?"Amount":"Type",
              projects?"Type":contacts?"Email":invoice?"Client":templates?"Created":messages?"Date":kind==="documents"?"Status":"Status",
              projects?"Stage":contacts?"Phone":invoice?"Project":templates||messages?"Status":kind==="documents"?"Project":kind==="transactions"?"Method":"Created",
              projects?"Project Date":contacts?"Created":invoice?"Due On":kind==="documents"?"Created":kind==="transactions"?"Date":"",
              ...(projects?["Paid"]:[]),
              "Actions",
            ].map((n,i)=><th key={i} className={"pb-3 pr-5 "+SMALL_HEADING}>{n}</th>)}</tr></thead>
            <tbody>{filtered.map((item)=><tr key={item._id} className={"border-b border-[#efedf1] hover:bg-[#fdfcff] "+(projects?"cursor-pointer":"")}
              onClick={e=>{
                if(!projects)return;
                const target=e.target as HTMLElement;
                if(target.closest("button,select,a,input,[role=menu]"))return;
                choose(item);
              }}>
              <td className="py-4 pr-5 font-semibold">{projects?
                <Link href={BASE+"/projects/"+encodeURIComponent(item._id)} className="inline-block text-left text-[#30243b] hover:text-[#6337d8] hover:underline">{item.title}</Link>:
                <button onClick={()=>choose(item)} className="text-left hover:text-[#6337d8]">{invoice?item.details?.number||item.title:item.title}</button>}
                 {templates&&["collaborator-member","collaborator-external"].includes(item.type)&&item.status==="active"&&(
                   item.details?.defaultFor===true
                     ? <span className="ml-2 inline-flex rounded bg-[#edf7ef] px-2 py-1 align-middle text-[10px] font-medium text-[#287044]">{__studioT("Default")}</span>
                     : <button type="button" className="ml-2 inline-flex items-center rounded border border-[#e3d9fa] px-2 py-1 align-middle text-[10px] font-semibold text-[#6337d8] transition hover:bg-[#f5f0ff] disabled:opacity-50" disabled={loading}
                         onClick={()=>void onUpdate("templates",item,{details:{...(item.details||{}),defaultFor:true}},"Default invitation updated")}>{__studioT("Make default")}</button>
                 )}
                {invoice&&<span className="ml-3 align-middle text-[10px] text-[#98939d]">{item.status==="sent"?__studioT("IN PROGRESS · SENT"):item.status.toUpperCase()}</span>}</td>
              <td className="pr-5">{invoice?money(item.amount,item.currency):projects||kind==="documents"?<span className="inline-flex items-center gap-2"><span className="grid size-6 place-items-center rounded-full bg-[#f3edf8] text-[10px]">{initials(array(records,"contacts").find(x=>x._id===item.contactId)?.title||"Client")}</span>{array(records,"contacts").find(x=>x._id===item.contactId)?.title||item.email||"—"}</span>:
                contacts?<span className={badge(item.status)}>{__studioT(nice(item.status))}</span>:
                messages?((item.type==="outbound"||["sending","sent","failed"].includes(item.status))?"To: ":"From: ")+(item.email||"—"):
                kind==="transactions"?money(item.amount,item.currency):
                kind==="payment-links"?(item.details?.fixedAmount?money(item.amount,item.currency):"Flexible · "+item.currency):
                __studioT(nice(item.type||item.status))}</td>
              <td className="pr-5">{projects?__studioT(nice(item.type||"project")):contacts?item.email:invoice?array(records,"contacts").find(x=>x._id===item.contactId)?.title||item.email||"—":templates?dateLabel(item.createdAt):kind==="documents"?<span className={badge(item.status)}>{__studioT(nice(item.status))}</span>:messages?dateLabel(item.createdAt):<span className={badge(item.status)}>{__studioT(nice(item.status))}</span>}</td>
              <td className="pr-5">{projects?<select className={badge(item.status)+" border-0"} style={stageStyle(item.status)} value={item.status} onChange={(e)=>void onUpdate("projects",item,{status:e.target.value},"Project stage updated")}>{[...stages,"cancelled"].filter((v,i,a)=>a.indexOf(v)===i).map(v=><option key={v} value={v}>{__studioT(stageTitle(v))}</option>)}</select>
                : contacts?item.phone||"—":invoice?array(records,"projects").find(x=>x._id===item.projectId)?.title||"—":kind==="transactions"?__studioT(nice(item.details?.provider||item.details?.paymentMethod||item.details?.method||item.type||"manual")):templates||messages?<span className={badge(item.status)}>{__studioT(nice(item.status))}</span>:dateLabel(item.createdAt)}</td>
              <td className="pr-5 text-[#777]">{projects?dateLabel(item.date):contacts?dateLabel(item.createdAt):invoice?dateLabel(item.dueDate):templates||messages?"—":dateLabel(item.createdAt)}</td>
              {projects&&<td className="pr-5 whitespace-nowrap text-[#777]">{paymentForProject(item)}</td>}
              <td className="py-4 text-right">
                <button type="button" aria-label={"Actions for "+item.title} aria-expanded={showActions===item._id}
                  onClick={e=>{
                    if(showActions===item._id){setShowActions(null);return;}
                    const rect=e.currentTarget.getBoundingClientRect();
                    setMenuPosition({
                      left:Math.max(8,Math.min(window.innerWidth-208,rect.right-196)),
                      top:Math.max(8,Math.min(rect.bottom+4,window.innerHeight-360)),
                    });
                    setShowActions(item._id);
                  }} className="rounded p-2 text-[#9e9aa4] hover:bg-[#f3eefb] hover:text-[#6337d8]"><Ellipsis className="size-5"/></button>
                {showActions===item._id&&typeof document!=="undefined"&&createPortal(<>
                  <button type="button" aria-label={__studioT("Close row actions")} className="fixed inset-0 z-[95] cursor-default bg-transparent" onClick={()=>setShowActions(null)}/>
                  <div role="menu" aria-label={"Actions for "+item.title} className="fixed z-[96] w-48 overflow-y-auto border border-[#e8e5eb] bg-white py-2 text-left text-xs shadow-[0_12px_40px_rgba(33,19,51,.18)]"
                    style={{left:menuPosition.left,top:menuPosition.top,maxHeight:"calc(100vh - "+(menuPosition.top+12)+"px)"}}>
                  {projects&&<button type="button" role="menuitem" className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{choose(item);setShowActions(null);}}>{__studioT("View project")}</button>}
                  {!readonly&&!(kind==="invoices"&&["paid","cancelled"].includes(item.status))&&!(kind==="documents"&&["completed","cancelled"].includes(item.status))&&
                    <button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{open(item,kind);setShowActions(null);}}>{__studioT("Edit")}</button>}
                  {(kind==="contacts"||kind==="messages")&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{onCompose(item);setShowActions(null);}}>{__studioT("Compose email")}</button>}
                  {(kind==="forms"||kind==="invoices"||kind==="payment-links"||(kind==="documents"&&["contract","quote","questionnaire"].includes(item.type)))&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onCopy(item);setShowActions(null);}}>{__studioT("Copy link")}</button>}
                  {(kind==="forms"||kind==="invoices"||(kind==="documents"&&["contract","quote","questionnaire"].includes(item.type)))&&
                    <button type="button" className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{onPreview(item);setShowActions(null);}}>{__studioT("Preview in new tab")}</button>}
                  {kind==="payment-links"&&item.status==="draft"&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onUpdate(kind,item,{status:"active"},"Payment request activated");setShowActions(null);}}>{__studioT("Activate link")}</button>}
                  {(kind==="invoices"||(kind==="documents"&&["contract","quote","questionnaire"].includes(item.type)))&&!["paid","completed","cancelled"].includes(item.status)&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onSend(item);setShowActions(null);}}>{__studioT("Send email")}</button>}
                  {kind==="invoices"&&!["paid","cancelled"].includes(item.status)&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onPay(item);setShowActions(null);}}>{__studioT("Record payment")}</button>}
                  {(kind==="invoices"||kind==="documents")&&!["completed","paid","cancelled"].includes(item.status)&&
                    <button type="button" className="block w-full px-4 py-2 text-left text-red-600 hover:bg-red-50" onClick={async ()=>{
                      setShowActions(null);
                      if((await confirmAction("Cancel "+item.title+"? Existing share links will stop working.", __studioT))){
                        void onUpdate(kind,item,{status:"cancelled"},"Document cancelled");
                      }
                    }}>{__studioT("Cancel ")}{kind==="invoices"?__studioT("invoice"):__studioT("document")}</button>}
                  {kind==="forms"&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onUpdate(kind,item,{status:item.status==="published"?"draft":"published"});setShowActions(null);}}>{item.status==="published"?__studioT("Unpublish"):__studioT("Publish")}</button>}
                  {kind==="messages"&&item.type!=="outbound"&&item.status!=="sent"&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onUpdate(kind,item,{status:item.status==="read"?"unread":"read"});setShowActions(null);}}>{item.status==="read"?__studioT("Mark unread"):__studioT("Mark read")}</button>}
                  {kind==="projects"&&<button className="block w-full px-4 py-2 text-left hover:bg-[#f7f5fa]" onClick={()=>{void onUpdate(kind,item,{archived:!item.archived});setShowActions(null);}}>{item.archived?__studioT("Restore project"):__studioT("Archive")}</button>}
                  {!readonly&&!(kind==="documents"&&["in-progress","completed"].includes(item.status))&&
                    <button className="block w-full px-4 py-2 text-left text-red-600 hover:bg-red-50" onClick={()=>{void onDelete(kind,item);setShowActions(null);}}>{__studioT("Delete")}</button>}
                  </div>
                </>,document.body)}
              </td>
            </tr>)}</tbody>
          </table>
          </div>
          {projects&&pagedProjects?<div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#eeebf0] py-4 text-xs text-[#89818f]">
            <span>{__studioT("Showing ")}{(pageNumber-1)*pageSize+1}–{Math.min(pageNumber*pageSize,pagedProjects.total)}{__studioT("of ")}{pagedProjects.total}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={pageNumber<=1||listBusy} onClick={()=>setPageNumber(n=>Math.max(1,n-1))}
                className="h-9 border border-[#e6e1eb] px-3 font-semibold text-[#453f4c] disabled:opacity-35">{__studioT("Previous")}</button>
              <span className="px-2">{__studioT("Page ")}{pageNumber}{__studioT("of ")}{Math.max(1,Math.ceil(pagedProjects.total/pageSize))}</span>
              <button type="button" disabled={pageNumber>=Math.ceil(pagedProjects.total/pageSize)||listBusy}
                onClick={()=>setPageNumber(n=>n+1)} className="h-9 border border-[#e6e1eb] px-3 font-semibold text-[#453f4c] disabled:opacity-35">{__studioT("Next")}</button>
            </div>
          </div>:<p className="mt-5 text-right text-xs text-[#aaa]">1 - {filtered.length}{__studioT("of ")}{filtered.length}</p>}
        </div>)
      :<div className="flex min-h-[420px] flex-col items-center justify-center text-center">
        <span className="grid size-32 place-items-center rounded-full bg-[#f7f4fe] text-[#7357c5]">{kind==="contacts"?<Users className="size-12 stroke-[1.4]"/>:invoice?<FileText className="size-12 stroke-[1.4]"/>:kind==="forms"?<FilePenLine className="size-12 stroke-[1.4]"/>:kind==="documents"?<FileCheck2 className="size-12 stroke-[1.4]"/>:kind==="templates"?<SquareStack className="size-12 stroke-[1.4]"/>:<Folder className="size-12 stroke-[1.4]"/>}</span>
        <h2 className="mt-7 text-base font-semibold">{search?__studioT("No results found"):transactions?(effectiveTab==="Refunded"?__studioT("No refunded payments"):__studioT("No recorded payments")):kind==="documents"?__studioT("Simple documents & client signing"):kind==="forms"?__studioT("Create your first contact form"):invoice?__studioT("Make invoicing effortless"):projects?__studioT("Manage your bookings with projects"):templates?(emailTemplateType?__studioT("No email templates yet"):"No "+effectiveTab.toLowerCase()+" templates yet"):kind==="contacts"?__studioT("Build lasting client relationships"):messages?__studioT("Your inbox is clear"):__studioT("Nothing here yet")}</h2>
        <p className="mt-3 max-w-[350px] text-sm leading-6 text-[#8c8793]">{search?__studioT("Try another search."):templates&&!emailTemplateType?"Create templates from the "+effectiveTab+" section using its Create Template button. Manage them here.":templates?__studioT("Create an email template for this category."):__studioT("Keep everything organized in one place, then come back to manage your studio.")}</p>
        {canCreate&&<button className={BTN+" "+PRIMARY+" mt-6"} onClick={()=>projects?onCreateProject():open(null,kind,templates?emailTemplateType:selectedType)}><Plus className="size-4"/>{__studioT(newLabel)}</button>}
      </div>)}
    {kind==="payment-links"&&<p className="mt-6 text-xs text-[#80758d]">{__studioT("Reusable payment links offer Stripe or PayPal checkout with your Store payment accounts. Previously created manual payment requests can be edited to enable the new checkout. Payments only appear in Transactions after provider verification.")}</p>}
    {kind==="discounts"&&<p className="mt-6 text-xs text-[#8e8995]">{__studioT("Discounts are stored for your studio; they are not yet applied automatically to public bookings.")}</p>}
    {settings&&<StudioPaymentSettings/>}
    {stageModal&&<StudioStageDialog existing={stages} onClose={()=>setStageModal(false)} onCreate={addStage}/>}
  </div>;
}

function RecordDetail({record,onClose,onEdit,onSend,onCopy,onCompose}:{
  record:StudioRecord;onClose:()=>void;onEdit:()=>void;onSend:()=>void;onCopy:()=>void;onCompose:()=>void;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  return <div className="fixed inset-0 z-[80] flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label={__studioT("Studio record details")}>
    <button aria-label={__studioT("Close details")} className="flex-1" onClick={onClose}/>
    <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-8 shadow-2xl">
      <div className="flex justify-between"><div><p className={SMALL_HEADING}>{__studioT(nice(record.kind))}</p><h2 className="mt-2 text-2xl font-medium">{record.title}</h2></div><button title={__studioT("Close")} onClick={onClose}><X className="size-5"/></button></div>
      <div className="mt-7 flex flex-wrap items-center gap-3"><span className={badge(record.status)}>{__studioT(nice(record.status))}</span>
        {!["messages","transactions"].includes(record.kind)&&!(record.kind==="invoices"&&["paid","cancelled"].includes(record.status))&&!(record.kind==="documents"&&["completed","cancelled"].includes(record.status))&&
          <button className={OUTLINE} onClick={onEdit}>{__studioT("Edit")}</button>}
        {record.kind==="contacts"&&<Link className={OUTLINE} href={BASE+"/appointments?contactId="+encodeURIComponent(record._id)}><CalendarDays className="size-4"/>{__studioT("Schedule appointment")}</Link>}
        {["contacts","messages"].includes(record.kind)&&<button className={OUTLINE} onClick={onCompose}><Mail className="size-3"/>{__studioT("Compose Email")}</button>}
        {["forms","invoices","documents","payment-links"].includes(record.kind)&&<button className={OUTLINE} onClick={onCopy}><Copy className="size-3"/>{__studioT("Copy Link")}</button>}
        {record.kind==="invoices"&&!["paid","cancelled"].includes(record.status)&&<button className={BTN+" "+PRIMARY} onClick={onSend}><Mail className="size-3"/>{__studioT("Send Invoice")}</button>}
        {record.kind==="documents"&&!["completed","cancelled"].includes(record.status)&&<button className={BTN+" "+PRIMARY} onClick={onSend}><Mail className="size-3"/>{__studioT("Send Document")}</button>}
      </div>
      <dl className="mt-8 divide-y divide-[#eee] text-sm">
        {[["Created",dateLabel(record.createdAt)],["Type",nice(record.type||"—")],["Status",nice(record.status||"—")],
          ["Email",record.email||"—"],["Date",dateLabel(record.date)],["Due date",dateLabel(record.dueDate)],
          ["Amount",record.amount?money(record.amount,record.currency):"—"]].map(([label,value])=><div key={label} className="grid grid-cols-3 gap-4 py-4"><dt className="text-[#aaa]">{__studioT(label)}</dt><dd className="col-span-2">{value}</dd></div>)}
      </dl>
      {record.kind==="contacts"&&<dl className="divide-y text-sm">{[["Phone",record.phone],["Contact date",record.details?.contactDate],["Event type",record.details?.eventType],["Intended event date",record.details?.eventDate],["Period",record.details?.eventPeriod],["Contact method",record.details?.contactMethod]].filter(([,value])=>value).map(([label,value])=><div key={label} className="grid grid-cols-3 gap-4 py-4"><dt className="text-[#aaa]">{__studioT(label)}</dt><dd className="col-span-2">{String(value)}</dd></div>)}</dl>}
      {record.description&&<div className="mt-6"><h3 className="text-sm font-semibold">{__studioT("Notes")}</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#6f6b76]">{record.description}</p></div>}
      {(record.kind==="documents"||record.kind==="templates")&&record.details?.content&&<div className="mt-8 border-t pt-6"><h3 className="font-semibold">{__studioT("Content")}</h3><p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-[#6c6874]">{record.details.content}</p></div>}
      {record.kind==="invoices"&&<div className="mt-8 border-t pt-6"><h3 className="font-semibold">{__studioT("Invoice items")}</h3>
        {(record.details?.lines||[]).map((line:{name:string;quantity:number;unitPrice:number},i:number)=><div className="flex justify-between border-b py-3 text-sm" key={i}><span>{line.name} × {line.quantity}</span><span>{money(line.unitPrice*line.quantity,record.currency)}</span></div>)}
        <p className="mt-5 text-right text-lg font-bold">{__studioT("Total: ")}{money(record.amount,record.currency)}</p></div>}
      {record.kind==="messages"&&<div className="mt-8 border-t pt-6">{record.type==="outbound"?<><h3 className="font-semibold">{__studioT("Email activity")}</h3><p className="mt-2 text-xs leading-5 text-[#8b8492]">{__studioT("Sent through your configured Studio SMTP connection. “Sent” means the SMTP server accepted the message; it does not confirm inbox delivery.")}</p><dl className="mt-4 divide-y text-xs">{[["Recipient",record.email||"—"],["Source",nice(record.details?.sourceKind||"email")],["Related item",record.details?.sourceTitle||"—"],["SMTP status",nice(record.details?.smtpStatus||record.status)],["Attempted",record.details?.attemptedAt?dateLabel(record.details.attemptedAt):dateLabel(record.createdAt)],["Accepted",record.details?.sentAt?dateLabel(record.details.sentAt):"—"],["Message ID",record.details?.messageId||"—"],["Failure reason",record.details?.error||"—"]].map(([label,value])=><div key={label} className="grid grid-cols-[120px_1fr] gap-3 py-3"><dt className="text-[#999]">{__studioT(label)}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl></>:<><h3 className="font-semibold">{__studioT("Form responses")}</h3>{Object.entries(record.details?.responses||{}).map(([key,value])=><div className="mt-3 text-sm" key={key}><span className="text-[#aaa]">{__studioT(nice(key))}</span><p>{String(value)}</p></div>)}</>}</div>}
      {record.kind==="transactions"&&<div className="mt-8 border-t pt-6">
        <h3 className="text-sm font-semibold">{__studioT("Payment details")}</h3>
        <dl className="mt-3 divide-y text-xs">{[
          ["Customer",String([record.details?.firstName,record.details?.lastName].filter(Boolean).join(" ")||record.email||"—")],
          ["Email",record.email||"—"],
          ["Provider",nice(record.details?.provider||record.type||"manual")],
          ["Payment amount",record.details?.baseAmount!=null?money(Number(record.details.baseAmount),record.currency):money(record.amount,record.currency)],
          ["Tip",money(Number(record.details?.tipAmount||0),record.currency)],
          ["Total received",money(record.amount,record.currency)],
          ["Status",nice(record.status)],
          ["Payment date",dateLabel(record.details?.paidAt||record.createdAt)],
        ].map(([label,value])=><div key={label} className="grid grid-cols-[130px_1fr] gap-3 py-3">
          <dt className="text-[#999]">{__studioT(label)}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl>
        {record.projectId&&<Link href={BASE+"/projects/"+encodeURIComponent(record.projectId)}
          className="mt-5 inline-flex items-center gap-2 text-xs font-semibold text-[#6337d8]"><Folder className="size-4"/>{__studioT("Open linked project")}</Link>}
      </div>}
    </div>
  </div>;
}
