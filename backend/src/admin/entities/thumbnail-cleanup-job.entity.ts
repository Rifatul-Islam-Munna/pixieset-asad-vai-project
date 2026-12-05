import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type CleanupPending = {
  imageId: string;
  userId: string;
  collectionId: string;
  thumbnailUrl: string;
  galleryUrl: string;
  bytes: number;
  etag: string;
  rewired: boolean;
};

@Schema({ timestamps: true, versionKey: false })
export class ThumbnailCleanupJob {
  @Prop({ type: String }) _id: string;
  @Prop({ default: 'idle', enum: ['idle', 'queued', 'running', 'completed', 'failed'] }) status: string;
  @Prop({ default: '' }) cursor: string;
  @Prop({ default: '' }) upperBound: string;
  @Prop({ default: 0 }) scanned: number;
  @Prop({ default: 0 }) deleted: number;
  @Prop({ default: 0 }) skipped: number;
  @Prop({ default: 0 }) reclaimedBytes: number;
  @Prop({ default: '' }) lastError: string;
  @Prop({ default: '' }) leaseToken: string;
  @Prop() leaseUntil?: Date;
  @Prop() startedAt?: Date;
  @Prop() finishedAt?: Date;
  @Prop({ type: MongooseSchema.Types.Mixed }) pending?: CleanupPending;
}
export type ThumbnailCleanupJobDocument = HydratedDocument<ThumbnailCleanupJob>;
export const ThumbnailCleanupJobSchema = SchemaFactory.createForClass(ThumbnailCleanupJob);
