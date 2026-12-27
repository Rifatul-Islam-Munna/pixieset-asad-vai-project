import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type BookingCollaborationInvitationDocument = HydratedDocument<BookingCollaborationInvitation>;
export type BookingCollaborationInvitationStatus = 'pending' | 'accepted' | 'declined' | 'sent' | 'failed' | 'revoked';

@Schema({ timestamps: true, autoIndex: true })
export class BookingCollaborationInvitation {
  @Prop({ required: true, index: true })
  ownerUserId: string;

  // Platform members use their real account id; external recipients use external:<email>.
  @Prop({ required: true, index: true })
  recipientUserId: string;

  @Prop({ enum: ['member', 'external'], default: 'member', index: true })
  recipientType: 'member' | 'external';

  @Prop({ required: true, index: true })
  eventId: string;

  @Prop({ required: true, index: true })
  coworkerId: string;

  @Prop({ required: true, trim: true, lowercase: true, maxlength: 180 })
  recipientEmail: string;

  @Prop({ trim: true, maxlength: 120, default: '' })
  recipientName: string;

  @Prop({ enum: ['pending', 'accepted', 'declined', 'sent', 'failed', 'revoked'], default: 'pending', index: true })
  status: BookingCollaborationInvitationStatus;

  @Prop({ enum: ['pending', 'sent', 'failed'], default: 'pending' })
  emailStatus: 'pending' | 'sent' | 'failed';

  @Prop({ trim: true, default: '' })
  emailError: string;

  @Prop({ trim: true, default: '' })
  emailTemplateId: string;

  @Prop({ default: Date.now })
  invitedAt: Date;

  @Prop()
  respondedAt?: Date;

  @Prop()
  notificationReadAt?: string;

  @Prop()
  notificationDismissedAt?: string;
}

export const BookingCollaborationInvitationSchema = SchemaFactory.createForClass(BookingCollaborationInvitation);
BookingCollaborationInvitationSchema.index(
  { ownerUserId: 1, eventId: 1, recipientUserId: 1 },
  { unique: true },
);
BookingCollaborationInvitationSchema.index({ recipientUserId: 1, status: 1, createdAt: -1 });
BookingCollaborationInvitationSchema.index({ ownerUserId: 1, eventId: 1, status: 1 });
