import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
const fields: Record<string,string> = {title:'Event name',kind:'Event kind',eventType:'Event type',eventPeriod:'Event period',activity:'Activity',description:'Description',status:'Status',startAt:'Starts',endAt:'Ends',allDay:'All-day event',location:'Location',notes:'Notes',clientName:'Client name',clientEmail:'Client email',clientPhone:'Client phone',contactId:'Client / contact',projectId:'Project',relatedEventId:'Previous client visit',serviceId:'Service',coworkerIds:'Collaborators',collaboratorPayments:'Collaborator costs',participants:'Participants',studioDetails:'Event details',clientPayments:'Payments',amount:'Event price',currency:'Currency',paymentStatus:'Payment status',depositAmount:'Deposit',isBlock:'Blocked time',collaboratorMemberTemplateId:'Collaborator email template',collaboratorExternalTemplateId:'Collaborator email template'};
export function eventCreatedHistory(status:unknown){return {id:randomUUID(),at:new Date().toISOString(),action:'created',fields:[],status:String(status||'confirmed')};}
export function eventUpdatedHistory(previous:Record<string,unknown>,next:Record<string,unknown>){
  const changed=[...new Set(Object.keys(next).filter(k=>fields[k]&&!isDeepStrictEqual(previous[k],next[k])).map(k=>fields[k]))];
  if(!changed.length)return null;
  return {id:randomUUID(),at:new Date().toISOString(),action:'updated',fields:changed,...(next.status!==undefined&&next.status!==previous.status?{previousStatus:String(previous.status||''),status:String(next.status)}:{})};
}
