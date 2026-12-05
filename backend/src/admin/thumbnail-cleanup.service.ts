import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { Connection, Model, Types } from 'mongoose';
import { CollectionImage, CollectionImageDocument } from 'src/collections/entities/collection-image.entity';
import { MinioService } from 'src/lib/minio.service';
import { backgroundWorkerEnabled, releaseBackgroundWork, tryAcquireBackgroundWork } from 'src/lib/runtime-role';
import { CleanupPending, ThumbnailCleanupJob, ThumbnailCleanupJobDocument } from './entities/thumbnail-cleanup-job.entity';

const ID = 'legacy-thumbnail-cleanup';
const BATCH = 20;
const THUMB = /^thumb-\d{13}-\d{1,10}\.jpg$/;
const GALLERY = /^(gallery-\d{13}-\d{1,10}\.jpg|raw\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+)$/;
const active = ['queued', 'running'];
const candidateQuery = { mediaType: { $ne: 'video' as const }, thumbnailUrl: /\/thumb-\d{13}-\d{1,10}\.jpg$/ };

type Photo = { _id: any; userId: string; collectionId: string; url: string; thumbnailUrl?: string; filename?: string; originalObjectKey?: string; mediaType?: string; metadata?: any };
type Outcome = 'deleted' | 'skipped';

@Injectable()
export class ThumbnailCleanupService {
  private running = false;
  private readonly logger = new Logger(ThumbnailCleanupService.name);
  constructor(
    @InjectModel(ThumbnailCleanupJob.name) private readonly jobs: Model<ThumbnailCleanupJobDocument>,
    @InjectModel(CollectionImage.name) private readonly images: Model<CollectionImageDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly storage: MinioService,
  ) {}

  async status() {
    const job = await this.jobs.findById(ID).lean();
    return {
      status: job?.status || 'idle', scanned: job?.scanned || 0,
      deleted: job?.deleted || 0, skipped: job?.skipped || 0,
      reclaimedBytes: job?.reclaimedBytes || 0, lastError: job?.lastError || '',
      startedAt: job?.startedAt, finishedAt: job?.finishedAt, batchSize: BATCH,
    };
  }

  async start(confirm: boolean) {
    if (confirm !== true) throw new BadRequestException('Explicit cleanup confirmation is required');
    // One durable singleton for every API instance. Repeated clicks cannot start another scan.
    try {
      await this.jobs.updateOne({ _id: ID }, { $setOnInsert: { status: 'idle' } }, { upsert: true });
    } catch (error) {
      if ((error as any)?.code !== 11000) throw error;
    }
    const resumed = await this.jobs.updateOne({ _id: ID, status: 'failed' }, {
      $set: { status: 'queued', lastError: '', leaseToken: '' }, $unset: { leaseUntil: 1, finishedAt: 1 },
    });
    if (!resumed.modifiedCount) {
      await this.jobs.updateOne({ _id: ID, status: { $in: ['idle', 'completed'] } }, {
        $set: { status: 'queued', cursor: '', upperBound: '', scanned: 0, deleted: 0, skipped: 0, reclaimedBytes: 0, lastError: '', leaseToken: '', startedAt: new Date() },
        $unset: { pending: 1, leaseUntil: 1, finishedAt: 1 },
      });
    }
    return this.status();
  }

  private async checkpoint(token: string, changes: any) {
    const result = await this.jobs.updateOne({ _id: ID, leaseToken: token, status: 'running' }, changes);
    if (!result.matchedCount) throw new Error('Cleanup lease lost');
  }

  @Interval(3000)
  async tick() {
    if (this.running || !backgroundWorkerEnabled()) return;
    const available = { _id: ID, status: { $in: active }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: new Date() } }] };
    if (!(await this.jobs.exists(available).catch(() => false))) return;
    if (!tryAcquireBackgroundWork('legacy-thumbnail-cleanup')) return;
    this.running = true;
    const token = randomUUID();
    let claimed = false;
    try {
      const job = await this.jobs.findOneAndUpdate(available, {
        $set: { status: 'running', leaseToken: token, leaseUntil: new Date(Date.now() + 180000) },
      }, { returnDocument: 'after' }).lean();
      if (!job) return;
      claimed = true;
      let cursor = job.cursor;
      let upperBound = job.upperBound;
      if (!upperBound) {
        const last = await this.images.findOne(candidateQuery).sort({ _id: -1 }).select('_id').lean();
        if (!last) {
          await this.checkpoint(token, { $set: { status: 'completed', finishedAt: new Date() } });
          return;
        }
        upperBound = String(last._id);
        await this.checkpoint(token, { $set: { upperBound } });
      }
      // Recover a row already journaled before the last restart or failure.
      if (job.pending) {
        const outcome = await this.finishPending(job.pending, token);
        await this.recordOutcome(token, job.pending.imageId, outcome, job.pending.bytes);
        cursor = job.pending.imageId;
      }
      const rows = await this.images.find({
        ...candidateQuery,
        _id: { ...(cursor ? { $gt: new Types.ObjectId(cursor) } : {}), $lte: new Types.ObjectId(upperBound) },
      }).sort({ _id: 1 }).limit(BATCH).select('userId collectionId url thumbnailUrl filename mediaType metadata +originalObjectKey').lean();
      for (const row of rows) {
        await this.checkpoint(token, { $set: { leaseUntil: new Date(Date.now() + 180000) } });
        const pending = await this.prepare(row as Photo);
        if (!pending) {
          await this.recordOutcome(token, String(row._id), 'skipped', 0);
          continue;
        }
        await this.checkpoint(token, { $set: { pending } });
        const outcome = await this.finishPending(pending, token);
        await this.recordOutcome(token, pending.imageId, outcome, pending.bytes);
      }
      if (rows.length < BATCH) await this.checkpoint(token, { $set: { status: 'completed', finishedAt: new Date() } });
    } catch (error) {
      this.logger.warn('Thumbnail cleanup paused: ' + String((error as Error)?.message || error));
      if (claimed) await this.jobs.updateOne({ _id: ID, leaseToken: token }, {
        $set: { status: 'failed', lastError: String((error as Error)?.message || error).slice(0, 300) },
      }).catch(() => undefined);
    } finally {
      if (claimed) await this.jobs.updateOne({ _id: ID, leaseToken: token }, { $unset: { leaseUntil: 1 }, $set: { leaseToken: '' } }).catch(() => undefined);
      this.running = false;
      releaseBackgroundWork();
    }
  }

  private async recordOutcome(token: string, cursor: string, outcome: Outcome, bytes: number) {
    await this.checkpoint(token, {
      $set: { cursor }, $unset: { pending: 1 },
      $inc: { scanned: 1, deleted: outcome === 'deleted' ? 1 : 0, skipped: outcome === 'skipped' ? 1 : 0, reclaimedBytes: outcome === 'deleted' ? bytes : 0 },
    });
  }

  private safeKeys(row: Photo, thumbnailUrl: string) {
    const thumbnailKey = this.storage.cleanupPublicKey(thumbnailUrl);
    const galleryKey = this.storage.cleanupPublicKey(row.url);
    if (!thumbnailKey || !THUMB.test(thumbnailKey) || !galleryKey || !GALLERY.test(galleryKey) ||
      thumbnailKey === galleryKey || row.mediaType === 'video' || row.metadata?.storageMode === 'original-imagor' ||
      row.metadata?.storageMode === 'original-imgproxy') return null;
    const protectedRefs = [row.filename, row.originalObjectKey, row.metadata?.directUploadObjectKey];
    if (protectedRefs.some(value => typeof value === 'string' && value.includes(thumbnailKey)) || JSON.stringify(row.metadata || {}).includes(thumbnailKey)) return null;
    return { thumbnailKey, galleryKey };
  }

  private async prepare(row: Photo): Promise<CleanupPending | null> {
    const thumb = String(row.thumbnailUrl || '');
    const keys = this.safeKeys(row, thumb);
    if (!keys || await this.hasOtherReference(row, keys.thumbnailKey, thumb)) return null;
    const [gallery, thumbnail] = await Promise.all([
      this.storage.inspectCleanupPublicObject(row.url),
      this.storage.inspectCleanupPublicObject(thumb),
    ]);
    if (!gallery || gallery.bytes <= 0 || !gallery.contentType.startsWith('image/') || !thumbnail ||
      thumbnail.bytes <= 0 || thumbnail.contentType.toLowerCase() !== 'image/jpeg' || !thumbnail.etag) return null;
    return { imageId: String(row._id), userId: row.userId, collectionId: row.collectionId, thumbnailUrl: thumb, galleryUrl: row.url, bytes: thumbnail.bytes, etag: thumbnail.etag, rewired: false };
  }

  private async finishPending(pending: CleanupPending, token: string): Promise<Outcome> {
    const row = await this.images.findById(pending.imageId).select('userId collectionId url thumbnailUrl filename mediaType metadata +originalObjectKey').lean() as Photo | null;
    if (!row || row.userId !== pending.userId || row.collectionId !== pending.collectionId || row.url !== pending.galleryUrl) return 'skipped';
    const keys = this.safeKeys(row, pending.thumbnailUrl);
    if (!keys || (row.thumbnailUrl !== pending.thumbnailUrl && row.thumbnailUrl !== pending.galleryUrl)) return 'skipped';
    // Never delete a file still used as a cover, another image, order, album, etc.
    if (await this.hasOtherReference(row, keys.thumbnailKey, pending.thumbnailUrl)) return 'skipped';
    const gallery = await this.storage.inspectCleanupPublicObject(pending.galleryUrl);
    if (!gallery || gallery.bytes <= 0 || !gallery.contentType.startsWith('image/')) return 'skipped';
    const thumbnail = await this.storage.inspectCleanupPublicObject(pending.thumbnailUrl);
    if (thumbnail && (thumbnail.etag !== pending.etag || thumbnail.bytes !== pending.bytes || thumbnail.contentType.toLowerCase() !== 'image/jpeg')) return 'skipped';
    if (!thumbnail && !pending.rewired && row.thumbnailUrl !== pending.galleryUrl) return 'skipped';

    if (row.thumbnailUrl === pending.thumbnailUrl) {
      const result = await this.images.updateOne({
        _id: row._id, userId: row.userId, collectionId: row.collectionId, url: pending.galleryUrl, thumbnailUrl: pending.thumbnailUrl,
      }, { $set: { thumbnailUrl: pending.galleryUrl } });
      if (!result.matchedCount) return 'skipped';
    }
    await this.checkpoint(token, { $set: { 'pending.rewired': true, leaseUntil: new Date(Date.now() + 180000) } });
    // Recheck immediately before deletion, after the canonical gallery reference is saved.
    if (await this.hasOtherReference(row, keys.thumbnailKey, pending.thumbnailUrl)) return 'skipped';
    await this.checkpoint(token, { $set: { leaseUntil: new Date(Date.now() + 180000) } });
    if (thumbnail) await this.storage.deleteVerifiedLegacyThumbnail(pending.thumbnailUrl, pending.etag, pending.bytes);
    return 'deleted';
  }

  private async hasOtherReference(row: Photo, key: string, reference: string) {
    const aliases = [...new Set([reference, ...this.storage.cleanupPublicAliases(key)])];
    // Also protect references with another host, bucket path, or a signed query string.
    const suffix = new RegExp('(?:^|/)' + key.replace(/\./g, '\\.') + '(?:[?#].*)?$');
    const match = { $in: [...aliases, suffix] };
    // Check across all users, including duplicated collection/set records.
    if (await this.images.exists({ _id: { $ne: row._id }, $or: [
      { thumbnailUrl: match }, { url: match }, { filename: match }, { originalObjectKey: match }, { 'metadata.directUploadObjectKey': match },
    ] })) return true;

    const direct: Record<string, string[]> = {
      Collection: ['coverImage'], MobileGalleryImage: ['url', 'thumbnailUrl', 'filename'],
      MobileGalleryApp: ['coverImage', 'iconUrl'], StoreOrder: ['items.imageUrl'],
      CollectionDownloadActivity: ['imageUrl'], FacePerson: ['representativeUrl'], FaceIdentity: ['representativeUrl'],
      User: ['avatar'], Blog: ['thumbnailUrl'], StoreProduct: ['images', 'previewImages'],
      StoreDefaultProduct: ['images', 'previewImages'], CollectionImageDeleteJob: ['publicReferences', 'privateObjectKeys'],
    };
    for (const [name, fields] of Object.entries(direct)) {
      const model = this.connection.models[name];
      if (model && await model.exists({ $or: fields.map(field => ({ [field]: match })) })) return true;
    }
    // Mixed document fields may contain saved album layouts, covers, and homepage assets.
    // Scan only reference-bearing records belonging to the same owner (plus global CMS).
    const mixed: Record<string, string> = {
      Collection: 'design settings', DashboardSetting: 'data', Homepage: 'logoUrl biography design settings sections content',
      MobileGalleryApp: 'design settings', MobileGallerySetting: 'data', StoreSetting: 'data settings',
      HomeCms: 'content seo auth brand legal coverTemplates emailTemplates media', Blog: 'content',
    };
    for (const [name, fields] of Object.entries(mixed)) {
      const model = this.connection.models[name];
      if (!model) continue;
      const filter = name === 'HomeCms' || name === 'Blog' ? {} : { userId: row.userId };
      const cursor = model.find(filter).select(fields).lean().cursor({ batchSize: 50 });
      try {
        for await (const doc of cursor) if (JSON.stringify(doc).includes(key)) return true;
      } finally { await cursor.close(); }
    }
    return false;
  }
}
