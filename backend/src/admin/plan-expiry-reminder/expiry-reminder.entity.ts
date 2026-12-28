import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({ timestamps: true, versionKey: false })
export class ExpiryReminderSetting {
  @Prop({type:String}) _id: string;
  @Prop({default:true}) enabled: boolean;
  @Prop({default:3,min:3,max:30}) daysBefore: number;
  @Prop({default:10,min:1,max:25}) batchSize: number;
  @Prop({default:'Your {{product}} plan expires soon'}) subject: string;
  @Prop({default:'Your subscription is ending soon'}) heading: string;
  @Prop({default:'Hi {{customer_name}}, your {{plan_name}} subscription for {{product}} expires on {{expiry_date}}. Renew your plan to continue enjoying your subscription benefits.'}) message: string;
  @Prop({default:'Renew your plan'}) buttonText: string;
  @Prop({default:'Need help? Contact Gallerista support.'}) footerText: string;
  @Prop() leaseToken?: string;
  @Prop() leaseUntil?: Date;
  @Prop() nextRunAt?: Date;
  @Prop() lastRunAt?: Date;
}
export type ExpiryReminderSettingDocument = HydratedDocument<ExpiryReminderSetting>;
export const ExpiryReminderSettingSchema = SchemaFactory.createForClass(ExpiryReminderSetting);

export type ReminderProduct = 'client-gallery' | 'studio-manager';
export type ReminderStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

@Schema({timestamps:true,versionKey:false})
export class ExpiryReminderJob {
  @Prop({type:String}) _id: string;
  @Prop({required:true}) userId: string;
  @Prop() customerId?: number;
  @Prop({required:true,enum:['client-gallery','studio-manager']}) product: ReminderProduct;
  @Prop({required:true}) planId: string;
  @Prop({required:true}) planName: string;
  @Prop({required:true}) expiresAt: Date;
  @Prop({default:'queued',enum:['queued','sending','sent','failed','skipped']}) status: ReminderStatus;
  @Prop({default:0}) attempts: number;
  @Prop({required:true}) nextAttemptAt: Date;
  @Prop() leaseUntil?: Date;
  @Prop() leaseToken?: string;
  @Prop({default:''}) lastError: string;
  @Prop() sentAt?: Date;
  @Prop() messageId?: string;
  @Prop() purgeAt?: Date;
}
export type ExpiryReminderJobDocument = HydratedDocument<ExpiryReminderJob>;
export const ExpiryReminderJobSchema = SchemaFactory.createForClass(ExpiryReminderJob);
ExpiryReminderJobSchema.index({status:1,nextAttemptAt:1,expiresAt:1});
ExpiryReminderJobSchema.index({status:1,expiresAt:1,attempts:1});
ExpiryReminderJobSchema.index({status:1,leaseUntil:1});
ExpiryReminderJobSchema.index({updatedAt:-1});
ExpiryReminderJobSchema.index({purgeAt:1},{expireAfterSeconds:0});
