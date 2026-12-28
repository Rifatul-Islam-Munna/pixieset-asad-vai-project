import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum UserType {
  ADMIN = 'admin',
  EDITOR = 'editor',
  USER = 'user',
}

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true, autoIndex: true })
export class User {
  @Prop({ type: Number, min: 1, immutable: true })
  customerId?: number;
  @Prop({type:Object,select:false}) studioQuotaLock?: {token:string;expiresAt:Date};
  @Prop() studioPlanId?:string;
  @Prop() studioPlanActivatedAt?:Date;
  @Prop({default:'Free'}) studioPlanName:string;
  @Prop() studioPlanExpiresAt?:Date;
  @Prop({select:false}) studioExpiryReminderKey?:string;
  @Prop({select:false}) galleryExpiryReminderKey?:string;
  @Prop({enum:['month','year']}) studioPlanBillingInterval?:'month'|'year';
  @Prop({default:0}) studioMonthlyEmailsUsed:number;
  @Prop() studioMonthlyUsageKey?:string;
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ unique: true, sparse: true, lowercase: true, trim: true, match: /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/ })
  username?: string;

  @Prop({ trim: true })
  businessName?: string;

  @Prop({ trim: true })
  firstName?: string;

  @Prop({ trim: true })
  lastName?: string;

  @Prop({ trim: true })
  website?: string;

  @Prop({ trim: true })
  businessAddress?: string;

  @Prop({ trim: true, maxlength: 2000 })
  biography?: string;

  @Prop({ trim: true, lowercase: true, index: true })
  email?: string;

  @Prop({ trim: true })
  googleId?: string;

  @Prop()
  avatar?: string;

  @Prop({ required: true, unique: true, trim: true })
  phoneNumber: string;

  @Prop({ required: true })
  password: string;

  @Prop({ type: String, enum: UserType, default: UserType.USER })
  role: UserType;

  @Prop()
  gender?: string;

  @Prop({ default: true })
  isOtpVerified: boolean;

  @Prop()
  otpNumber?: string;

  @Prop()
  otpValidatedAt?: Date;

  @Prop()
  loginPinHash?: string;

  @Prop()
  loginTokenHash?: string;

  @Prop()
  loginExpiresAt?: Date;

  @Prop({ default: 0 })
  loginAttempts?: number;

  @Prop({ select: false })
  passwordResetOtpHash?: string;

  @Prop({ select: false })
  passwordResetOtpExpiresAt?: Date;

  @Prop({ default: 0, select: false })
  passwordResetOtpAttempts?: number;

  @Prop({ select: false })
  passwordResetRequestedAt?: Date;

  @Prop({ trim: true })
  lastLoginIp?: string;

  @Prop({ trim: true })
  lastLoginUserAgent?: string;

  @Prop()
  lastLoginAt?: Date;

  @Prop({ default: 0 })
  numberOfConnections: number;

  @Prop()
  planId?: string;

  @Prop({ default: 'Free' })
  planName: string;

  @Prop({ default: 3 })
  storageLimitGb: number;

  // 0 means unlimited galleries.
  @Prop({ default: 10, min: 0 })
  galleryLimit: number;

  // Total public subdomains including the main subdomain. 0 means unlimited.
  @Prop({ default: 1, min: 0 })
  subdomainLimit: number;

  // 0 means unlimited AI metadata images when the plan feature is enabled.
  @Prop({ default: 0, min: 0 })
  aiImageMetadataLimit: number;

  @Prop({ default: 0, min: 0 })
  aiImageMetadataUsed: number;

  @Prop()
  aiImageMetadataUsageKey?: string;

  @Prop({ default: 0 })
  monthlyEmailLimit: number;

  @Prop({ default: 0 })
  videoUploadLimitMinutes: number;

  @Prop({ default: 'hd', enum: ['hd', '4k'] })
  videoUploadQuality: 'hd' | '4k';

  @Prop({ default: 0 })
  storageUsedBytes: number;

  @Prop({ default: 0 })
  monthlyEmailsUsed: number;

  @Prop({ type: Object, default: {} })
  planFeatures: Record<string, boolean>;

  @Prop({ default: false })
  supportBlocked: boolean;

  @Prop()
  monthlyUsageKey?: string;

  @Prop()
  planActivatedAt?: Date;

  @Prop({ enum: ['month', 'year'] })
  planBillingInterval?: 'month' | 'year';

  @Prop()
  planExpiresAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ customerId: 1 }, { name: 'customerId_unique', unique: true, partialFilterExpression: { customerId: { $type: 'number' } } });

UserSchema.index({planExpiresAt:1,_id:1});
UserSchema.index({studioPlanExpiresAt:1,_id:1});
