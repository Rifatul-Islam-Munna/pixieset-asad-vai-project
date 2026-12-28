import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PlanDocument = HydratedDocument<Plan>;

@Schema({ timestamps: true, autoIndex: true })
export class Plan {
  @Prop({type:String,enum:['client-gallery','studio-manager'],default:'client-gallery',index:true}) productType: 'client-gallery' | 'studio-manager';
  @Prop({ type: String, default: '' }) studioOfferPlanId: string;
  @Prop({ default: 0, min: 0, max: 100 }) studioDiscountPercent: number;
  @Prop({default:0,min:0}) studioContactLimit:number;
  @Prop({default:0,min:0}) studioProjectLimit:number;
  @Prop({default:0,min:0}) studioProductLimit:number;
  @Prop({default:0,min:0}) studioQuestionnaireLimit:number;
  @Prop({default:0,min:0}) studioQuoteLimit:number;
  @Prop({default:0,min:0}) studioMonthlyEmails:number;
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, min: 0 })
  storageGb: number;

  // 0 means unlimited galleries.
  @Prop({ default: 0, min: 0 })
  galleryLimit: number;

  // Total public subdomains including the main subdomain. 0 means unlimited.
  @Prop({ default: 1, min: 0 })
  subdomainLimit: number;

  // Monthly AI title/description image allowance. 0 means unlimited when enabled.
  @Prop({ default: 0, min: 0 })
  aiImageMetadataLimit: number;

  @Prop({ required: true, min: 0 })
  monthlyEmails: number;

  @Prop({ default: 0, min: 0 })
  videoMinutes: number;

  @Prop({ default: 'hd', enum: ['hd', '4k'] })
  videoQuality: 'hd' | '4k';

  @Prop({ default: 0, min: 0 })
  priceMonthly: number;

  @Prop({ default: false })
  yearlyEnabled: boolean;

  @Prop({ default: 0, min: 0 })
  priceYearly: number;

  @Prop({ type: Object, default: {} })
  features: {
    aiFaceSearch?: boolean;
    aiImageMetadata?: boolean;
    downloads?: boolean;
    mobileGallery?: boolean;
    beautifulGalleries?: boolean;
    passwordProtection?: boolean;
    multipleGalleryStores?: boolean;
    advancedFaceSearch?: boolean;
    basicAnalytics?: boolean;
    advancedBranding?: boolean;
    pinSet?: boolean;
    downloadLimit?: boolean;
    coverImage?: boolean;
    layouts?: boolean;
    advancedDesign?: boolean;
    customCover?: boolean;
    store?: boolean;
    marketingEmails?: boolean;
    vipSupport?: boolean;
  };

  @Prop({ default: false })
  recommended: boolean;

  @Prop({ default: 0, min: 0 })
  sortOrder: number;

  @Prop({ default: true })
  active: boolean;
}

export const PlanSchema = SchemaFactory.createForClass(Plan);
