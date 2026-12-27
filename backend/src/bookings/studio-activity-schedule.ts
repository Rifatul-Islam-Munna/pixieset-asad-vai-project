// Auxiliary sessions stay attached to the event, so reports never count them twice.
type ActivityParent = { _id: unknown; title?: string; kind?: string; status?: string; studioDetails?: Record<string, unknown>; coworkerIds?: string[]; isBlock?: boolean };
export function activityDateFilter(from: Date, to: Date) {
  return { 'studioDetails.activities.date': { $gte: new Date(from.getTime()-2*86400000).toISOString().slice(0,10), $lte: new Date(to.getTime()+86400000).toISOString().slice(0,10) } };
}
export function eventRangeFilter(from: Date, to: Date) {
  return { $or: [{startAt: {$lt:to},endAt:{$gt:from}}, {kind:'event' as const,...activityDateFilter(from,to)}] };
}
export function studioWallTime(date: string, time: string, zone: string): Date | null {
  const desired = Date.parse(date+'T'+time+':00Z');
  if (!Number.isFinite(desired)) return null;
  try {
    const format = new Intl.DateTimeFormat('en-CA',{timeZone:zone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    let guess = desired;
    for(let i=0;i<4;i++) {
      const p=Object.fromEntries(format.formatToParts(new Date(guess)).map(x=>[x.type,x.value]));
      const actual=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
      if(actual===desired)return new Date(guess);
      guess+=desired-actual;
    }
  }catch{return null;}
  return null; // A nonexistent local time during the DST jump must not silently move.
}
export function scheduledEventActivities(event: ActivityParent, timezone: string, from: Date, to: Date) {
  if(event.kind!=='event'||event.isBlock||event.status==='cancelled'||!Array.isArray(event.studioDetails?.activities))return [];
  return (event.studioDetails.activities as Array<Record<string,unknown>>).flatMap(row=>{
    if(!row||!['next-day','pre-wedding'].includes(String(row.kind)))return [];
    const date=String(row.date||'');
    const time=String(row.time||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00Z'))||new Date(date+'T00:00Z').toISOString().slice(0,10)!==date)return [];
    const zone=typeof row.timezone==='string'&&row.timezone?row.timezone:timezone;
    const startAt=studioWallTime(date,time||'00:00',zone);
    if(!startAt)return [];
    const duration=Number(row.durationMinutes||60);
    const nextDay=new Date(Date.parse(date+'T00:00Z')+86400000).toISOString().slice(0,10);
    const endAt=time?new Date(startAt.getTime()+Math.max(15,Math.min(1440,Number.isFinite(duration)?duration:60))*60000):studioWallTime(nextDay,'00:00',zone);
    if(!endAt||startAt>=to||endAt<=from)return [];
    return [{id:String(event._id)+':'+String(row.kind),eventId:String(event._id),kind:String(row.kind),title:String(event.title||''),date,startAt,endAt,allDay:!time,status:row.status==='completed'?'completed':'planned',coworkerIds:event.coworkerIds||[],timezone:zone}];
  });
}
