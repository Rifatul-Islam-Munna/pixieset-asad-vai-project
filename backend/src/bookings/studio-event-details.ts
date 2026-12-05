import { BadRequestException } from '@nestjs/common';

export const EVENT_TYPES = ['Wedding', 'Baptism', 'Wedding & Baptism', 'Civil Wedding', 'Corporate Event', 'Product Photography', 'Portrait', 'Commercial', 'Family', 'Event', 'Meeting', 'Personal', 'Other'];
export const DEFAULT_CONTACT_METHODS = ['Phone', 'Email', 'Walk-in', 'Website', 'Social media', 'Referral'];
export const DEFAULT_MEETING_METHODS = ['In person', 'Phone', 'Video call'];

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
    role: text(row.role, 80), firstName: text(row.firstName, 120), lastName: text(row.lastName, 120),
    mobile: text(row.mobile, 60), phone: text(row.phone, 60), email: text(row.email, 180),
    address: text(row.address), number: text(row.number, 60), postcode: text(row.postcode, 40), city: text(row.city, 120),
  })).filter(row => row.firstName || row.lastName || row.mobile || row.phone || row.email || row.address || row.number || row.postcode || row.city);
  const locations = rows(raw.locations ?? [], 20).map(row => ({
    role: text(row.role, 80), name: text(row.name), address: text(row.address), city: text(row.city, 120), area: text(row.area, 120),
  })).filter(row => row.name || row.address || row.city || row.area);
  const notes = rows(raw.notes ?? [], 100).map(row => ({
    id: text(row.id, 80), text: text(row.text, 2000), createdAt: text(row.createdAt, 40),
  })).filter(row => row.text);
  return { bookingDate: day(raw.bookingDate), intendedEventDate: day(raw.intendedEventDate),
    contactMethod: text(raw.contactMethod, 80), meetingMethod: text(raw.meetingMethod, 80),
    additionalInformation: text(raw.additionalInformation, 4000), people, locations, notes };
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
