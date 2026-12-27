import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type BookingEventDocument = HydratedDocument<BookingEvent>;

@Schema({ timestamps: true, autoIndex: true })
export class BookingEvent {
  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, trim: true, maxlength: 180 })
  title: string;

  @Prop({ enum: ['booking', 'event'], default: 'event', index: true })
  kind: 'booking' | 'event';

  @Prop({ default: false })
  isBlock?: boolean;

  @Prop({ trim: true, maxlength: 100, default: 'Other', index: true })
  eventType: string;

  @Prop({ enum: ['full-day', 'morning', 'afternoon', 'evening', 'custom'], default: 'custom' })
  eventPeriod: 'full-day' | 'morning' | 'afternoon' | 'evening' | 'custom';

  @Prop({ trim: true, maxlength: 120, default: '' })
  activity: string;

  @Prop({ trim: true, maxlength: 2000, default: '' })
  description: string;

  @Prop({ min: 0, default: 0 })
  amount: number;

  @Prop({ trim: true, uppercase: true, maxlength: 3, default: 'EUR' })
  currency: string;

  @Prop({ enum: ['unpaid', 'deposit', 'paid'], default: 'unpaid' })
  paymentStatus: 'unpaid' | 'deposit' | 'paid';

  @Prop({ min: 0, default: 0 })
  depositAmount: number;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  participants: Array<{ name: string; email: string; phone: string; role: string }>;

  @Prop({ type: MongooseSchema.Types.Mixed })
  studioDetails?: Record<string, unknown>;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  history?: Array<Record<string, unknown>>;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: undefined })
  clientPayments?: Array<{ id: string; amount: number; date: string; status: string; method: string; note: string; openingBalance?: boolean }>;

  @Prop({ trim: true })
  sourceAppointmentId?: string;

  @Prop({ trim: true, default: '', index: true })
  relatedEventId: string;

  @Prop({ enum: ['pending', 'awaiting-client', 'confirmed', 'in-progress', 'completed', 'cancelled'], default: 'confirmed', index: true })
  status: 'pending' | 'awaiting-client' | 'confirmed' | 'in-progress' | 'completed' | 'cancelled';

  @Prop({ required: true, index: true })
  startAt: Date;

  @Prop({ required: true, index: true })
  endAt: Date;

  @Prop({ default: false })
  allDay: boolean;

  @Prop({ trim: true, maxlength: 240, default: '' })
  location: string;

  @Prop({ trim: true, maxlength: 2000, default: '' })
  notes: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  intakeResponses: Record<string, string>;

  @Prop({ trim: true, maxlength: 120, default: '' })
  clientName: string;

  @Prop({ trim: true, lowercase: true, maxlength: 180, default: '' })
  clientEmail: string;

  @Prop({ trim: true, default: '', index: true })
  contactId: string;

  @Prop({ trim: true, default: '', index: true })
  projectId: string;

  @Prop({ trim: true, maxlength: 60, default: '' })
  clientPhone: string;

  @Prop({ trim: true, default: '' })
  serviceId: string;

  @Prop({ trim: true, default: '' })
  serviceName: string;

  @Prop({ type: [String], default: [] })
  coworkerIds: string[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  collaboratorPayments: Array<{ coworkerId: string; amount: number; currency: string }>;

  @Prop({ trim: true, default: '' })
  collaboratorMemberTemplateId: string;

  @Prop({ trim: true, default: '' })
  collaboratorExternalTemplateId: string;

  @Prop({ enum: ['dashboard', 'public'], default: 'dashboard' })
  source: 'dashboard' | 'public';
}

export const BookingEventSchema = SchemaFactory.createForClass(BookingEvent);
BookingEventSchema.index({ userId: 1, startAt: 1, endAt: 1 });
BookingEventSchema.index({ userId: 1, kind: 1, status: 1, startAt: 1 });
BookingEventSchema.index({ userId:1, 'studioDetails.activities.date':1 });

BookingEventSchema.index({ userId: 1, sourceAppointmentId: 1 }, { unique: true, partialFilterExpression: { sourceAppointmentId: { $type: 'string' } } });
