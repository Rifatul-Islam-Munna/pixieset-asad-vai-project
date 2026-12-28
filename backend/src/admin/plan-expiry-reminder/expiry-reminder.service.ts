import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { isEmail } from 'class-validator';
import { User, UserDocument } from '../../user/entities/user.entity';
import { MailService } from '../../mail/mail.service';
import { backgroundWorkerEnabled, releaseBackgroundWork, tryAcquireBackgroundWork } from '../../lib/runtime-role';
import { ExpiryReminderSetting, ExpiryReminderSettingDocument, ExpiryReminderJob, ExpiryReminderJobDocument, ReminderStatus } from './expiry-reminder.entity';
import { ExpiryReminderDto } from './expiry-reminder.dto';
import { DAY, MAX_ATTEMPTS, PRODUCTS, REMINDER_DEFAULTS, SCAN_LIMIT, dueFilter, jobId, matchesSubscription, reminderKey, renderReminder, retryDelay } from './expiry-reminder.logic';

const ID='plan-expiry-reminders';
const LEASE_MS=180_000;
const JOB_LEASE_MS=600_000;
const PERIOD_MS=60_000;

@Injectable()
export class ExpiryReminderService {
  private readonly logger=new Logger(ExpiryReminderService.name);
  private running=false;
  constructor(
    @InjectModel(ExpiryReminderSetting.name) private readonly settings:Model<ExpiryReminderSettingDocument>,
    @InjectModel(ExpiryReminderJob.name) private readonly jobs:Model<ExpiryReminderJobDocument>,
    @InjectModel(User.name) private readonly users:Model<UserDocument>,
    private readonly mail:MailService,
    private readonly config:ConfigService,
  ) {}

  private async ensureSettings() {
    try {
      await this.settings.updateOne({_id:ID},{$setOnInsert:REMINDER_DEFAULTS},{upsert:true,timestamps:false});
    } catch(error) {
      if((error as any)?.code!==11000)throw error;
    }
  }

  private publicSettings(row: Partial<ExpiryReminderSetting>|null): ExpiryReminderDto {
    return {
      enabled:row?.enabled??REMINDER_DEFAULTS.enabled,
      daysBefore:row?.daysBefore??REMINDER_DEFAULTS.daysBefore,
      batchSize:row?.batchSize??REMINDER_DEFAULTS.batchSize,
      subject:row?.subject??REMINDER_DEFAULTS.subject,heading:row?.heading??REMINDER_DEFAULTS.heading,
      message:row?.message??REMINDER_DEFAULTS.message,buttonText:row?.buttonText??REMINDER_DEFAULTS.buttonText,
      footerText:row?.footerText??REMINDER_DEFAULTS.footerText,
    };
  }
  async status() {
    const [row,counts,recent]=await Promise.all([
      this.settings.findById(ID).lean(),
      this.jobs.aggregate<{_id:ReminderStatus;count:number}>([{$group:{_id:'$status',count:{$sum:1}}}]),
      this.jobs.find().sort({updatedAt:-1}).limit(30).select('customerId product planName expiresAt status attempts lastError sentAt').lean(),
    ]);
    return {settings:this.publicSettings(row),smtpConfigured:this.mail.isConfigured(),lastRunAt:row?.lastRunAt??null,
      counts:{queued:0,sending:0,sent:0,failed:0,skipped:0,...Object.fromEntries(counts.map(x=>[x._id,x.count]))},recent};
  }

  async save(dto:ExpiryReminderDto) {
    await this.ensureSettings();
    // Never accept worker lease fields from an admin request.
    await this.settings.updateOne({_id:ID},{$set:this.publicSettings(dto)});
    return this.status();
  }
  async preview(dto:ExpiryReminderDto) {
    const now=new Date(),brand=await this.mail.getWebsiteBranding();
    return renderReminder(dto,{customerName:'Alex',planName:'Pro',product:'client-gallery',
      now,expiresAt:new Date(now.getTime()+dto.daysBefore*DAY),...brand,frontendUrl:this.config.get<string>('FRONTEND_URL')});
  }

  /** Bounded, indexed scans. Durable upsert precedes the user checkpoint so a crash never loses a reminder. */
  async enqueue(settings:ExpiryReminderDto, now:Date) {
    for(const fields of PRODUCTS) {
      const rows=await this.users.find(dueFilter(fields,now,settings.daysBefore+1))
        .sort({[fields.expiry]:1,_id:1}).limit(SCAN_LIMIT)
        .select('_id customerId '+fields.id+' '+fields.name+' '+fields.expiry).lean();
      if(!rows.length)continue;
      const entries=rows.map(row=>{
        const userId=String(row._id),planId=String(row[fields.id]),expiresAt=new Date(row[fields.expiry]!);
        return {row,userId,planId,expiresAt,id:jobId(userId,fields.product,planId,expiresAt),planName:String(row[fields.name]||'Your plan')};
      });
      await this.jobs.bulkWrite(entries.map(entry=>({updateOne:{
        filter:{_id:entry.id},
        update:{$setOnInsert:{userId:entry.userId,customerId:entry.row.customerId,product:fields.product,planId:entry.planId,
          planName:entry.planName,expiresAt:entry.expiresAt,status:'queued',attempts:0,nextAttemptAt:new Date(Math.max(now.getTime(),entry.expiresAt.getTime()-settings.daysBefore*DAY)),lastError:''}},
        upsert:true,
      }})),{ordered:false});
      await this.users.bulkWrite(entries.map(entry=>({updateOne:{
        filter:{_id:entry.row._id,[fields.id]:entry.planId,[fields.expiry]:entry.expiresAt},
        update:{$set:{[fields.marker]:reminderKey(entry.planId,entry.expiresAt)}},timestamps:false,
      }})),{ordered:false});
    }
  }

  private async pruneExpired(now:Date) {
    const expired={expiresAt:{$lte:now},$or:[
      {status:'queued' as const},
      {status:'sending' as const,leaseUntil:{$lte:now}},
    ]};
    const rows=await this.jobs.find(expired).sort({expiresAt:1}).limit(SCAN_LIMIT).select('_id').lean();
    if(rows.length)await this.jobs.updateMany({...expired,_id:{$in:rows.map(row=>row._id)}},{
      $set:{status:'skipped',lastError:'Subscription already expired',purgeAt:new Date(now.getTime()+90*DAY)},
      $unset:{leaseToken:1,leaseUntil:1},
    });
  }
  private async claim(token:string, now:Date, daysBefore:number) {
    return this.jobs.findOneAndUpdate({$or:[
      {status:'queued',attempts:0,expiresAt:{$lte:new Date(now.getTime()+daysBefore*DAY)}},
      {status:'queued',attempts:{$gt:0},nextAttemptAt:{$lte:now}},
      {status:'sending',leaseUntil:{$lte:now}},
    ]},{$set:{status:'sending',leaseToken:token,leaseUntil:new Date(now.getTime()+JOB_LEASE_MS)}},
      {sort:{expiresAt:1,nextAttemptAt:1,_id:1},returnDocument:'after'}).lean();
  }
  private async finish(job:ExpiryReminderJob,token:string,status:ReminderStatus,changes:Record<string,unknown>={}) {
    await this.jobs.updateOne({_id:job._id,status:'sending',leaseToken:token},{
      $set:{status,...changes,...(status==='queued'?{}:{purgeAt:new Date(Date.now()+90*DAY)})},
      $unset:{leaseToken:1,leaseUntil:1},
    });
  }

  async processJob(job:ExpiryReminderJob,token:string,settings:ExpiryReminderDto,brand:{brandText:string;logoUrl:string}) {
    const now=new Date();
    if(job.expiresAt<=now) return this.finish(job,token,'skipped',{lastError:'Subscription already expired'});
    const user=await this.users.findById(job.userId).select('name email planId planName planExpiresAt studioPlanId studioPlanName studioPlanExpiresAt').lean();
    if(!matchesSubscription(user,job.product,job.planId,job.expiresAt)) return this.finish(job,token,'skipped',{lastError:'Subscription renewed, changed or deleted'});
    if(!user?.email || !isEmail(user.email)) return this.finish(job,token,'skipped',{lastError:'No valid account email'});
    const scheduled=new Date(job.expiresAt.getTime()-settings.daysBefore*DAY);
    if(scheduled>now) return this.finish(job,token,'queued',{nextAttemptAt:scheduled,lastError:''});
    if(job.attempts>=MAX_ATTEMPTS) return this.finish(job,token,'failed',{lastError:'Retry limit reached'});
    // Never spend an attempt if SMTP is unavailable.
    if(!this.mail.isConfigured()) return this.finish(job,token,'queued',{nextAttemptAt:new Date(now.getTime()+PERIOD_MS),lastError:'SMTP not configured'});
    const attempts=job.attempts+1;
    const recorded=await this.jobs.updateOne({_id:job._id,status:'sending',leaseToken:token},{$set:{attempts}});
    if(!recorded.matchedCount)return;
    let result:{sent:boolean;reason?:string;messageId?:string};
    try {
      const fields=PRODUCTS.find(x=>x.product===job.product)!;
      const email=renderReminder(settings,{customerName:user.name,planName:user[fields.name]||job.planName,
        product:job.product,expiresAt:job.expiresAt,now,...brand,frontendUrl:this.config.get<string>('FRONTEND_URL')});
      result=await this.mail.send({to:user.email,...email,fromName:brand.brandText});
    } catch { result={sent:false,reason:'SMTP_SEND_FAILED'}; }
    if(result.sent)return this.finish(job,token,'sent',{sentAt:new Date(),messageId:result.messageId??'',lastError:''});
    const nextAttemptAt=new Date(Date.now()+retryDelay(attempts));
    return this.finish(job,token,attempts>=MAX_ATTEMPTS||nextAttemptAt>=job.expiresAt?'failed':'queued',
      {nextAttemptAt,lastError:result.reason||'SMTP_SEND_FAILED'});
  }

  @Interval(10_000)
  async tick() {
    if(this.running||!backgroundWorkerEnabled())return;
    this.running=true;
    let acquired=false,claimed=false,lost=false;
    const token=randomUUID();
    let heartbeat:ReturnType<typeof setInterval>|undefined;
    try {
      await this.ensureSettings();
      const now=new Date();
      const available={_id:ID,enabled:true,$and:[
        {$or:[{leaseUntil:{$exists:false}},{leaseUntil:{$lte:now}}]},
        {$or:[{nextRunAt:{$exists:false}},{nextRunAt:{$lte:now}}]},
      ]};
      if(!await this.settings.exists(available))return;
      if(!tryAcquireBackgroundWork('plan-expiry-reminders'))return;
      acquired=true;
      const row=await this.settings.findOneAndUpdate(available,{$set:{
        leaseToken:token,leaseUntil:new Date(now.getTime()+LEASE_MS),nextRunAt:new Date(now.getTime()+PERIOD_MS),lastRunAt:now,
      }},{returnDocument:'after'}).lean();
      if(!row)return;
      claimed=true;
      heartbeat=setInterval(()=>{
        void this.settings.updateOne({_id:ID,leaseToken:token},{$set:{leaseUntil:new Date(Date.now()+LEASE_MS)}})
          .then(result=>{if(!result.matchedCount)lost=true;})
          .catch(()=>{lost=true;});
      },15_000);
      heartbeat.unref();
      const settings=this.publicSettings(row);
      await this.pruneExpired(now);
      await this.enqueue(settings,now);
      if(!this.mail.isConfigured()||lost)return;
      const brand=await this.mail.getWebsiteBranding();
      // One SMTP delivery at a time. Yield to the existing background scheduler
      // between bounded chunks instead of holding all matching accounts in RAM.
      const deadline=Date.now()+25_000;
      for(let i=0;i<settings.batchSize&&Date.now()<deadline&&!lost;i++){
        const latest=await this.settings.findById(ID).lean();
        if(!latest?.enabled||latest.leaseToken!==token||i>=latest.batchSize)break;
        const job=await this.claim(token,new Date(),latest.daysBefore);
        if(!job)break;
        await this.processJob(job,token,this.publicSettings(latest),brand);
        if(i+1<settings.batchSize)await sleep(500);
      }
    }catch(error){
      this.logger.warn('Expiry reminder worker deferred: '+(error instanceof Error?error.name:'unknown'));
    }finally{
      if(heartbeat)clearInterval(heartbeat);
      if(claimed)await this.settings.updateOne({_id:ID,leaseToken:token},{$unset:{leaseToken:1,leaseUntil:1}}).catch(()=>null);
      if(acquired)releaseBackgroundWork();
      this.running=false;
    }
  }
}
