import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { PlanCheckoutCustomer } from '../plan-checkout-customer';

export type PlanPurchaseDocument = HydratedDocument<PlanPurchase>;

@Schema({ timestamps: true })
export class PlanPurchase {
  @Prop({type:String,enum:['client-gallery','studio-manager'],default:'client-gallery'}) productType:'client-gallery'|'studio-manager';
  @Prop() expiresAt?:Date;
  @Prop({ required: true, index: true }) userId: string;
  @Prop({ required: true }) planId: string;
  @Prop({ min: 0 }) originalAmount?: number;
  @Prop({ min: 0, max: 100 }) discountPercent?: number;
  @Prop() galleryPlanId?: string;
  @Prop({ required: true }) planName: string;
  @Prop({ type: Object }) customer?: PlanCheckoutCustomer;
  @Prop({ required: true, default: 0 }) amount: number;
  @Prop({ required: true, enum: ['month', 'year'], default: 'month' }) billingInterval: 'month' | 'year';
  @Prop({ required: true, enum: ['admin', 'checkout', 'free'] }) source: 'admin' | 'checkout' | 'free';
  @Prop({ unique: true, sparse: true }) stripeSessionId?: string;
  @Prop({ unique: true, sparse: true }) paypalOrderId?: string;
  @Prop({ enum: ['stripe', 'paypal', 'admin', 'free'] }) paymentProvider?: 'stripe' | 'paypal' | 'admin' | 'free';
  @Prop({ required: true, enum: ['active', 'paid'] }) status: 'active' | 'paid';
}

export const PlanPurchaseSchema = SchemaFactory.createForClass(PlanPurchase);

PlanPurchaseSchema.index({ createdAt: -1, _id: -1 });
PlanPurchaseSchema.index({ status: 1, createdAt: -1 });
PlanPurchaseSchema.index({ paymentProvider: 1, createdAt: -1 });
