import { validate } from 'class-validator';
import { ExpiryReminderDto } from './expiry-reminder.dto';
import { ExpiryReminderService } from './expiry-reminder.service';
import { ExpiryReminderController } from './expiry-reminder.controller';
import { UserType } from '../../user/entities/user.entity';
import { DAY, PRODUCTS, REMINDER_DEFAULTS, dueFilter, jobId, matchesSubscription, reminderKey, renderReminder, retryDelay } from './expiry-reminder.logic';
import * as runtime from '../../lib/runtime-role';

jest.mock('../../lib/runtime-role',()=>({
  backgroundWorkerEnabled:jest.fn(()=>true),tryAcquireBackgroundWork:jest.fn(()=>true),releaseBackgroundWork:jest.fn(),
}));

const query=(value:any)=>{
  const q:any={lean:jest.fn().mockResolvedValue(value)};
  for(const method of ['select','sort','limit'])q[method]=jest.fn(()=>q);
  return q;
};
const now=new Date('2026-12-28T12:00:00Z');
const future=()=>new Date(Date.now()+2*DAY);
const sampleJob=(overrides:any={})=>({
  _id:'job-a',userId:'507f1f77bcf86cd799439011',customerId:42,
  product:'client-gallery',planId:'plan-a',planName:'Gallery Pro',expiresAt:future(),
  status:'sending',attempts:0,nextAttemptAt:new Date(),lastError:'',...overrides,
});
const brand={brandText:'Gallerista',logoUrl:''};
function fixture(){
  const job=sampleJob();
  const user={_id:job.userId,customerId:42,email:'customer@example.com',name:'Alex',
    planId:job.planId,planName:job.planName,planExpiresAt:job.expiresAt};
  const users={find:jest.fn().mockReturnValue(query([])),findById:jest.fn().mockReturnValue(query(user)),bulkWrite:jest.fn().mockResolvedValue({})};
  const jobs={find:jest.fn().mockReturnValue(query([])),bulkWrite:jest.fn().mockResolvedValue({}),
    updateOne:jest.fn().mockResolvedValue({matchedCount:1}),updateMany:jest.fn().mockResolvedValue({}),
    findOneAndUpdate:jest.fn().mockReturnValue(query(job)),aggregate:jest.fn().mockResolvedValue([])};
  let leaseToken='';
  let cfg={...REMINDER_DEFAULTS,batchSize:2};
  const settings={updateOne:jest.fn().mockResolvedValue({matchedCount:1}),exists:jest.fn().mockResolvedValue(true),
    findOneAndUpdate:jest.fn((_filter:any,update:any)=>{leaseToken=update.$set.leaseToken;return query({...cfg,leaseToken});}),
    findById:jest.fn(()=>query({...cfg,leaseToken}))};
  const mail={isConfigured:jest.fn(()=>true),getWebsiteBranding:jest.fn().mockResolvedValue(brand),
    send:jest.fn().mockResolvedValue({sent:true,messageId:'mail-1'})};
  const service=new ExpiryReminderService(settings as any,jobs as any,users as any,mail as any,{get:()=>undefined} as any);
  return {service,job,user,users,jobs,settings,mail,setConfig:(patch:any)=>{cfg={...cfg,...patch};}};
}
const finalStatus=(jobs:any)=>jobs.updateOne.mock.calls.at(-1)?.[1].$set;

beforeEach(()=>{
  jest.clearAllMocks();
  jest.mocked(runtime.backgroundWorkerEnabled).mockReturnValue(true);
  jest.mocked(runtime.tryAcquireBackgroundWork).mockReturnValue(true);
});

describe('plan expiry reminder logic',()=>{
  it('uses 3 days by default and bounds the indexed expiry scan',()=>{
    expect(REMINDER_DEFAULTS.daysBefore).toBe(3);
    expect(REMINDER_DEFAULTS.batchSize).toBe(10);
    const filter=dueFilter(PRODUCTS[0],now,3);
    expect(filter.planExpiresAt).toEqual({$gt:now,$lte:new Date(now.getTime()+3*DAY)});
    expect(filter.$expr).toEqual({$ne:[{$ifNull:['$galleryExpiryReminderKey','']},{$concat:['$planId','|',{$toString:'$planExpiresAt'}]}]});
    expect(dueFilter(PRODUCTS[1],now,3).studioPlanExpiresAt).toBeDefined();
  });
  it('deduplicates each subscription period while allowing both products and renewals',()=>{
    const end=new Date(now.getTime()+3*DAY);
    const id=jobId('user','client-gallery','plan',end);
    expect(jobId('user','client-gallery','plan',end)).toBe(id);
    expect(jobId('user','studio-manager','plan',end)).not.toBe(id);
    expect(jobId('user','client-gallery','plan',new Date(end.getTime()+DAY))).not.toBe(id);
    expect(reminderKey('plan',end)).toBe('plan|'+end.toISOString());
    expect(matchesSubscription({planId:'plan',planExpiresAt:end},'client-gallery','plan',end)).toBe(true);
    expect(matchesSubscription({planId:'plan',planExpiresAt:new Date(end.getTime()+DAY)},'client-gallery','plan',end)).toBe(false);
    expect(matchesSubscription({planId:'plan',planExpiresAt:end},'studio-manager','plan',end)).toBe(false);
  });
  it('renders safe personalized content, line breaks and correct product link',()=>{
    const result=renderReminder({...REMINDER_DEFAULTS,subject:'{{customer_name}} - {{product}}',message:'Hi {{customer_name}}!\n{{plan_name}} ends in {{days_left}} days.'},{
      customerName:'<script>alert(1)</script>\r\n',planName:'Studio Plus',product:'studio-manager',now,
      expiresAt:new Date(now.getTime()+3*DAY),frontendUrl:'https://gallerista.app',
    });
    expect(result.subject).not.toMatch(/[\r\n]/);
    expect(result.subject).toContain('Studio Manager');
    expect(result.html).toContain('&lt;script&gt;');
    expect(result.html).not.toContain('<script>');
    expect(result.html).toContain('<br>');
    expect(result.html).toContain('Studio Plus ends in 3 days.');
    expect(result.html).toContain('https://gallerista.app/pricing/studio-manager');
    expect(result.text).toContain('Studio Plus ends in 3 days.');
    expect(renderReminder(REMINDER_DEFAULTS,{customerName:'Alex',planName:'Pro',product:'client-gallery',now,expiresAt:new Date(now.getTime()+DAY),frontendUrl:'javascript:alert(1)'}).html).toContain('https://gallerista.app/pricing?product=client-gallery');
  });
  it('validates administrator settings and protects the endpoint',async()=>{
    expect(await validate(Object.assign(new ExpiryReminderDto(),REMINDER_DEFAULTS))).toHaveLength(0);
    expect(await validate(Object.assign(new ExpiryReminderDto(),REMINDER_DEFAULTS,{daysBefore:2,batchSize:100,subject:''}))).toHaveLength(3);
    expect(Reflect.getMetadata('roles',ExpiryReminderController)).toEqual([UserType.ADMIN]);
    expect(Reflect.getMetadata('__guards__',ExpiryReminderController)).toHaveLength(2);
  });
});
describe('persistent expiry reminder queue',()=>{
  it('stages both products in bounded chunks, upserting before marking the account',async()=>{
    const f=fixture(),end=new Date(now.getTime()+3.5*DAY);
    const gallery={...f.user,planExpiresAt:end};
    const studio={...f.user,studioPlanId:'studio-plan',studioPlanName:'Studio',studioPlanExpiresAt:end};
    const q1=query([gallery]),q2=query([studio]);
    f.users.find.mockReturnValueOnce(q1).mockReturnValueOnce(q2);
    await f.service.enqueue(REMINDER_DEFAULTS,now);
    expect(q1.limit).toHaveBeenCalledWith(200);
    expect(q2.limit).toHaveBeenCalledWith(200);
    for(let i=0;i<2;i++){
      const op=f.jobs.bulkWrite.mock.calls[i][0][0].updateOne;
      const fields=PRODUCTS[i];
      const id=i===0?gallery.planId:studio.studioPlanId;
      expect(op.filter._id).toBe(jobId(f.job.userId,fields.product,id,end));
      expect(op.upsert).toBe(true);
      expect(op.update.$setOnInsert).toMatchObject({status:'queued',attempts:0,product:fields.product,nextAttemptAt:new Date(end.getTime()-3*DAY)});
      const marker=f.users.bulkWrite.mock.calls[i][0][0].updateOne;
      expect(marker.filter).toMatchObject({[fields.expiry]:end,[fields.id]:id});
      expect(marker.update.$set[fields.marker]).toBe(reminderKey(id,end));
      expect(f.jobs.bulkWrite.mock.invocationCallOrder[i]).toBeLessThan(f.users.bulkWrite.mock.invocationCallOrder[i]);
    }
  });
  it('never marks users queued if persistent job upsert fails',async()=>{
    const f=fixture();f.users.find.mockReturnValueOnce(query([f.user]));
    f.jobs.bulkWrite.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(f.service.enqueue(REMINDER_DEFAULTS,new Date())).rejects.toThrow('database unavailable');
    expect(f.users.bulkWrite).not.toHaveBeenCalled();
  });
  it('sends one personalized email and records SMTP acceptance',async()=>{
    const f=fixture();
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(f.mail.send).toHaveBeenCalledTimes(1);
    expect(f.mail.send.mock.calls[0][0]).toMatchObject({to:'customer@example.com',subject:'Your Client Gallery plan expires soon'});
    expect(finalStatus(f.jobs)).toMatchObject({status:'sent',messageId:'mail-1',lastError:''});
    expect(f.jobs.updateOne.mock.calls[0][0]).toMatchObject({status:'sending',leaseToken:'lease'});
  });
  it.each(['renewed','deleted','changed','expired','invalid-email'])('skips %s subscriptions without sending',async(kind)=>{
    const f=fixture();
    if(kind==='renewed')f.users.findById.mockReturnValue(query({...f.user,planExpiresAt:new Date(Date.now()+30*DAY)}));
    if(kind==='deleted')f.users.findById.mockReturnValue(query(null));
    if(kind==='changed')f.users.findById.mockReturnValue(query({...f.user,planId:'another'}));
    if(kind==='expired')f.job.expiresAt=new Date(Date.now()-1000);
    if(kind==='invalid-email')f.users.findById.mockReturnValue(query({...f.user,email:'not-an-email'}));
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(f.mail.send).not.toHaveBeenCalled();
    expect(finalStatus(f.jobs).status).toBe('skipped');
  });
  it('does not send early and reschedules when the admin reduces the lead time',async()=>{
    const f=fixture();f.job.expiresAt=new Date(Date.now()+5*DAY);
    f.users.findById.mockReturnValue(query({...f.user,planExpiresAt:f.job.expiresAt}));
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(f.mail.send).not.toHaveBeenCalled();
    expect(finalStatus(f.jobs)).toMatchObject({status:'queued',nextAttemptAt:new Date(f.job.expiresAt.getTime()-3*DAY)});
  });
  it('does not spend an attempt when SMTP is not configured',async()=>{
    const f=fixture();f.mail.isConfigured.mockReturnValue(false);
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(f.mail.send).not.toHaveBeenCalled();
    expect(f.jobs.updateOne).toHaveBeenCalledTimes(1);
    expect(finalStatus(f.jobs)).toMatchObject({status:'queued',lastError:'SMTP not configured'});
  });
  it('backs off on SMTP failures and stops after the fifth attempt',async()=>{
    const f=fixture();f.mail.send.mockResolvedValue({sent:false,reason:'SMTP_SEND_FAILED'} as any);
    const start=Date.now();
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(finalStatus(f.jobs).status).toBe('queued');
    expect(finalStatus(f.jobs).nextAttemptAt.getTime()).toBeGreaterThanOrEqual(start+retryDelay(1));
    f.job.attempts=4;
    await f.service.processJob(f.job as any,'lease',REMINDER_DEFAULTS,brand);
    expect(finalStatus(f.jobs).status).toBe('failed');
    expect(retryDelay(4)).toBe(40*60_000);
  });
  it('runs sequentially and respects a configured batch limit',async()=>{
    const f=fixture();
    jest.spyOn(f.service,'enqueue').mockResolvedValue(undefined);
    let inFlight=0,maxInFlight=0;
    const deliver=jest.spyOn(f.service,'processJob').mockImplementation(async()=>{
      inFlight++;maxInFlight=Math.max(inFlight,maxInFlight);await new Promise(r=>setTimeout(r,5));inFlight--;
    });
    await Promise.all([f.service.tick(),f.service.tick()]);
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(maxInFlight).toBe(1);
    expect(f.settings.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(f.settings.findOneAndUpdate.mock.calls[0][1].$set.nextRunAt).toBeInstanceOf(Date);
    expect(runtime.releaseBackgroundWork).toHaveBeenCalledTimes(1);
  });
  it('does not work on API-only processes, paused schedules, or other workers locks',async()=>{
    const f=fixture();
    jest.mocked(runtime.backgroundWorkerEnabled).mockReturnValue(false);
    await f.service.tick();expect(f.settings.updateOne).not.toHaveBeenCalled();
    jest.mocked(runtime.backgroundWorkerEnabled).mockReturnValue(true);
    f.settings.exists.mockResolvedValue(false);
    await f.service.tick();expect(f.settings.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.mail.send).not.toHaveBeenCalled();
    f.settings.exists.mockResolvedValue(true);
    f.settings.findOneAndUpdate.mockReturnValue(query(null));
    await f.service.tick();expect(f.mail.send).not.toHaveBeenCalled();
    expect(runtime.releaseBackgroundWork).toHaveBeenCalledTimes(1);
  });
});
