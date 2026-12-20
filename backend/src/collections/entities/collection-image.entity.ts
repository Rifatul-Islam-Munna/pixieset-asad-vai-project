import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type CollectionImageDocument = HydratedDocument<CollectionImage>;

@Schema({ timestamps: true, autoIndex: true })
export class CollectionImage {
  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, index: true })
  collectionId: string;

  @Prop({ index: true })
  setId?: string;

  @Prop({ required: true })
  url: string;

  @Prop()
  thumbnailUrl?: string;

  @Prop()
  blurDataUrl?: string;

  @Prop()
  originalName?: string;

  @Prop()
  filename?: string;

  @Prop({ select: false })
  originalObjectKey?: string;

  @Prop({ select: false })
  originalFilename?: string;

  @Prop({ select: false })
  originalMimeType?: string;

  @Prop({ default: 0, select: false })
  originalSizeBytes?: number;

  @Prop()
  mimetype?: string;

  @Prop({ default: 'image', enum: ['image', 'video'], index: true })
  mediaType: 'image' | 'video';

  @Prop({ default: 0 })
  sizeBytes: number;

  @Prop({ default: 0 })
  durationSeconds?: number;

  @Prop({ default: 0 })
  width?: number;

  @Prop({ default: 0 })
  height?: number;

  @Prop({ default: false })
  watermarked: boolean;

  @Prop({ default: 0, index: true })
  order: number;

  @Prop()
  faceIndexedAt?: Date;

  @Prop({ default: 0 })
  faceCount?: number;

  @Prop({ default: 0, index: true })
  faceIndexVersion?: number;

  @Prop({ default: 0 })
  faceIndexAttempts?: number;

  @Prop({ index: true })
  faceIndexNextAttemptAt?: Date;

  @Prop()
  faceIndexLastError?: string;

  // A rejected source is retried only when a safe preview is created,
  // an explicit reindex is requested, or the index model changes.
  @Prop({ index: true })
  faceIndexBlockedVersion?: number;

  @Prop({ type: Object, default: {} })
  metadata: Record<string, unknown>;
}

export const CollectionImageSchema =
  SchemaFactory.createForClass(CollectionImage);
CollectionImageSchema.index({ collectionId: 1, order: 1, createdAt: -1 });
CollectionImageSchema.index({
  collectionId: 1,
  setId: 1,
  order: 1,
  createdAt: -1,
});
CollectionImageSchema.index({
  faceIndexVersion: 1,
  faceIndexNextAttemptAt: 1,
  createdAt: 1,
});
CollectionImageSchema.index({
  collectionId: 1,
  mediaType: 1,
  faceIndexVersion: 1,
  faceIndexedAt: -1,
});
CollectionImageSchema.index({
  collectionId: 1,
  faceIndexNextAttemptAt: 1,
  faceIndexAttempts: 1,
});

CollectionImageSchema.index({ userId: 1, collectionId: 1, url: 1 });
CollectionImageSchema.index({ userId: 1, collectionId: 1, thumbnailUrl: 1 });
