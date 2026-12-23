import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class BrowserStateEntry {
  @Prop({ required: true }) key: string;
  @Prop({ required: true }) area: string;
  @Prop({ default: '' }) userId: string;
  @Prop({ type: String, default: null }) value: string | null;
  @Prop({ required: true }) expiresAt: Date;
}

@Schema({ versionKey: false })
export class BrowserState {
  @Prop({ type: String }) _id: string;
  @Prop({ default: 0 }) revision: number;
  @Prop({ type: [SchemaFactory.createForClass(BrowserStateEntry)], default: [] }) entries: BrowserStateEntry[];
  @Prop({ required: true }) expiresAt: Date;
}

export const BrowserStateSchema = SchemaFactory.createForClass(BrowserState);
BrowserStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
