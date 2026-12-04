import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type CollectionDocument = HydratedDocument<Collection>;

@Schema({ timestamps: true, autoIndex: true })
export class Collection {
  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ trim: true })
  slug?: string;

  @Prop()
  eventDate?: Date;

  @Prop()
  presetId?: string;

  @Prop()
  coverImage?: string;

  @Prop({ type: [{ id: String, name: String, watermarkId: String, createdAt: Date }], default: [] })
  sets: { id: string; name: string; watermarkId?: string; createdAt: Date }[];

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ type: [String], default: [] })
  clientEmails: string[];

  @Prop()
  watermarkId?: string;

  @Prop()
  expiresAt?: Date;

  @Prop({ type: Object, default: {} })
  design: Record<string, unknown>;

  @Prop({ type: Object, default: {} })
  settings: Record<string, unknown>;

  @Prop({ default: 0 })
  imageCount: number;

  @Prop({ default: 'draft' })
  status: string;

  @Prop({ default: true, index: true })
  showOnHomepage: boolean;

  // Stable homepage site IDs. Missing/empty means main for legacy compatibility.
  @Prop({ type: [String], default: [] })
  homepageSiteIds: string[];

  // Missing means the historical buffalo_s index.
  @Prop({ type: String, enum: ['buffalo_s', 'facelivtv2_m', 'facelivtv2_m_int8'] })
  faceEmbeddingModel?: 'buffalo_s' | 'facelivtv2_m' | 'facelivtv2_m_int8';

  @Prop()
  faceReindexRequestedAt?: Date;

  @Prop()
  faceReindexRunId?: string;

  @Prop()
  faceReindexCompletedAt?: Date;

  @Prop({ index: true })
  faceIndexPriorityAt?: Date;

  @Prop()
  faceIndexLastServedAt?: Date;

  // Durable metadata-only sidebar materialization queue. A restart resumes
  // from the last processed group, without requiring a face reindex.
  @Prop({ index: true })
  faceSidebarPendingAt?: Date;

  @Prop()
  faceSidebarJobRevision?: string;

  @Prop()
  faceSidebarJobCursor?: string;

  @Prop()
  faceSidebarCompletedRevision?: string;

  @Prop({ type: String, enum: ['', 'preparing', 'queued', 'processing', 'completed'], default: '', index: true })
  faceReindexStatus?: 'preparing' | 'queued' | 'processing' | 'completed' | '';

  @Prop({ type: String, enum: ['', 'warming', 'ready'], default: '', index: true })
  imageCacheStatus?: '' | 'warming' | 'ready';

  @Prop({ default: 0, index: true })
  imageCacheVersion?: number;

  @Prop()
  imageCacheReadyAt?: Date;
}

export const CollectionSchema = SchemaFactory.createForClass(Collection);
CollectionSchema.index({ userId: 1, createdAt: -1 });
CollectionSchema.index({ slug: 1 });
CollectionSchema.index({ name: 1 });
CollectionSchema.index({ faceReindexStatus: 1, faceIndexLastServedAt: 1, faceReindexRequestedAt: -1 });
