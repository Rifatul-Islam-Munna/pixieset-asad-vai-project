"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiBaseUrl } from "@/lib/api-base-url";
import { BackendRequestError, fetchBackendJson } from "@/lib/backend-request";

export type StudioKind = "contacts" | "projects" | "todos" | "invoices" | "payment-links" |
  "transactions" | "documents" | "templates" | "forms" | "messages" | "discounts" | "settings" | "communications" | "venues";

export type StudioRecord = {
  assignmentNotification?: {sent:boolean};
  matchSummary?:{email:boolean;phone:boolean;eventCount:number;lastEventAt?:string;lastEventType?:string};
  _id: string;
  kind: StudioKind;
  title: string;
  status: string;
  type: string;
  email: string;
  phone: string;
  contactId: string;
  projectId: string;
  description: string;
  currency: string;
  amount: number;
  date?: string;
  dueDate?: string;
  archived: boolean;
  token?: string;
  // Studio records contain intentionally heterogeneous MongoDB Mixed details.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};

export type StudioOverview = {
  counts: Record<string, number>;
  revenue: number;
  recentProjects: StudioRecord[];
  recentInvoices: StudioRecord[];
  recentMessages: StudioRecord[];
};

export type StudioList = { items: StudioRecord[]; total: number; page: number; limit: number };
export type StudioProjectPayment = { projectId: string; currency: string; amount: number };
export type StudioFinancialReport = {
  currencies: Array<{
    currency:string; paid:number; unpaid:number; overdue:number; paidCount:number;
    invoiceCount:number; monthly:Array<{month:string;amount:number}>;
  }>;
  recentTransactions: StudioRecord[];
};

export type StudioSessionType = {
  _id: string; name: string; description: string; durationMinutes: number;
  price: number; currency: string; location: string; coworkerIds: string[]; active: boolean;
  status?: "draft" | "published";
  sessionColor?: string;
  timezone?: string;
  createProjectOnBooking?: boolean;
  projectStage?: string;
  projectType?: string;
  sessionStyle?: "full" | "mini";
  coverImageUrl?: string;
  bookingVisibility?: "public" | "private";
  availability?: Array<{ day: number; enabled: boolean; start: string; end: string }>;
  sessionDates?: Array<{ date: string; start: string; end: string }>;
  intakeFields?: Array<{ name: string; label: string; type: string; required: boolean; options?: string }>;
  paymentPolicy?: "none" | "manual";
  bookingRules?: { minNoticeHours?: number; maxAdvanceDays?: number; slotIntervalMinutes?: number; autoConfirm?: boolean };
  confirmationMessage?: string;
};
export type StudioCoworker = { _id: string; name: string; email: string; phone?: string; role: string; active: boolean; platformMember?: boolean };
export type StudioCollaborationStatus = {
  coworkerId: string; recipientName: string; recipientEmail: string;
  recipientType: "member" | "external";
  status: "pending" | "accepted" | "declined" | "sent" | "failed";
  emailStatus: "pending" | "sent" | "failed"; emailError?: string;
};
export type StudioCollaborationInvitation = {
  _id: string; eventId: string; eventTitle: string; eventType?: string; ownerName: string;
  startAt: string; endAt: string; location: string; description?: string; invitedAt: string;
};
export type StudioEventParticipant = { name: string; email: string; phone?: string; role?: string };
export type StudioCollaboratorPayment = { coworkerId: string; amount: number; currency: string };
export type StudioEventPerson = { id?:string; contactId?:string; role:string; firstName:string; lastName:string; mobile:string; phone:string; email:string; address:string; number:string; postcode:string; city:string };
export type StudioEventLocation = { venueId?:string; role:string; name:string; address:string; city:string; area:string; mapsUrl?:string };
export type StudioEventNote = { id:string; text:string; createdAt:string };
export type StudioEventActivity = { durationMinutes?:number; timezone?:string; kind: "pre-wedding" | "next-day"; date: string; time: string; status: "planned" | "completed"; notes: string };
export type StudioEventDetails = { sourceCommunicationId?:string; intendedPeriod?:string; activities?: StudioEventActivity[]; bookingDate:string; intendedEventDate:string; contactMethod:string; meetingMethod:string; additionalInformation:string; people:StudioEventPerson[]; locations:StudioEventLocation[]; notes:StudioEventNote[] };
export type StudioClientPayment = { id:string; amount:number; date:string; status:"pending"|"paid"|"cancelled"; method:string; note:string; openingBalance?:boolean };
export type StudioWorkflowOptions = { contactMethods:string[]; meetingMethods:string[];taskRoles:string[] };
export type StudioCalendarActivity = { id:string; eventId:string; kind:'pre-wedding'|'next-day'; title:string; date:string; startAt:string; endAt:string; allDay:boolean; status:'planned'|'completed'; timezone:string };
export type StudioEventHistory = {id:string;at:string;action:'created'|'updated';fields:string[];previousStatus?:string;status?:string};
export type StudioSession = {
  history?: StudioEventHistory[]; createdAt?:string;
  updatedAt?:string; isBlock?:boolean; studioDetails?: StudioEventDetails; clientPayments?: StudioClientPayment[]; sourceAppointmentId?: string; convertedEventId?: string; taskProgress?: { total:number; done:number };
  _id: string; title: string; kind: "booking" | "event"; eventType?: string; coworkerIds?: string[];
  collaboratorPayments?: StudioCollaboratorPayment[];
  description?: string; eventPeriod?: string; activity?: string; amount?: number; currency?: string;
  paymentStatus?: "unpaid" | "deposit" | "paid"; depositAmount?: number; participants?: StudioEventParticipant[];
  contactId?: string; projectId?: string; relatedEventId?: string;
  shared?: boolean; sharedBy?: string; sharedColor?: string; invitationId?: string;
  collaboratorMemberTemplateId?: string; collaboratorExternalTemplateId?: string;
  collaboratorStatuses?: StudioCollaborationStatus[];
  status: "pending" | "awaiting-client" | "confirmed" | "in-progress" | "completed" | "cancelled";
  startAt: string; endAt: string; allDay: boolean; location: string; notes: string;
  clientName: string; clientEmail: string; clientPhone: string;
  serviceId: string; serviceName: string; source: string;
};
export type StudioBookings = {
  services: StudioSessionType[];
  coworkers: StudioCoworker[];
  shareLinks?: Array<{
    _id: string; url: string; serviceId: string; serviceName: string; contactId?: string;
    recipientName: string; recipientEmail: string; expiresAt: string; bookingEventId?: string;
  }>;
  events: StudioSession[];
  calendarActivities?:StudioCalendarActivity[];
  invitations?: StudioCollaborationInvitation[];
  templates?: StudioRecord[];
  settings: {
    enabled: boolean; timezone: string; minNoticeHours: number; maxAdvanceDays: number;
    slotIntervalMinutes: number; autoConfirm: boolean; confirmationMessage: string;
    welcomeMessage?: string; showSocialLinks?: boolean; showWebsite?: boolean;
    showContactEmail?: boolean; showPhoneNumber?: boolean; showBusinessAddress?: boolean;
    businessHours: { day: number; enabled: boolean; start: string; end: string }[];
  };
  owner: {
    name: string; username?: string; avatar?: string; website?: string; email?: string;
    phoneNumber?: string; businessAddress?: string;
    socialLinks?: { instagram?: string; facebook?: string; youtube?: string; linkedin?: string };
  };
  publicIdentifier: string;
};

async function request<T>(path: string, method = "GET", body?: Record<string, unknown>): Promise<T> {
  const accessToken = (await cookies()).get("access_token")?.value;
  if (!accessToken) redirect("/login");
  try {
    const data = await fetchBackendJson<{ data: T }>(apiBaseUrl() + path, {
      method, headers: { access_token: accessToken, "content-type": "application/json" },
      cache: "no-store", ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return data.data;
  } catch (error) {
    if (error instanceof BackendRequestError && error.statusCode === 401) redirect("/login");
    throw error;
  }
}

export type StudioGalleryCollection = {
  _id: string; name: string; status: string; imageCount: number;
  coverImage?: string; eventDate?: string;
};
export type StudioProjectNote = { id:string; text:string; createdAt:string };
export type StudioProjectOverview = {
  project: StudioRecord;
  primaryClient: StudioRecord | null;
  additionalClients: Array<Pick<StudioRecord,"_id"|"title"|"email">>;
  documents: StudioRecord[];
  sessions: StudioSession[];
  messages: StudioRecord[];
  galleries: StudioGalleryCollection[];
  availableGalleries: StudioGalleryCollection[];
  payments: Array<{currency:string;paid:number;upcoming:number;overdue:number}>;
  notes: StudioProjectNote[];
};

export async function studioOverview() { return request<StudioOverview>("/studio/overview"); }
export async function studioList(kind: StudioKind, options: { archived?: string; status?: string; page?: number; limit?: number; search?: string; type?: string; projectId?: string; eventId?: string; sort?: "newest"|"oldest"; taskFilter?: "all"|"important"|"scheduled"|"completed"; from?:string; to?:string } = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== "") query.set(key, String(value));
  return request<StudioList>("/studio/" + kind + (query.size ? "?" + query.toString() : ""));
}
export async function studioDetail(kind: StudioKind, id: string) {
  return request<StudioRecord>("/studio/" + kind + "/" + encodeURIComponent(id));
}
export async function studioShareUrl(kind:"forms"|"invoices"|"documents",id:string){
  return request<{url:string;preview:boolean;status:string}>(
    "/studio/"+kind+"/"+encodeURIComponent(id)+"/share-url",
  );
}
export async function studioCreate(kind: StudioKind, payload: Record<string, unknown>) {
  return request<StudioRecord>("/studio/" + kind, "POST", payload);
}
export async function studioUpdate(kind: StudioKind, id: string, payload: Record<string, unknown>) {
  return request<StudioRecord>("/studio/" + kind + "/" + encodeURIComponent(id), "PATCH", payload);
}
export async function studioDelete(kind: StudioKind, id: string) {
  return request<{ deleted: boolean }>("/studio/" + kind + "/" + encodeURIComponent(id), "DELETE");
}
export async function studioSendInvoice(id: string) {
  return request<{ record: StudioRecord; url: string; emailSent: boolean; messageId?: string; emailLog?: StudioRecord }>("/studio/invoices/" + encodeURIComponent(id) + "/send", "POST");
}
export async function studioUseTemplate(id: string, payload: Record<string, unknown> = {}) {
  return request<StudioRecord>("/studio/templates/" + encodeURIComponent(id) + "/use", "POST", payload);
}
export async function studioProjectPayments() {
  return request<StudioProjectPayment[]>("/studio/projects/payments");
}
export async function studioProjectOverview(id:string) {
  return request<StudioProjectOverview>("/studio/projects/"+encodeURIComponent(id)+"/overview");
}
export async function studioAddProjectNote(id:string,text:string) {
  return request<StudioProjectNote>("/studio/projects/"+encodeURIComponent(id)+"/notes","POST",{text});
}
export async function studioDeleteProjectNote(id:string,noteId:string) {
  return request<{deleted:boolean}>("/studio/projects/"+encodeURIComponent(id)+"/notes/"+encodeURIComponent(noteId),"DELETE");
}
export async function studioLinkProjectGallery(id:string,collectionId:string) {
  return request<StudioGalleryCollection>("/studio/projects/"+encodeURIComponent(id)+"/collections","POST",{collectionId});
}
export async function studioUnlinkProjectGallery(id:string,collectionId:string) {
  return request<{unlinked:boolean}>("/studio/projects/"+encodeURIComponent(id)+"/collections/"+encodeURIComponent(collectionId),"DELETE");
}
export async function studioFinancialReport() {
  return request<StudioFinancialReport>("/studio/reports/summary");
}
export type StudioNotifications={items:Array<{id:string;kind:'message'|'invitation';category:'assignment'|'message'|'invitation';title:string;description:string;eventTitle:string;taskRole:string;startDate?:string;startTime?:string;dueDate?:string;at:string;read:boolean}>;unread:number};
export async function studioGetNotifications(){return request<StudioNotifications>('/studio/notifications');}
export async function studioUpdateNotifications(payload:{action:'read'|'read-all'|'clear-all';id?:string;kind?:'message'|'invitation'}){return request<{updated:boolean}>('/studio/notifications','POST',payload);}
export async function studioMatchContacts(email:string,phone:string) {return request<StudioRecord[]>('/studio/contacts/matches','POST',{email,phone});}
export async function studioNotifyTaskAssignment(id:string) {return request<{sent:boolean;recipient:string;messageId:string}>('/studio/todos/'+encodeURIComponent(id)+'/notify','POST',{});}
export async function studioSendEmail(payload: { contactId?: string; projectId?: string; eventId?: string; email?: string; subject: string; content: string }) {
  return request<StudioRecord>("/studio/messages/send", "POST", payload);
}
export async function studioSendContract(id: string) {
  return request<{ record: StudioRecord; url: string; emailSent: boolean; messageId?: string; emailLog?: StudioRecord }>("/studio/documents/" + encodeURIComponent(id) + "/send", "POST");
}
export async function studioRecordPayment(id: string, method: string, note = "") {
  return request<{ invoice: StudioRecord }>("/studio/invoices/" + encodeURIComponent(id) + "/record-payment", "POST", { method, note });
}

export type StudioSessionList = { items: StudioSession[]; total: number; page: number; limit: number };
export async function studioListBookingEvents(options: { page?: number; limit?: number; search?: string; ids?: string[]; kind?: "booking"|"event"; status?: string; contactId?: string; from?: string; to?: string; workflow?: boolean;previousVisit?:boolean;excludeId?:string } = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (key === 'ids' && Array.isArray(value) && value.length) query.set('ids', value.join(','));
    else if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return request<StudioSessionList>("/bookings/events" + (query.size ? "?" + query.toString() : ""));
}
export async function studioGetBookingEvent(id:string) { return request<StudioSession>("/bookings/events/" + encodeURIComponent(id)); }
export async function studioGetWorkflowOptions() { return request<StudioWorkflowOptions>("/bookings/workflow-options"); }
export async function studioUpdateWorkflowOptions(payload:Partial<StudioWorkflowOptions>) { return request<StudioWorkflowOptions>("/bookings/workflow-options","PATCH",payload); }
export async function studioBookingOverview(range?:{from:string;to:string}) { return request<StudioBookings>("/bookings/overview"+(range?"?"+new URLSearchParams(range).toString():"")); }
export type StudioWorkflowReport = { types:Array<{eventType:string;currency:string;events:number;completed:number;bookedValue:number}>; linkedClients:number; returningClients:number; sources:Array<{method:string;count:number}> };
export async function studioGetWorkflowReport() {return request<StudioWorkflowReport>("/bookings/workflow-report");}
export type StudioYearlyWorkflowReport = StudioWorkflowReport & {
  year: number;
  timezone: string;
  communicationSources?:Array<{method:string;count:number}>;
  statusCounts?:Array<{kind:'event'|'booking';status:string;count:number}>;
  finance?:Array<{currency:string;booked:number;received:number;outstanding:number}>;
  totals: { communications?:number;previousCommunications?:number;convertedCommunications?:number;contacts: number; previousContacts: number; appointments: number; previousAppointments: number; events: number; previousEvents: number; convertedContacts: number; convertedAppointments: number };
  monthly: Array<{ month: number; events: number; previousEvents: number; appointments: number; previousAppointments: number; communications?:number;previousCommunications?:number }>;
  attention: { overduePayments?:Array<{currency:string;amount:number}>;unassignedTasks?:number;undatedEvents?:number;balances: Array<{ currency: string; amount: number }>; unassigned: number; unpriced: number; undatedTasks: number };
};
export async function studioGetYearlyWorkflowReport(year?: number) {
  return request<StudioYearlyWorkflowReport>("/bookings/yearly-workflow-report" + (year === undefined ? "" : "?year=" + encodeURIComponent(String(year))));
}
export async function studioCalendarSync() {
  return request<{ url: string; enabled: boolean; kind: string }>("/studio/calendar-sync");
}
export async function studioRotateCalendarSync() {
  return request<{ url: string; enabled: boolean; kind: string }>("/studio/calendar-sync/rotate", "POST");
}
export async function studioEnableCalendarSync() {
  return request<{ url: string; enabled: boolean; kind: string }>("/studio/calendar-sync/enable", "POST");
}
export async function studioRevokeCalendarSync() {
  return request<{ enabled: boolean }>("/studio/calendar-sync", "DELETE");
}
export async function studioCreateBookingInvite(payload: Record<string, unknown>) {
  return request<{ url: string; emailSent: boolean; emailError?: string; _id: string }>("/bookings/share-links", "POST", payload);
}
export async function studioSendBookingInviteEmail(id: string, frontendOrigin: string) {
  return request<{ emailSent: boolean; emailError?: string; url: string }>(
    "/bookings/share-links/" + encodeURIComponent(id) + "/send", "POST", { frontendOrigin },
  );
}
export async function studioDeleteBookingInvite(id: string) {
  return request<{ deleted: boolean }>("/bookings/share-links/" + encodeURIComponent(id), "DELETE");
}
export async function studioNotifyBookingCoworkers(id: string) {
  return request<{ total: number; sent: number; failed: number; pending: number }>("/bookings/events/" + encodeURIComponent(id) + "/notify-coworkers", "POST", {});
}
export async function studioAcceptBookingCollaboration(id: string) {
  return request<{ accepted: boolean }>("/bookings/collaboration-invitations/" + encodeURIComponent(id) + "/accept", "POST", {});
}
export async function studioDeclineBookingCollaboration(id: string) {
  return request<{ declined: boolean }>("/bookings/collaboration-invitations/" + encodeURIComponent(id) + "/decline", "POST", {});
}
export async function studioCreateBookingCoworker(payload: { name: string; email?: string; phone?: string; role?: string }) {
  return request<StudioCoworker>("/bookings/coworkers", "POST", payload);
}
export async function studioUpdateBookingCoworker(id: string, payload: { phone?: string; name?: string; email?: string; role?: string }) {
  return request<StudioCoworker>("/bookings/coworkers/" + encodeURIComponent(id), "PATCH", payload);
}
export async function studioCreateBookingService(payload: Record<string, unknown>) {
  return request<StudioSessionType>("/bookings/services", "POST", payload);
}
export async function studioUpdateBookingService(id: string, payload: Record<string, unknown>) {
  return request<StudioSessionType>("/bookings/services/" + encodeURIComponent(id), "PATCH", payload);
}
export async function studioDeleteBookingService(id: string) {
  return request<unknown>("/bookings/services/" + encodeURIComponent(id), "DELETE");
}
export async function studioCreateBookingEvent(payload: Record<string, unknown>) {
  return request<StudioSession>("/bookings/events", "POST", payload);
}
export async function studioUpdateBookingEvent(id: string, payload: Record<string, unknown>) {
  return request<StudioSession>("/bookings/events/" + encodeURIComponent(id), "PATCH", payload);
}
export async function studioDeleteBookingEvent(id: string) {
  return request<unknown>("/bookings/events/" + encodeURIComponent(id), "DELETE");
}
export async function studioUpdateBookingSettings(payload: Record<string, unknown>) {
  return request<StudioBookings["settings"]>("/bookings/settings", "PATCH", payload);
}

export async function studioUploadSessionCover(formData: FormData) {
  const response = await fetch(apiBaseUrl() + "/image-upload/upload-image", { method: "POST", body: formData, cache: "no-store" });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.data !== "string") throw new Error(payload?.message || "Could not upload the cover image");
  return payload.data as string;
}

export async function studioGetLanguageOverrides() { return request<Array<{key:string;value:string}>>("/studio-language"); }
