"use client";
import { useStudioLanguage } from "./studio-language-provider";

import { confirmAction } from "@/lib/app-dialog";
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { StudioCalendarSync } from "./studio-calendar-sync";
import { EVENT_TYPES, emptyEventDetails, eventTypeLabel, localDay, StudioEventDirectory, StudioEventMainFields, StudioEventNotes, StudioEventPayments, StudioEventTasks } from "./studio-event-workflow";
import { StudioSessionShare } from "./studio-session-share";
import { StudioEventActivities } from "./studio-event-activities";
import { StudioPreviousVisitPicker } from "./studio-previous-visit-picker";
import {
  ArrowLeft, ArrowRight, Bell, CalendarDays, Check, CircleDollarSign, Clock3, Copy, ExternalLink,
  FileText, GripVertical, ImagePlus, LayoutGrid, List, ListChecks, Loader2, Mail, Plus, Trash2, UploadCloud, UserRound, Users, X,
} from "lucide-react";
import {
  studioCreateBookingEvent, studioCreateBookingService, studioDeleteBookingEvent,
  studioDeleteBookingService, studioUpdateBookingEvent, studioUpdateBookingService, studioCreateBookingCoworker, studioUpdateBookingCoworker,
  studioUpdateBookingSettings, studioUploadSessionCover, studioNotifyBookingCoworkers,
  studioAcceptBookingCollaboration, studioDeclineBookingCollaboration,
  studioList, studioMatchContacts, studioCreate, studioUseTemplate, studioSendInvoice, studioSendContract, studioGetBookingEvent, studioDetail, studioBookingOverview,
  type StudioBookings, type StudioCalendarActivity, type StudioSession, type StudioSessionType, type StudioRecord, type StudioEventParticipant, type StudioClientPayment,
} from "@/actions/studio";

const BASE = "/dashboard/studio-management";
const INPUT = "h-11 w-full border border-[#e7e5eb] bg-white px-3 text-sm outline-none focus:border-[#6337d8]";
const BTN = "inline-flex h-10 items-center justify-center gap-2 bg-[#6337d8] px-5 text-sm font-semibold text-white hover:bg-[#5124bf] disabled:opacity-50";
const OUT = "inline-flex h-10 items-center justify-center gap-2 border border-[#e6e3ea] px-4 text-sm hover:bg-[#f8f7fa]";
const heading = "text-xl font-medium tracking-tight text-[#211f28]";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SESSION_COLUMNS: Array<{status: StudioSession["status"]; label: string; dot: string}> = [
  {status: "pending", label: "Inquiry", dot: "bg-[#d6a23c]"},
  {status: "awaiting-client", label: "Awaiting Client", dot: "bg-[#8b72c8]"},
  {status: "confirmed", label: "Confirmed", dot: "bg-[#4b9b83]"},
  {status: "in-progress", label: "In progress", dot: "bg-[#d38c32]"},
  {status: "completed", label: "Completed", dot: "bg-[#62966d]"},
  {status: "cancelled", label: "Cancelled", dot: "bg-[#c46b78]"},
];
function dateValue(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (x: number) => String(x).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}
function when(value?: string) {
  if (!value) return "TBD";
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
function money(value: number, currency = "EUR") {
  return currency + " " + (value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function bookingSiteUrl(identifier: string, origin: string) {
  const raw = String(process.env.NEXT_PUBLIC_ROOT_DOMAIN || "").trim();
  const host = raw.replace("https://", "").replace("http://", "").split("/")[0].split(":")[0].toLowerCase();
  if (host && host !== "localhost" && host !== "127.0.0.1") return "https://" + identifier + "." + host + "/book/" + encodeURIComponent(identifier);
  return origin + "/book/" + encodeURIComponent(identifier);
}
function dateKey(value: string | Date) {
  const d = new Date(value);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function StudioBookingsPage({
  page, data, refresh, notify, sessionTypeId, contacts = [], projects = [], initialContactId, initialCommunicationId, initialEventId, initialNew=false,
}: {
  page: string; data: StudioBookings | null; refresh: () => Promise<void>; notify: (message: string) => void; sessionTypeId?: string;
  contacts?: StudioRecord[]; projects?: StudioRecord[]; initialContactId?:string; initialCommunicationId?:string;initialEventId?:string;initialNew?:boolean;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const router = useRouter();
  const [savedService, setSavedService] = useState<StudioSessionType | null>(null);
  const [sharingService, setSharingService] = useState<StudioSessionType | null>(null);
  const [calendarSyncOpen,setCalendarSyncOpen] = useState(false);
  const [respondingInvitationId, setRespondingInvitationId] = useState<string | null>(null);
  const [calendarFilter,setCalendarFilter] = useState<"all"|"confirmed"|"pending"|"completed"|"cancelled"|"events"|"contacts"|"appointments"|"activities"|"in-progress">("all");
  const [selectedCalendarDate,setSelectedCalendarDate] = useState<Date|null>(null);
  const [createOnDate,setCreateOnDate]=useState<Date|null>(null);
  const [sessionEditor, setSessionEditor] = useState<StudioSession | "new" | "event" | "block" | null>(initialNew&&page==="events"?"event":initialNew&&page==="appointments"?"new":null);
  const [newSessionServiceId, setNewSessionServiceId] = useState("");
  const [openActivityTab,setOpenActivityTab]=useState(false);
  const [editorRevision,setEditorRevision]=useState(0);
  const [sourceAppointment, setSourceAppointment] = useState<StudioSession|null>(null);
  const [contactSeed, setContactSeed] = useState<StudioRecord|null>(null);
  const [communicationSeed,setCommunicationSeed]=useState<StudioRecord|null>(null);
  const communicationHandled=useRef("");
  useEffect(()=>{if(page!=="appointments"||!data||!initialCommunicationId||communicationHandled.current===initialCommunicationId)return;let active=true;void studioDetail("communications",initialCommunicationId).then(async comm=>{const contact=comm.contactId?await studioDetail("contacts",comm.contactId):null;if(active){communicationHandled.current=initialCommunicationId;setCommunicationSeed(comm);setContactSeed(contact);setSessionEditor("new");}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not load communication");});return()=>{active=false;};},[page,data,initialCommunicationId]);
  useEffect(()=>{if(!initialEventId||!data)return;let active=true;void studioGetBookingEvent(initialEventId).then(event=>{if(active)setSessionEditor(event);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not open event");});return()=>{active=false;};},[initialEventId,Boolean(data)]);
  const [directoryRevision,setDirectoryRevision]=useState(0);
  const initialContactHandled=useRef("");
  useEffect(()=>{
    if(page!=="appointments"||!data||!initialContactId||initialContactHandled.current===initialContactId)return;
    let live=true;const selected=contacts.find(contact=>contact._id===initialContactId);
    void (selected?Promise.resolve(selected):studioDetail("contacts",initialContactId)).then(contact=>{if(live){initialContactHandled.current=initialContactId;setContactSeed(contact);setSessionEditor("new");}}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not load contact");});
    return()=>{live=false;};
  },[page,data,initialContactId,contacts]);
  const openDirectoryEvent=async(id:string,convert=false)=>{
    setError("");
    try{
      const event=await studioGetBookingEvent(id);
      if(convert&&event.convertedEventId){setSessionEditor(await studioGetBookingEvent(event.convertedEventId));return;}
      if(convert){setSourceAppointment(event);setSessionEditor("event");}
      else setSessionEditor(event);
    }catch(e){setError(e instanceof Error?e.message:"Could not open event");}
  };
  const [selectedTab, setSelectedTab] = useState("All Sessions");
  const [sessionView, setSessionView] = useState<"board" | "list">("board");
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [dragOverSessionStatus, setDragOverSessionStatus] = useState<StudioSession["status"] | null>(null);
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [monthDate, setMonthDate] = useState(() => new Date());
  const [calendarData,setCalendarData]=useState<{events:StudioSession[];contacts:StudioRecord[];activities:StudioCalendarActivity[]}|null>(null);
  const [calendarWarning,setCalendarWarning]=useState("");
  useEffect(()=>{
    if(page!=="calendar"||!data)return;
    let live=true;
    const first=new Date(monthDate.getFullYear(),monthDate.getMonth(),view==="month"?1:monthDate.getDate());
    if(view!=="day")first.setDate(first.getDate()-first.getDay());
    const end=new Date(first);
    end.setDate(end.getDate()+(view==="month"?42:view==="week"?7:1));
    const range={from:localDay(first),to:localDay(end)};
    async function load(){
      const [calendar,firstPage]=await Promise.all([
        studioBookingOverview({from:first.toISOString(),to:end.toISOString()}),
        studioList("contacts",{...range,page:1,limit:250})
      ]);
      const inquiries=[...firstPage.items];
      for(let page=2;page<=4&&(page-1)*250<firstPage.total;page++){
        if(!live)return;
        inquiries.push(...(await studioList("contacts",{...range,page,limit:250})).items);
      }
      if(live){setCalendarData({events:calendar.events||[],contacts:inquiries,activities:calendar.calendarActivities||[]});setCalendarWarning(inquiries.length<firstPage.total?"Showing the first 1,000 contacts in this period. Use Contacts to see all.":"");}
    }
    void load().catch(e=>{if(live)setCalendarWarning(e instanceof Error?e.message:"Could not load this calendar period");});
    return()=>{live=false;};
  },[page,data,monthDate,view]);
  const [filter, setFilter] = useState("");
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [setting, setSetting] = useState<StudioBookings["settings"]>({
    enabled: true, timezone: "UTC", minNoticeHours: 24, maxAdvanceDays: 180,
    slotIntervalMinutes: 30, autoConfirm: false, confirmationMessage: "",
    welcomeMessage: "Welcome to my booking site. Please follow the instructions to book a session.",
    showSocialLinks: true, showWebsite: false, showContactEmail: false, showPhoneNumber: false, showBusinessAddress: false,
    businessHours: [],
  });
  const [now] = useState(Date.now);
  const [error, setError] = useState("");


  useEffect(() => {
    // A refreshed booking settings response replaces the editable form's prior server values.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (data?.settings) setSetting({ ...data.settings, welcomeMessage: data.settings.welcomeMessage || "Welcome to my booking site. Please follow the instructions to book a session.", showSocialLinks: data.settings.showSocialLinks ?? true, showWebsite: data.settings.showWebsite ?? false, showContactEmail: data.settings.showContactEmail ?? false, showPhoneNumber: data.settings.showPhoneNumber ?? false, showBusinessAddress: data.settings.showBusinessAddress ?? false, businessHours: (data.settings.businessHours || []).map((h) => ({ ...h })) });
  }, [data?.settings]);

  const sessions = data?.events || [];
  const services = data?.services || [];
  const filtered = sessions.filter((s) => {
    const v = selectedTab.toLowerCase();
    const today = now;
    const start = new Date(s.startAt).getTime();
    const statusOk = selectedTab === "All Sessions" ||
      (v === "upcoming" && start >= today && s.status !== "cancelled") ||
      (v === "past" && start < today && s.status !== "cancelled") ||
      (v === "inquiry" && s.status === "pending") ||
      (v === "awaiting client" && s.status === "awaiting-client") ||
      (v === "cancelled" && s.status === "cancelled");
    const searchOk = !filter || [s.title, s.clientName, s.clientEmail].join(" ").toLowerCase().includes(filter.toLowerCase());
    return statusOk && searchOk;
  });
  const boardSessions = sessions.filter((session) =>
    !filter || [session.title, session.clientName, session.clientEmail, session.serviceName].join(" ").toLowerCase().includes(filter.toLowerCase()));
  const awaitingServices = selectedTab === "Awaiting Client"
    ? services.filter((service) => service.active && service.status !== "draft" &&
      (!filter || [service.name, service.description, service.bookingVisibility].join(" ").toLowerCase().includes(filter.toLowerCase())))
    : [];

  const changeStatus = async (session: StudioSession, status: string) => {
    try {
      await studioUpdateBookingEvent(session._id, { status });
      notify(__studioT("Session updated"));
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update session"); }
  };
  const removeService = async (item: StudioSessionType) => {
    if (!(await confirmAction("Delete this session type? Existing bookings will remain.", __studioT))) return;
    try { await studioDeleteBookingService(item._id); notify(__studioT("Session type deleted")); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Delete failed"); }
  };

  const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const firstGrid = new Date(monthStart);
  firstGrid.setDate(firstGrid.getDate() - firstGrid.getDay());
  const calendarDays = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(firstGrid);
    d.setDate(d.getDate() + i);
    return d;
  });
  const calendarTitle = monthDate.toLocaleDateString(__studioLocale, { month: "long", year: "numeric" });
  const calendarInquiries = (d:Date) => (calendarFilter==="all"||calendarFilter==="contacts")?(calendarData?.contacts||[]).filter(c=>String(c.details?.contactDate||c.date||"").slice(0,10)===dateKey(d)):[];
  const openInquiry=(c:StudioRecord)=>router.push(BASE+"/contacts?contactId="+encodeURIComponent(c._id));
  const calendarActivities=(d:Date)=>(calendarData?.activities||data?.calendarActivities||[]).filter(a=>(a.allDay?a.date:dateKey(a.startAt))===dateKey(d)&&(calendarFilter==='all'||calendarFilter==='events'||calendarFilter==='activities'||(calendarFilter==='completed'&&a.status==='completed')));
  const openActivity=async(a:StudioCalendarActivity)=>{try{const event=await studioGetBookingEvent(a.eventId);setOpenActivityTab(true);setSessionEditor(event);}catch(e){setError(e instanceof Error?e.message:'Could not open event');}};
  const activityLabel=(a:StudioCalendarActivity)=>(a.allDay?__studioT('All day'):new Date(a.startAt).toLocaleTimeString(__studioLocale,{hour:'numeric',minute:'2-digit'}))+' · '+__studioT(a.kind==='pre-wedding'?'Pre-wedding':'Next Day')+' · '+a.title;
  const calendarSessions = (d: Date) => (calendarData?.events||sessions).filter((s) => {
    if(calendarFilter==="contacts"||calendarFilter==="activities")return false;
    if(calendarFilter==="appointments"&&s.kind!=="booking")return false;
    if (dateKey(s.startAt) !== dateKey(d)) return false;
    if (calendarFilter === "events") return s.kind === "event";
    if (calendarFilter === "confirmed") return s.status === "confirmed";
    if (calendarFilter === "pending") return s.status === "pending";
    if (calendarFilter === "in-progress") return s.status === "in-progress";
    if (calendarFilter === "completed") return s.status === "completed";
    if (calendarFilter === "cancelled") return s.status === "cancelled";
    return true;
  });
  const respondToCollaborationInvitation = async (id: string, action: "accept" | "decline") => {
    setRespondingInvitationId(id);
    setError("");
    try {
      if (action === "accept") {
        await studioAcceptBookingCollaboration(id);
        notify(__studioT("Collaboration accepted. The event is now on your calendar."));
      } else {
        await studioDeclineBookingCollaboration(id);
        notify(__studioT("Collaboration invitation declined"));
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not respond to collaboration invitation");
    } finally {
      setRespondingInvitationId(null);
    }
  };
  const navigateCalendar=(direction:number)=>{
    if(view==="month")setMonthDate(new Date(monthDate.getFullYear(),monthDate.getMonth()+direction,1));
    else {const day=new Date(monthDate);day.setDate(day.getDate()+(view==="week"?7:1)*direction);setMonthDate(day);}
  };

  const link = data?.publicIdentifier && typeof window !== "undefined"
    ? bookingSiteUrl(data.publicIdentifier, window.location.origin)
    : "";
  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    notify(__studioT("Booking link copied"));
  };
  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    setSettingsBusy(true); setError("");
    try { await studioUpdateBookingSettings({ enabled: true, welcomeMessage: setting.welcomeMessage, showSocialLinks: setting.showSocialLinks, showWebsite: setting.showWebsite, showContactEmail: setting.showContactEmail, showPhoneNumber: setting.showPhoneNumber, showBusinessAddress: setting.showBusinessAddress }); notify(__studioT("Booking site saved")); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save settings"); }
    finally { setSettingsBusy(false); }
  };

  if (!data) return <div className="flex min-h-[400px] items-center justify-center text-sm text-[#8e8b97]">{__studioT("Loading booking management…")}</div>;

  if (page === "session-types" && sessionTypeId) {
    const initial = (savedService?._id === sessionTypeId ? savedService : null) ||
      services.find((service) => service._id === sessionTypeId) || null;
    if (sessionTypeId !== "new" && !initial) return <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center"><p className="text-sm text-[#777]">{__studioT("This session type could not be found.")}</p><button className={OUT} onClick={() => router.push(BASE + "/session-types")}>{__studioT("Back to Session Types")}</button></div>;
    return <ServiceEditor initial={initial} publicIdentifier={data.publicIdentifier} timezone={data.settings.timezone} defaultAvailability={data.settings.businessHours}
      onClose={() => router.push(BASE + "/session-types")}
      onSaved={async (saved, automatic) => {
        setSavedService(saved);
        if (sessionTypeId === "new") router.replace(BASE + "/session-types/" + encodeURIComponent(saved._id));
        if (!automatic) notify(__studioT(saved.status === "published" ? (initial?.status === "published" ? "Session changes saved" : "Session published") : "Draft saved"));
      }} />;
  }

  return (
    <div className="space-y-8">
      {page==="collaborations"&&<CollaborationManagementPage data={data} respondingId={respondingInvitationId} onRespond={respondToCollaborationInvitation} onEditEvent={event=>setSessionEditor(event)}/>}
      {page === "session-types" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4"><h1 className={heading}>{__studioT("Session Types")}</h1>
            <button className={BTN} onClick={() => router.push(BASE + "/session-types/new")}><Plus className="size-4"/>{__studioT("New Session Type")}</button>
          </div>
          {!services.length ? <EmptyBooking icon="types" title={__studioT("Create bookable session types")} text={__studioT("Set up full or mini photography sessions, availability, and pricing for clients.")} action="New Session Type" onClick={()=>router.push(BASE + "/session-types/new")}/> :
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {services.map((s) => <div key={s._id} className="border border-[#eceaf0] bg-white p-5">
                {s.coverImageUrl&&/^https:\/\//.test(s.coverImageUrl)&&<img src={s.coverImageUrl} alt="" loading="lazy" className="mb-4 h-32 w-full object-cover"/>}
                <div className="flex items-start justify-between"><div className="flex size-11 items-center justify-center text-white" style={{backgroundColor:s.sessionColor || "#6337d8"}}><CalendarDays className="size-5"/></div>
                  <span className={"px-2 py-1 text-[10px] font-bold uppercase tracking-[.1em] " + (s.status === "draft" ? "bg-amber-50 text-amber-700" : s.active ? "bg-emerald-50 text-emerald-700" : "bg-[#f1eff4] text-[#777]")}>{s.status === "draft" ? __studioT("Draft") : s.active ? __studioT("Published") : __studioT("Inactive")}</span></div>
                <h2 className="mt-5 text-lg font-semibold">{s.name}</h2>
                <p className="mt-1 line-clamp-2 min-h-9 text-sm text-[#777]">{s.description || __studioT("Bookable studio session")}</p>
                <div className="mt-4 flex items-center justify-between border-t pt-4 text-sm text-[#555]">
                  <span><Clock3 className="mr-1 inline size-4"/>{s.durationMinutes}{__studioT("min")}</span>
                  <span className="font-semibold">{money(s.price,s.currency)}</span>
                </div>
                <div className="mt-5 flex flex-wrap justify-between gap-3">
                  <button onClick={()=>router.push(BASE + "/session-types/" + encodeURIComponent(s._id))} className="text-sm font-semibold text-[#6337d8]">{__studioT("Edit settings")}</button>
                  <button disabled={s.status === "draft" || !s.active} onClick={()=>setSharingService(s)} className="inline-flex items-center gap-2 text-sm font-semibold text-[#6337d8] disabled:cursor-not-allowed disabled:opacity-40"><Copy className="size-3.5"/>{s.bookingVisibility==="private"?__studioT("Private invitation"):__studioT("Share")}</button>
                  <button onClick={()=>void removeService(s)} className="text-xs text-[#a19da9] hover:text-red-600">{__studioT("Delete")}</button>
                </div>
              </div>)}
            </div>}
        </>
      )}

      {["appointments","events","event-workflow"].includes(page)&&<StudioEventDirectory key={page} kind={page==="appointments"?"booking":"event"} workflow={page==="event-workflow"} revision={directoryRevision} onNew={()=>{setSourceAppointment(null);setContactSeed(null);setSessionEditor(page==="appointments"?"new":"event");}} onOpen={(id,convert)=>void openDirectoryEvent(id,convert)}/>}

      {page === "sessions" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-6">
              <h1 className={heading}>{__studioT("Sessions")}</h1>
              <input className={INPUT + " max-w-xs"} placeholder={__studioT("Search email or client name")} value={filter} onChange={(e)=>setFilter(e.target.value)}/>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div role="group" aria-label={__studioT("Session view")} className="flex border border-[#e8e5ed] bg-white p-1">
                <button type="button" aria-pressed={sessionView === "board"} onClick={()=>setSessionView("board")} className={"inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold transition " + (sessionView === "board" ? "bg-[#f2edff] text-[#6337d8]" : "text-[#77717f] hover:bg-[#faf9fc]")}>
                  <LayoutGrid className="size-3.5"/>{__studioT("Board")}</button>
                <button type="button" aria-pressed={sessionView === "list"} onClick={()=>setSessionView("list")} className={"inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold transition " + (sessionView === "list" ? "bg-[#f2edff] text-[#6337d8]" : "text-[#77717f] hover:bg-[#faf9fc]")}>
                  <List className="size-3.5"/>{__studioT("List")}</button>
              </div>
              <button className={BTN} onClick={()=>{setNewSessionServiceId("");setSessionEditor("new");}}><Plus className="size-4"/>{__studioT("New Session")}</button>
            </div>
          </div>
          <CollaborationInvitations invitations={data?.invitations || []} respondingId={respondingInvitationId} onRespond={respondToCollaborationInvitation}/>
          {sessionView === "board" ? (
            <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {SESSION_COLUMNS.map((column) => {
                const columnSessions = boardSessions.filter((session) => session.status === column.status);
                return (
                  <section
                    key={column.status}
                    onDragOver={(event) => { event.preventDefault(); setDragOverSessionStatus(column.status); }}
                    onDragLeave={() => setDragOverSessionStatus((current) => current === column.status ? null : current)}
                    onDrop={(event) => {
                      event.preventDefault();
                      const id = event.dataTransfer.getData("text/plain");
                      const session = sessions.find((item) => item._id === id);
                      if (session && !session.shared && session.status !== column.status) void changeStatus(session, column.status);
                      setDraggingSessionId(null);
                      setDragOverSessionStatus(null);
                    }}
                    className={"min-h-[360px] border border-[#ebe8f0] bg-[#faf9fc] p-3 transition " + (dragOverSessionStatus === column.status ? "border-[#b6a3e6] bg-[#f5f0ff] ring-2 ring-[#cbbcf0] ring-inset" : "")}
                  >
                    <div className="flex items-center justify-between gap-2 px-1 py-2">
                      <h2 className="flex items-center gap-2 text-xs font-semibold text-[#302b38]">
                        <span className={"size-2 rounded-full " + column.dot}/>
                        {__studioT(column.label)}
                      </h2>
                      <span className="grid size-7 place-items-center rounded-full bg-white text-[11px] font-semibold tabular-nums text-[#77717f]">{columnSessions.length}</span>
                    </div>
                    <div className="mt-3 space-y-3">
                      {columnSessions.map((session) => (
                        <article
                          key={session._id}
                          draggable={!session.shared}
                          onDragStart={(event) => {
                            if (session.shared) { event.preventDefault(); return; }
                            event.dataTransfer.setData("text/plain", session._id);
                            event.dataTransfer.effectAllowed = "move";
                            setDraggingSessionId(session._id);
                          }}
                          onDragEnd={() => { setDraggingSessionId(null); setDragOverSessionStatus(null); }}
                          className={"border border-[#e8e4ed] bg-white p-3.5 shadow-[0_1px_2px_rgba(30,22,45,.03)] transition hover:border-[#c8b7eb] hover:shadow-[0_5px_18px_rgba(44,30,72,.06)] " + (draggingSessionId === session._id ? "opacity-45" : "") + (session.shared ? " cursor-default" : " cursor-grab active:cursor-grabbing")}
                        >
                          <div className="flex items-start gap-2">
                            <button type="button" onClick={()=>setSessionEditor(session)} className="min-w-0 flex-1 text-left">
                              <span className="block break-words text-[12px] font-semibold leading-5 text-[#292532]">{session.title}</span>
                              <span className="mt-1 block truncate text-[11px] text-[#85808d]">{session.clientName || session.clientEmail || __studioT("No client details")}</span>
                            </button>
                            {!session.shared && <GripVertical className="mt-1 size-4 shrink-0 text-[#b5afbd]" aria-label={__studioT("Draggable session")}/>}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            <span className="bg-[#f5f3f8] px-2 py-1 text-[9px] font-medium text-[#77717f]">{session.serviceName || session.eventType || (session.kind === "booking" ? __studioT("Booking") : __studioT("Event"))}</span>
                            {session.shared && <span className="px-2 py-1 text-[9px] font-semibold text-white" style={{backgroundColor:session.sharedColor || "#6652bd"}}>{__studioT("Shared by ")}{session.sharedBy}</span>}
                          </div>
                          <p className="mt-3 flex items-center gap-1.5 text-[10px] text-[#898391]"><CalendarDays className="size-3.5 shrink-0"/>{when(session.startAt)}</p>
                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#f0edf3] pt-2.5">
                            {session.shared ? (
                              <span className="text-[9px] font-medium text-[#8f8995]">{__studioT("Shared · read only")}</span>
                            ) : (
                              <select
                                aria-label={"Move " + session.title}
                                value={session.status}
                                onChange={(event)=>void changeStatus(session,event.target.value as StudioSession["status"])}
                                className="h-8 min-w-0 max-w-[145px] border-0 bg-[#f8f7fa] px-2 text-[10px] font-medium text-[#5f5968] outline-none focus:ring-1 focus:ring-[#a995df]"
                              >
                                <option value="pending">{__studioT("Inquiry")}</option>
                                <option value="awaiting-client">{__studioT("Awaiting Client")}</option>
                                <option value="confirmed">{__studioT("Confirmed")}</option>
                                <option value="completed">{__studioT("Completed")}</option>
                                <option value="cancelled">{__studioT("Cancelled")}</option>
                              </select>
                            )}
                            <button type="button" onClick={()=>setSessionEditor(session)} className="text-[10px] font-semibold text-[#6337d8] hover:underline">{session.shared ? __studioT("View") : __studioT("Open")}</button>
                          </div>
                        </article>
                      ))}
                      {!columnSessions.length && (
                        <div className="grid min-h-24 place-items-center border border-dashed border-[#e2dee8] bg-white/70 px-3 text-center text-[10px] text-[#a09aa6]">
                          {filter ? __studioT("No matching sessions") : __studioT("Drop a session here")}
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-7 border-b border-[#f0eef1]">
                {["All Sessions","Upcoming","Inquiry","Awaiting Client","Past","Cancelled"].map((tab) =>
                  <button key={tab} onClick={()=>setSelectedTab(tab)} className={"border-b-2 pb-3 text-[13px] " + (tab===selectedTab?"border-[#6337d8] font-semibold text-[#18151e]":"border-transparent text-[#777]")}>{__studioT(tab)}</button>)}
              </div>
              {!filtered.length && !awaitingServices.length ? <EmptyBooking icon="sessions" title={selectedTab === "Awaiting Client" ? __studioT("Nothing awaiting a client") : __studioT("No sessions found")} text={selectedTab === "Awaiting Client" ? __studioT("Published session types and bookings waiting for a client will appear here.") : __studioT("Bookings matching this tab will appear here. You can also schedule a session manually.")} action="New Session" onClick={()=>{setNewSessionServiceId("");setSessionEditor("new");}}/> :
                <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">
                  <thead><tr className="border-b text-[10px] uppercase tracking-[.12em] text-[#92909b]"><th className="pb-3 font-medium">{__studioT("Session")}</th><th className="pb-3 font-medium">{__studioT("Client")}</th><th className="pb-3 font-medium">{__studioT("Date")}</th><th className="pb-3 font-medium">{__studioT("Status")}</th><th className="pb-3 text-right font-medium">{__studioT("Actions")}</th></tr></thead>
                  <tbody>
                    {awaitingServices.map((service)=><tr key={"service-"+service._id} className="border-b border-[#eee]">
                      <td className="py-5 font-medium">{service.name}<div className="text-xs font-normal text-[#999]">{__studioT("Published session type · ")}{service.durationMinutes}{__studioT("min · ")}{money(service.price,service.currency)}</div></td>
                      <td className="text-[#888]">{__studioT("Waiting for a client")}</td><td className="text-[#888]">{__studioT("Booking link active")}</td>
                      <td><span className="inline-flex bg-[#f3efff] px-2.5 py-1.5 text-xs font-medium text-[#6337d8]">{__studioT("Awaiting Client")}</span></td>
                      <td className="space-x-3 text-right whitespace-nowrap"><button className="text-[#6337d8]" onClick={()=>router.push(BASE+"/session-types/"+encodeURIComponent(service._id))}>{__studioT("Edit type")}</button><button className="text-[#6337d8]" onClick={()=>setSharingService(service)}>{service.bookingVisibility==="private"?__studioT("Invite"):__studioT("Share")}</button></td>
                    </tr>)}
                    {filtered.map((s)=><tr key={s._id} className="border-b border-[#eee]">
                      <td className="py-5 font-medium">{s.title}<div className="text-xs font-normal text-[#999]">{s.shared ? "Shared by " + s.sharedBy : s.serviceName || s.kind}</div></td>
                      <td>{s.clientName||"—"}</td><td>{when(s.startAt)}</td>
                      <td>{s.shared
                        ? <span className="inline-flex px-2.5 py-1.5 text-xs font-semibold text-white" style={{backgroundColor:s.sharedColor || "#6652bd"}}>{__studioT("Shared event")}</span>
                        : <select value={s.status} onChange={(e)=>void changeStatus(s,e.target.value)} className="border-0 bg-[#f7f6fa] px-2 py-2 text-xs"><option value="pending">{__studioT("Inquiry")}</option><option value="awaiting-client">{__studioT("Awaiting Client")}</option><option value="confirmed">{__studioT("Confirmed")}</option><option value="in-progress">{__studioT("In progress")}</option><option value="completed">{__studioT("Completed")}</option><option value="cancelled">{__studioT("Cancelled")}</option></select>}</td>
                      <td className="space-x-3 text-right">{s.shared
                        ? <button className="text-[#6337d8]" onClick={()=>setSessionEditor(s)}>{__studioT("View")}</button>
                        : <><button className="text-[#6337d8]" onClick={()=>setSessionEditor(s)}>{__studioT("Edit")}</button><button className="text-[#aa9faf]" onClick={async()=>{if((await confirmAction("Delete this event?", __studioT))){await studioDeleteBookingEvent(s._id);await refresh();}}}>{__studioT("Delete")}</button></>}</td>
                    </tr>)}
                  </tbody>
                </table></div>}
            </>
          )}
        </>
      )}

      {page === "calendar" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4"><h1 className={heading}>{__studioT("Calendar")}</h1>
            <div className="flex flex-wrap gap-3"><button className={OUT} onClick={()=>setSessionEditor("block")}>{__studioT("Block Off Time")}</button>
              <button className={OUT} onClick={()=>router.push(BASE+"/contacts?new=1")}><Plus className="size-4"/>{__studioT("New Contact")}</button>
              <button className={OUT} onClick={()=>router.push(BASE+"/communications?new=1")}><Plus className="size-4"/>{__studioT("New Communication")}</button>
              <button className={OUT} onClick={()=>setSessionEditor("new")}><Plus className="size-4"/>{__studioT("New Appointment")}</button>
              <button className={OUT} onClick={()=>setSessionEditor("event")}><Plus className="size-4"/>{__studioT("New Event")}</button>
              <button className={BTN} onClick={()=>setCalendarSyncOpen(true)}>{__studioT("Calendar Sync")}</button></div></div>
          <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="flex items-center gap-4">
              <button className="p-2 hover:bg-[#f5f3fa]" onClick={()=>navigateCalendar(-1)} aria-label={__studioT("Previous calendar period")}><ArrowLeft className="size-4"/></button>
              <button onClick={()=>setMonthDate(new Date())} className="font-medium">{__studioT("Today")}</button>
              <button className="p-2 hover:bg-[#f5f3fa]" onClick={()=>navigateCalendar(1)} aria-label={__studioT("Next calendar period")}><ArrowRight className="size-4"/></button>
              <strong className="text-base">{view==="month"?calendarTitle:monthDate.toLocaleDateString(__studioLocale,{dateStyle:"medium"})}</strong>
            </div>
            <div className="flex border border-[#eee]">{(["day","week","month"] as const).map((x)=><button key={x} onClick={()=>setView(x)} className={"px-4 py-2 text-xs font-semibold uppercase "+(view===x?"bg-[#f2eeff] text-[#6337d8]":"text-[#777]")}>{__studioT(x)}</button>)}</div>
            <label className="flex items-center gap-2 text-xs text-[#777]">{__studioT("Filter")}<select className="h-9 border border-[#eee] px-2" value={calendarFilter} onChange={e=>setCalendarFilter(e.target.value as typeof calendarFilter)}>
                <option value="all">{__studioT("All")}</option><option value="confirmed">{__studioT("Confirmed")}</option><option value="pending">{__studioT("Pending")}</option><option value="completed">{__studioT("Completed")}</option><option value="cancelled">{__studioT("Cancelled")}</option><option value="events">{__studioT("Events / blocked time")}</option><option value="appointments">{__studioT("Appointments")}</option><option value="contacts">{__studioT("Contacts")}</option><option value="activities">{__studioT("Activities")}</option><option value="in-progress">{__studioT("In progress")}</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#777]">
            <span className="inline-flex items-center gap-2"><span className="size-2.5 bg-[#eee9ff]"/>{__studioT("Your events / appointments")}</span><span className="inline-flex items-center gap-2"><span className="size-2.5 bg-amber-100"/>{__studioT("Contacts")}</span>
            <span className="inline-flex items-center gap-2"><span className="size-2.5" style={{backgroundColor:"#6652bd"}}/>{__studioT("Shared events (accepted invitations)")}</span>
          </div>
          {calendarWarning&&<p role="status" className="text-xs text-amber-700">{__studioT(calendarWarning)}</p>}
          <div className="border border-[#e8e5eb]">
            {view==="month" ? <>
              <div className="grid grid-cols-7">{weekdays.map((day)=><div key={day} className="border-r border-b py-2 text-center text-[10px] font-semibold uppercase tracking-[.1em] text-[#98949f]">{__studioT(day)}</div>)}</div>
              <div className="grid grid-cols-7">{calendarDays.map((day,i)=>(
                <div key={i} onDoubleClick={e=>{if(!(e.target as HTMLElement).closest("button,a,input,select"))setCreateOnDate(day);}} className={"min-h-[125px] border-r border-b p-2 text-left align-top hover:bg-[#faf8ff] "+(day.getMonth()!==monthDate.getMonth()?"bg-[#fcfcfd] text-[#b9b6bc]":"")}>
                  <button className="grid size-6 place-items-center rounded-full text-xs hover:bg-[#f4eaff]" aria-label={__studioT("Add on {0}",[day.toLocaleDateString(__studioLocale)])} onClick={()=>setCreateOnDate(day)}>{day.getDate()}</button>
                  <div className="mt-2 space-y-1">{calendarSessions(day).slice(0,3).map((s)=><button key={s._id} onClick={()=>setSessionEditor(s)} className={"block w-full truncate px-1.5 py-1 text-left text-[10px] " + (s.shared ? "text-white" : "bg-[#eee9ff] text-[#5434ac]")} style={s.shared ? {backgroundColor:s.sharedColor || "#6652bd"} : undefined} title={s.shared ? "Shared by " + s.sharedBy + ": " + s.title : s.title}>{new Date(s.startAt).toLocaleTimeString(__studioLocale,{hour:"numeric",minute:"2-digit"})} · {s.title}</button>)}
                    {calendarActivities(day).slice(0,2).map(a=><button type="button" key={a.id} title={activityLabel(a)} onClick={()=>void openActivity(a)} className="block w-full truncate bg-[#d8f1eb] px-1.5 py-1 text-left text-[10px] text-[#215f55]">{activityLabel(a)}</button>)}{calendarInquiries(day).slice(0,2).map(c=><button type="button" key={c._id} onClick={()=>openInquiry(c)} className="block w-full truncate bg-amber-50 px-1.5 py-1 text-left text-[10px] text-amber-800" title={"Contact: "+c.title}>{__studioT("Contact: ")}{c.title}</button>)}{(calendarSessions(day).length>3||calendarInquiries(day).length>2||calendarActivities(day).length>2)&&<button type="button" className="text-[10px] text-[#6337d8] underline" onClick={()=>{setMonthDate(day);setView("day");}}>{__studioT("View all")}</button>}</div>
                </div>
              ))}</div>
            </>:<div className="space-y-2 p-5">{(view==="day" ? [monthDate] : Array.from({length:7},(_,i)=>{const d=new Date(monthDate);d.setDate(d.getDate()-d.getDay()+i);return d;})).map((day)=><div key={dateKey(day)} onDoubleClick={e=>{if(!(e.target as HTMLElement).closest("button,a,input,select"))setCreateOnDate(day);}} className="flex min-h-14 gap-4 border-b py-2"><div className="w-28 shrink-0 text-xs font-semibold">{day.toLocaleDateString(__studioLocale,{weekday:"short",month:"short",day:"numeric"})}<button type="button" className="mt-2 flex items-center gap-1 text-[#6337d8]" onClick={()=>setCreateOnDate(day)}><Plus className="size-3"/>{__studioT("New")}</button></div>
              <div className="flex-1 space-y-1">{calendarSessions(day).map((s)=><button onClick={()=>setSessionEditor(s)} key={s._id} className={"block w-full p-2 text-left text-xs " + (s.shared ? "text-white" : "bg-[#f4efff] text-[#5131a3]")} style={s.shared ? {backgroundColor:s.sharedColor || "#6652bd"} : undefined} title={s.shared ? "Shared by " + s.sharedBy : s.title}>{when(s.startAt).split(",").pop()} · {s.title}{s.shared ? __studioT(" · Shared") : ""}</button>)}{calendarActivities(day).map(a=><button type="button" key={a.id} onClick={()=>void openActivity(a)} className="block w-full bg-[#d8f1eb] p-2 text-left text-xs text-[#215f55]">{activityLabel(a)}</button>)}{calendarInquiries(day).map(c=><button type="button" key={c._id} onClick={()=>openInquiry(c)} className="block w-full bg-amber-50 p-2 text-left text-xs text-amber-800">{__studioT("Contact: ")}{c.title}</button>)}{!calendarSessions(day).length&&!calendarInquiries(day).length&&!calendarActivities(day).length&&<span className="text-xs text-[#bbb]">{__studioT("No entries")}</span>}</div>
            </div>)}</div>}
          </div>
        </>
      )}

      {page === "booking-site" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className={heading}>{__studioT("Booking Site")}</h1>
            {link && <a className="inline-flex h-10 items-center justify-center gap-2 bg-[#16bfa5] px-5 text-sm font-semibold text-white hover:bg-[#109f8a]" href={link} target="_blank" rel="noopener noreferrer">{__studioT("View Site ")}<ExternalLink className="size-4"/></a>}
          </div>
          <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_470px]">
            <form onSubmit={(event)=>void saveSettings(event)} className="min-w-0 space-y-6">
              <section className="border border-[#e9e7ed] bg-white p-5 sm:p-6">
                <label className="block text-xs font-semibold">{__studioT("Booking Site URL")}</label>
                <div className="mt-4 flex flex-wrap gap-2 bg-[#f5f6f6] p-2">
                  <input className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm text-[#34313a] outline-none" readOnly value={link || "Your booking site link will appear here"}/>
                  <button type="button" className="h-10 shrink-0 bg-white px-5 text-xs font-semibold text-[#504a58] hover:bg-[#f9f9f9]" disabled={!link} onClick={()=>void copyLink()}>{__studioT("Copy Link")}</button>
                </div>
                <p className="mt-3 max-w-xl text-xs leading-5 text-[#8a8590]">{__studioT("Share this public page with clients. Only published public session types will appear on the booking site.")}</p>
              </section>

              <section className="border border-[#e9e7ed] bg-white p-5 sm:p-6">
                <label className="block text-xs font-semibold">{__studioT("Welcome Message")}</label>
                <textarea maxLength={500} rows={6} className="mt-4 min-h-36 w-full resize-y border border-[#e7e5eb] p-4 text-sm leading-6 outline-none focus:border-[#16bfa5]" value={setting.welcomeMessage||""} onChange={(e)=>setSetting({...setting,welcomeMessage:e.target.value})} placeholder={__studioT("Welcome to my booking site. Please follow the instructions to book a session.")}/>
                <p className="mt-2 text-right text-xs text-[#999]">{(setting.welcomeMessage||"").length}/500</p>
              </section>

              <section className="border border-[#e9e7ed] bg-white p-5 sm:p-6">
                <h2 className="text-sm font-semibold">{__studioT("Booking Site Info")}</h2>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={setting.showSocialLinks!==false} onChange={(e)=>setSetting({...setting,showSocialLinks:e.target.checked})}/>{__studioT("Social Links")}</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={Boolean(setting.showWebsite)} onChange={(e)=>setSetting({...setting,showWebsite:e.target.checked})}/>{__studioT("Website")}</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={Boolean(setting.showContactEmail)} onChange={(e)=>setSetting({...setting,showContactEmail:e.target.checked})}/>{__studioT("Contact Email")}</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={Boolean(setting.showPhoneNumber)} onChange={(e)=>setSetting({...setting,showPhoneNumber:e.target.checked})}/>{__studioT("Phone Number")}</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={Boolean(setting.showBusinessAddress)} onChange={(e)=>setSetting({...setting,showBusinessAddress:e.target.checked})}/>{__studioT("Business Address")}</label>
                </div>
                <p className="mt-5 text-xs leading-5 text-[#8b8690]">{__studioT("To update these details, go to your Account Profile. Any information left blank will not appear on your booking site.")}</p>
                <div className="mt-4 space-y-2 text-xs text-[#777]">
                  {setting.showSocialLinks && Object.values(data.owner.socialLinks||{}).filter(Boolean).length===0 && <p>{__studioT("No social links added to your profile yet.")}</p>}
                  {setting.showWebsite && !data.owner.website && <p>{__studioT("No website added to your profile yet.")}</p>}
                  {setting.showContactEmail && !data.owner.email && <p>{__studioT("No contact email added to your profile yet.")}</p>}
                  {setting.showPhoneNumber && !data.owner.phoneNumber && <p>{__studioT("No phone number added to your profile yet.")}</p>}
                  {setting.showBusinessAddress && !data.owner.businessAddress && <p>{__studioT("No business address added to your profile yet.")}</p>}
                </div>
              </section>


              <button type="submit" className={BTN} disabled={settingsBusy}><Check className="size-4"/>{settingsBusy?__studioT("Saving…"):__studioT("Save Booking Site")}</button>
            </form>

            <aside className="self-start bg-[#f3f4f4] p-5 sm:p-7">
              <div className="mx-auto min-h-[560px] max-w-[410px] bg-white p-5 shadow-[0_12px_35px_rgba(0,0,0,0.08)] sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  {data.owner.avatar ? <img src={data.owner.avatar} alt="" className="size-8 rounded-full object-cover"/> : <div className="grid size-8 place-items-center rounded-full bg-[#e8f5f1] text-xs font-bold text-[#159d85]">{data.owner.name.slice(0,1).toUpperCase()}</div>}
                  <span className="text-[10px] font-bold uppercase tracking-[.18em] text-[#3d3a42]">{data.owner.name}</span>
                  <div className="flex gap-1">{setting.showSocialLinks && Object.entries(data.owner.socialLinks||{}).filter(([,url])=>Boolean(url)).slice(0,3).map(([name])=><span key={name} className="text-[9px] text-[#666]">{name.slice(0,1).toUpperCase()}</span>)}</div>
                </div>
                <p className="mx-auto mt-7 max-w-[280px] text-center text-[10px] leading-4 text-[#333]">{setting.welcomeMessage||__studioT("Welcome to my booking site. Please follow the instructions to book a session.")}</p>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  {services.filter((service)=>service.active&&service.status!=="draft"&&service.bookingVisibility!=="private").slice(0,6).map((service)=><div key={service._id} className="min-w-0">
                    {service.coverImageUrl?<img src={service.coverImageUrl} alt="" className="h-16 w-full object-cover"/>:<div className="h-16 bg-[#d9d9d9]"/>}
                    <p className="mt-2 truncate text-[9px] font-semibold text-[#333]">{service.name}</p>
                    <div className="mt-1 h-1 bg-[#dedede]"/>
                    <div className="mt-1 h-1 w-2/3 bg-[#e7e7e7]"/>
                  </div>)}
                </div>
                {!services.some((service)=>service.active&&service.status!=="draft"&&service.bookingVisibility!=="private") && <p className="mt-8 text-center text-[10px] text-[#999]">{__studioT("Published session types will appear here.")}</p>}
                <div className="mt-8 border-t border-[#eee] pt-4 text-[9px] text-[#777]">
                  {setting.showWebsite&&data.owner.website&&<p>{data.owner.website}</p>}
                  {setting.showContactEmail&&data.owner.email&&<p>{data.owner.email}</p>}
                  {setting.showPhoneNumber&&data.owner.phoneNumber&&<p>{data.owner.phoneNumber}</p>}
                  {setting.showBusinessAddress&&data.owner.businessAddress&&<p>{data.owner.businessAddress}</p>}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}
      {error&&<p role="alert" className="bg-red-50 p-4 text-sm text-red-700">{__studioT(error)}</p>}
      {createOnDate&&<div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={__studioT("Create calendar item")} onClick={()=>setCreateOnDate(null)}><section onClick={e=>e.stopPropagation()} className="w-full max-w-sm overflow-hidden rounded-md bg-white shadow-xl"><header className="flex items-center justify-between bg-[#19232e] p-4 text-white"><strong>{__studioT("Create calendar item")}</strong><button type="button" aria-label={__studioT("Close")} onClick={()=>setCreateOnDate(null)}><X className="size-4"/></button></header><div className="space-y-3 p-4"><p className="text-sm text-[#68727e]">{createOnDate.toLocaleDateString(__studioLocale,{dateStyle:"full"})}</p>{(["event","new"] as const).map(kind=><button type="button" key={kind} className={OUT+" w-full justify-start"} onClick={()=>{setSelectedCalendarDate(createOnDate);setMonthDate(createOnDate);setContactSeed(null);setSourceAppointment(null);setOpenActivityTab(false);setCreateOnDate(null);setSessionEditor(kind);}}><CalendarDays className="size-4"/>{__studioT(kind==="event"?"New Event":"New Appointment")}</button>)}</div></section></div>}
      {sessionEditor && <SessionEditor key={(typeof sessionEditor==="object"?sessionEditor._id:String(sessionEditor))+":"+editorRevision} openCollaborators={page==="collaborations"} openActivities={openActivityTab} initial={typeof sessionEditor==="object"?sessionEditor:null} initialDate={selectedCalendarDate} sourceAppointment={sourceAppointment} contactSeed={contactSeed} communicationSeed={communicationSeed} block={sessionEditor==="block"||(typeof sessionEditor==="object"&&(sessionEditor.isBlock===true||sessionEditor.title==="Blocked time"))} newEvent={sessionEditor==="event"} services={services} coworkers={data.coworkers||[]} contacts={contactSeed&&!contacts.some(c=>c._id===contactSeed._id)?[contactSeed,...contacts]:contacts} projects={projects} events={sessions} templates={data.templates||[]} notify={notify} refresh={refresh} defaultServiceId={newSessionServiceId} onClose={()=>{setSessionEditor(null);setOpenActivityTab(false);setSelectedCalendarDate(null);setNewSessionServiceId("");setSourceAppointment(null);setContactSeed(null);setCommunicationSeed(null);setDirectoryRevision(v=>v+1);}} onSaved={async(saved)=>{setSessionEditor(saved||null);setEditorRevision(v=>v+1);setOpenActivityTab(false);setSelectedCalendarDate(null);setNewSessionServiceId("");setSourceAppointment(null);setContactSeed(null);setCommunicationSeed(null);setDirectoryRevision(v=>v+1);notify(__studioT("Calendar item saved"));await refresh();}} onDeleted={async()=>{setSessionEditor(null);setOpenActivityTab(false);setSelectedCalendarDate(null);setNewSessionServiceId("");setSourceAppointment(null);setContactSeed(null);setCommunicationSeed(null);setDirectoryRevision(v=>v+1);notify(__studioT("Event deleted"));await refresh();}}/>}
      {sharingService&&<StudioSessionShare service={sharingService} data={data} onClose={()=>setSharingService(null)} onChanged={refresh}/>}
      {calendarSyncOpen&&<StudioCalendarSync onClose={()=>setCalendarSyncOpen(false)}/>}
    </div>
  );
}

function CollaborationInvitations({ invitations, respondingId, onRespond }: {
  invitations: NonNullable<StudioBookings["invitations"]>;
  respondingId: string | null;
  onRespond: (id: string, action: "accept" | "decline") => void | Promise<void>;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  if (!invitations.length) return null;
  return (
    <section className="space-y-3 border border-[#e8e4ef] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#292532]">{__studioT("Collaboration invitations")}</h2>
          <p className="mt-1 text-xs text-[#898391]">{__studioT("Other Gallerista studios have invited you to work on these events. Accept to add an event to your calendar.")}</p>
        </div>
        <span className="inline-flex items-center bg-[#f2effa] px-2.5 py-1 text-[11px] font-semibold text-[#6337d8]">{invitations.length}{__studioT("pending")}</span>
      </div>
      <div className="divide-y divide-[#eeeaf1]">
        {invitations.map((invitation) => (
          <div key={invitation._id} className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-1 last:pb-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#302b38]">{invitation.eventTitle}</p>
              <p className="mt-1 text-xs text-[#77717f]">{invitation.ownerName} · {when(invitation.startAt)}</p>
              {invitation.location && <p className="mt-1 truncate text-xs text-[#999]">{invitation.location}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" className={BTN} disabled={respondingId !== null} onClick={() => void onRespond(invitation._id, "accept")}>{respondingId === invitation._id ? __studioT("Please wait…") : __studioT("Accept")}</button>
              <button type="button" className={OUT} disabled={respondingId !== null} onClick={() => void onRespond(invitation._id, "decline")}>{__studioT("Decline")}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function CollaborationManagementPage({ data, respondingId, onRespond, onEditEvent }: {
  data: StudioBookings;
  respondingId: string | null;
  onRespond: (id: string, action: "accept" | "decline") => void | Promise<void>;
  onEditEvent: (event: StudioSession) => void;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [tab, setTab] = useState<"received" | "sent">("sent");
  const received = data.invitations || [];
  const accepted = data.events.filter((event) => event.shared);
  const sent = data.events.filter((event) => !event.shared)
    .flatMap((event) => (event.collaboratorStatuses || []).map((status) => ({ event, status })))
    .sort((a, b) => new Date(a.event.startAt).getTime() - new Date(b.event.startAt).getTime());
  const statusLabel = (status: string, recipientType: string) => {
    if (status === "pending") return recipientType === "member" ? "Awaiting acceptance" : "Invitation pending";
    if (status === "accepted") return "Accepted";
    if (status === "declined") return "Declined";
    if (status === "sent") return "Email sent";
    if (status === "failed") return "Email failed";
    return status;
  };
  const statusStyle = (status: string) => status === "accepted" || status === "sent"
    ? "bg-[#e8f6ef] text-[#16764a]"
    : status === "failed" || status === "declined"
      ? "bg-[#fff0f0] text-[#b94b55]"
      : "bg-[#f2effa] text-[#6337d8]";
  return <div className="space-y-7">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className={heading}>{__studioT("Collaborations")}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#898391]">{__studioT("Manage your event collaborators, agreed payments and invitations from other studios.")}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className={tab === "received" ? BTN : OUT} onClick={() => setTab("received")}>{__studioT("Received ")}<span className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px]">{received.length}</span></button>
        <button type="button" className={tab === "sent" ? BTN : OUT} onClick={() => setTab("sent")}>{__studioT("Sent ")}<span className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px]">{sent.length}</span></button>
      </div>
    </div>

    {tab === "received" ? <div className="space-y-6">
      {received.length ? <CollaborationInvitations invitations={received} respondingId={respondingId} onRespond={onRespond}/> :
        <div className="border border-dashed border-[#e8e4ef] bg-white px-6 py-12 text-center">
          <Users className="mx-auto size-8 text-[#a69bb8]"/>
          <h2 className="mt-4 text-sm font-semibold text-[#302b38]">{__studioT("No pending invitations")}</h2>
          <p className="mt-2 text-xs text-[#898391]">{__studioT("When another Gallerista studio invites you to collaborate, the invitation will appear here.")}</p>
        </div>}
      {accepted.length > 0 && <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#302b38]">{__studioT("Accepted collaborations")}</h2>
        <div className="divide-y divide-[#eeeaf1] border border-[#e8e4ef] bg-white px-5">
          {accepted.map((event) => <div key={event._id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#302b38]">{event.title}</p>
              <p className="mt-1 text-xs text-[#898391]">{event.sharedBy || __studioT("Another Gallerista studio")} · {when(event.startAt)}{event.location ? " · " + event.location : ""}</p>
            </div>
            <span className="bg-[#e8f6ef] px-2.5 py-1.5 text-[10px] font-semibold text-[#16764a]">{__studioT("Accepted · On calendar")}</span>
          </div>)}
        </div>
      </section>}
    </div> : <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-[#302b38]">{__studioT("Invitations sent to collaborators")}</h2>
        <p className="mt-1 text-xs text-[#898391]">{__studioT("Member invitations require acceptance. External collaborators receive an email without a dashboard button.")}</p>
      </div>
      {sent.length ? <div className="overflow-x-auto border border-[#e8e4ef] bg-white">
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead><tr className="border-b border-[#eeeaf1] text-[10px] uppercase tracking-wide text-[#96909d]">
            <th className="px-4 py-3 font-semibold">{__studioT("Event")}</th><th className="px-4 py-3 font-semibold">{__studioT("Collaborator")}</th><th className="px-4 py-3 font-semibold">{__studioT("Type")}</th><th className="px-4 py-3 font-semibold">{__studioT("Invitation status")}</th><th className="px-4 py-3 font-semibold">{__studioT("Email delivery")}</th><th className="px-4 py-3 font-semibold">{__studioT("Agreed payment")}</th><th className="px-4 py-3 font-semibold">{__studioT("Actions")}</th>
          </tr></thead>
          <tbody>{sent.map(({ event, status }, index) => <tr key={event._id + ":" + status.coworkerId + ":" + index} className="border-b border-[#f0edf3] last:border-0">
            <td className="px-4 py-4"><p className="font-semibold text-[#302b38]">{event.title}</p><p className="mt-1 text-[10px] text-[#999]">{when(event.startAt)}</p></td>
            <td className="px-4 py-4"><p className="font-semibold text-[#302b38]">{status.recipientName}</p><p className="mt-1 text-[10px] text-[#898391]">{status.recipientEmail}</p>{data.coworkers.find(person=>person._id===status.coworkerId)?.phone&&<p className="mt-1 text-[10px] text-[#898391]">{data.coworkers.find(person=>person._id===status.coworkerId)?.phone}</p>}</td>
            <td className="px-4 py-4">{status.recipientType === "member" ? __studioT("Gallerista member") : __studioT("External collaborator")}</td>
            <td className="px-4 py-4"><span className={"inline-flex px-2.5 py-1.5 text-[10px] font-semibold " + statusStyle(status.status)}>{__studioT(statusLabel(status.status, status.recipientType))}</span></td>
            <td className="px-4 py-4"><span className={"inline-flex px-2.5 py-1.5 text-[10px] font-semibold " + statusStyle(status.emailStatus)}>{status.emailStatus === "sent" ? __studioT("Sent") : status.emailStatus === "failed" ? __studioT("Failed") : __studioT("Pending")}</span>
              {status.emailError && <p className="mt-1 max-w-[220px] text-[10px] text-[#b94b55]">{status.emailError}</p>}
            </td>
            <td className="px-4 py-4">{(()=>{const payment=event.collaboratorPayments?.find(p=>p.coworkerId===status.coworkerId);return payment?money(payment.amount,payment.currency):"Not set";})()}</td>
            <td className="px-4 py-4"><button type="button" className="font-semibold text-[#6337d8] hover:underline" onClick={()=>onEditEvent(event)}>{__studioT("Manage")}</button></td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="border border-dashed border-[#e8e4ef] bg-white px-6 py-12 text-center">
        <Mail className="mx-auto size-8 text-[#a69bb8]"/>
        <h2 className="mt-4 text-sm font-semibold text-[#302b38]">{__studioT("No invitations sent yet")}</h2>
        <p className="mt-2 text-xs text-[#898391]">{__studioT("Assign a collaborator to an event and save it. Their invitation and delivery status will appear here.")}</p>
      </div>}
    </section>}
  </div>;
}

function EmptyBooking({ icon, title, text, action, onClick }: { icon:string; title:string; text:string; action:string; onClick:()=>void }) {
  const {t:__studioT}=useStudioLanguage();
  return <div className="flex min-h-[480px] flex-col items-center justify-center text-center">
    <div className="grid size-32 place-items-center rounded-full bg-[#f5f1ff] text-[#6337d8]">{icon==="types"?<ListChecks className="size-14 stroke-[1.15]"/>:<CalendarDays className="size-14 stroke-[1.15]"/>}</div>
    <h2 className="mt-6 text-base font-semibold">{__studioT(title)}</h2><p className="mt-2 max-w-[340px] text-sm leading-6 text-[#7d7986]">{__studioT(text)}</p>
    <button onClick={onClick} className={BTN+" mt-6"}><Plus className="size-4"/>{__studioT(action)}</button>
  </div>;
}

function ServiceEditor({ initial, publicIdentifier, timezone, defaultAvailability, onClose, onSaved }: { initial: StudioSessionType|null; publicIdentifier: string; timezone: string; defaultAvailability: Array<{day:number;enabled:boolean;start:string;end:string}>; onClose:()=>void; onSaved:(saved:StudioSessionType, automatic?:boolean)=>Promise<void> }) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const steps = ["General", "Availability", "Intake Form", "Payments", "Confirmation", "Booking Rules"];
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const hoursDefault = Array.from({ length: 7 }, (_, day) => ({
    day, enabled: day > 0 && day < 6, start: "09:00", end: "17:00",
  }));
  type IntakeField = { name: string; label: string; type: string; required: boolean; options?: string };
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    name: initial?.name || "",
    description: initial?.description || "",
    sessionStyle: initial?.sessionStyle || "full",
    sessionColor: initial?.sessionColor || "#16bfa5",
    createProjectOnBooking: initial?.createProjectOnBooking ?? true,
    projectStage: initial?.projectStage || "inquiry",
    projectType: initial?.projectType || "portrait",
    durationMinutes: initial?.durationMinutes || 60,
    price: initial?.price || 0,
    currency: initial?.currency || "EUR",
    location: initial?.location || "",
    active: initial?.active ?? false,
    coverImageUrl: initial?.coverImageUrl || "",
    bookingVisibility: initial?.bookingVisibility || "public",
    paymentPolicy: initial?.paymentPolicy || "none",
    confirmationMessage: initial?.confirmationMessage || "",
    timezone: initial?.timezone || timezone || "UTC",
    bookingRules: initial?.bookingRules || { minNoticeHours: 1, maxAdvanceDays: 180, slotIntervalMinutes: 30, autoConfirm: false },
  });
  const legacyHours = initial && defaultAvailability?.length ? defaultAvailability : hoursDefault;
  const [availability, setAvailability] = useState(initial?.availability?.length ? initial.availability.map((h) => ({ ...h })) : legacyHours.map((h) => ({ ...h })));
  const [sessionDates, setSessionDates] = useState(initial?.sessionDates?.map((item) => ({ ...item })) || []);
  const [intakeFields, setIntakeFields] = useState<IntakeField[]>(initial?.intakeFields?.map((x) => ({ ...x })) || []);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [error, setError] = useState("");
  const [serviceId, setServiceId] = useState(initial?._id || "");
  const [origin, setOrigin] = useState("");
  const lastSavedSnapshot = useRef<string | null>(null);
  const lastAttemptedSnapshot = useRef<string | null>(null);

  const isPublished = initial?.status === "published" || (!initial?.status && initial?.active === true);
  const savedSessionDates = sessionDates.filter((item) =>
    Boolean(item.date && item.start && item.end && item.end > item.start));
  const savedIntakeFields = intakeFields
    .filter((field) => Boolean(field.label.trim()))
    .map((field, index) => ({
      ...field,
      name: field.name || "question-" + (index + 1),
      label: field.label.trim(),
    }));
  const draftPayload = {
    ...form,
    status: isPublished ? "published" : "draft",
    active: isPublished ? (initial?.active ?? form.active) : false,
    availability,
    sessionDates: savedSessionDates,
    intakeFields: savedIntakeFields,
  };
  const draftSnapshot = JSON.stringify(draftPayload);
  const sessionLink = publicIdentifier && serviceId && origin
    ? bookingSiteUrl(publicIdentifier, origin) + "?service=" + encodeURIComponent(serviceId)
    : "";

  useEffect(() => {
    // The public origin is only available in the browser; the booking path itself is deterministic.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  const save = useCallback(async (publish = false, automatic = false): Promise<boolean> => {
    if (!form.name.trim()) { setStep(0); setError("Session name is required"); return false; }
    if (uploadingCover) { setError("Wait for the cover image to finish uploading."); return false; }
    if (publish && !serviceId) { setError("Save the draft before publishing it."); return false; }
    if (publish && savedSessionDates.length !== sessionDates.length) {
      setStep(1); setError("Complete or remove every mini-session date before publishing."); return false;
    }
    if (publish && savedIntakeFields.length !== intakeFields.length) {
      setStep(2); setError("Give every booking question a label before publishing."); return false;
    }

    const payload = JSON.parse(draftSnapshot) as Record<string, unknown>;
    if (publish) {
      payload.status = "published";
      payload.active = true;
    }
    const snapshot = JSON.stringify(payload);
    if (!publish && serviceId && snapshot === lastSavedSnapshot.current) return true;
    lastAttemptedSnapshot.current = snapshot;
    setSaving(true);
    setError("");
    try {
      const saved = serviceId
        ? await studioUpdateBookingService(serviceId, payload)
        : await studioCreateBookingService(payload);
      setServiceId(saved._id);
      lastSavedSnapshot.current = snapshot;
      await onSaved(saved, automatic);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save session type");
      return false;
    } finally {
      setSaving(false);
    }
  }, [form.name, uploadingCover, serviceId, savedSessionDates.length, sessionDates.length,
    savedIntakeFields.length, intakeFields.length, draftSnapshot, onSaved]);

  useEffect(() => {
    if (lastSavedSnapshot.current === null) {
      lastSavedSnapshot.current = draftSnapshot;
      return;
    }
    if (!form.name.trim() || saving || uploadingCover ||
        draftSnapshot === lastSavedSnapshot.current ||
        draftSnapshot === lastAttemptedSnapshot.current) return;

    const timeout = window.setTimeout(() => {
      lastAttemptedSnapshot.current = draftSnapshot;
      void save(false, true);
    }, 700);
    return () => window.clearTimeout(timeout);
  }, [draftSnapshot, form.name, saving, uploadingCover, save]);

  const goNext = async () => {
    setError("");
    if (step < steps.length - 1) {
      const saved = await save(false);
      if (saved) setStep((current) => Math.min(steps.length - 1, current + 1));
      return;
    }
    if (isPublished) {
      const saved = await save(false);
      if (saved) onClose();
      return;
    }
    await save(true);
  };
  const closeEditor = async () => {
    if (form.name.trim()) {
      const saved = await save(false);
      if (!saved) return;
    }
    onClose();
  };
  const setDay = (day: number, field: string, value: boolean | string) => {
    setAvailability((old) => old.map((item) => item.day === day ? { ...item, [field]: value } : item));
  };
  const addSessionDate = () => {
    const today = new Date();
    today.setDate(today.getDate() + 1);
    const date = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    setSessionDates((old) => [...old, { date, start: "09:00", end: "17:00" }]);
  };
  const updateSessionDate = (index: number, field: "date" | "start" | "end", value: string) => {
    setSessionDates((old) => old.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };
  const setField = (index: number, field: keyof IntakeField, value: string | boolean) => {
    setIntakeFields((items) => items.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };
  const uploadCover = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) { setError("Choose a JPG, PNG, WebP or AVIF image."); return; }
    if (file.size > 5 * 1024 * 1024) { setError("Cover images must be 5 MB or smaller."); return; }
    setUploadingCover(true); setError("");
    try { const body = new FormData(); body.append("file", file); const url = await studioUploadSessionCover(body); setForm((current) => ({ ...current, coverImageUrl: url })); }
    catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : "Could not upload the cover image."); }
    finally { setUploadingCover(false); }
  };

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#faf9fc] text-[#231e2d]">
      <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-[#ece9ef] bg-white px-4 py-3 sm:px-7 lg:px-9">
        <div className="flex min-w-0 items-center gap-4">
          <button type="button" disabled={saving || uploadingCover} onClick={() => void closeEditor()} className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-[#5f5967] hover:text-[#6337d8] disabled:opacity-50"><ArrowLeft className="size-4"/>{__studioT("Session Types")}</button>
          <span className="hidden h-6 w-px bg-[#ece9ef] sm:block"/>
          <span className="max-w-[220px] truncate text-sm font-semibold text-[#25212d] sm:max-w-[360px]">{form.name || __studioT("New session type")}</span>
          <span className={"shrink-0 rounded-full px-3 py-1 text-[10px] font-bold tracking-[.08em] " + (isPublished ? "bg-emerald-50 text-emerald-700" : "bg-[#f3f3f4] text-[#777]")}>{isPublished ? __studioT("PUBLISHED") : "DRAFT"}</span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span aria-live="polite" className="hidden text-xs text-[#8c8593] sm:inline">
            {saving ? __studioT("Saving…") : error ? __studioT("Could not save") : !form.name.trim() ? __studioT("Enter a name to start your draft") : __studioT("Changes save automatically")}
          </span>
          <button type="button" className={BTN} disabled={saving || uploadingCover} onClick={() => void goNext()}>
            {step < steps.length - 1 ? __studioT("Next") : isPublished ? __studioT("Done") : __studioT("Publish")}
            {step < steps.length - 1 && <ArrowRight className="size-4"/>}
          </button>
        </div>
      </header>
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-[1500px] grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="border-b border-[#ece9ef] bg-white lg:border-b-0 lg:border-r lg:py-12">
          <p className="hidden px-6 pb-4 text-[10px] font-bold uppercase tracking-[.15em] text-[#a39da9] lg:block">{__studioT("Session Settings")}</p>
          <div className="flex gap-1 overflow-x-auto px-3 py-2 lg:block lg:px-0 lg:py-0">
            {(initial || serviceId ? steps : steps.slice(0, 1)).map((label, index) => (
              <button type="button" key={label} onClick={() => { setError(""); setStep(index); }} className={"my-1 flex h-11 shrink-0 items-center gap-3 border-b-2 px-4 text-left text-xs transition lg:h-12 lg:w-full lg:border-b-0 lg:border-l-2 lg:px-6 " +
                (step === index ? "border-[#6337d8] bg-[#f8f5ff] font-semibold text-[#6337d8]" :
                  "border-transparent text-[#847e8a] hover:bg-[#faf9fc]")}>
                <span className={"grid size-6 place-items-center rounded-full border text-[10px] " +
                  (step === index ? "border-[#6337d8] bg-[#6337d8] text-white" : "border-[#ddd]")}>{index + 1}</span>{__studioT(label)}
              </button>
            ))}
          </div>
          {!initial && !serviceId && <p className="hidden px-6 pt-5 text-xs leading-5 text-[#928b9a] lg:block">{__studioT("Your changes save automatically as a draft. Add a session name to unlock the remaining settings.")}</p>}
        </aside>
        <form onSubmit={(e) => { e.preventDefault(); void goNext(); }} className="mx-auto flex w-full max-w-[900px] flex-col px-5 pb-10 pt-8 sm:px-8 lg:pt-14">
          <div className="flex-1">
            {step === 0 && <>
              <p className="text-[11px] font-bold uppercase tracking-[.2em] text-[#6337d8]">{__studioT("General")}</p>
              <h1 className="mt-3 text-3xl font-medium">{__studioT("Create a new type of session")}</h1>
              <p className="mt-3 text-sm leading-6 text-[#8d8793]">{__studioT("Set up the photography sessions your clients can book online.")}</p>
              <label className="mt-10 block space-y-3 text-xs font-semibold">{__studioT("Name your session type *")}<input className={INPUT} placeholder={__studioT("e.g. Family Portrait, Wedding, Holiday Minis")} value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}/>
              </label>
              <div className="mt-7 space-y-2">
                <label className="block text-xs font-semibold">{__studioT("Booking Link")}</label>
                <div className="flex flex-wrap gap-2">
                  <input className={INPUT+" min-w-0 flex-1"} readOnly value={form.bookingVisibility === "private"
                    ? "Invitation link is generated when you share this session"
                    : sessionLink || (form.name.trim() ? "Generating your booking link…" : "Enter a session name to generate your booking link")}/>
                  <button type="button" className={OUT} disabled={!isPublished || !initial?.active || !sessionLink}
                    onClick={() => { if (sessionLink) void navigator.clipboard.writeText(sessionLink); }}>{__studioT("Copy link")}</button>
                </div>
                <p className="text-[11px] text-[#928b9a]">{form.bookingVisibility === "private"
                  ? __studioT("Private sessions use a unique invitation URL.")
                  : isPublished ? __studioT("This is the live link guests can use to book this session.")
                  : __studioT("This exact URL becomes active after you publish the session.")}</p>
              </div>
              <p className="mt-9 text-xs font-semibold">{__studioT("What type of session are you creating?")}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {(["full", "mini"] as const).map((value) => (
                  <button type="button" key={value} onClick={() => setForm({ ...form, sessionStyle: value })}
                    className={"min-h-36 border p-5 text-left transition " + (form.sessionStyle === value ? "border-[#6337d8] bg-white ring-1 ring-[#6337d8]" : "border-[#ebe7ef] bg-white hover:border-[#c5b2f6]")}>
                    <div className="flex justify-between gap-2"><strong className="text-sm">{value === "full" ? __studioT("Full Session") : __studioT("Mini Session")}</strong>
                      <span className={"grid size-5 place-items-center rounded-full border " + (form.sessionStyle === value ? "border-[#6337d8] bg-[#6337d8] text-white" : "border-[#ddd]")}>
                        {form.sessionStyle === value && <Check className="size-3"/>}</span></div>
                    <p className="mt-4 text-xs leading-6 text-[#89828f]">{value === "full"
                      ? __studioT("Single longer bookings such as family or wedding portraits.")
                      : __studioT("Short back-to-back sessions like seasonal or holiday minis.")}</p>
                  </button>
                ))}
              </div>
            </>}
            {step === 0 && <>
              <h1 className="text-3xl font-medium">{__studioT("Session details")}</h1>
              <p className="mt-3 text-sm text-[#888]">{__studioT("Set the duration, pricing, location, and description clients will see.")}</p>
              <div className="mt-10 space-y-7">
                <div className="space-y-3">
                  <div><p className="text-xs font-semibold">{__studioT("Cover image ")}<span className="font-normal text-[#999]">{__studioT("(optional)")}</span></p><p className="mt-1 text-xs text-[#888]">{__studioT("Upload a photo guests will see on your booking page. JPG, PNG, WebP or AVIF, up to 5 MB.")}</p></div>
                  {form.coverImageUrl ? <div className="overflow-hidden border border-[#e7e4ed] bg-white"><img src={form.coverImageUrl} alt={__studioT("Session cover preview")} className="h-48 w-full object-cover"/><div className="flex flex-wrap items-center justify-between gap-3 p-3"><span className="text-xs text-emerald-700">{__studioT("Cover image ready")}</span><div className="flex gap-2"><label className={OUT+" cursor-pointer"}>{uploadingCover?<Loader2 className="size-4 animate-spin"/>:<UploadCloud className="size-4"/>}{__studioT("Replace")}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={uploadingCover} onChange={(e)=>{void uploadCover(e.target.files?.[0]);e.currentTarget.value="";}}/></label><button type="button" className={OUT} onClick={()=>setForm({...form,coverImageUrl:""})}>{__studioT("Remove")}</button></div></div></div> : <label className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed border-[#dcd5e8] bg-white px-5 py-7 text-center transition hover:border-[#6337d8] hover:bg-[#faf8ff]">{uploadingCover?<Loader2 className="size-6 animate-spin text-[#6337d8]"/>:<ImagePlus className="size-7 text-[#6337d8]"/>}<span className="text-sm font-semibold text-[#342b43]">{uploadingCover?__studioT("Uploading image…"):__studioT("Choose a cover image")}</span><span className="text-xs text-[#888]">{__studioT("Select from your device")}</span><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={uploadingCover} onChange={(e)=>{void uploadCover(e.target.files?.[0]);e.currentTarget.value="";}}/></label>}
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block space-y-3 text-xs font-semibold">{__studioT("Location")}<input className={INPUT} value={form.location} onChange={(e)=>setForm({...form,location:e.target.value})} placeholder={__studioT("Studio or location")}/>
                  </label>
                </div>
                <label className="block space-y-3 text-xs font-semibold">{__studioT("Description")}<textarea rows={5} className="w-full border border-[#e7e4ed] bg-white p-4 text-sm outline-none focus:border-[#6337d8]" value={form.description}
                    onChange={(e) => setForm({...form,description:e.target.value})}/>
                </label>
                <div className="space-y-3"><p className="text-xs font-semibold">{__studioT("Who can book this session?")}</p><div className="grid gap-3 sm:grid-cols-2">{(["public","private"] as const).map((value)=><button type="button" key={value} onClick={()=>setForm({...form,bookingVisibility:value})} className={"border bg-white p-4 text-left "+(form.bookingVisibility===value?"border-[#6337d8] ring-1 ring-[#6337d8]":"border-[#e7e5ed]")}><strong className="text-sm">{value==="public"?__studioT("Public booking"):__studioT("Invitation only")}</strong><p className="mt-2 text-xs leading-5 text-[#888]">{value==="public"?__studioT("Anyone with your booking page can book."):__studioT("Only guests with a private invitation can book.")}</p></button>)}</div></div>
                <div className="space-y-3"><p className="text-xs font-semibold">{__studioT("Session Color")}</p><div className="flex flex-wrap gap-3">{["#16bfa5","#4299e1","#635bce","#d61f45","#df5bd5","#e65b32","#f09b42","#e9bf3f","#e5e94c","#8fdf3d","#35d6c8"].map((color)=><button type="button" key={color} onClick={()=>setForm({...form,sessionColor:color})} aria-label={"Choose session color "+color} className={"size-6 rounded-full border border-black/5 transition "+(form.sessionColor===color?"ring-2 ring-offset-2 ring-[#6337d8]":"hover:scale-110")} style={{backgroundColor:color}}/>)}</div><p className="text-[11px] text-[#928b9a]">{__studioT("Used to distinguish this session type in your studio calendar.")}</p></div>
                <div className="space-y-4 border-t border-[#eeeaf1] pt-5"><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={form.createProjectOnBooking} onChange={(e)=>setForm({...form,createProjectOnBooking:e.target.checked})}/><span><strong className="text-xs">{__studioT("Create new project")}</strong><span className="mt-1 block text-xs leading-5 text-[#888]">{__studioT("Automatically create a project when a guest books this session.")}</span></span></label>{form.createProjectOnBooking&&<div className="grid gap-4 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold">{__studioT("Project stage")}<select className={INPUT} value={form.projectStage} onChange={(e)=>setForm({...form,projectStage:e.target.value})}><option value="inquiry">{__studioT("Inquiry")}</option><option value="booked">{__studioT("Booked")}</option><option value="post-production">{__studioT("Post-production")}</option><option value="completed">{__studioT("Completed")}</option></select></label><label className="block space-y-2 text-xs font-semibold">{__studioT("Project type")}<select className={INPUT} value={form.projectType} onChange={(e)=>setForm({...form,projectType:e.target.value})}><option value="portrait">{__studioT("Portrait")}</option><option value="wedding">{__studioT("Wedding")}</option><option value="event">{__studioT("Event")}</option><option value="commercial">{__studioT("Commercial")}</option><option value="other">{__studioT("Other")}</option></select></label></div>}</div>
              </div>
            </>}
            {step === 1 && <>
              <h1 className="text-3xl font-medium">{__studioT("Availability")}</h1>
              <p className="mt-3 text-sm leading-6 text-[#888]">{__studioT("Choose when guests can book this session. Add exact dates for mini sessions, or use your regular weekly hours.")}</p>
              <div className="mt-7 grid gap-5 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold">{__studioT("Duration in minutes")}<input className={INPUT} type="number" min={15} max={1440} value={form.durationMinutes} onChange={(e)=>setForm({...form,durationMinutes:Number(e.target.value)})}/></label><label className="block space-y-2 text-xs font-semibold">{__studioT("Time zone (IANA)")}<input className={INPUT} value={form.timezone} onChange={(e)=>setForm({...form,timezone:e.target.value})} placeholder={__studioT("Asia/Dhaka")}/></label></div>
              <section className="mt-7 border border-[#e8e5ed] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eeeaf1] p-4 sm:p-5"><div><h2 className="text-sm font-semibold">{__studioT("Mini Session Dates")}</h2><p className="mt-1 text-xs text-[#89828f]">{__studioT("Add the exact dates and times guests can choose.")}</p></div><button type="button" className={OUT} onClick={addSessionDate}><Plus className="size-4"/>{__studioT("Add date")}</button></div>
                {sessionDates.length ? <div className="divide-y divide-[#eeeaf1]">{sessionDates.map((item,index)=><div key={item.date+"-"+index} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_145px_145px_auto] sm:items-end sm:p-5"><label className="block space-y-2 text-xs font-semibold">{__studioT("Date")}<input type="date" className={INPUT} value={item.date} onChange={(e)=>updateSessionDate(index,"date",e.target.value)}/></label><label className="block space-y-2 text-xs font-semibold">{__studioT("Starts")}<input type="time" className={INPUT} value={item.start} onChange={(e)=>updateSessionDate(index,"start",e.target.value)}/></label><label className="block space-y-2 text-xs font-semibold">{__studioT("Ends")}<input type="time" className={INPUT} value={item.end} onChange={(e)=>updateSessionDate(index,"end",e.target.value)}/></label><button type="button" className="inline-flex h-11 items-center justify-center gap-2 px-3 text-xs font-semibold text-[#9b929f] hover:text-red-600" onClick={()=>setSessionDates((old)=>old.filter((_,i)=>i!==index))} aria-label={__studioT("Remove date")}><Trash2 className="size-4"/> <span className="sm:hidden">{__studioT("Remove date")}</span></button></div>)}</div> : <div className="flex min-h-36 flex-col items-center justify-center gap-2 p-5 text-center"><CalendarDays className="size-6 text-[#b4aabf]"/><p className="text-sm text-[#817987]">{__studioT("No dates added yet")}</p><button type="button" className="text-xs font-semibold text-[#6337d8]" onClick={addSessionDate}>{__studioT("Add your first date")}</button></div>}
              </section>
              <p className="mt-5 text-xs leading-5 text-[#8e8795]">{__studioT("These hours belong only to this session type. If you add specific dates above, guests can book only those dates; otherwise this weekly schedule is used.")}</p>
              <div className="mt-6 border border-[#eeeaf1] bg-white">
                <div className="border-b border-[#eeeaf1] px-4 py-3"><h2 className="text-sm font-semibold">{__studioT("Weekly hours for this session")}</h2><p className="mt-1 text-xs text-[#888]">{__studioT("Choose the days and times this session can be booked.")}</p></div>
                {availability.map((hour) => (
                  <div key={hour.day} className="flex flex-wrap items-center gap-3 border-b border-[#e9e5ec] px-3 py-4 text-xs last:border-b-0">
                    <label className="flex w-32 items-center gap-2">
                      <input type="checkbox" checked={hour.enabled} onChange={(e)=>setDay(hour.day,"enabled",e.target.checked)}/>
                      <strong>{__studioT(weekdays[hour.day])}</strong>
                    </label>
                    <input className={INPUT+" !w-32"} type="time" disabled={!hour.enabled} value={hour.start} onChange={(e)=>setDay(hour.day,"start",e.target.value)}/>
                    <span className="text-[#999]">{__studioT("to")}</span>
                    <input className={INPUT+" !w-32"} type="time" disabled={!hour.enabled} value={hour.end} onChange={(e)=>setDay(hour.day,"end",e.target.value)}/>
                  </div>
                ))}
              </div>

            </>}
            {step === 2 && <>
              <h1 className="text-3xl font-medium">{__studioT("Booking questionnaire")}</h1>
              <p className="mt-3 text-sm leading-6 text-[#888]">{__studioT("Add custom intake questions to collect client details at booking. Name, email and phone are always available.")}</p>
              <div className="mt-10 space-y-5">{intakeFields.map((field,i)=>
                <div key={i} className="space-y-4 border border-[#e7e3ed] bg-white p-5">
                  <div className="flex items-center justify-between"><strong className="text-sm">{__studioT("Question ")}{i+1}</strong>
                    <button type="button" className="text-[#bbb] hover:text-red-600" onClick={()=>setIntakeFields((old)=>old.filter((_,n)=>n!==i))}><Trash2 className="size-4"/></button>
                  </div>
                  <input className={INPUT} value={field.label} placeholder={__studioT("Question label")} onChange={(e)=>{
                    const label=e.target.value;
                    setIntakeFields((old)=>old.map((f,n)=>n===i?{...f,label,name:label.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,60)}:f));
                  }}/>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <select className={INPUT} value={field.type} onChange={(e)=>setField(i,"type",e.target.value)}>
                      <option value="text">{__studioT("Short answer")}</option><option value="textarea">{__studioT("Long answer")}</option>
                      <option value="select">{__studioT("Dropdown")}</option><option value="date">{__studioT("Date")}</option>
                    </select>
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={field.required} onChange={(e)=>setField(i,"required",e.target.checked)}/>{__studioT("Required")}</label>
                  </div>
                  {field.type==="select"&&<input className={INPUT} placeholder={__studioT("Options, separated by commas")} value={field.options||""} onChange={(e)=>setField(i,"options",e.target.value)}/>}
                </div>)}</div>
              <button type="button" className={OUT+" mt-6"} onClick={()=>setIntakeFields((old)=>[...old,{name:"question-"+(old.length+1),label:"",type:"text",required:false}])}>
                <Plus className="size-4"/>{__studioT("Add question")}</button>
            </>}
            {step === 3 && <>
              <h1 className="text-3xl font-medium">{__studioT("Payments")}</h1>
              <p className="mt-3 text-sm leading-6 text-[#888]">{__studioT("Set your session price and choose how guests will pay.")}</p>
              <div className="mt-8 grid gap-5 sm:grid-cols-2"><label className="block space-y-3 text-xs font-semibold">{__studioT("Session price")}<input className={INPUT} type="number" min={0} step={0.01} value={form.price} onChange={(e)=>setForm({...form,price:Number(e.target.value)})}/></label><label className="block space-y-3 text-xs font-semibold">{__studioT("Currency")}<select className={INPUT} value={form.currency} onChange={(e)=>setForm({...form,currency:e.target.value})}>{["BDT","USD","EUR","GBP","SGD","INR"].map(x=><option key={x}>{x}</option>)}</select></label></div>
              <div className="mt-8 space-y-4">{([
                ["none","No payment required to book","Clients can reserve without paying online."],
                ["manual","Collect payment separately","Share your own payment instructions after the booking is confirmed."],
              ] as const).map(([value,label,description])=>
                <button type="button" key={value} onClick={()=>setForm({...form,paymentPolicy:value})}
                  className={"flex w-full items-start gap-4 border bg-white p-6 text-left "+(form.paymentPolicy===value?"border-[#6337d8] ring-1 ring-[#6337d8]":"border-[#e8e5ed]")}>
                  <span className={"mt-1 grid size-5 place-items-center rounded-full border "+(form.paymentPolicy===value?"border-[#6337d8] bg-[#6337d8] text-white":"border-[#ddd]")}>
                    {form.paymentPolicy===value&&<Check className="size-3"/>}</span>
                  <span><strong className="text-sm">{__studioT(label)}</strong><span className="mt-2 block text-xs leading-6 text-[#888]">{description}</span></span>
                </button>)}</div>
              <div className="mt-8 border-l-2 border-[#6337d8] bg-[#f3efff] p-5 text-xs leading-6 text-[#73628d]">{__studioT("Stripe and PayPal are connected once in Studio Manager → Settings. This session editor does not ask for payment keys. Guest card checkout still needs to be enabled for booking sessions; the manual option does not charge a card.")}</div>
            </>}
            {step === 4 && <>
              <h1 className="text-3xl font-medium">{__studioT("Confirmation & publishing")}</h1>
              <p className="mt-3 text-sm text-[#888]">{__studioT("Set the final details before making this session available for bookings.")}</p>
              <label className="mt-10 block space-y-3 text-xs font-semibold">{__studioT("Confirmation message")}<textarea rows={5} className="w-full border border-[#e7e4ed] bg-white p-4 text-sm outline-none focus:border-[#6337d8]"
                  value={form.confirmationMessage} onChange={(e)=>setForm({...form,confirmationMessage:e.target.value})}
                  placeholder={__studioT("Thanks! We've received your booking request.")}/>
              </label>
            </>}
            {step === 5 && <>
              <h1 className="text-3xl font-medium">{__studioT("Booking Rules")}</h1>
              <p className="mt-3 text-sm leading-6 text-[#888]">{__studioT("Control how far in advance clients can request this session and how much notice is required. These settings are enforced by the booking server.")}</p>
              <div className="mt-10 grid gap-5 sm:grid-cols-2">
                <label className="block space-y-3 text-xs font-semibold">{__studioT("Minimum notice (hours)")}<input type="number" min={0} max={720} className={INPUT} value={form.bookingRules.minNoticeHours??1}
                    onChange={(e)=>setForm({...form,bookingRules:{...form.bookingRules,minNoticeHours:Number(e.target.value)}})}/>
                </label>
                <label className="block space-y-3 text-xs font-semibold">{__studioT("Accept bookings in advance (days)")}<input type="number" min={1} max={730} className={INPUT} value={form.bookingRules.maxAdvanceDays??180}
                    onChange={(e)=>setForm({...form,bookingRules:{...form.bookingRules,maxAdvanceDays:Number(e.target.value)}})}/>
                </label>
                <label className="block space-y-3 text-xs font-semibold">{__studioT("Start times every (minutes)")}<input type="number" min={5} max={240} className={INPUT} value={form.bookingRules.slotIntervalMinutes??30}
                    onChange={(e)=>setForm({...form,bookingRules:{...form.bookingRules,slotIntervalMinutes:Number(e.target.value)}})}/>
                </label>
              </div>
              <label className="mt-7 flex items-start gap-3 border border-[#eeeaf1] bg-white p-4 text-sm">
                <input type="checkbox" className="mt-1" checked={Boolean(form.bookingRules.autoConfirm)} onChange={(e)=>setForm({...form,bookingRules:{...form.bookingRules,autoConfirm:e.target.checked}})}/>
                <span><strong className="text-xs">{__studioT("Automatically confirm bookings")}</strong><span className="mt-1 block text-xs leading-5 text-[#888]">{__studioT("When enabled, available bookings for this session are confirmed immediately. Otherwise, they arrive as inquiries.")}</span></span>
              </label>
              <div className="mt-5 border-l-2 border-[#6337d8] bg-[#f3efff] p-5 text-xs leading-6 text-[#716186]">{__studioT("These rules apply only to this session type. You can use different notice periods, booking windows and confirmation behavior for every session.")}</div>
            </>}
          </div>
          {error&&<p role="alert" className="my-5 bg-red-50 p-4 text-sm text-red-700">{__studioT(error)}</p>}

        </form>
      </div>
    </div>
  );
}

function SessionEditor({ initial, initialDate, block, newEvent, services, coworkers, contacts, projects, events, templates, notify, refresh, defaultServiceId, onClose, onSaved, onDeleted, openCollaborators=false, openActivities=false, sourceAppointment, contactSeed, communicationSeed }: {
  openCollaborators?:boolean; openActivities?:boolean; sourceAppointment?:StudioSession|null; contactSeed?:StudioRecord|null;communicationSeed?:StudioRecord|null;
  initial: StudioSession | null; initialDate: Date | null; block: boolean; newEvent: boolean;
  services: StudioSessionType[]; coworkers: NonNullable<StudioBookings["coworkers"]>;
  contacts: StudioRecord[]; projects: StudioRecord[]; events: StudioSession[]; templates: StudioRecord[];
  notify: (message: string) => void; refresh: () => Promise<void>; defaultServiceId?: string; onClose: () => void; onSaved: (saved?:StudioSession) => Promise<void>; onDeleted: () => Promise<void>;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  type TabKey = "details" | "history" | "people" | "locations" | "activities" | "tasks" | "notes" | "collaborators" | "participants" | "finance" | "documents";
  const intendedDate=sourceAppointment?.studioDetails?.intendedEventDate;
  const chosenStart = intendedDate ? new Date(intendedDate+"T09:00:00") : initialDate
    ? new Date(initialDate.getFullYear(), initialDate.getMonth(), initialDate.getDate(), 9, 0)
    : new Date();
  const chosenEnd = new Date(chosenStart.getTime() + 60 * 60 * 1000);
  const defaultMemberTemplate = templates.find((template) => template.type === "collaborator-member" && template.details?.defaultFor === true);
  const defaultExternalTemplate = templates.find((template) => template.type === "collaborator-external" && template.details?.defaultFor === true);
  const [tab, setTab] = useState<TabKey>(openActivities?"activities":openCollaborators?"collaborators":"details");
  const [moreTabs,setMoreTabs]=useState(openCollaborators);
  const closeEditor=async()=>{if(!dirty||await confirmAction("Discard unsaved changes?",__studioT))onClose();};
  const [form, setForm] = useState({
    title: initial?.title || sourceAppointment?.title || communicationSeed?.title || (contactSeed ? (newEvent?"Event: ":"Appointment: ")+contactSeed.title : "") || (block ? "Blocked time" : services.find((service) => service._id === defaultServiceId)?.name || ""),
    kind: initial?.kind || ((block || newEvent) ? "event" : "booking"),
    eventType: initial?.eventType || sourceAppointment?.eventType || String(communicationSeed?.details?.eventType || contactSeed?.details?.eventType || "") || "other",
    eventPeriod: initial?.eventPeriod || (initial?.allDay ? "full-day" : "custom"),
    activity: initial?.activity || "",
    description: initial?.description || "",
    status: initial?.status || "confirmed",
    startAt: dateValue(initial?.startAt) || dateValue(chosenStart.toISOString()),
    endAt: dateValue(initial?.endAt) || dateValue(chosenEnd.toISOString()),
    clientName: initial?.clientName || sourceAppointment?.clientName || contactSeed?.title || String(communicationSeed?.details?.clientName||""),
    clientEmail: initial?.clientEmail || sourceAppointment?.clientEmail || contactSeed?.email || communicationSeed?.email || "",
    clientPhone: initial?.clientPhone || sourceAppointment?.clientPhone || contactSeed?.phone || communicationSeed?.phone || "",
    contactId: initial?.contactId || sourceAppointment?.contactId || contactSeed?._id || "",
    projectId: initial?.projectId || sourceAppointment?.projectId || "",
    relatedEventId: initial?.relatedEventId || sourceAppointment?._id || "",
    serviceId: initial?.serviceId || defaultServiceId || "",
    serviceName: initial?.serviceName || services.find((service) => service._id === defaultServiceId)?.name || "",
    coworkerIds: initial?.coworkerIds || [],
    collaboratorPayments: initial?.collaboratorPayments?.map((payment) => ({ ...payment })) || [],
    collaboratorMemberTemplateId: templates.some(template=>template.type==="collaborator-member"&&template._id===initial?.collaboratorMemberTemplateId) ? initial?.collaboratorMemberTemplateId||"" : "",
    collaboratorExternalTemplateId: templates.some(template=>template.type==="collaborator-external"&&template._id===initial?.collaboratorExternalTemplateId) ? initial?.collaboratorExternalTemplateId||"" : "",
    participants: initial?.participants?.map((person) => ({ ...person })) || [],
    location: initial?.location || "",
    notes: initial?.notes || "",
    amount: initial?.amount || 0,
    currency: initial?.currency || "EUR",
    paymentStatus: initial?.paymentStatus || "unpaid",
    depositAmount: initial?.depositAmount || 0,
    allDay: initial?.allDay || false,
    studioDetails: { ...emptyEventDetails(), ...(!initial && sourceAppointment ? { people: sourceAppointment.studioDetails?.people || [], meetingMethod: sourceAppointment.studioDetails?.meetingMethod || "", additionalInformation: sourceAppointment.studioDetails?.additionalInformation || "" } : {}), ...(initial?.studioDetails || {}), ...(!initial && newEvent ? {bookingDate:localDay(),contactMethod:sourceAppointment?.studioDetails?.contactMethod||String(contactSeed?.details?.contactMethod||"")} : {}), ...(!initial && !newEvent && contactSeed ? {intendedEventDate:String(contactSeed.details?.eventDate||"")} : {}), ...(!initial&&communicationSeed?{sourceCommunicationId:communicationSeed._id,intendedEventDate:String(communicationSeed.details?.eventDate||""),contactMethod:String(communicationSeed.details?.contactMethod||""),additionalInformation:communicationSeed.description||""}:{}) },
  });
  const [clientPayments,setClientPayments]=useState<StudioClientPayment[]|undefined>(initial?.clientPayments ?? (initial?undefined:[]));
  const [initialSnapshot]=useState(()=>JSON.stringify([form,clientPayments]));
  const legacyPaid=initial?.paymentStatus==="paid"?Number(initial.amount||0):initial?.paymentStatus==="deposit"?Number(initial.depositAmount||0):0;
  const [invitationStatuses,setInvitationStatuses]=useState(initial?.collaboratorStatuses||[]);
  const [team, setTeam] = useState(coworkers);
  const [addColleague, setAddColleague] = useState(false);
  const [colleagueForm, setColleagueForm] = useState({ name: "", email: "", phone: "", role: "Photographer", payment: "" });
  const [phoneDrafts, setPhoneDrafts] = useState<Record<string,string>>({});
  const [savingPhoneId, setSavingPhoneId] = useState<string|null>(null);
  const dirty=JSON.stringify([form,clientPayments])!==initialSnapshot||Object.keys(phoneDrafts).length>0;
  const [addingColleague, setAddingColleague] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [duplicateMatches,setDuplicateMatches]=useState<StudioRecord[]|null>(null);
  const duplicateResolver=useRef<((choice:string|null)=>void)|null>(null);
  const [savedContact,setSavedContact]=useState<StudioRecord|null>(null);
  const chooseDuplicate=(matches:StudioRecord[])=>new Promise<string|null>(resolve=>{duplicateResolver.current=resolve;setDuplicateMatches(matches);});
  const finishDuplicate=(choice:string|null)=>{duplicateResolver.current?.(choice);duplicateResolver.current=null;setDuplicateMatches(null);};
  useEffect(()=>()=>{duplicateResolver.current?.(null);duplicateResolver.current=null;},[]);
  const [error, setError] = useState("");
  const [linkedDocuments, setLinkedDocuments] = useState<StudioRecord[]>([]);
  const [selectedDocumentTemplateId, setSelectedDocumentTemplateId] = useState("");
  const [creatingFromTemplate, setCreatingFromTemplate] = useState(false);

  const eventTypeOptions = EVENT_TYPES;
  const knownEventType = eventTypeOptions.some(([value]) => value === form.eventType);
  const previousEvents = [...events,...(sourceAppointment&&!events.some(e=>e._id===sourceAppointment._id)?[sourceAppointment]:[])].filter((event) => !event.shared&&event._id !== initial?._id &&
    (!form.contactId || event.contactId === form.contactId || Boolean(form.clientEmail&&event.clientEmail===form.clientEmail) || event._id===form.relatedEventId));
  const documentTemplates = templates.filter((template) =>
    ['contract', 'invoice', 'quote', 'questionnaire'].includes(template.type));
  const collaboratorMemberTemplates = templates.filter((template) => template.type === 'collaborator-member');
  const collaboratorExternalTemplates = templates.filter((template) => template.type === 'collaborator-external');

  const refreshLinkedDocuments = async () => {
    if (!initial?._id) return;
    const [invoices, documents, messages] = await Promise.all([
      studioList('invoices', { eventId: initial._id, limit: 100 }),
      studioList('documents', { eventId: initial._id, limit: 100 }),
      studioList('messages', { eventId: initial._id, limit: 100 }),
    ]);
    setLinkedDocuments([...invoices.items, ...documents.items, ...messages.items].sort(
      (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
    ));
  };
  useEffect(() => {
    let active = true;
    if (!initial?._id) return () => { active = false; };
    void Promise.all([
      studioList('invoices', { eventId: initial._id, limit: 100 }),
      studioList('documents', { eventId: initial._id, limit: 100 }),
      studioList('messages', { eventId: initial._id, limit: 100 }),
    ]).then(([invoices, documents, messages]) => {
      if (active) setLinkedDocuments([...invoices.items, ...documents.items, ...messages.items].sort(
        (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
      ));
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : 'Could not load event documents');
    });
    return () => { active = false; };
  }, [initial?._id]);

  const createColleague = async () => {
    if (!colleagueForm.name.trim() || !colleagueForm.email.trim()) {
      setError("Enter both a colleague name and email address to invite them.");
      return;
    }
    setAddingColleague(true);
    setError("");
    try {
      const { payment, ...contact } = colleagueForm;
      const amount=payment.trim()===""?null:Number(payment);
      if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>100000000))throw new Error("Enter a valid optional collaborator payment.");
      const created = await studioCreateBookingCoworker(contact);
      setTeam((current) => [...current, created]);
      setForm((current) => ({
        ...current, coworkerIds: [...current.coworkerIds, created._id],
        collaboratorPayments: amount===null?current.collaboratorPayments:[...current.collaboratorPayments,{coworkerId:created._id,amount,currency:current.currency||"EUR"}],
      }));
      setColleagueForm({ name: "", email: "", phone: "", role: "Photographer", payment: "" });
      setAddColleague(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add colleague");
    } finally {
      setAddingColleague(false);
    }
  };

  const saveCollaboratorPhone = async (coworkerId:string) => {
    const phone=phoneDrafts[coworkerId];
    if(phone===undefined)return;
    setSavingPhoneId(coworkerId);setError("");
    try{
      const updated=await studioUpdateBookingCoworker(coworkerId,{phone:phone.trim()});
      setTeam(current=>current.map(person=>person._id===coworkerId?{...person,...updated}:person));
      setPhoneDrafts(current=>{const next={...current};delete next[coworkerId];return next;});
      notify(__studioT("Collaborator phone saved"));
    }catch(err){setError(err instanceof Error?err.message:"Could not save collaborator phone");}
    finally{setSavingPhoneId(null);}
  };

  const updateCollaboratorPayment = (coworkerId: string, rawAmount: string) => {
    const amount = rawAmount.trim() === "" ? null : Number(rawAmount);
    if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>100000000))return;
    setForm(current=>{
      const existing = current.collaboratorPayments.filter(payment=>payment.coworkerId!==coworkerId);
      return {
        ...current,
        collaboratorPayments: amount === null ? existing : [
          ...existing,
          { coworkerId, amount, currency: current.currency || "EUR" },
        ],
      };
    });
  };

  const updateParticipant = (index: number, key: keyof StudioEventParticipant, value: string) => {
    setForm((current) => ({
      ...current,
      participants: current.participants.map((person, personIndex) =>
        personIndex === index ? { ...person, [key]: value } : person),
    }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if(saving||completing||deleting||(!dirty&&initial))return;
    setError("");
    const startAt = new Date(form.startAt);
    const endAt = new Date(form.endAt);
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt) {
      setError("The end date and time must be after the start date and time.");
      setTab("details");
      return;
    }
    if(!form.title.trim()){setError("Enter an event or appointment name");setTab("details");return;}
    if(!initial&&!block&&!form.eventType.trim()){setError("Select event type");setTab("details");return;}
    if(!initial&&!block&&form.kind==="event"&&["wedding","civil-wedding","wedding-baptism"].includes(form.eventType)&&!["Bride","Groom"].every(role=>form.studioDetails.people.some(p=>p.role.toLowerCase()===role.toLowerCase()&&p.firstName.trim()&&p.lastName.trim()))){setError("Enter the first name and surname of the bride and groom");setTab("details");return;}
    const confirmCreation=async()=>{
      if(initial||block)return true;
      const isAppointment=form.kind==="booking";
      const bookingDate=form.studioDetails.bookingDate||localDay();
      const eventDate=startAt.toLocaleString(__studioLocale);
      const value=money(form.amount,form.currency);
      const eventType=eventTypeLabel(form.eventType);
      const original="Create "+(isAppointment?"appointment":"event")+"?\nDescription: "+form.title+"\nEvent type: "+eventType+"\nBooking date: "+bookingDate+"\nDate / time: "+eventDate+"\nValue: "+value;
      const display=[__studioT(isAppointment?"Create appointment?":"Create event?"),__studioT("Description: {0}",[form.title]),__studioT("Event type: {0}",[__studioT(eventType)]),__studioT("Booking date: {0}",[bookingDate]),__studioT("Date / time: {0}",[eventDate]),__studioT("Value: {0}",[value])].join("\n");
      return confirmAction(original,__studioT,display);
    };
    setSaving(true);
    try {
      let linkedContactId=form.contactId;
      let linkedClient=contacts.find(contact=>contact._id===linkedContactId)||savedContact||undefined;
      let creationConfirmed=false;
      if(!block&&!linkedContactId){
        const people=form.studioDetails.people;
        const candidates=[{email:form.clientEmail,phone:form.clientPhone},...people.map(p=>({email:p.email,phone:p.mobile||p.phone}))].filter(p=>p.email?.trim()||p.phone?.trim());
        const duplicates=await Promise.all(candidates.map(person=>studioMatchContacts(person.email||"",person.phone||"")));
        const matchedContacts=new Map<string,StudioRecord>();
        for(const contact of duplicates.flat()){
          const previous=matchedContacts.get(contact._id);
          const summary=contact.matchSummary;
          matchedContacts.set(contact._id,{...contact,...(summary?{matchSummary:{...summary,email:summary.email||Boolean(previous?.matchSummary?.email),phone:summary.phone||Boolean(previous?.matchSummary?.phone)}}:{})});
        }
        const matches=[...matchedContacts.values()];
        // Keep the entered role-specific people unchanged when linking an existing CRM client.
        if(matches.length){
          const choice=await chooseDuplicate(matches);
          if(!choice){setTab(form.kind==="booking"?"people":"details");return;}
          if(choice!=="new"){linkedContactId=choice;linkedClient=matches.find(contact=>contact._id===choice);}
        }
        if(!initial){if(!await confirmCreation())return;creationConfirmed=true;}
        if(!initial&&!linkedContactId&&candidates.length){
          const personNames=people.filter(p=>p.firstName||p.lastName).map(p=>[p.firstName,p.lastName].filter(Boolean).join(" "));
          const title=form.clientName.trim()||personNames.join(" & ")||form.title.trim();
          const email=form.clientEmail.trim()||candidates.find(p=>p.email?.trim())?.email||"";
          const phone=form.clientPhone.trim()||candidates.find(p=>p.phone?.trim())?.phone||"";
          const contact=await studioCreate("contacts",{title,email,phone,status:form.kind==="event"?"client":"lead",type:form.kind==="event"?"client":"lead",details:{eventType:form.eventType,contactMethod:form.studioDetails.contactMethod,contactDate:form.studioDetails.bookingDate||localDay(),people:people.filter(p=>p.firstName||p.lastName).map(p=>({role:p.role,firstName:p.firstName,lastName:p.lastName,email:p.email,mobile:p.mobile,phone:p.phone}))}});
          linkedContactId=contact._id;linkedClient=contact;
          // Retain the new contact for retries if event creation itself fails.
          setSavedContact(contact);
          setForm(current=>({...current,contactId:contact._id}));
        }
      }
      if(!creationConfirmed&&!await confirmCreation())return;
      const changedPhones=Object.entries(phoneDrafts).filter(([id])=>form.coworkerIds.includes(id));
      if(changedPhones.length){
        const updated=await Promise.all(changedPhones.map(([id,phone])=>studioUpdateBookingCoworker(id,{phone:phone.trim()})));
        setTeam(current=>current.map(person=>updated.find(next=>next._id===person._id)||person));
        setPhoneDrafts(current=>{const next={...current};changedPhones.forEach(([id])=>delete next[id]);return next;});
      }
      const payload = {
        ...form,
        contactId:linkedContactId,
        clientName:form.clientName.trim()||linkedClient?.title||form.studioDetails.people.filter(p=>p.firstName||p.lastName).map(p=>[p.firstName,p.lastName].filter(Boolean).join(" ")).join(" & "),
        clientEmail:form.clientEmail.trim()||linkedClient?.email||form.studioDetails.people.find(p=>p.email)?.email||"",
        clientPhone:form.clientPhone.trim()||linkedClient?.phone||form.studioDetails.people.find(p=>p.mobile||p.phone)?.mobile||form.studioDetails.people.find(p=>p.mobile||p.phone)?.phone||"",
        isBlock:block,
        ...(clientPayments!==undefined?{clientPayments}:{}),
        ...(initial?.updatedAt?{expectedUpdatedAt:initial.updatedAt}:{}),
        ...(!initial&&sourceAppointment?{sourceAppointmentId:sourceAppointment._id}:{}),
        collaboratorPayments: form.collaboratorPayments.filter(payment=>form.coworkerIds.includes(payment.coworkerId)).map((payment) => ({
          ...payment, currency: form.currency || "EUR",
        })),
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        allDay: form.eventPeriod === "full-day" || form.allDay,
      };
      const saved=initial?await studioUpdateBookingEvent(initial._id,payload):await studioCreateBookingEvent(payload);
      // Keep the saved editor open as in the reference; fetch enriched invitation data when available.
      const latest=await studioGetBookingEvent(saved._id).catch(()=>saved);
      await onSaved(latest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save event");
    } finally {
      setSaving(false);
    }
  };

  const notifyCollaborators = async () => {
    if (!initial) return;
    setNotifying(true);
    setError("");
    try {
      const result = await studioNotifyBookingCoworkers(initial._id);
      if (result.failed) setError("Sent " + result.sent + " collaborator emails; " + result.failed + " failed. " + result.pending + " Gallerista invitations are awaiting acceptance.");
      else notify(__studioT(result.sent + " collaborator emails sent. " + result.pending + " Gallerista invitations are awaiting acceptance."));
      await refresh();
      const latest=await studioGetBookingEvent(initial._id);
      setInvitationStatuses(latest.collaboratorStatuses||[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not notify collaborators");
    } finally {
      setNotifying(false);
    }
  };

  const createAndSendEventDocument = async () => {
    if (!initial?._id || !selectedDocumentTemplateId) return;
    const template = documentTemplates.find((item) => item._id === selectedDocumentTemplateId);
    if (!template) {
      setError("Choose a valid document template.");
      return;
    }
    if (!form.contactId && !form.clientEmail.trim()) {
      setError("Add a client email or link a client before sending a document.");
      setTab("details");
      return;
    }
    setCreatingFromTemplate(true);
    setError("");
    try {
      const record = await studioUseTemplate(template._id, {
        contactId: form.contactId,
        email: form.clientEmail,
        projectId: "",
        eventId: initial._id,
        currency: form.currency,
      });
      if (template.type === "invoice") await studioSendInvoice(record._id);
      else await studioSendContract(record._id);
      notify(__studioT(template.type.charAt(0).toUpperCase() + template.type.slice(1) + " created and sent to the client"));
      setSelectedDocumentTemplateId("");
      await refreshLinkedDocuments();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create and send the document");
      await refreshLinkedDocuments().catch(() => undefined);
    } finally {
      setCreatingFromTemplate(false);
    }
  };

  const deleteEvent = async () => {
    if (!initial) return;
    setDeleting(true);
    setError("");
    try {
      await studioDeleteBookingEvent(initial._id);
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete event");
    } finally {
      setDeleting(false);
    }
  };

  const completeEvent = async () => {
    if (!initial) return;
    setCompleting(true);
    setError("");
    try {
      const saved=await studioUpdateBookingEvent(initial._id, { status: "completed", ...(initial.updatedAt?{expectedUpdatedAt:initial.updatedAt}:{}) });
      await onSaved(await studioGetBookingEvent(saved._id).catch(()=>saved));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete this event");
    } finally {
      setCompleting(false);
    }
  };

  const tabs: Array<{ id: TabKey; label: string; icon: typeof CalendarDays }> = [
    { id: "details", label: "Main", icon: CalendarDays },
    ...(form.kind === "booking" && !block ? [{ id: "people" as const, label: "People", icon: UserRound }] : []),
    ...(form.kind === "event" && !block ? [{ id: "activities" as const, label: "Activities", icon: Clock3 }] : []),
    ...(initial && form.kind === "event" && !block ? [{ id: "locations" as const, label: "Locations", icon: CalendarDays }] : []),
    { id: "tasks", label: "Tasks", icon: ListChecks },
    { id: "notes", label: "Notes", icon: FileText },
    ...(initial ? [{id:"history" as const,label:"History",icon:Clock3}] : []),
    { id: "collaborators", label: "Collaborators", icon: Users },
    { id: "participants", label: "Participants", icon: UserRound },
    { id: "finance", label: "Financials", icon: CircleDollarSign },
    ...(initial ? [{ id: "documents" as const, label: "Client documents", icon: FileText }] : []),
  ];
  const primaryIds:TabKey[]=block?["details","notes"]:!initial?(form.kind==="booking"?["details","people","notes"]:["details","notes"]):form.kind==="booking"?["details","people","notes"]:["details","activities","locations","tasks","notes","finance","history"];
  const primaryTabs=primaryIds.flatMap(id=>{const item=tabs.find(t=>t.id===id);return item?[{...item,label:form.kind==="booking"&&id==="details"?"Appointment details":form.kind==="booking"&&id==="notes"?"Comments":item.label}]:[];});
  const extraTabs=block?[]:tabs.filter(item=>!primaryIds.includes(item.id)&&(initial||!["tasks","activities","history","documents","locations"].includes(item.id)));
  const visibleTabs=[...primaryTabs,...(moreTabs?extraTabs:[])];

  if (initial?.shared) {
    return (
      <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-[#17131f]/55 px-3 py-5 sm:px-5 sm:py-8" role="dialog" aria-modal="true" aria-label={__studioT("Shared calendar event")}>
        <section className="w-full max-w-[680px] space-y-5 bg-white p-5 shadow-xl sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#96909e]">{__studioT("Shared calendar event")}</p>
              <h2 className="mt-1 text-xl font-semibold text-[#25212d]">{initial.title}</h2>
              <p className="mt-1 text-xs text-[#898391]">{__studioT("Shared by ")}{initial.sharedBy}</p>
            </div>
            <span className="inline-flex shrink-0 px-3 py-1.5 text-[10px] font-semibold text-white" style={{backgroundColor:initial.sharedColor || "#6652bd"}}>{__studioT("Collaborator")}</span>
          </div>
          <div className="grid gap-3 border border-[#eeeaf1] p-4 sm:grid-cols-2">
            <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Starts")}</p><p className="mt-1 text-sm font-medium text-[#302b38]">{when(initial.startAt)}</p></div>
            <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Ends")}</p><p className="mt-1 text-sm font-medium text-[#302b38]">{when(initial.endAt)}</p></div>
            <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Event type")}</p><p className="mt-1 text-sm font-medium text-[#302b38]">{initial.eventType || __studioT("Event")}</p></div>
            <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Status")}</p><p className="mt-1 text-sm font-medium capitalize text-[#302b38]">{__studioT(initial.status.replace("-", " "))}</p></div>
            {initial.activity && <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Activity")}</p><p className="mt-1 text-sm font-medium text-[#302b38]">{initial.activity}</p></div>}
            {initial.location && <div><p className="text-[10px] uppercase tracking-wide text-[#999]">{__studioT("Location")}</p><p className="mt-1 text-sm font-medium text-[#302b38]">{initial.location}</p></div>}
          </div>
          {initial.description && <div><h3 className="text-xs font-semibold text-[#514b59]">{__studioT("Event description")}</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#6f6977]">{initial.description}</p></div>}
          <p className="border-l-2 border-[#6652bd] bg-[#f8f6fc] px-4 py-3 text-xs leading-5 text-[#706a79]">{__studioT("This event belongs to ")}{initial.sharedBy}{__studioT(". You can view it in your calendar, but only the event owner can edit or delete it.")}</p>
          <div className="flex justify-end border-t border-[#eeeaf1] pt-4"><button type="button" className={BTN} onClick={onClose}>{__studioT("Return to Calendar")}</button></div>
        </section>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-[#17131f]/55 px-3 py-5 sm:px-5 sm:py-8" role="dialog" aria-modal="true" aria-label={__studioT("Event editor")}>
      <form onSubmit={(event) => void save(event)} className="w-full max-w-[940px] space-y-5 rounded-md bg-[#fafafa] p-4 shadow-xl sm:p-6">
        <div className="relative z-20 -mx-4 -mt-4 flex flex-wrap items-start justify-between gap-4 rounded-t-md bg-[#19232e] px-4 py-3 text-white sm:sticky sm:top-0 sm:-mx-6 sm:-mt-6 sm:px-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-white/65">{__studioT("Studio calendar")}</p>
            <h2 className="mt-1 text-lg font-semibold text-white">{block ? __studioT("Block Off Time") : initial ? initial.kind==="booking"?__studioT("Edit Appointment"):__studioT("Edit Event") : newEvent ? __studioT("New Event") : __studioT("New Appointment")}</h2>
          </div>
          <div className="flex items-center gap-2">
            {!block && <select aria-label={__studioT("Event status")} className="h-10 border border-[#e7e5eb] bg-white px-3 text-xs font-semibold capitalize text-[#514b5b]" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as StudioSession["status"] })}>
              {["pending", "awaiting-client", "confirmed", "in-progress", "completed", "cancelled"].map((value) => <option value={value} key={value}>{value === "pending" ? __studioT("Inquiry") : __studioT(value.replace("-", " "))}</option>)}
            </select>}
            <button type="button" onClick={()=>void closeEditor()} aria-label={__studioT("Close event editor")} className="grid size-9 place-items-center rounded border border-white/25 text-white hover:bg-white/10"><X className="size-4" /></button>
          </div>
        </div>

        <div role="tablist" aria-label={__studioT("Event sections")} className="relative z-10 flex gap-1 overflow-x-auto border-b border-[#e1e4e8] bg-[#fafafa] sm:sticky sm:top-[68px]">
          {visibleTabs.map((item) => {
            const Icon = item.icon;
            return <button type="button" role="tab" aria-selected={tab === item.id} key={item.id} onClick={() => setTab(item.id)}
              className={"inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-semibold transition " + (tab === item.id ? "border-[#e3a245] text-[#19232e]" : "border-transparent text-[#8a8491] hover:text-[#423c4b]")}>
              <Icon className="size-4" />{__studioT(item.label)}
            </button>;
          })}
          {!!extraTabs.length&&<button type="button" aria-expanded={moreTabs} onClick={()=>{if(moreTabs&&!primaryIds.includes(tab))setTab("details");setMoreTabs(v=>!v);}} className="shrink-0 px-3 py-3 text-xs font-semibold text-[#68727e]">{__studioT(moreTabs?"Fewer sections":"More sections")} {moreTabs?"−":"+"}</button>}
        </div>

        {tab === "details" && (
          <div className="space-y-4"><div className="rounded-md border border-[#dfe2e7] bg-white p-4"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event name")}<input className={INPUT} required maxLength={180} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={__studioT("e.g. Wedding")} />
            </label></div>{!block&&!initial&&form.kind==="event"&&<section className="overflow-hidden rounded-md border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT("Event details")}</h3><div className="space-y-3 p-4"><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event type")}<select className={INPUT} value={knownEventType ? form.eventType : "custom"} onChange={(event) => setForm({ ...form, eventType: event.target.value === "custom" ? "Custom" : event.target.value })}>
                  {eventTypeOptions.map(([value, label]) => <option value={value} key={value}>{__studioT(label)}</option>)}
                  <option value="custom">{__studioT("Custom type…")}</option>
                </select>
                {!knownEventType && <input className={INPUT} value={form.eventType} onChange={(event) => setForm({ ...form, eventType: event.target.value })} placeholder={__studioT("Enter a custom event type")} />}
              </label><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event price")} ({form.currency})<input type="number" min={0} max={100000000} step="0.01" className={INPUT} value={form.amount} onChange={event=>setForm(current=>({...current,amount:Math.max(0,Number(event.target.value)||0)}))}/></label></div></div></section>}<section className="overflow-hidden rounded-md border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT(form.kind==="booking"?"Appointment date and time":"Event date and time")}</h3><div className="space-y-3 p-4"><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Starts")}<input type="datetime-local" required className={INPUT} value={form.startAt} onChange={(event) => {const value=event.target.value;setForm(current=>{const before=new Date(current.startAt).getTime(),after=new Date(value).getTime(),end=new Date(current.endAt).getTime();const duration=Number.isFinite(end-before)&&end>before?end-before:3600000;return {...current,startAt:value,endAt:Number.isFinite(after)?dateValue(new Date(after+duration).toISOString()):current.endAt};});}} />
              </label>
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Ends")}<input type="datetime-local" required className={INPUT} value={form.endAt} onChange={(event) => setForm({ ...form, endAt: event.target.value })} />
              </label></div>{!block&&form.kind==="event"&&<label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Booking date")}<input type="date" className={INPUT} value={form.studioDetails.bookingDate||""} onChange={e=>setForm(current=>({...current,studioDetails:{...current.studioDetails,bookingDate:e.target.value}}))}/></label>}</div></section>{!block&&(Boolean(initial)||form.kind==="booking")&&<section className="overflow-hidden rounded-md border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT("Event details")}</h3><div className="space-y-3 p-4"><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event type")}<select className={INPUT} value={knownEventType ? form.eventType : "custom"} onChange={(event) => setForm({ ...form, eventType: event.target.value === "custom" ? "Custom" : event.target.value })}>
                  {eventTypeOptions.map(([value, label]) => <option value={value} key={value}>{__studioT(label)}</option>)}
                  <option value="custom">{__studioT("Custom type…")}</option>
                </select>
                {!knownEventType && <input className={INPUT} value={form.eventType} onChange={(event) => setForm({ ...form, eventType: event.target.value })} placeholder={__studioT("Enter a custom event type")} />}
              </label>{form.kind==="event"?(<label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event price")} ({form.currency})<input type="number" min={0} max={100000000} step="0.01" className={INPUT} value={form.amount} onChange={event=>setForm(current=>({...current,amount:Math.max(0,Number(event.target.value)||0)}))}/></label>):(<label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Intended event date")}<input type="date" className={INPUT} value={form.studioDetails.intendedEventDate||""} onChange={e=>setForm(current=>({...current,studioDetails:{...current.studioDetails,intendedEventDate:e.target.value}}))}/></label>)}</div>{form.kind==="booking"&&<label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Intended event period")}<input type="text" className={INPUT} value={form.studioDetails.intendedPeriod||""} onChange={e=>setForm(current=>({...current,studioDetails:{...current.studioDetails,intendedPeriod:e.target.value}}))}/></label>}</div></section>}{!block&&<>{initial&&form.kind==="event"&&<button type="button" onClick={()=>setTab("activities")} className="flex w-full items-center justify-between gap-3 rounded border border-[#dfe2e7] bg-white p-3 text-left text-xs font-semibold"><span><Clock3 className="mr-2 inline size-4"/>{__studioT("Activities")}: {form.studioDetails.activities?.length||0}</span><span aria-hidden="true">›</span></button>}<section className="overflow-hidden rounded-md border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT("Previous client visit")}</h3><div className="space-y-3 p-4"><StudioPreviousVisitPicker value={form.relatedEventId} currentId={initial?._id} contactId={form.contactId} initialOptions={previousEvents} onChange={relatedEventId=>setForm(current=>({...current,relatedEventId}))}/></div></section><section className="overflow-hidden rounded-md border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT("Client / contact")}</h3><div className="space-y-3 p-4"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Client / contact")}<select className={INPUT} value={form.contactId} onChange={(event) => {
                  const contact = contacts.find((item) => item._id === event.target.value);
                  setForm({ ...form, contactId: event.target.value, clientName: contact?.title || "", clientEmail: contact?.email || "", clientPhone: contact?.phone || "" });
                }}>
                  <option value="">{__studioT("No linked contact")}</option>{[...contacts,...(savedContact&&!contacts.some(c=>c._id===savedContact._id)?[savedContact]:[])].map((contact) => <option key={contact._id} value={contact._id}>{contact.title}{contact.email ? " · " + contact.email : ""}</option>)}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Client name")}<input className={INPUT} value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
                </label>
                <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Client email")}<input className={INPUT} type="email" value={form.clientEmail} onChange={(event) => setForm({ ...form, clientEmail: event.target.value })} />
                </label>
              </div>
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Client phone")}<input className={INPUT} value={form.clientPhone} onChange={(event) => setForm({ ...form, clientPhone: event.target.value })} />
              </label></div></section><StudioEventMainFields details={form.studioDetails} onChange={studioDetails=>setForm(current=>({...current,studioDetails}))} appointment={form.kind==="booking"} eventType={form.eventType} includeLocations={!initial} includeScheduleFields={false}/></>}<details className="rounded-md border border-[#dfe2e7] bg-white"><summary className="cursor-pointer px-4 py-3 text-xs font-semibold">{__studioT("Additional booking settings")}</summary><div className="space-y-4 border-t p-4"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event period")}<select className={INPUT} value={form.eventPeriod} onChange={(event) => setForm({ ...form, eventPeriod: event.target.value, allDay: event.target.value === "full-day" })}>
                  <option value="full-day">{__studioT("Full day")}</option><option value="morning">{__studioT("Morning")}</option><option value="afternoon">{__studioT("Afternoon")}</option><option value="evening">{__studioT("Evening")}</option><option value="custom">{__studioT("Custom time")}</option>
                </select>
              </label><label className="flex items-center gap-2 text-xs font-medium text-[#696372]"><input type="checkbox" checked={form.allDay} onChange={(event) => setForm({ ...form, allDay: event.target.checked, eventPeriod: event.target.checked ? "full-day" : "custom" })} />{__studioT("All-day event")}</label>{!block&&<><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Activity")}<select className={INPUT} value={form.activity} onChange={(event) => setForm({ ...form, activity: event.target.value })}>
                    <option value="">{__studioT("Select activity")}</option><option value="Preparation">{__studioT("Preparation")}</option><option value="Ceremony">{__studioT("Ceremony")}</option><option value="Reception">{__studioT("Reception")}</option><option value="Photo session">{__studioT("Photo session")}</option><option value="Consultation">{__studioT("Consultation")}</option><option value="Editing">{__studioT("Editing")}</option><option value="Delivery">{__studioT("Delivery")}</option><option value="Other">{__studioT("Other")}</option>
                  </select>
                </label>
                <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Session type")}<select className={INPUT} value={form.serviceId} onChange={(event) => { const service = services.find((item) => item._id === event.target.value); setForm({ ...form, serviceId: event.target.value, serviceName: service?.name || "" }); }}>
                    <option value="">{__studioT("Unassigned")}</option>{services.map((service) => <option key={service._id} value={service._id}>{service.name}</option>)}
                  </select>
                </label></div><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Link to project")}<select className={INPUT} value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value })}>
                    <option value="">{__studioT("No linked project")}</option>{projects.map((project) => <option key={project._id} value={project._id}>{project.title}</option>)}
                  </select>
                </label><label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Location")}<input className={INPUT} value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder={__studioT("Event venue or address")} />
              </label>
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Description")}<textarea rows={4} maxLength={2000} className="w-full border border-[#e7e5eb] bg-white p-3 text-sm outline-none focus:border-[#6337d8]" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder={__studioT("Describe the event and what needs to happen…")} />
              </label></>}</div></details></div>
        )}

        {tab==="people"&&<StudioPreviousVisitPicker value={form.relatedEventId} currentId={initial?._id} contactId={form.contactId} initialOptions={previousEvents} onChange={relatedEventId=>setForm(current=>({...current,relatedEventId}))}/>}
        {(tab==="people"||tab==="locations")&&<StudioEventMainFields details={form.studioDetails} onChange={studioDetails=>setForm(current=>({...current,studioDetails}))} appointment={form.kind==="booking"} eventType={form.eventType} section={tab}/>}
        {tab === "activities" && <StudioEventActivities details={form.studioDetails} onChange={studioDetails=>setForm(current=>({...current,studioDetails}))}/>}
        {tab === "tasks" && <StudioEventTasks eventId={initial?._id} projectId={form.projectId} services={services} coworkers={team} eventStart={initial?.startAt||form.startAt} onCoworkerSaved={person=>setTeam(current=>current.some(c=>c._id===person._id)?current.map(c=>c._id===person._id?person:c):[...current,person])}/>}

        {tab==="history"&&initial&&<section className="overflow-hidden rounded border border-[#dfe2e7] bg-white"><h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{__studioT("Event history")}</h3><div className="divide-y">{(initial.history||[]).slice().reverse().map(row=><div key={row.id} className="px-4 py-3"><div className="flex flex-wrap justify-between gap-2 text-xs"><strong>{__studioT(row.action==="created"?"Event created":"Event updated")}</strong><time dateTime={row.at} className="text-[#68727e]">{new Date(row.at).toLocaleString(__studioLocale)}</time></div>{row.previousStatus&&<p className="mt-2 text-xs">{__studioT(row.previousStatus.replaceAll("-"," "))} → {__studioT((row.status||"").replaceAll("-"," "))}</p>}{row.fields.length>0&&<p className="mt-2 text-xs text-[#68727e]">{row.fields.map(field=>__studioT(field)).join(" · ")}</p>}</div>)}{!initial.history?.length&&<p className="p-4 text-xs text-[#68727e]">{__studioT("No recorded changes yet.")}{initial.createdAt&&" · "+new Date(initial.createdAt).toLocaleString(__studioLocale)}</p>}</div></section>}
        {tab === "notes" && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[#292532]">{__studioT("Private event notes")}</h3>
            <p className="text-xs leading-5 text-[#8a8491]">{__studioT("These notes are stored with the event and are not included in collaborator emails.")}</p>
            <textarea rows={4} maxLength={2000} className="w-full border border-[#e7e5eb] bg-white p-4 text-sm leading-6 outline-none focus:border-[#6337d8]" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder={__studioT("Add private notes, reminders or instructions…")} />
            {!block&&<StudioEventNotes details={form.studioDetails} onChange={studioDetails=>setForm(current=>({...current,studioDetails}))}/>}
          </div>
        )}

        {tab === "collaborators" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold text-[#292532]">{__studioT("Assigned collaborators")}</h3><p className="mt-1 text-xs text-[#898391]">{__studioT("Select collaborators, add phone numbers and agree an optional payment. Invitations are sent when you save the event.")}</p></div><button type="button" className={OUT} onClick={()=>setAddColleague(v=>!v)}><Plus className="size-4"/>{__studioT("Add collaborator")}</button></div>
            {addColleague&&<div className="space-y-3 border border-[#eeeaf1] bg-[#faf9fc] p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium">{__studioT("Name *")}<input className={INPUT} placeholder={__studioT("Full name")} value={colleagueForm.name} onChange={e=>setColleagueForm({...colleagueForm,name:e.target.value})}/></label>
                <label className="space-y-1 text-xs font-medium">{__studioT("Email *")}<input className={INPUT} placeholder={__studioT("Email address")} type="email" value={colleagueForm.email} onChange={e=>setColleagueForm({...colleagueForm,email:e.target.value})}/></label>
                <label className="space-y-1 text-xs font-medium">{__studioT("Phone (optional)")}<input className={INPUT} type="tel" maxLength={60} placeholder="+880..." value={colleagueForm.phone} onChange={e=>setColleagueForm({...colleagueForm,phone:e.target.value})}/></label>
                <label className="space-y-1 text-xs font-medium">{__studioT("Role")}<input className={INPUT} placeholder={__studioT("Photographer")} value={colleagueForm.role} onChange={e=>setColleagueForm({...colleagueForm,role:e.target.value})}/></label>
                <label className="space-y-1 text-xs font-medium">{__studioT("Agreed payment (optional) - ")}{form.currency}<input className={INPUT} type="number" min="0" max="100000000" step="0.01" placeholder={__studioT("No agreed payment")} value={colleagueForm.payment} onChange={e=>setColleagueForm({...colleagueForm,payment:e.target.value})}/></label>
              </div>
              <div className="flex justify-end gap-2"><button type="button" className={OUT} onClick={()=>setAddColleague(false)}>{__studioT("Cancel")}</button><button type="button" className={BTN} disabled={!colleagueForm.name.trim()||!colleagueForm.email.trim()||addingColleague} onClick={()=>void createColleague()}>{addingColleague?__studioT("Adding..."):__studioT("Add collaborator")}</button></div>
            </div>}
            {team.filter((person) => person.active || form.coworkerIds.includes(person._id)).length
              ? <div className="grid gap-2 sm:grid-cols-2">{team.filter((person) => person.active || form.coworkerIds.includes(person._id)).map((person) =>
                <div key={person._id} className="min-w-0 border border-[#eeeaf1] p-3 text-xs"><label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={form.coworkerIds.includes(person._id)} onChange={(event) => {
                    const coworkerIds = event.target.checked
                      ? [...form.coworkerIds, person._id]
                      : form.coworkerIds.filter((id) => id !== person._id);
                    setForm({
                      ...form,
                      coworkerIds,
                      collaboratorPayments: event.target.checked
                        ? form.collaboratorPayments
                        : form.collaboratorPayments.filter((payment) => payment.coworkerId !== person._id),
                    });
                  }} />
                  <span className="min-w-0">
                    <strong className="block truncate text-[#302b38]">{person.name}</strong>
                    <span className="text-[#999]">{person.role || __studioT("Team member")}{person.email ? " · " + person.email : ""}{person.active ? "" : __studioT(" · Inactive")}</span>
                    {person.platformMember
                      ? <span className="mt-1 block text-[10px] font-semibold text-[#167f83]">{__studioT("Gallerista account")}</span>
                      : <span className="mt-1 block text-[10px] text-[#898391]">{__studioT("Email-only collaborator")}</span>}
                    {(() => {
                      const invitation = invitationStatuses.find((status) => status.coworkerId === person._id);
                      if (!invitation) return null;
                      const statusLabel = invitation.status === "pending"
                        ? invitation.recipientType === "member" ? "Awaiting acceptance" : "Invitation pending"
                        : invitation.status === "accepted" ? "Accepted"
                        : invitation.status === "declined" ? "Declined"
                        : invitation.status === "sent" ? "Email sent — external collaborator"
                        : invitation.status === "failed" ? "Email delivery failed" : invitation.status;
                      return <span className="mt-1 block text-[10px] font-semibold text-[#6337d8]">
                        {invitation.recipientEmail} · {__studioT(statusLabel)}
                        {invitation.recipientType === "member" && invitation.emailStatus === "failed" ? __studioT(" · Invitation email failed") : ""}
                        {invitation.emailError ? " · " + invitation.emailError : ""}
                      </span>;
                    })()}
                    {person.email && !invitationStatuses.some((status) => status.coworkerId === person._id) && <span className="mt-1 block text-[10px] text-[#898391]">{__studioT("Invitation email will be sent when you save")}</span>}
                  </span>
                </label>
                {form.coworkerIds.includes(person._id)&&<div className="mt-3 space-y-3 border-t border-[#eeeaf1] pt-3">
                  <label className="block text-[11px] font-medium text-[#514b59]">{__studioT("Phone number (optional)")}<span className="mt-1 flex items-center gap-2"><input className={INPUT+" min-w-0"} type="tel" aria-label={"Phone for "+person.name} maxLength={60} placeholder={__studioT("Add phone number")} value={phoneDrafts[person._id]??person.phone??""} onChange={e=>setPhoneDrafts(current=>({...current,[person._id]:e.target.value}))}/>
                    {phoneDrafts[person._id]!==undefined&&<button type="button" className={OUT+" shrink-0"} disabled={savingPhoneId!==null} onClick={()=>void saveCollaboratorPhone(person._id)}>{savingPhoneId===person._id?__studioT("Saving..."):__studioT("Save")}</button>}</span>
                  </label>
                  <label className="block text-[11px] font-medium text-[#514b59]">{__studioT("Agreed payment (optional)")}<span className="mt-1 flex items-center gap-2"><span className="text-[#898391]">{form.currency}</span><input aria-label={"Payment for "+person.name} className={INPUT} type="number" min="0" max="100000000" step="0.01" placeholder={__studioT("No payment")} value={form.collaboratorPayments.find(payment=>payment.coworkerId===person._id)?.amount??""} onChange={e=>updateCollaboratorPayment(person._id,e.target.value)}/></span>
                </label></div>}
                </div>)}</div>
              : <p className="border border-dashed border-[#e8e4ed] p-5 text-center text-xs text-[#999]">{__studioT("No colleagues assigned yet. Use Add collaborator to get started.")}</p>}
            {form.coworkerIds.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 border border-[#eeeaf1] bg-[#faf9fc] p-3 text-xs">
              <span>{__studioT("Total agreed payments: ")}<strong>{money(form.collaboratorPayments.filter(p=>form.coworkerIds.includes(p.coworkerId)).reduce((sum,p)=>sum+p.amount,0),form.currency)}</strong></span>
              <button type="button" className="font-semibold text-[#6337d8] hover:underline" onClick={()=>setTab("finance")}>{__studioT("View financials")}</button>
            </div>}
            <div className="grid gap-4 border-t border-[#eeeaf1] pt-4 sm:grid-cols-2">
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Gallerista member invitation template")}<select className={INPUT} value={form.collaboratorMemberTemplateId} onChange={(event) => setForm({ ...form, collaboratorMemberTemplateId: event.target.value })}>
                  <option value="">{__studioT("Use account default")}{defaultMemberTemplate ? " · " + defaultMemberTemplate.title : __studioT(" · built-in email")}</option>
                  {collaboratorMemberTemplates.map((template) => <option key={template._id} value={template._id}>{template.title}</option>)}
                </select>
              </label>
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("External collaborator email template")}<select className={INPUT} value={form.collaboratorExternalTemplateId} onChange={(event) => setForm({ ...form, collaboratorExternalTemplateId: event.target.value })}>
                  <option value="">{__studioT("Use account default")}{defaultExternalTemplate ? " · " + defaultExternalTemplate.title : __studioT(" · built-in email")}</option>
                  {collaboratorExternalTemplates.map((template) => <option key={template._id} value={template._id}>{template.title}</option>)}
                </select>
              </label>
            </div>
            <p className="text-[11px] leading-5 text-[#898391]">{__studioT("Gallerista members receive a dashboard invitation button and must accept. External collaborators receive an email without a dashboard link or button. Events use your account default unless you choose another template. You can create and edit your default emails in Studio Manager / Templates.")}</p>

          </section>
        )}

        {tab === "documents" && initial && (
          <section className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-[#292532]">{__studioT("Client documents for this event")}</h3>
              <p className="mt-1 text-xs leading-5 text-[#898391]">{__studioT("Create an invoice, contract, quote or questionnaire from a reusable template. Documents and emails can be linked to this event and sent to its client.")}</p>
            </div>
            <div className="grid gap-3 border border-[#e8e4ed] bg-[#faf9fc] p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Document template")}<select className={INPUT} value={selectedDocumentTemplateId} onChange={(event) => setSelectedDocumentTemplateId(event.target.value)}>
                  <option value="">{__studioT("Choose a reusable template")}</option>
                  {documentTemplates.map((template) => <option key={template._id} value={template._id}>
                    {template.title} · {template.type.charAt(0).toUpperCase() + template.type.slice(1)}
                  </option>)}
                </select>
              </label>
              <div className="flex items-end">
                <button type="button" className={BTN} disabled={!selectedDocumentTemplateId || creatingFromTemplate} onClick={() => void createAndSendEventDocument()}>
                  {creatingFromTemplate ? __studioT("Creating & sending…") : __studioT("Create & send")}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-[#898391]">{__studioT("Client: ")}{form.clientName || __studioT("Not selected")}{form.clientEmail ? " · " + form.clientEmail : ""}{__studioT(". If no client email is available, add one in Details before sending.")}</p>
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#514b59]">{__studioT("Documents and emails linked to this event")}</h4>
              {linkedDocuments.length ? linkedDocuments.map((document) => (
                <div key={document._id} className="flex flex-wrap items-center justify-between gap-3 border border-[#eeeaf1] px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#302b38]">{document.title}</p>
                    <p className="mt-1 text-[11px] text-[#898391]">{document.kind === "invoices" ? __studioT("Invoice") : document.kind === "messages" ? __studioT("Email") : document.type} · {document.email || form.clientEmail || __studioT("No recipient email")}</p>
                  </div>
                  <div className="text-right">
                    <span className={"inline-flex px-2.5 py-1 text-[10px] font-semibold " + (document.status === "sent" || document.status === "paid" || document.status === "completed" ? "bg-[#e8f6ef] text-[#16764a]" : "bg-[#f3effb] text-[#6337d8]")}>{__studioT(document.status)}</span>
                    <p className="mt-1 text-[10px] text-[#999]">{new Date(document.createdAt).toLocaleDateString(__studioLocale)}</p>
                  </div>
                </div>
              )) : <p className="border border-dashed border-[#e8e4ed] p-5 text-center text-xs text-[#999]">{__studioT("No invoices, documents or emails have been linked to this event yet.")}</p>}
            </div>
          </section>
        )}

        {tab === "participants" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-[#292532]">{__studioT("Event participants")}</h3><p className="mt-1 text-xs text-[#898391]">{__studioT("Add guests, family members or other people involved in the event.")}</p></div><button type="button" className={OUT} onClick={() => setForm((current) => ({ ...current, participants: [...current.participants, { name: "", email: "", phone: "", role: "Guest" }] }))}><Plus className="size-4" />{__studioT("Add participant")}</button></div>
            {form.participants.length ? <div className="space-y-3">{form.participants.map((person, index) => <div key={index} className="grid gap-2 border border-[#eeeaf1] p-3 sm:grid-cols-2">
              <input className={INPUT} placeholder={__studioT("Participant name *")} value={person.name} onChange={(event) => updateParticipant(index, "name", event.target.value)} />
              <input className={INPUT} placeholder={__studioT("Email")} type="email" value={person.email} onChange={(event) => updateParticipant(index, "email", event.target.value)} />
              <input className={INPUT} placeholder={__studioT("Phone")} value={person.phone || ""} onChange={(event) => updateParticipant(index, "phone", event.target.value)} />
              <div className="flex gap-2"><input className={INPUT} placeholder={__studioT("Role (e.g. Guest)")} value={person.role || ""} onChange={(event) => updateParticipant(index, "role", event.target.value)} /><button type="button" aria-label={__studioT("Remove participant")} className="grid size-11 shrink-0 place-items-center border border-[#eeeaf1] text-[#a29ba8] hover:text-red-600" onClick={() => setForm((current) => ({ ...current, participants: current.participants.filter((_, itemIndex) => itemIndex !== index) }))}><Trash2 className="size-4" /></button></div>
            </div>)}</div> : <p className="border border-dashed border-[#e8e4ed] p-8 text-center text-xs text-[#999]">{__studioT("No participants added yet.")}</p>}
          </section>
        )}

        {tab === "finance" && (
          <section className="space-y-5">
            <div><h3 className="text-sm font-semibold text-[#292532]">{__studioT("Event finances")}</h3><p className="mt-1 text-xs text-[#898391]">{__studioT("Track the event amount, client payments and agreed collaborator costs. This is event-level tracking, separate from invoice transactions.")}</p></div>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_130px]">
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Event amount")}<input className={INPUT} type="number" min="0" step="0.01" value={form.amount} onChange={(event) => { const amount = Math.max(0, Number(event.target.value) || 0); setForm({ ...form, amount, depositAmount: Math.min(form.depositAmount, amount) }); }} />
              </label>
              <label className="block space-y-2 text-xs font-semibold text-[#514b59]">{__studioT("Currency")}<select className={INPUT} value={form.currency} disabled={Boolean(initial?.clientPayments?.length)||legacyPaid>0||Boolean(clientPayments?.length)} onChange={(event) => setForm({ ...form, currency: event.target.value })}>{Array.from(new Set([form.currency,"EUR", "USD", "GBP", "BDT", "SGD", "INR"])).map((currency) => <option key={currency}>{currency}</option>)}</select>
              </label>
            </div>
            <StudioEventPayments payments={clientPayments} onChange={setClientPayments} amount={form.amount} currency={form.currency} legacyPaid={legacyPaid}/>
            {form.coworkerIds.length>0&&<div className="space-y-3 border border-[#eeeaf1] p-4">
              <div className="flex items-center justify-between gap-3"><h4 className="text-xs font-semibold">{__studioT("Collaborator costs")}</h4><button type="button" className="text-xs font-medium text-[#6337d8] hover:underline" onClick={()=>setTab("collaborators")}>{__studioT("Edit collaborator details")}</button></div>
              {team.filter(person=>form.coworkerIds.includes(person._id)).map(person=><label key={person._id} className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate">{person.name}</span><span className="flex w-44 shrink-0 items-center gap-2"><span className="text-[#999]">{form.currency}</span><input className={INPUT+" min-w-0"} aria-label={"Agreed payment for "+person.name} type="number" min="0" max="100000000" step="0.01" placeholder={__studioT("Optional")} value={form.collaboratorPayments.find(p=>p.coworkerId===person._id)?.amount??""} onChange={e=>updateCollaboratorPayment(person._id,e.target.value)}/></span></label>)}
              <div className="flex justify-between border-t border-[#eeeaf1] pt-3 text-xs font-semibold"><span>{__studioT("Total agreed collaborator costs")}</span><span>{money(form.collaboratorPayments.filter(p=>form.coworkerIds.includes(p.coworkerId)).reduce((sum,p)=>sum+p.amount,0),form.currency)}</span></div>
              <p className="text-[11px] text-[#898391]">{__studioT("Agreed amounts only; this does not transfer money or mark it as paid.")}</p>
            </div>}
          </section>
        )}

        {duplicateMatches&&<div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={__studioT("Existing client found")}><section className="w-full max-w-lg overflow-hidden rounded-md bg-white shadow-2xl"><header className="bg-[#19232e] px-4 py-3 text-sm font-semibold text-white"><Users className="mr-2 inline size-4 text-[#e3a245]"/>{__studioT("Existing client found")}</header><div className="space-y-3 p-4"><p className="text-sm">{__studioT("The email or phone you entered already belongs to a client. Link this event to an existing client?")}</p><div className="max-h-[40vh] divide-y overflow-y-auto rounded border">{duplicateMatches.map(contact=><div key={contact._id} className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-[#6337d8] p-3"><div className="min-w-0"><p className="text-sm font-semibold">{contact.title}</p><p className="break-all text-xs text-[#68727e]">{[contact.email,contact.phone].filter(Boolean).join(" · ")}</p>{contact.matchSummary&&<div className="mt-2 space-y-1 text-xs text-[#68727e]"><p>{__studioT("Previous events")}: {contact.matchSummary.eventCount}</p>{contact.matchSummary.lastEventAt&&<p>{__studioT("Latest event")}: {when(contact.matchSummary.lastEventAt)} · {__studioT(eventTypeLabel(contact.matchSummary.lastEventType))}</p>}<p className="font-semibold text-[#6337d8]">{[contact.matchSummary.email?__studioT("Same email"):"",contact.matchSummary.phone?__studioT("Same phone"):""].filter(Boolean).join(" · ")}</p></div>}</div><button type="button" className={OUT+" h-8 text-xs"} onClick={()=>finishDuplicate(contact._id)}>{__studioT("Use this client")}</button></div>)}</div><p className="text-xs text-[#68727e]">{__studioT("The person details you entered will not change. You can also create a separate client.")}</p></div><footer className="flex justify-end gap-2 border-t p-3"><button type="button" className={OUT} onClick={()=>finishDuplicate(null)}>{__studioT("Return")}</button><button type="button" className="rounded bg-[#19232e] px-4 py-2 text-xs font-semibold text-white" onClick={()=>finishDuplicate("new")}>{__studioT("Create new")}</button></footer></section></div>}
        {error && <p className="bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{__studioT(error)}</p>}
        {confirmDelete && <div className="flex flex-wrap items-center justify-between gap-3 border border-red-100 bg-red-50 px-4 py-3">
          <p className="text-xs font-medium text-red-700">{__studioT("Delete this event permanently?")}</p>
          <div className="flex gap-2"><button type="button" className={OUT} onClick={() => setConfirmDelete(false)}>{__studioT("Keep Event")}</button><button type="button" className="inline-flex h-10 items-center gap-2 bg-red-600 px-4 text-xs font-semibold text-white disabled:opacity-50" disabled={deleting} onClick={() => void deleteEvent()}>{deleting ? __studioT("Deleting…") : __studioT("Delete Event")}</button></div>
        </div>}
        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e1e4e8] bg-white px-4 py-3 shadow-[0_-3px_12px_rgba(0,0,0,0.04)] sm:-mx-6 sm:-mb-6 sm:px-6">
          <div className="flex flex-wrap gap-2">
            {initial && !block && <button type="button" className={OUT} disabled={notifying || saving || dirty} onClick={() => void notifyCollaborators()}><Bell className="size-4" />{notifying ? __studioT("Sending…") : __studioT("Notify Collaborators")}</button>}
            {initial && !block && <button type="button" className="inline-flex h-10 items-center gap-2 px-3 text-xs font-semibold text-red-600 hover:bg-red-50" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" />{__studioT("Delete")}</button>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {initial&&!dirty&&<span className="text-[10px] text-[#68727e]">{__studioT("No changes to save")}</span>}
            <button type="button" className={OUT} onClick={async()=>{if(!dirty||await confirmAction("Discard unsaved changes?",__studioT))onClose();}}>{__studioT("Return")}</button>
            {initial && !block && form.status !== "completed" && <button type="button" className={OUT} disabled={completing || saving || dirty} onClick={() => void completeEvent()}>{completing ? __studioT("Completing…") : __studioT("Mark Complete")}</button>}
            <button type="submit" className={BTN} disabled={saving || completing || deleting || addingColleague || savingPhoneId!==null || Boolean(initial&&!dirty)}>{saving ? __studioT("Saving…") : block ? __studioT("Save Block") : form.kind === "booking" ? __studioT("Save Appointment") : __studioT("Save Event")}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
