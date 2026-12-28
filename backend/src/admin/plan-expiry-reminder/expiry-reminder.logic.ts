import { createHash } from 'node:crypto';
import { buildSystemNotificationEmail } from '../../mail/system-notification-email';
import type { ExpiryReminderDto } from './expiry-reminder.dto';
import type { ReminderProduct } from './expiry-reminder.entity';

export const DAY = 86_400_000;
export const MAX_ATTEMPTS = 5;
export const SCAN_LIMIT = 200;
export const REMINDER_DEFAULTS: ExpiryReminderDto = {
  enabled: true, daysBefore: 3, batchSize: 10,
  subject: 'Your {{product}} plan expires soon',
  heading: 'Your subscription is ending soon',
  message: 'Hi {{customer_name}}, your {{plan_name}} subscription for {{product}} expires on {{expiry_date}}. Renew your plan to continue enjoying your subscription benefits.',
  buttonText: 'Renew your plan',
  footerText: 'Need help? Contact Gallerista support.',
};
export const PRODUCTS = [
  {product:'client-gallery', id:'planId', name:'planName', expiry:'planExpiresAt', marker:'galleryExpiryReminderKey'},
  {product:'studio-manager', id:'studioPlanId', name:'studioPlanName', expiry:'studioPlanExpiresAt', marker:'studioExpiryReminderKey'},
] as const;
export const reminderKey = (planId: string, expiresAt: Date) => planId + '|' + expiresAt.toISOString();
export const jobId = (userId: string, product: ReminderProduct, planId: string, expiresAt: Date) =>
  createHash('sha256').update(JSON.stringify([userId,product,planId,expiresAt.toISOString()])).digest('hex');

export function dueFilter(fields: typeof PRODUCTS[number], now: Date, daysBefore: number) {
  return {
    [fields.expiry]: {$gt:now,$lte:new Date(now.getTime()+daysBefore*DAY)},
    [fields.id]: {$type:'string' as const,$ne:''},
    email: {$type:'string' as const,$ne:''},
    $expr: {$ne:[
      {$ifNull:['$'+fields.marker,'']},
      {$concat:['$'+fields.id,'|',{$toString:'$'+fields.expiry}]},
    ]},
  };
}
export function matchesSubscription(user: Record<string,any>|null, product: ReminderProduct, planId: string, expiresAt: Date) {
  const fields=PRODUCTS.find(item=>item.product===product)!;
  return Boolean(user && String(user[fields.id]??'')===planId && new Date(user[fields.expiry]).getTime()===expiresAt.getTime());
}
export function retryDelay(attempts: number) { return Math.min(6*60*60_000, 5*60_000*2**Math.max(0,attempts-1)); }

export function renewalUrl(product: ReminderProduct, configured?: string) {
  let base='https://gallerista.app';
  try {
    const url=new URL(configured || base);
    if (['http:','https:'].includes(url.protocol) && !url.username && !url.password) base=url.origin;
  } catch { /* Use the platform site. */ }
  return base+(product==='studio-manager'?'/pricing/studio-manager':'/pricing?product=client-gallery');
}

export function renderReminder(settings: ExpiryReminderDto, context: {
  customerName:string; planName:string; product:ReminderProduct; expiresAt:Date; now:Date;
  brandText?:string; logoUrl?:string; frontendUrl?:string;
}) {
  const product=context.product==='studio-manager'?'Studio Manager':'Client Gallery';
  const expiryDate=new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(context.expiresAt)+' UTC';
  const url=renewalUrl(context.product,context.frontendUrl);
  const values:Record<string,string>={
    customer_name:context.customerName||'there',plan_name:context.planName||product,product,
    expiry_date:expiryDate,days_left:String(Math.max(0,Math.ceil((context.expiresAt.getTime()-context.now.getTime())/DAY))),
    renewal_url:url,
  };
  const fill=(text:string)=>text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g,(match,key)=>values[key]??match);
  return buildSystemNotificationEmail({
    brand:context.brandText||'Gallerista',logoUrl:context.logoUrl,
    subject:fill(settings.subject),heading:fill(settings.heading),intro:fill(settings.message),preserveIntroFormatting:true,
    details:[{label:'Subscription',value:product+' - '+context.planName},{label:'Expires',value:expiryDate}],
    actionText:fill(settings.buttonText),actionUrl:url,footerText:fill(settings.footerText),
    recipientReason:'You are receiving this service reminder because your Gallerista subscription is approaching its expiry date.',
  });
}
