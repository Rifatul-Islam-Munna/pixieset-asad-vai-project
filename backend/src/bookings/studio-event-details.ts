import { BadRequestException } from '@nestjs/common';

export const EVENT_TYPES = ['Wedding', 'Baptism', 'Wedding & Baptism', 'Civil Wedding', 'Corporate Event', 'Product Photography', 'Portrait', 'Commercial', 'Family', 'Event', 'Meeting', 'Personal', 'Other'];
export const DEFAULT_CONTACT_METHODS = ['Phone', 'Email', 'Walk-in', 'Website', 'Social media', 'Referral', 'Instagram', 'Facebook', 'Friend / acquaintance'];
export const DEFAULT_MEETING_METHODS = ['In person', 'Phone', 'Video call'];
export const DEFAULT_TASK_ROLES=['Photographer 1','Photographer 2','Videographer 1','Videographer 2','Drone operator'];

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid studio event details');
  return value as Record<string, unknown>;
}
function text(value: unknown, length = 240) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}
function day(value: unknown) {
  const date = text(value, 10);
  if (!date) return '';
  const parsed = new Date(date + 'T12:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) throw new BadRequestException('Invalid calendar date');
  return date;
}
function rows(value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length > limit) throw new BadRequestException('Invalid event rows');
  return value.map(object);
}
export function normalizeMethodOptions(value: unknown) {
  if (!Array.isArray(value) || value.length > 50 || value.some(item => typeof item !== 'string')) throw new BadRequestException('Invalid method options');
  const seen = new Set<string>();
  return value.map(item => text(item, 80)).filter(item => {
    if (!item || seen.has(item.toLowerCase())) return false;
    seen.add(item.toLowerCase());
    return true;
  });
}
export function normalizeStudioEventDetails(value: unknown) {
  const raw = object(value);
  const people = rows(raw.people ?? [], 30).map(row => ({
    ...(text(row.id, 80) ? { id: text(row.id, 80) } : {}),
    ...(text(row.contactId, 80) ? { contactId: text(row.contactId, 80) } : {}),
    role: text(row.role, 80), firstName: text(row.firstName, 120), lastName: text(row.lastName, 120),
    mobile: text(row.mobile, 60), phone: text(row.phone, 60), email: text(row.email, 180),
    address: text(row.address), number: text(row.number, 60), postcode: text(row.postcode, 40), city: text(row.city, 120),
  })).filter(row => row.firstName || row.lastName || row.mobile || row.phone || row.email || row.address || row.number || row.postcode || row.city);
  const locations = rows(raw.locations ?? [], 20).map(row => {
    const mapsUrl = text(row.mapsUrl,1000);
    if(mapsUrl){
      try{const url=new URL(mapsUrl);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new Error();}
      catch{throw new BadRequestException('Enter a valid map link');}
    }
    return {role:text(row.role,80),name:text(row.name),address:text(row.address),city:text(row.city,120),area:text(row.area,120),...(mapsUrl?{mapsUrl}:{}),...(text(row.venueId,80)?{venueId:text(row.venueId,80)}:{})};
  }).filter(row=>row.name||row.address||row.city||row.area||row.mapsUrl);
  const notes = rows(raw.notes ?? [], 100).map(row => ({
    id: text(row.id, 80), text: text(row.text, 2000), createdAt: text(row.createdAt, 40),
  })).filter(row => row.text);
  const activities = rows(raw.activities ?? [], 2).map(row => {
    const kind = text(row.kind, 20);
    const time = text(row.time, 5);
    if (!['pre-wedding', 'next-day'].includes(kind) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) || !['planned', 'completed'].includes(String(row.status))) {
      throw new BadRequestException('Invalid event activity');
    }
    const date=day(row.date);
    const durationMinutes=Number(row.durationMinutes??60);
    if((time&&!date)||!Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>1440)throw new BadRequestException('Invalid event activity duration or date');
    return { kind, date, time, status: String(row.status), notes: text(row.notes, 2000), ...(row.durationMinutes!==undefined?{durationMinutes}:{}) };
  });
  if (new Set(activities.map(row => row.kind)).size !== activities.length) throw new BadRequestException('Duplicate event activity');
  return { ...(raw.activities !== undefined ? { activities } : {}), ...(text(raw.sourceCommunicationId,80)?{sourceCommunicationId:text(raw.sourceCommunicationId,80)}:{}), bookingDate: day(raw.bookingDate), intendedEventDate: day(raw.intendedEventDate), ...(text(raw.intendedPeriod,160)?{intendedPeriod:text(raw.intendedPeriod,160)}:{}),
    contactMethod: text(raw.contactMethod, 80), meetingMethod: text(raw.meetingMethod, 80),
    additionalInformation: text(raw.additionalInformation, 4000), people, locations, notes };
}

// Match the reference's required name and surname fields for the couple.
export function validateWeddingPeople(eventType:unknown,studioDetails:unknown){
  if(!['wedding','civil-wedding','wedding-baptism','wedding & baptism','civil wedding'].includes(String(eventType).trim().toLowerCase()))return;
  const people=object(studioDetails).people;
  if(!Array.isArray(people)||!['Bride','Groom'].every(role=>people.some(value=>{const row=object(value);return text(row.role).toLowerCase()===role.toLowerCase()&&text(row.firstName)&&text(row.lastName);})))
    throw new BadRequestException('Enter the first name and surname of the bride and groom');
}

export function normalizeClientPayments(value: unknown) {
  const seen = new Set<string>();
  return rows(value, 100).map(row => {
    const id = text(row.id, 80);
    const amount = Number(row.amount);
    const date = day(row.date);
    const openingBalance = row.openingBalance === true;
    if (!id || seen.has(id) || (!date && !openingBalance) || !Number.isFinite(amount) || Math.round(amount * 100) <= 0 || amount > 100000000 ||
        !['pending', 'paid', 'cancelled'].includes(String(row.status))) throw new BadRequestException('Invalid event payment');
    seen.add(id);
    return { id, amount: Math.round(amount * 100) / 100, date, status: String(row.status), method: text(row.method, 80), note: text(row.note, 500), ...(openingBalance ? { openingBalance: true } : {}) };
  });
}
export function clientPaymentTotals(amount: number, payments: ReturnType<typeof normalizeClientPayments>) {
  const paidCents = payments.reduce((sum, row) => sum + (row.status === 'paid' ? Math.round(row.amount * 100) : 0), 0);
  const paid = paidCents / 100;
  return { paid, balance: Math.round((amount - paid) * 100) / 100, paymentStatus: paid <= 0 ? 'unpaid' : paid >= amount ? 'paid' : 'deposit', depositAmount: Math.min(paid, amount) };
}

export function normalizeContactInquiryDetails(raw: Record<string, unknown>) {
  const data = {...raw};
  for (const key of ['contactDate', 'eventDate']) if (raw[key] !== undefined) data[key] = day(raw[key]);
  for (const key of ['eventType','contactMethod','eventPeriod']) if(raw[key] !== undefined) data[key] = text(raw[key],100);
  return data;
}
