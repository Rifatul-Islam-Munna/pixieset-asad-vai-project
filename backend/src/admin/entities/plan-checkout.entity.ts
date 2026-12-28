import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { PlanCheckoutCustomer } from '../plan-checkout-customer';

export type PlanCheckoutDocument = HydratedDocument<PlanCheckout>;

// Keep each attempt separate so retries and simultaneous checkouts retain their own details.
@Schema({ timestamps: true })
export class PlanCheckout {
  @Prop({ required: true }) userId: string;
  @Prop({ required: true }) planId: string;
  @Prop({ min: 0 }) originalAmount?: number;
  @Prop({ min: 0, max: 100 }) discountPercent?: number;
  @Prop() galleryPlanId?: string;
  @Prop({ min: 0 }) amount?: number;
  @Prop({ unique: true, sparse: true }) stripeSessionId?: string;
  @Prop({ unique: true, sparse: true }) paypalOrderId?: string;
  @Prop({ type: Object, required: true }) customer: PlanCheckoutCustomer;
  @Prop({ required: true, expires: 0 }) expiresAt: Date;
}

export const PlanCheckoutSchema = SchemaFactory.createForClass(PlanCheckout);
