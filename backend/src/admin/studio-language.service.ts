import { BadRequestException, Body, Controller, Get, Injectable, Patch, UseGuards } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Model } from 'mongoose';
import { createHash } from 'node:crypto';
import { AuthGuard } from 'src/lib/auth.guard';
import { RolesGuard } from 'src/lib/roles.guard';
import { Roles } from 'src/lib/roles.decorator';
import { UserType } from 'src/user/entities/user.entity';

@Schema({ collection: 'studio_language_settings', timestamps: true, versionKey: false })
export class StudioLanguageSettings {
  @Prop({ type: String }) _id: string;
  @Prop({ type: Object, default: () => ({}) })
  overrides: Record<string, { key: string; value: string }>;
}
export const StudioLanguageSettingsSchema = SchemaFactory.createForClass(StudioLanguageSettings);

export function normalizeTranslationChanges(input: unknown) {
  if (!Array.isArray(input) || input.length > 200) throw new BadRequestException('Submit up to 200 translation changes at a time');
  const seen = new Set<string>();
  return input.map(entry => {
    if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string' || entry.key.length > 1000 ||
        (entry.value !== null && (typeof entry.value !== 'string' || entry.value.length > 2000)))
      throw new BadRequestException('Invalid translation entry');
    const key = entry.key.trim().replace(/\s+/g, ' ');
    if (!key || seen.has(key)) throw new BadRequestException('Empty or duplicate translation key');
    seen.add(key);
    const value=entry.value===null?null:entry.value.trim();
    const placeholders=(text:string)=>[...new Set(text.match(/\{\d+\}/g)||[])].sort().join(',');
    if(value && placeholders(key)!==placeholders(value)) throw new BadRequestException('Keep all numbered placeholders unchanged in: '+key.slice(0,100));
    return { key, value, hash: createHash('sha256').update(key).digest('hex') };
  });
}

@Injectable()
export class StudioLanguageService {
  constructor(@InjectModel(StudioLanguageSettings.name) private readonly model: Model<HydratedDocument<StudioLanguageSettings>>) {}
  async read() {
    const row = await this.model.findById('greek').lean();
    return Object.values(row?.overrides || {}).map(entry => ({ key: entry.key, value: entry.value }));
  }
  async update(input: unknown) {
    const entries = normalizeTranslationChanges(input);
    const set: Record<string, unknown> = {};
    const unset: Record<string, number> = {};
    for (const entry of entries) {
      const path = 'overrides.' + entry.hash;
      if (entry.value === null || entry.value === '') unset[path] = 1;
      else set[path] = { key: entry.key, value: entry.value };
    }
    if (entries.length) {
      await this.model.updateOne({ _id: 'greek' }, { $setOnInsert: { _id: 'greek' } }, { upsert: true, setDefaultsOnInsert: false });
      // Atomic per-key patch: editing one translation cannot overwrite another admin's other changes.
      await this.model.updateOne({ _id: 'greek' }, {
        ...(Object.keys(set).length ? { $set: set } : {}),
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
      });
    }
    return this.read();
  }
}

@Controller('studio-language')
@UseGuards(AuthGuard)
export class StudioLanguageController {
  constructor(private readonly service: StudioLanguageService) {}
  @Get()
  async read() { return { data: await this.service.read() }; }
}

@Controller('admin/studio-language')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserType.ADMIN)
export class AdminStudioLanguageController {
  constructor(private readonly service: StudioLanguageService) {}
  @Get()
  async read() { return { data: await this.service.read() }; }
  @Patch()
  async update(@Body('changes') changes: unknown) { return { data: await this.service.update(changes) }; }
}
