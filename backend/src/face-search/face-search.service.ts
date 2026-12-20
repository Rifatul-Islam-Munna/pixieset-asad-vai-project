import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, OnModuleInit, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { QdrantClient } from '@qdrant/js-client-rest';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'crypto';
import { Model, Types } from 'mongoose';
import { Collection, CollectionDocument } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageDocument } from 'src/collections/entities/collection-image.entity';
import { User, UserDocument } from 'src/user/entities/user.entity';
import { backgroundWorkerEnabled, tryAcquireBackgroundWork, releaseBackgroundWork } from 'src/lib/runtime-role';
import { BoundedTtlCache } from 'src/lib/bounded-ttl-cache';
import { AsyncTaskPool } from 'src/lib/async-task-pool';
import { ImagorService, type ImagorWatermark } from 'src/lib/imagor.service';
import { FaceIdentity, FaceIdentityDocument } from './entities/face-identity.entity';
import { FacePerson, FacePersonDocument } from './entities/face-person.entity';

type IndexedImage = Pick<
  CollectionImage,
  | 'userId'
  | 'collectionId'
  | 'url'
  | 'thumbnailUrl'
  | 'originalObjectKey'
  | 'metadata'
  | 'width'
  | 'height'
> & { _id?: unknown };
type FaceQuality = { minPixels: number; confidence: number; sharpness: number; visibleFraction: number };
type FacePoint = {
  id: string | number;
  score?: number;
  vector?: number[];
  payload?: {
    collectionId?: string;
    imageId?: string;
    url?: string;
    personId?: string;
    identityKey?: string;
    faceIndex?: number;
    referenceVersion?: string;
    quality?: FaceQuality;
    box?: { x: number; y: number; width: number; height: number };
  };
};
type DetectedFace = {
  vector: number[];
  quality?: FaceQuality;
  box: { x: number; y: number; width: number; height: number };
};
type AssignedFace = DetectedFace & { personId: string; identityKey: string };
type IdentityCandidate = { identityKey: string; centroid: number[]; faceCount: number; representativeArea: number; representativeQuality?: number };
type PersonCandidate = IdentityCandidate & { personKey: string };
type GroupKind = 'person' | 'identity';
type GroupSearchReference = { personKey: string; vector?: number[] };
type VerifiedGroupAnchor = { imageId: string; vector: number[]; score: number };
type SidebarFaceCard = {
  id: string; personId: string; imageId: string; photoCount: number; reference: string;
  verifiedPhotoCount?: number;
  verifiedMatches?: { imageId: string; score: number }[];
};
type SidebarMatchState = {
  card: SidebarFaceCard; selected: number[]; group: GroupSearchReference;
  matches: Map<string, number>; anchors: VerifiedGroupAnchor[];
  complete: boolean; recoveryScanned: number;
};
const SIDEBAR_VERIFY_POINT_BUDGET = 20_000;
const SIDEBAR_VERIFY_TIME_MS = 10_000;
const SIDEBAR_MATERIALIZE_BATCH = 16;
const SIDEBAR_SEARCH_BATCH_POINTS = 2048;
type GroupVectorPoint = { id: string; vector: number[]; payload: { kind: GroupKind; scope: string; key: string } };
const GROUP_VECTOR_BATCH = 128;
const LEGACY_MIGRATION_MAX_FAILURES = 5;
const LEGACY_MIGRATION_QUERY_TIMEOUT_MS = 10_000;
type LegacyMigrationState = {
  after?: unknown;
  exhausted: boolean;
  remainingEstimate: number | null;
  cleared: number;
};
const IDENTITY_CACHE_LIMIT = 4096;
const COLLECTION_PEOPLE_CACHE_LIMIT = 4096;
const GROUPING_CURSOR_BATCH_SIZE = 256;
const GROUPING_CACHE_TTL_MS = 60_000;
type FaceGroup = {
  representative: FacePoint;
  points: FacePoint[];
  centroid: number[];
  personId?: string;
};

const INSIGHT_VECTOR_SIZE = 512;
const DEFAULT_INSIGHT_COLLECTION = 'album_faces_insightface';
// v9 forces one slow background rebuild of older face rows so images that
// were incorrectly marked complete during an image-model/Qdrant outage are retried.
const FACE_INDEX_VERSION = 9;
const FACELIVTV2_INDEX_VERSION = 1001;
const FACELIVTV2_INT8_INDEX_VERSION = 1002;
// Profile keys select both model and embedding precision. Existing FP32
// profile names remain stable for already indexed galleries.
type RecognitionModel = 'buffalo_s' | 'facelivtv2_m' | 'facelivtv2_m_int8';
const FACELIVTV2_EMBEDDING_VERSION = 'facelivtv2_m_fp32_b556d40d_v1';
const FACELIVTV2_INT8_EMBEDDING_VERSION = 'facelivtv2_m_int8_dynamic_b556d40d_v1';
const DEFAULT_MIN_SIDEBAR_PHOTOS = 2;
const MAX_SIDEBAR_PAGE_SIZE = 128;
const FACE_SEARCH_POLICY_VERSION = 3;
const DEFAULT_FACE_REINDEX_COOLDOWN_MINUTES = 1440;

class FaceSourceFetchError extends Error {}
class FaceInputSizeError extends Error {}
function rejectsImageSize(error: unknown) {
  return error instanceof FaceInputSizeError ||
    /decompression bomb|image size .*pixels.*exceeds limit|image (?:exceeds|requires).*pixel limit/i.test(error instanceof Error ? error.message : String(error));
}
function modelInputError(payload: any, status: number, fallback: string): Error {
  const detail = payload?.detail;
  const message = typeof detail === 'string' ? detail : typeof detail?.message === 'string' ? detail.message : String(payload?.message ?? fallback);
  // Compatibility with already deployed Python images and the new structured error.
  if (detail?.code === 'IMAGE_SIZE_LIMIT' || status === 413 || rejectsImageSize(message)) return new FaceInputSizeError(message);
  return new Error(message);
}
class FaceIndexCancelled extends Error {
  constructor() { super('Face indexing superseded'); }
}
type FaceScan = {
  signal: AbortSignal; scanId: string; check: () => Promise<void>;
  runId?: string;
  waitForCommit?: () => Promise<void>;
};
type FaceIndexJob = { image: IndexedImage; priority: boolean };

/**
 * Face indexing/search service.
 * Detection is delegated to the Python image-model service so Nest does not run
 * the old CPU face-api pipeline.
 */
@Injectable()
export class FaceSearchService implements OnModuleInit {
  private readonly logger = new Logger(FaceSearchService.name);
  private qdrant?: QdrantClient;
  private ready = false;
  private readonly reindexingCollections = new Set<string>();
  // Only the designated background worker can run this lane. Mongo holds
  // the durable revision, so requests on other PM2 processes cancel it too.
  private readonly activeFaceScans = new Map<string, { collectionId: string; runId: string; cancel: () => void }>();
  private readonly backfillingUsers = new Set<string>();
  private readonly backfilledUsers = new BoundedTtlCache<boolean>(128, 128);
  // Identity values contain 512-number vectors. A TTL alone does not release
  // inactive users, and a key limit alone does not bound large owners.
  private readonly identityCache = new BoundedTtlCache<IdentityCandidate[]>(8, 8192);
  // Only the serialized indexing worker uses this cache. The durable gallery
  // revision guards it against another API process requesting a rebuild.
  private readonly collectionPeopleCache = new BoundedTtlCache<{
    revision: string; people: Map<string, PersonCandidate>;
  }>(8, 8192);
  private readonly faceSidebarCache = new BoundedTtlCache<Record<string, any>>(64, 4096);
  // Exact searches can return many vector pages; keep simultaneous heavy reads bounded.
  private readonly faceQueryPool = new AsyncTaskPool(2);
  private sidebarVerificationRunning = false;
  private nextSidebarWorkerAt = 0;
  private readonly sidebarRequests = new Map<string, Promise<Record<string, any>>>();
  private faceIndexTail: Promise<void> = Promise.resolve();
  private nextFaceIndexAt = 0;
  private readinessRefresh?: Promise<boolean>;
  private nextReadinessRefreshAt = 0;
  private backgroundSweepRunning = false;
  private nextBackgroundSweepAt = 0;
  private legacyCentroidMigrationComplete = false;
  private legacyCentroidMigrationPaused = false;
  private legacyCentroidMigrationFailures = 0;
  private legacyCentroidMigrationRepairPassUsed = false;
  private readonly legacyCentroidMigrationStates = new Map<string, LegacyMigrationState>();

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(Collection.name) private readonly collectionModel: Model<CollectionDocument>,
    @InjectModel(CollectionImage.name) private readonly imageModel: Model<CollectionImageDocument>,
    @InjectModel(FaceIdentity.name) private readonly legacyFaceIdentityModel: Model<FaceIdentityDocument>,
    @InjectModel(FacePerson.name) private readonly legacyFacePersonModel: Model<FacePersonDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly imagorService: ImagorService,
    @Optional() @InjectModel('FaceIdentityFaceLiVTv2M') private readonly facelivtv2IdentityModel?: Model<FaceIdentityDocument>,
    @Optional() @InjectModel('FacePersonFaceLiVTv2M') private readonly facelivtv2PersonModel?: Model<FacePersonDocument>,
    @Optional() @InjectModel('FaceIdentityFaceLiVTv2MInt8') private readonly facelivtv2Int8IdentityModel?: Model<FaceIdentityDocument>,
    @Optional() @InjectModel('FacePersonFaceLiVTv2MInt8') private readonly facelivtv2Int8PersonModel?: Model<FacePersonDocument>,
  ) {}

  private groupingModels(model: RecognitionModel = this.expectedImageModelName()) {
    if (model === 'buffalo_s') return { people: this.legacyFacePersonModel, identities: this.legacyFaceIdentityModel };
    if (model === 'facelivtv2_m_int8') {
      if (!this.facelivtv2Int8PersonModel || !this.facelivtv2Int8IdentityModel) {
        throw new Error('FaceLiVTv2 INT8 metadata collections are not configured');
      }
      return { people: this.facelivtv2Int8PersonModel, identities: this.facelivtv2Int8IdentityModel };
    }
    if (!this.facelivtv2PersonModel || !this.facelivtv2IdentityModel) {
      throw new Error('FaceLiVTv2 model-specific MongoDB collections are not configured');
    }
    return { people: this.facelivtv2PersonModel, identities: this.facelivtv2IdentityModel };
  }

  private get facePersonModel() { return this.groupingModels().people; }
  private get faceIdentityModel() { return this.groupingModels().identities; }

  private faceIndexVersion() {
    const model = this.expectedImageModelName();
    return model === 'buffalo_s' ? FACE_INDEX_VERSION : model === 'facelivtv2_m_int8' ? FACELIVTV2_INT8_INDEX_VERSION : FACELIVTV2_INDEX_VERSION;
  }

  private collectionUsesModel(collection: { faceEmbeddingModel?: string }) {
    return (collection.faceEmbeddingModel || 'buffalo_s') === this.expectedImageModelName();
  }

  private configuredModels(): RecognitionModel[] {
    const models: RecognitionModel[] = ['buffalo_s'];
    if (this.facelivtv2PersonModel && this.facelivtv2IdentityModel) models.push('facelivtv2_m');
    if (this.facelivtv2Int8PersonModel && this.facelivtv2Int8IdentityModel) models.push('facelivtv2_m_int8');
    return models;
  }

  onModuleInit() {
    // Face recognition is optional infrastructure, not an HTTP boot dependency.
    // In particular a cold Qdrant collection or a model container restart must
    // never prevent Nest from binding its public API port.
    this.logger.log('Starting face-search readiness check independently of HTTP startup');
    void this.refreshReadiness();
  }

  @Interval(5_000)
  pruneFaceCaches() {
    // Run on every API instance, even when its background worker is disabled.
    this.identityCache.prune();
    this.collectionPeopleCache.prune();
    this.backfilledUsers.prune();
    this.faceSidebarCache.prune();
  }

  @Interval(1_000)
  async processBackgroundFaceIndexTick() {
    if (
      !backgroundWorkerEnabled() ||
      this.legacyCentroidMigrationPaused ||
      this.backgroundSweepRunning ||
      Date.now() < this.nextBackgroundSweepAt ||
      !tryAcquireBackgroundWork('face-index')
    )
      return;
    this.backgroundSweepRunning = true;
    try {
      if (!(await this.ensureReady())) {
        this.nextBackgroundSweepAt = Date.now() + 2_000;
        return;
      }

      // One designated worker copies old vectors and verifies them in Qdrant
      // before removing Mongo fields. Do not index against a half-migrated store.
      if (!this.legacyCentroidMigrationComplete && !(await this.runLegacyCentroidMigration())) return;
      const started = Date.now();
      const batchSize = Math.floor(this.configNumber('FACE_BACKGROUND_BATCH_SIZE', 4, 1, 32));
      const batchBudget = this.configNumber('FACE_BACKGROUND_BATCH_MAX_MS', 20000, 1000, 120000);
      // Concurrency only applies to fetching/decoding/inference. The ordered
      // commit lane still owns all shared person/identity centroid mutations.
      const inferenceConcurrency = this.backgroundInferenceConcurrency();
      let processed = 0;
      while (processed < batchSize && (!processed || Date.now() - started < batchBudget)) {
        // Rebuild preparation runs only between windows, never while a scan
        // from the preceding window can still persist a group.
        const preparation = await this.collectionModel.findOne({ faceReindexStatus: 'preparing' })
          .sort({ faceReindexRequestedAt: 1 }).select('_id faceReindexRequestedAt faceReindexRunId').lean();
        if (preparation) {
          await this.prepareCollectionFaceReindex(String(preparation._id), preparation.faceReindexRequestedAt, preparation.faceReindexRunId);
        }

        const jobs = await this.pickBackgroundFaceJobs(Math.min(inferenceConcurrency, batchSize - processed));
        if (!jobs.length) {
          await this.finishCompletedReindexCollections();
          this.nextBackgroundSweepAt = Date.now() + 5000;
          break;
        }
        const scanStarted = Date.now();
        const faces = await this.indexImageWindow(jobs);
        processed += jobs.length;
        this.logger.log('Face index window photos=' + jobs.length + ' faces=' +
          faces.reduce((sum, count) => sum + count, 0) + ' elapsedMs=' + (Date.now() - scanStarted) +
          ' inferenceConcurrency=' + inferenceConcurrency);
        for (const collectionId of new Set(jobs.map(job => String(job.image.collectionId)))) {
          await this.finishCompletedReindexCollections(collectionId);
          await this.enqueueSidebarMaterialization(collectionId).catch(error => this.logger.warn('Sidebar metadata enqueue failed: ' + error.message));
        }
      }
    } catch (error) {
      this.nextBackgroundSweepAt = Date.now() + 2_000;
      this.logger.warn(
        `Background face index tick failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.nextBackgroundSweepAt = Math.max(this.nextBackgroundSweepAt, Date.now() + this.configNumber('FACE_BACKGROUND_SWEEP_GAP_MS', 100, 0, 30000));
      this.backgroundSweepRunning = false;
      releaseBackgroundWork();
    }
  }

  private backgroundInferenceConcurrency() {
    return Math.floor(this.configNumber('FACE_BACKGROUND_INFERENCE_CONCURRENCY', 1, 1, 3));
  }

  private async pickBackgroundFaceJobs(limit: number): Promise<FaceIndexJob[]> {
    const jobs: FaceIndexJob[] = [];
    const selected: string[] = [];
    for (let index = 0; index < limit; index++) {
      const now = new Date();
      const pendingFilter: Record<string, any> = {
        mediaType: { $ne: 'video' },
        faceIndexBlockedVersion: { $ne: this.faceIndexVersion() },
        ...(selected.length ? { _id: { $nin: [...selected] } } : {}),
        $and: [
          { $or: [{ faceIndexedAt: { $exists: false } }, { faceIndexVersion: { $ne: this.faceIndexVersion() } }] },
          { $or: [{ faceIndexNextAttemptAt: { $exists: false } }, { faceIndexNextAttemptAt: { $lte: now } }] },
        ],
      };
      // Re-read last-served order per slot so multiple active galleries
      // rotate as before; a window never selects the same photo twice.
      const activeCollections = await this.collectionModel.find({
        faceReindexStatus: { $in: ['queued', 'processing'] },
      }).sort({ faceIndexLastServedAt: 1, faceReindexRequestedAt: -1 }).limit(32)
        .select('_id faceReindexRequestedAt').lean();
      const activeIds = activeCollections.map(item => String(item._id));
      const recentCollections = await this.collectionModel.find({
        faceIndexPriorityAt: { $gte: new Date(now.getTime() - 10 * 60 * 1000) },
      }).sort({ faceIndexPriorityAt: -1 }).limit(12).select('_id').lean();
      const recentIds = recentCollections.map(item => String(item._id));
      const preparingCollections = await this.collectionModel.find({ faceReindexStatus: 'preparing' }).select('_id').lean();
      const blocked = preparingCollections.map(item => String(item._id));
      const pick = (ids?: string[]) => this.imageModel.findOne({
        ...pendingFilter,
        collectionId: { ...(ids ? { $in: ids } : {}), $nin: blocked },
      }).sort({ faceIndexNextAttemptAt: 1, createdAt: 1 }).select('+originalObjectKey').lean();
      let image = await this.pickManualReindexImage(activeCollections, pick);
      if (!image && recentIds.length) image = await pick(recentIds);
      if (!image) image = await pick();
      if (!image) break;
      const imageId = String(image._id);
      if (selected.includes(imageId)) throw new Error('Duplicate photo selected for face inference window');
      selected.push(imageId);
      const collectionId = String(image.collectionId);
      await this.collectionModel.updateOne({ _id: image.collectionId, faceReindexStatus: 'queued' }, { $set: { faceReindexStatus: 'processing' } });
      jobs.push({ image: image as IndexedImage, priority: activeIds.includes(collectionId) || recentIds.includes(collectionId) });
    }
    return jobs;
  }

  private async pickManualReindexImage<T>(
    jobs: readonly { _id: unknown; faceReindexRequestedAt?: Date }[],
    pick: (ids: string[]) => PromiseLike<T | null>,
  ): Promise<T | null> {
    for (const job of jobs) {
      const id = String(job._id);
      const image = await pick([id]);
      // Also rotate galleries with only delayed retries, so they cannot
      // occupy every slot in the bounded active-job list indefinitely.
      const result = await this.collectionModel.updateOne({
        _id: id, faceReindexStatus: { $in: ['queued', 'processing'] },
        ...(job.faceReindexRequestedAt ? { faceReindexRequestedAt: job.faceReindexRequestedAt } : {}),
      }, { $set: { faceIndexLastServedAt: new Date() } });
      if (image && result.matchedCount !== 0) return image;
    }
    return null;
  }

  private async ensureReady() {
    if (this.ready && this.qdrant) return true;
    if (Date.now() < this.nextReadinessRefreshAt) return false;
    return this.refreshReadiness();
  }

  private async refreshReadiness() {
    if (this.readinessRefresh) return this.readinessRefresh;
    this.readinessRefresh = (async () => {
      this.ready = false;
      try {
        // Validate the selected profile before creating or opening any index.
        this.expectedImageModelName();
        await this.initQdrant();
        await this.checkImageModel();
      } catch (error) {
        this.ready = false;
        this.qdrant = undefined;
        this.logger.error('Face-search initialization failed; ordinary API remains available: ' +
          (error instanceof Error ? error.message : String(error)));
      }
      const ready = Boolean(this.ready && this.qdrant);
      this.nextReadinessRefreshAt = ready ? 0 : Date.now() + 30_000;
      return ready;
    })().finally(() => {
      this.readinessRefresh = undefined;
    });
    return this.readinessRefresh;
  }

  async indexImage(image: IndexedImage, priority = false) {
    return (await this.indexImageWindow([{ image, priority }]))[0] ?? 0;
  }

  private async indexImageWindow(jobs: FaceIndexJob[]): Promise<number[]> {
    if (!this.legacyCentroidMigrationComplete || !jobs.length) return jobs.map(() => 0);
    const runWindow = async () => {
      // Every request may infer independently, but its commit waits for all
      // earlier photos in this window (even if one failed or was cancelled).
      // Keep the outer tail too: independently submitted upload jobs cannot
      // overlap the window's grouping/persistence work.
      let previous: Promise<void> = Promise.resolve();
      const runs = jobs.map(({ image, priority }) => {
        const gate = previous;
        const run = this.runQueuedFaceIndex(image, priority, () => gate);
        const settled = run.then(() => undefined, () => undefined);
        previous = Promise.all([gate, settled]).then(() => undefined);
        return run;
      });
      const results = await Promise.allSettled(runs);
      const rejected = results.find(result => result.status === 'rejected');
      if (rejected?.status === 'rejected') throw rejected.reason;
      return results.map(result => result.status === 'fulfilled' ? result.value : 0);
    };
    const run = this.faceIndexTail.then(runWindow, runWindow);
    this.faceIndexTail = run.then(() => undefined, () => undefined);
    return run;
  }

  private async runQueuedFaceIndex(image: IndexedImage, priority = false, waitForCommit?: () => Promise<void>) {
    const waitMs = Math.max(0, this.nextFaceIndexAt - Date.now());
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    const collectionId = String(image.collectionId || '');
    const snapshot = await this.collectionModel.findOne({ _id: collectionId })
      .select('faceReindexStatus faceReindexRequestedAt faceReindexRunId faceEmbeddingModel').lean();
    if (!snapshot || snapshot.faceReindexStatus === 'preparing') return 0;
    const storedImage = image as IndexedImage & { faceIndexedAt?: Date; faceIndexVersion?: number };
    if (!this.collectionUsesModel(snapshot) || (storedImage.faceIndexedAt && storedImage.faceIndexVersion !== this.faceIndexVersion())) {
      // Use the existing durable preparation lane, never mix a partially
      // rebuilt gallery with its previous model or index revision.
      const now = new Date();
      await this.collectionModel.updateOne({
        _id: collectionId, faceReindexStatus: { $ne: 'preparing' },
        ...(snapshot.faceReindexRunId ? { faceReindexRunId: snapshot.faceReindexRunId } : { faceReindexRunId: { $exists: false } }),
      }, {
        $set: { faceReindexStatus: 'preparing', faceReindexRequestedAt: now, faceReindexRunId: randomUUID(), faceIndexPriorityAt: now },
        $unset: { faceReindexCompletedAt: 1, faceIndexLastServedAt: 1 },
      });
      return 0;
    }
    const runId = this.scanRevision(snapshot);
    const controller = new AbortController();
    const scanId = randomUUID();
    const cancel = () => {
      if (controller.signal.aborted) return;
      controller.abort(new FaceIndexCancelled());
      void this.cancelImageModelScan(scanId);
    };
    const check = async () => {
      controller.signal.throwIfAborted();
      const current = await this.collectionModel.findOne({ _id: collectionId })
        .select('faceReindexStatus faceReindexRequestedAt faceReindexRunId faceEmbeddingModel').maxTimeMS(2000).lean();
      if (!current || current.faceReindexStatus === 'preparing' || !this.collectionUsesModel(current) || this.scanRevision(current) !== runId) cancel();
      controller.signal.throwIfAborted();
    };
    this.activeFaceScans.set(scanId, { collectionId, runId, cancel });
    let stopped = false;
    let poll: ReturnType<typeof setTimeout> | undefined;
    const monitor = async () => {
      try { await check(); } catch (error) {
        if (!controller.signal.aborted) this.logger.warn('Face cancellation check unavailable: ' + (error instanceof Error ? error.message : String(error)));
      } finally {
        if (!stopped && !controller.signal.aborted) poll = setTimeout(monitor, 500);
      }
    };
    poll = setTimeout(monitor, 500);
    try {
      await check();
      return await this.indexImageNow(image, { signal: controller.signal, scanId, check, runId, waitForCommit });
    } catch (error) {
      if (!controller.signal.aborted && !(error instanceof FaceIndexCancelled)) throw error;
      this.logger.log('Face scan cancelled collection=' + collectionId + ' image=' + String(image._id));
      return 0;
    } finally {
      stopped = true;
      if (poll) clearTimeout(poll);
      this.activeFaceScans.delete(scanId);
      this.nextFaceIndexAt = controller.signal.aborted ? 0 : Date.now() + this.faceIndexGapMs(priority);
    }
  }

  private scanRevision(collection: { faceReindexRunId?: string; faceReindexRequestedAt?: Date }) {
    return collection.faceReindexRunId || String(collection.faceReindexRequestedAt || '');
  }

  private cancelSupersededScan(collectionId: string, previousRunId: string) {
    for (const active of this.activeFaceScans.values()) {
      if (active.collectionId === collectionId && active.runId === previousRunId) active.cancel();
    }
  }

  private async cancelImageModelScan(scanId: string) {
    const url = this.imageModelUrl();
    if (!url) return;
    try {
      const response = await fetch(url.replace(/\/$/, '') + '/v1/faces/cancel/' + encodeURIComponent(scanId), {
        method: 'POST', headers: this.imageModelHeaders(), signal: AbortSignal.timeout(2500),
      });
      await response.body?.cancel();
      if (!response.ok && response.status !== 404) this.logger.warn('Image model cancellation HTTP ' + response.status);
    } catch {
      // Closing the inference HTTP request is also a cancellation signal.
      // A model that is restarting cannot commit anything into our databases.
    }
  }

  private async indexImageNow(image: IndexedImage, scan?: FaceScan) {
    if (!(await this.ensureReady())) return 0;

    const imageId = image._id?.toString();
    const collectionId = String(image.collectionId ?? '');
    if (!imageId || !image.url || !collectionId) return 0;

    const sources = this.faceIndexImageSources(image);
    const started = Date.now();
    const beforeCommit = async () => {
      // Revalidate only after the previous photo has finished mutating
      // shared state. Reindex/cancellation while waiting cannot persist.
      await scan?.waitForCommit?.();
      await scan?.check();
    };
    let faces: DetectedFace[] | undefined;
    let sizeRejection: string | undefined;
    for (const sourceUrl of sources) {
      try {
        faces = await this.extractFacesFromImageUrl(sourceUrl, scan);
      } catch (error) {
        scan?.signal.throwIfAborted();
        const message = error instanceof Error ? error.message : String(error);
        if (rejectsImageSize(error)) {
          sizeRejection = message;
          // The model rejected the file BEFORE inference. A different, resized
          // source is safe to try; relaying these same bytes would do no good.
          continue;
        }
        if (!(error instanceof FaceSourceFetchError)) {
          await beforeCommit();
          await this.markFaceIndexFailure(imageId, message);
          this.logger.warn('Face URL scan failed without duplicate inference for ' + imageId + ': ' + message);
          return 0;
        }
        this.logger.warn('Face source fetch failed for ' + imageId + '; trying byte upload: ' + message);
      }

      if (faces === undefined) {
        try {
          const buffer = await this.readImage(sourceUrl, scan?.signal);
          if (!buffer) throw new Error('image download failed');
          faces = await this.extractFaces(buffer, scan);
        } catch (error) {
          scan?.signal.throwIfAborted();
          const message = error instanceof Error ? error.message : String(error);
          if (rejectsImageSize(error) || /exceeds 16 MiB download limit/i.test(message)) {
            sizeRejection = message;
            continue;
          }
          await beforeCommit();
          await this.markFaceIndexFailure(imageId, message);
          this.logger.warn('Face indexing failed for ' + imageId + ': ' + message);
          return 0;
        }
      }
      if (faces !== undefined) {
        if (sizeRejection) this.logger.log('Face indexing recovered using a resized preview for ' + imageId);
        break;
      }
    }
    if (faces === undefined) {
      await beforeCommit();
      if (sizeRejection) {
        await this.markFaceIndexBlocked(imageId, sizeRejection);
        this.logger.warn('Face indexing skipped oversized image ' + imageId + '; no safe preview available. Reindex after generating a resized preview.');
      } else {
        await this.markFaceIndexFailure(imageId, 'image download failed');
      }
      return 0;
    }

    const modelMs = Date.now() - started;
    const commitWaitStarted = Date.now();
    await beforeCommit();
    const commitWaitMs = Date.now() - commitWaitStarted;
    const commitStarted = Date.now();
    // A previous window member may have hit a storage error or queued a
    // rebuild. Do not commit more inferred vectors into a degraded store.
    if (!this.ready || !this.qdrant) return 0;
    // A failed inference must not remove the existing searchable faces.
    try {
      await this.deleteImageFaces(collectionId, imageId, true);
    } catch (error) {
      scan?.signal.throwIfAborted();
      await this.markFaceIndexFailure(imageId, 'old vector cleanup failed: ' + (error instanceof Error ? error.message : String(error)));
      return 0;
    }
    await scan?.check();
    const deleteMs = Date.now() - commitStarted;
    if (!faces.length) {
      await this.markFaceIndexSuccess(imageId, 0);
      this.logger.log('Face index saved collection=' + collectionId + ' image=' + imageId + ' faces=0 modelRequestMs=' + modelMs + ' commitWaitMs=' + commitWaitMs + ' deleteMs=' + deleteMs + ' persistMs=' + (Date.now() - commitStarted - deleteMs));
      return 0;
    }

    let assignedFaces: AssignedFace[];
    let groupingMs = 0;
    let vectorWriteMs = 0;
    try {
      const referenceVersion = randomUUID();
      assignedFaces = await this.assignPersonIds(String(image.userId), collectionId, imageId, image.url, faces, scan, referenceVersion);
      await scan?.check();
      groupingMs = Date.now() - commitStarted - deleteMs;
      const vectorStarted = Date.now();
      const points = assignedFaces.map((face, index) => ({
          id: this.pointId(`${collectionId}-${imageId}-${index}`),
          vector: face.vector,
          payload: {
            collectionId,
            imageId,
            personId: face.personId,
            identityKey: face.identityKey,
            faceIndex: index,
            referenceVersion,
            box: face.box,
            ...(face.quality ? { quality: face.quality } : {}),
          },
        }));
      // A stable point ID makes retries replace the same photo/face slot.
      for (let offset = 0; offset < points.length; offset += 128) {
        scan?.signal.throwIfAborted();
        await this.qdrant!.upsert(this.vectorCollection(), { wait: true, points: points.slice(offset, offset + 128) });
      }
      vectorWriteMs = Date.now() - vectorStarted;
    } catch (error) {
      scan?.signal.throwIfAborted();
      if (error instanceof FaceIndexCancelled) throw error;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn('Face index persistence failed for ' + imageId + ': ' + message);

      this.identityCache.delete(String(image.userId));
      this.collectionPeopleCache.delete(collectionId);
      this.ready = false;
      // A persistence failure may leave partial grouping writes. Queue a clean
      // rebuild instead of continuing with inconsistent derived metadata.
      const now = new Date();
      await this.collectionModel.updateOne({ _id: collectionId, faceReindexStatus: { $ne: 'preparing' } }, {
        $set: { faceReindexStatus: 'preparing', faceReindexRequestedAt: now, faceReindexRunId: randomUUID(), faceIndexPriorityAt: now },
        $unset: { faceReindexCompletedAt: 1 },
      }).catch(() => undefined);
      await this.markFaceIndexFailure(imageId, 'face persistence failed: ' + message);
      return 0;
    }

    await scan?.check();
    const progressStarted = Date.now();
    await this.markFaceIndexSuccess(imageId, faces.length);
    this.logger.log('Face index saved collection=' + collectionId + ' image=' + imageId + ' faces=' + faces.length + ' modelRequestMs=' + modelMs + ' commitWaitMs=' + commitWaitMs + ' deleteMs=' + deleteMs + ' groupingMs=' + groupingMs + ' vectorWriteMs=' + vectorWriteMs + ' progressWriteMs=' + (Date.now() - progressStarted));
    this.faceSidebarCache.delete(collectionId);
    return assignedFaces.length;
  }

  private async markFaceIndexSuccess(imageId: string, faceCount: number) {
    const result = await this.imageModel.updateOne(
      { _id: imageId },
      {
        $set: {
          faceIndexedAt: new Date(),
          faceCount,
          faceIndexVersion: this.faceIndexVersion(),
          faceIndexAttempts: 0,
          faceIndexLastError: '',
        },
        $unset: { faceIndexNextAttemptAt: 1, faceIndexBlockedVersion: 1 },
      },
    );
    if (result.matchedCount === 0) throw new Error('Face progress photo no longer exists: ' + imageId);
  }

  private async markFaceIndexBlocked(imageId: string, reason: string) {
    await this.imageModel.updateOne({ _id: imageId }, {
      $inc: { faceIndexAttempts: 1 },
      $set: { faceIndexBlockedVersion: this.faceIndexVersion(), faceIndexLastError: String(reason).slice(0, 500) },
      $unset: { faceIndexNextAttemptAt: 1 },
    });
  }

  private async markFaceIndexFailure(imageId: string, reason: string) {
    await this.imageModel.updateOne(
      { _id: imageId },
      {
        $inc: { faceIndexAttempts: 1 },
        $set: {
          faceIndexLastError: String(reason || 'Face indexing failed').slice(0, 500),
          faceIndexNextAttemptAt: new Date(Date.now() + this.configNumber('FACE_INDEX_RETRY_DELAY_MS', 60000, 1000, 3600000)),
        },
      },
    );
  }

  async deleteImageFaces(collectionId: string, imageId: string, strict = false) {
    this.faceSidebarCache.delete(collectionId);
    if (!this.ready || !this.qdrant) {
      if (strict) throw new BadRequestException('Face search is not ready');
      return;
    }

    for (const model of strict ? [this.expectedImageModelName()] : this.configuredModels()) {
      const namespace = this.vectorCollection(model);
      if (model !== this.expectedImageModelName()) {
        const exists = await this.qdrant.collectionExists(namespace).catch(error => {
          this.logger.warn('Inactive face index check failed: ' + (error?.message ?? error));
          return null;
        });
        if (!exists?.exists) continue;
      }
      await this.qdrant
      .delete(namespace, {
        wait: true,
        filter: {
          must: [
            { key: 'collectionId', match: { value: collectionId } },
            { key: 'imageId', match: { value: imageId } },
          ],
        },
      })
      .catch((error) => {
        this.logger.warn('Qdrant face delete failed: ' + (error?.message ?? error));
        if (strict) throw error;
      });
    }
  }

  async deleteCollectionFaces(collectionId: string, strict = false) {
    this.collectionPeopleCache.delete(collectionId);
    if (strict && (!this.ready || !this.qdrant)) throw new BadRequestException('Face search is not ready');
    this.faceSidebarCache.delete(collectionId);
    for (const model of strict ? [this.expectedImageModelName()] : this.configuredModels()) {
      await this.deleteCollectionFacesFromModel(collectionId, model, strict);
    }
  }

  private async deleteCollectionFacesFromModel(collectionId: string, model: RecognitionModel, strict: boolean) {
    const { people, identities } = this.groupingModels(model);
    const namespace = this.vectorCollection(model);
    const exists = this.ready && this.qdrant && (model === this.expectedImageModelName() ||
      (await this.qdrant.collectionExists(namespace).catch(error => {
        this.logger.warn('Inactive face index check failed: ' + (error?.message ?? error));
        return null;
      }))?.exists);
    if (exists && this.qdrant) {
      await this.qdrant
        .delete(namespace, {
          wait: true,
          filter: {
            must: [{ key: 'collectionId', match: { value: collectionId } }],
          },
        })
        .catch((error) => {
          this.logger.warn(`Qdrant collection face delete failed: ${error?.message ?? error}`);
          if (strict) throw error;
        });
    }

    if (this.qdrant) {
      const groupCollection = this.groupVectorCollection(model);
      const groupExists = model === this.expectedImageModelName() || (await this.qdrant.collectionExists(groupCollection).catch(() => null))?.exists;
      if (groupExists) await this.qdrant.delete(groupCollection, {
        wait: true,
        filter: { must: [{ key: 'kind', match: { value: 'person' } }, { key: 'scope', match: { value: collectionId } }] },
      }).catch(error => {
        this.logger.warn('Qdrant group deletion failed: ' + (error?.message ?? error));
        if (strict) throw error;
      });
    }
    const [owner, linkedPeople] = await Promise.all([
      this.collectionModel.findById(collectionId).select('userId').lean(),
      people.find({ collectionId }).select('identityKey faceCount imageCount').lean(),
    ]);
    if (owner?.userId && linkedPeople.length) {
      const totals = new Map<string, { faces: number; images: number }>();
      for (const person of linkedPeople) {
        const key = String(person.identityKey ?? '');
        if (!key) continue;
        const current = totals.get(key) ?? { faces: 0, images: 0 };
        current.faces += Math.max(0, Number(person.faceCount || 0));
        current.images += Math.max(0, Number(person.imageCount || 0));
        totals.set(key, current);
      }
      this.identityCache.delete(String(owner.userId));
      const writes = [...totals].map(([identityKey, counts]) => ({
        updateOne: {
          filter: { userId: String(owner.userId), identityKey, collectionIds: collectionId },
          update: {
            $pull: { collectionIds: collectionId },
            $inc: { faceCount: -counts.faces, imageCount: -counts.images },
          },
        },
      }));
      // If an earlier attempt partially succeeded, its already-unlinked
      // identities no longer match the filter. Keep other galleries intact.
      for (let offset = 0; offset < writes.length; offset += 128) {
        await identities.bulkWrite(writes.slice(offset, offset + 128), { ordered: true });
      }
    }
    await people.deleteMany({ collectionId }).catch((error) => { if (strict) throw error; });
  }

  async reindexCollectionFaces(collectionId: string) {
    if (!(await this.ensureReady()) || !this.qdrant) throw new BadRequestException('Face search is not ready');
    const now = new Date();
    const runId = randomUUID();
    const result = await this.collectionModel.updateOne({ _id: collectionId }, {
      $set: { faceReindexRequestedAt: now, faceReindexRunId: runId, faceReindexStatus: 'preparing', faceIndexPriorityAt: now },
      $unset: { faceReindexCompletedAt: 1, faceIndexLastServedAt: 1 },
    });
    if (!result.matchedCount) throw new NotFoundException('Collection not found');
    const images = await this.imageModel.countDocuments({ collectionId, mediaType: { $ne: 'video' } });
    return { collectionId, queued: true, images, faces: 0 };
  }

  async requestCollectionFaceReindex(userId: string, collectionId: string) {
    const collection = await this.collectionModel
      .findOne({ _id: collectionId, userId })
      .select('_id userId faceReindexRequestedAt faceReindexCompletedAt faceReindexStatus faceReindexRunId')
      .lean();
    if (!collection) throw new NotFoundException('Collection not found');

    await this.assertCollectionFeature(
      collectionId,
      'advancedFaceSearch',
      'Advanced Face Search',
    );

    // Do not clear face groups or consume the reindex cooldown if the model
    // or vector database cannot accept work.
    if (!(await this.ensureReady()) || !this.qdrant) {
      throw new BadRequestException('Face search is not ready. Retry when the model and vector database are online.');
    }

    const images = await this.imageModel.countDocuments({ collectionId, mediaType: { $ne: 'video' } });
    const cooldownMs = this.reindexCooldownMs();
    const now = new Date();
    const cutoff = new Date(now.getTime() - cooldownMs);
    const runId = randomUUID();

    const reserved = await this.collectionModel
      .findOneAndUpdate(
        {
          _id: collectionId,
          userId,
          $or: [
            { faceReindexRequestedAt: { $exists: false } },
            { faceReindexRequestedAt: { $lte: cutoff } },
          ],
        },
        {
          $set: {
            faceReindexRequestedAt: now,
            faceReindexRunId: runId,
            faceReindexStatus: 'preparing',
            faceIndexPriorityAt: now,
          },
          $unset: { faceReindexCompletedAt: 1, faceIndexLastServedAt: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!reserved) {
      const latest = await this.collectionModel
        .findOne({ _id: collectionId, userId })
        .select('faceReindexRequestedAt')
        .lean();
      const last = latest?.faceReindexRequestedAt
        ? new Date(latest.faceReindexRequestedAt).getTime()
        : now.getTime();
      const nextAllowedAt = new Date(last + cooldownMs);
      throw new HttpException(
        {
          message: `Face re-index can be requested again after ${nextAllowedAt.toISOString()}.`,
          nextAllowedAt,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.cancelSupersededScan(collectionId, this.scanRevision(collection));
    // Return the accepted job's initial state immediately, before cleanup.
    return {
      collectionId, queued: true, images, status: 'preparing' as const,
      totalImages: images, indexedImages: 0, missingImages: images,
      retryingImages: 0, failedImages: 0, skippedImages: 0, indexing: true,
      requestedAt: now,
      nextAllowedAt: new Date(now.getTime() + cooldownMs),
      cooldownMinutes: cooldownMs / 60000,
      ready: Boolean(this.ready && this.qdrant),
    };
  }

  private reindexCooldownMs() {
    const minutes = this.configService.get<string>('FACE_REINDEX_COOLDOWN_MINUTES');
    if (minutes !== undefined && minutes !== null && String(minutes).trim() !== '') {
      return this.configNumber('FACE_REINDEX_COOLDOWN_MINUTES', DEFAULT_FACE_REINDEX_COOLDOWN_MINUTES, 0, 43200) * 60000;
    }
    return this.configNumber('FACE_REINDEX_COOLDOWN_HOURS', 24, 0, 720) * 3600000;
  }

  async getCollectionFaceReindexStatus(userId: string, collectionId: string) {
    const collection = await this.collectionModel.findOne({ _id: collectionId, userId })
      .select('faceReindexStatus faceReindexRequestedAt faceReindexCompletedAt faceEmbeddingModel').lean();
    if (!collection) throw new NotFoundException('Collection not found');
    const cooldownMs = this.reindexCooldownMs();
    return {
      completedAt: collection.faceReindexCompletedAt,
      nextAllowedAt: collection.faceReindexRequestedAt ? new Date(new Date(collection.faceReindexRequestedAt).getTime() + cooldownMs) : null,
      cooldownMinutes: cooldownMs / 60000,
      ...(await this.faceProgressSnapshot(collection)),
    };
  }

  private async prepareCollectionFaceReindex(collectionId: string, requestedAt?: Date, runId?: string) {
    await this.deleteCollectionFaces(collectionId, true);
    await this.imageModel.updateMany({ collectionId, mediaType: { $ne: 'video' } }, {
      $set: { faceCount: 0, faceIndexAttempts: 0, faceIndexLastError: '' },
      $unset: { faceIndexedAt: 1, faceIndexVersion: 1, faceIndexNextAttemptAt: 1, faceIndexBlockedVersion: 1 },
    });
    if (requestedAt) {
      // A newer request received during cleanup stays preparing.
      await this.collectionModel.updateOne({ _id: collectionId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requestedAt, ...(runId ? { faceReindexRunId: runId } : {}) }, { $set: { faceReindexStatus: 'queued', faceEmbeddingModel: this.expectedImageModelName() } });
    }
  }

  private async finishCompletedReindexCollections(collectionId?: string) {
    const collections = await this.collectionModel
      .find({
        ...(collectionId ? { _id: collectionId } : {}),
        faceReindexStatus: { $in: ['queued', 'processing'] },
      })
      .select('_id')
      .limit(collectionId ? 1 : 20)
      .lean();

    for (const collection of collections) {
      const pending = await this.imageModel.exists({
        collectionId: String(collection._id),
        mediaType: { $ne: 'video' },
        faceIndexBlockedVersion: { $ne: this.faceIndexVersion() },
        $or: [
          { faceIndexedAt: { $exists: false } },
          { faceIndexVersion: { $ne: this.faceIndexVersion() } },
        ],
      });
      if (pending) continue;

      await this.collectionModel.updateOne(
        { _id: collection._id, faceReindexStatus: { $in: ['queued', 'processing'] } },
        {
          $set: {
            faceReindexStatus: 'completed',
            faceReindexCompletedAt: new Date(),
          },
        },
      );
    }
  }

  async searchCollection(collectionIdOrSlug: string, file?: Express.Multer.File) {
    const collection = await this.assertCollectionFeature(
      collectionIdOrSlug,
      'aiFaceSearch',
      'AI Face Search',
    );
    if (collection.faceReindexStatus === 'preparing' || !this.collectionUsesModel(collection)) throw new HttpException('Gallery face index is rebuilding for the selected model. Please retry shortly.', HttpStatus.CONFLICT);
    if (!file?.buffer?.length) {
      throw new BadRequestException('Face image is required');
    }
    if (!this.ready || !this.qdrant) {
      throw new BadRequestException('Face search is not ready');
    }

    const faces = await this.extractFaces(file.buffer);

    if (!faces.length) {
      throw new BadRequestException('No usable face found in uploaded image');
    }
    if (faces.length !== 1) {
      throw new BadRequestException('Upload a photo with just the person you want to find.');
    }

    return this.searchByVectors(
      collection._id.toString(),
      faces.map((face) => face.vector),
      collection,
    );
  }

  private async assignPersonIds(
    userId: string,
    collectionId: string,
    imageId: string,
    imageUrl: string,
    faces: DetectedFace[],
    scan?: FaceScan,
    referenceVersion?: string,
  ): Promise<AssignedFace[]> {
    // Migrate older per-collection people before matching a new upload, so
    // existing identities are reusable even if the owner never opened Settings.
    await this.backfillLegacyFacePersons(userId, scan?.signal);
    scan?.signal.throwIfAborted();
    const vectors = faces.map(face => this.normalizeVector(face.vector));
    // Each earlier face can exclude at most one candidate. Keeping only N+1
    // ranked candidates per face preserves exact matching and the runner-up
    // margin without retaining every vector in a large gallery or account.
    const cacheRevision = scan?.runId;
    const candidateStarted = Date.now();
    // Independent projected reads can overlap their database round trips.
    // Wait for both cursor scans to close on errors before advancing the lane.
    const [localRank, globalRank] = await Promise.allSettled([
      this.rankStoredGroupCandidates('person', collectionId, vectors, cacheRevision, scan?.signal),
      this.rankStoredGroupCandidates('identity', userId, vectors, undefined, scan?.signal),
    ]);
    if (localRank.status === 'rejected') throw localRank.reason;
    if (globalRank.status === 'rejected') throw globalRank.reason;
    const working = localRank.value;
    const globalPeople = globalRank.value;
    const candidateReadMs = Date.now() - candidateStarted;
    const minSimilarity = this.personSimilarity();
    const usedPersonIds = new Set<string>();
    const usedIdentityKeys = new Set<string>();
    const assigned: AssignedFace[] = [];
    const personWrites: any[] = [];
    const identityWrites: any[] = [];
    const cacheUpdates: IdentityCandidate[] = [];
    const peopleCacheUpdates: PersonCandidate[] = [];

    for (const [index, face] of faces.entries()) {
      scan?.signal.throwIfAborted();
      const vector = vectors[index];
      if (!vector) continue;

      const match = this.unambiguousMatch(
        working[index].filter(person => !usedPersonIds.has(person.personKey)),
        vector, minSimilarity,
      );

      const personKey = match?.personKey ?? this.newPersonKey(collectionId, imageId, index);
      const globalMatch = this.unambiguousMatch(
        globalPeople[index].filter(person => !usedIdentityKeys.has(person.identityKey)),
        vector, this.globalPersonSimilarity(),
      );
      const identityKey = globalMatch?.identityKey ?? this.newIdentityKey(userId, personKey);
      const area = this.boxArea(face.box);
      const oldRepresentativeArea = match?.representativeArea ?? 0;
      const qualityRank = this.representativeQuality(face.quality);
      const isNewPerson = !match;
      const replaceRepresentative = isNewPerson || (qualityRank !== undefined
        ? match?.representativeQuality === undefined || qualityRank > match.representativeQuality ||
          (qualityRank === match.representativeQuality && area >= oldRepresentativeArea)
        : match?.representativeQuality === undefined && area >= oldRepresentativeArea);
      const nextFaceCount = (match?.faceCount ?? 0) + 1;
      const nextCentroid = match
        ? this.normalizeVector(match.centroid.map((value, vectorIndex) =>
          ((value * match.faceCount) + vector[vectorIndex]) / nextFaceCount)) ?? vector
        : vector;

      personWrites.push({ updateOne: {
        filter: { collectionId, personKey },
        update: {
          $set: {
            userId,
            collectionId,
            personKey,
            identityKey,
            ...(replaceRepresentative
              ? {
                ...(qualityRank !== undefined ? { representativeQuality: qualityRank } : {}),
                representativeImageId: imageId,
                representativeFaceId: String(this.pointId(collectionId + '-' + imageId + '-' + index)),
                representativeUrl: imageUrl,
                representativeBox: face.box,
                ...(referenceVersion ? { representativeReferenceVersion: referenceVersion } : {}),
                ...(face.quality ? { representativeFaceQuality: face.quality } : {}),
              }
              : {}),
          },
          $addToSet: { imageIds: imageId },
          $inc: {
            faceCount: 1,
            imageCount: usedPersonIds.has(personKey) ? 0 : 1,
          },
        },
        upsert: true,
      } });

      peopleCacheUpdates.push({
        personKey, identityKey, centroid: nextCentroid, faceCount: nextFaceCount,
        representativeArea: replaceRepresentative ? area : oldRepresentativeArea,
        representativeQuality: replaceRepresentative && qualityRank !== undefined
          ? qualityRank : match?.representativeQuality,
      });

      const globalFaceCount = (globalMatch?.faceCount ?? 0) + 1;
      const globalCentroid = globalMatch
        ? this.normalizeVector(globalMatch.centroid.map((value, vectorIndex) =>
          ((value * globalMatch.faceCount) + vector[vectorIndex]) / globalFaceCount)) ?? vector
        : vector;
      const globalRepresentativeArea = globalMatch?.representativeArea ?? 0;

      identityWrites.push({ updateOne: {
        filter: { userId, identityKey },
        update: {
          $set: {
            userId,
            identityKey,
            lastSeenAt: new Date(),
            ...(!globalMatch || area >= globalRepresentativeArea
              ? {
                representativeImageId: imageId,
                representativeFaceId: String(this.pointId(collectionId + '-' + imageId + '-' + index)),
                representativeUrl: imageUrl,
                representativeBox: face.box,
              }
              : {}),
          },
          $addToSet: { collectionIds: collectionId },
          $inc: {
            faceCount: 1,
            imageCount: usedIdentityKeys.has(identityKey) ? 0 : 1,
          },
        },
        upsert: true,
      } });

      cacheUpdates.push({
        identityKey, centroid: globalCentroid, faceCount: globalFaceCount,
        representativeArea: Math.max(area, globalRepresentativeArea),
      });

      usedPersonIds.add(personKey);
      usedIdentityKeys.add(identityKey);
      assigned.push({ ...face, personId: personKey, identityKey });
    }

    await scan?.check();
    const writeStarted = Date.now();
    // Keep write order: recovery relies on local membership being written first.
    // Publish cache changes only after BOTH durable writes have succeeded.
    try {
      // Vector writes are bounded and use wait=true before publishing metadata.
      // The durable indexing recovery lane rebuilds on a partial persistence
      // failure; metadata lookups exclude orphaned Qdrant group points.
      await this.writeGroupVectors([
        ...peopleCacheUpdates.map(candidate => this.groupVectorPoint('person', collectionId, candidate.personKey, candidate.centroid)),
        ...cacheUpdates.map(candidate => this.groupVectorPoint('identity', userId, candidate.identityKey, candidate.centroid)),
      ]);
      if (personWrites.length) await this.facePersonModel.bulkWrite(personWrites, { ordered: true });
      if (identityWrites.length) await this.faceIdentityModel.bulkWrite(identityWrites, { ordered: true });
    } catch (error) {
      this.collectionPeopleCache.delete(collectionId);
      this.identityCache.delete(userId);
      throw error;
    }
    this.updateCachedIdentities(userId, cacheUpdates);
    this.updateCachedCollectionPeople(collectionId, cacheRevision, peopleCacheUpdates);
    const groupingWriteMs = Date.now() - writeStarted;
    if (candidateReadMs + groupingWriteMs > 500) {
      this.logger.log('Face grouping timing: candidateReadMs=' + candidateReadMs + ' groupingWriteMs=' + groupingWriteMs + ' faces=' + assigned.length);
    }
    return assigned;
  }

  async listUserFaceIdentities(
    userId: string,
    options: { page?: number; limit?: number; search?: string } = {},
  ) {
    // Listing metadata is read-only. Legacy linking runs in the designated
    // indexing lane, not concurrently on arbitrary HTTP API workers.
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    const limit = Math.max(1, Math.min(60, Math.floor(Number(options.limit) || 20)));
    const search = String(options.search ?? '').trim().slice(0, 100);
    const filter: Record<string, any> = { userId };

    if (search) {
      const escaped = [...search].map((char) => '\\^$.*+?()[]{}|'.includes(char) ? `\\${char}` : char).join('');
      const regex = new RegExp(escaped, 'i');
      const collectionMatches = await this.collectionModel
        .find({ userId, name: regex })
        .select('_id')
        .limit(100)
        .lean();
      const collectionIds = collectionMatches.map((item) => item._id.toString());
      filter.$or = [
        { name: regex },
        { identityKey: regex },
        ...(collectionIds.length ? [{ collectionIds: { $in: collectionIds } }] : []),
      ];
    }

    const [total, allTotal, identities] = await Promise.all([
      this.faceIdentityModel.countDocuments(filter),
      search ? this.faceIdentityModel.countDocuments({ userId }) : Promise.resolve(0),
      this.faceIdentityModel
        .find(filter)
        // Empty/missing names sort before strings; named people then sort A-Z.
        .sort({ name: 1, lastSeenAt: -1, updatedAt: -1 })
        .collation({ locale: 'en', strength: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    const pageCollectionIds = [
      ...new Set(identities.flatMap((identity) => (identity.collectionIds ?? []).map(String))),
    ];
    const collections = pageCollectionIds.length
      ? await this.collectionModel
          .find({ userId, _id: { $in: pageCollectionIds } })
          .select('_id name')
          .lean()
      : [];
    const collectionMap = new Map(collections.map((item) => [item._id.toString(), item.name]));
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      items: identities.map((identity) => {
        const collectionIds = [...new Set((identity.collectionIds ?? []).map(String))];
        return {
          identityKey: identity.identityKey,
          name: identity.name ?? '',
          representativeImageId: identity.representativeImageId,
          representativeFaceId: identity.representativeFaceId,
          representativeUrl: identity.representativeUrl,
          representativeBox: identity.representativeBox,
          faceCount: Number(identity.faceCount || 0),
          imageCount: Number(identity.imageCount || 0),
          collectionCount: collectionIds.length,
          collectionIds,
          collections: collectionIds.map((id) => ({ id, name: collectionMap.get(id) ?? 'Deleted collection' })),
          lastSeenAt: identity.lastSeenAt,
        };
      }),
      page,
      limit,
      total,
      allTotal: search ? allTotal : total,
      totalPages,
      hasNext: page < totalPages,
      hasPrevious: page > 1,
    };
  }

  async renameUserFaceIdentity(userId: string, identityKey: string, value?: string) {
    const name = String(value ?? '').trim();
    if (name.length > 80) throw new BadRequestException('Person name must be 80 characters or fewer.');
    const update = name ? { $set: { name } } : { $unset: { name: 1 } };
    const identity = await this.faceIdentityModel
      .findOneAndUpdate(
        { userId, identityKey },
        update,
        { returnDocument: 'after' },
      )
      .lean();
    if (!identity) throw new BadRequestException('Face identity not found.');
    this.identityCache.delete(userId);
    return { identityKey: identity.identityKey, name: identity.name ?? '' };
  }

  private identityCandidate(identity: any, vector: number[]): IdentityCandidate {
    return {
      identityKey: String(identity.identityKey ?? ''),
      centroid: vector,
      faceCount: Number(identity.faceCount || 0),
      representativeArea: Number(identity.representativeArea ?? this.boxArea(identity.representativeBox)),
      ...(Number.isFinite(identity.representativeQuality) ? { representativeQuality: Number(identity.representativeQuality) } : {}),
    };
  }

  private async *loadCollectionPeople(collectionId: string, revision?: string): AsyncGenerator<PersonCandidate> {
    const cached = revision === undefined ? undefined : this.collectionPeopleCache.get(collectionId);
    if (cached?.revision === revision && cached) {
      yield* cached.people.values();
      return;
    }
    if (cached) this.collectionPeopleCache.delete(collectionId);
    const retained = new Map<string, PersonCandidate>();
    let oversized = revision === undefined;
    const source = this.streamStoredGroupCandidates('person', collectionId);
    for await (const candidate of source) {
      if (!('personKey' in candidate)) throw new Error('Invalid collection group vector');
        if (!oversized) {
          if (retained.size < COLLECTION_PEOPLE_CACHE_LIMIT) retained.set(candidate.personKey, candidate);
          else { retained.clear(); oversized = true; }
        }
        yield candidate;
    }
    if (!oversized && revision !== undefined) {
      this.collectionPeopleCache.set(collectionId, { revision, people: retained }, GROUPING_CACHE_TTL_MS, retained.size);
    }
  }

  private updateCachedCollectionPeople(collectionId: string, revision: string | undefined, updates: PersonCandidate[]) {
    if (revision === undefined) {
      this.collectionPeopleCache.delete(collectionId);
      return;
    }
    const cached = this.collectionPeopleCache.get(collectionId);
    if (!cached || cached.revision !== revision) return;
    for (const candidate of updates) {
      if (!cached.people.has(candidate.personKey) && cached.people.size >= COLLECTION_PEOPLE_CACHE_LIMIT) {
        this.collectionPeopleCache.delete(collectionId);
        return;
      }
      // Keep the DB read order for existing keys; append new groups.
      cached.people.set(candidate.personKey, candidate);
    }
    this.collectionPeopleCache.update(collectionId, cached, cached.people.size);
  }

  private async *loadUserIdentities(userId: string): AsyncGenerator<IdentityCandidate> {
    const cached = this.identityCache.get(userId);
    if (cached) { yield* cached; return; }
    const retained: IdentityCandidate[] = [];
    let oversized = false;
    for await (const candidate of this.streamStoredGroupCandidates('identity', userId)) {
        if (!oversized) {
          if (retained.length < IDENTITY_CACHE_LIMIT) retained.push(candidate);
          else { retained.length = 0; oversized = true; }
        }
        yield candidate;
    }
    if (!oversized) this.identityCache.set(userId, retained, GROUPING_CACHE_TTL_MS, retained.length);
  }

  private updateCachedIdentity(userId: string, candidate: IdentityCandidate) {
    this.updateCachedIdentities(userId, [candidate]);
  }

  private updateCachedIdentities(userId: string, candidates: IdentityCandidate[]) {
    const cached = this.identityCache.get(userId);
    if (!cached) return;
    const positions = new Map(cached.map((candidate, index) => [candidate.identityKey, index]));
    for (const candidate of candidates) {
      const index = positions.get(candidate.identityKey);
      if (index !== undefined) cached[index] = candidate;
      else if (cached.length < IDENTITY_CACHE_LIMIT) {
        positions.set(candidate.identityKey, cached.length);
        cached.push(candidate);
      } else { this.identityCache.delete(userId); return; }
    }
    this.identityCache.update(userId, cached, cached.length);
  }

  private groupVectorCollection(model: RecognitionModel = this.expectedImageModelName()) {
    return this.vectorCollection(model) + '__groups_v1';
  }

  private groupVectorId(kind: GroupKind, scope: string, key: string) {
    const hex = createHash('sha256').update(JSON.stringify([kind, scope, key])).digest('hex').slice(0, 32);
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  private groupVectorPoint(kind: GroupKind, scope: string, key: string, vector: number[]): GroupVectorPoint {
    const normalized = Array.isArray(vector) && vector.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(vector) : undefined;
    if (!scope || !key || !normalized) throw new Error('Invalid group vector');
    return { id: this.groupVectorId(kind, scope, key), vector: normalized, payload: { kind, scope, key } };
  }

  private async writeGroupVectors(points: GroupVectorPoint[], model: RecognitionModel = this.expectedImageModelName()) {
    if (!this.qdrant) throw new Error('Qdrant group store unavailable');
    for (let offset = 0; offset < points.length; offset += GROUP_VECTOR_BATCH) {
      await this.qdrant.upsert(this.groupVectorCollection(model), { wait: true, points: points.slice(offset, offset + GROUP_VECTOR_BATCH) });
    }
  }

  private readGroupPoint(point: any, kind: GroupKind, scope: string) {
    const key = String(point.payload?.key ?? '');
    const raw = this.pointVector(point);
    const vector = raw.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(raw) : undefined;
    if (!key || point.payload?.kind !== kind || point.payload?.scope !== scope ||
        String(point.id) !== this.groupVectorId(kind, scope, key) || !vector) return undefined;
    return { key, vector };
  }

  private async readGroupVectors(kind: GroupKind, scope: string, keys: string[]) {
    if (!this.qdrant) throw new Error('Qdrant group store unavailable');
    const found = new Map<string, number[]>();
    for (let offset = 0; offset < keys.length; offset += GROUP_VECTOR_BATCH) {
      const batch = keys.slice(offset, offset + GROUP_VECTOR_BATCH);
      const requested = new Set(batch);
      const points = await this.qdrant.retrieve(this.groupVectorCollection(), {
        ids: batch.map(key => this.groupVectorId(kind, scope, key)), with_payload: true, with_vector: true,
      });
      for (const point of points) {
        const parsed = this.readGroupPoint(point, kind, scope);
        if (parsed && requested.has(parsed.key)) found.set(parsed.key, parsed.vector);
      }
    }
    return found;
  }

  private groupMetadataQuery(kind: GroupKind, scope: string, keys?: string[]) {
    const model = kind === 'person' ? this.facePersonModel : this.faceIdentityModel;
    const field = kind === 'person' ? 'personKey' : 'identityKey';
    return (model as Model<any>).find({
      [kind === 'person' ? 'collectionId' : 'userId']: scope,
      ...(keys ? { [field]: { $in: keys } } : {}),
    }).select('personKey identityKey faceCount representativeBox representativeQuality').lean();
  }

  private groupCandidate(kind: GroupKind, row: any, vector: number[]): PersonCandidate | IdentityCandidate {
    const candidate = this.identityCandidate(row, vector);
    return kind === 'person' ? { ...candidate, personKey: String(row.personKey) } : candidate;
  }

  // Exact fallback, bounded by projected metadata pages. Never reads an
  // embedding from MongoDB. Only existing metadata rows can be candidates.
  private async *streamStoredGroupCandidates(kind: GroupKind, scope: string): AsyncGenerator<PersonCandidate | IdentityCandidate> {
    const field = kind === 'person' ? 'personKey' : 'identityKey';
    const cursor = this.groupMetadataQuery(kind, scope).cursor({ batchSize: GROUPING_CURSOR_BATCH_SIZE });
    let rows: any[] = [];
    const read = async (batch: any[]) => {
      const vectors = await this.readGroupVectors(kind, scope, batch.map(row => String(row[field])));
      return batch.flatMap(row => {
        const vector = vectors.get(String(row[field]));
        // A missing centroid must not turn into a fabricated match.
        if (!vector) {
          this.logger.warn('Missing Qdrant ' + kind + ' centroid in scope=' + scope);
          return [];
        }
        return [this.groupCandidate(kind, row, vector)];
      });
    };
    try {
      for await (const row of cursor) {
        rows.push(row);
        if (rows.length >= GROUPING_CURSOR_BATCH_SIZE) {
          yield* await read(rows);
          rows = [];
        }
      }
      if (rows.length) yield* await read(rows);
    } finally { await cursor.close(); }
  }

  private async rankStoredGroupCandidates(kind: 'person', scope: string, vectors: (number[] | undefined)[], revision?: string, signal?: AbortSignal): Promise<PersonCandidate[][]>;
  private async rankStoredGroupCandidates(kind: 'identity', scope: string, vectors: (number[] | undefined)[], revision?: string, signal?: AbortSignal): Promise<IdentityCandidate[][]>;
  private async rankStoredGroupCandidates(kind: GroupKind, scope: string, vectors: (number[] | undefined)[], revision?: string, signal?: AbortSignal): Promise<IdentityCandidate[][]> {
    if (!this.qdrant) throw new Error('Qdrant group store unavailable');
    const cached = kind === 'person'
      ? (revision !== undefined ? this.collectionPeopleCache.get(scope) : undefined)
      : this.identityCache.get(scope);
    if (cached) {
      if (Array.isArray(cached)) return this.rankCandidates(cached, vectors, signal);
      if (cached.revision === revision) return this.rankCandidates(cached.people.values(), vectors, signal);
      this.collectionPeopleCache.delete(scope);
    }
    const valid = vectors.flatMap((vector, index) => vector ? [{ vector, index }] : []);
    const ranked: IdentityCandidate[][] = vectors.map(() => []);
    if (!valid.length) return ranked;
    const limit = vectors.length + 1;
    const results: any[][] = [];
    // Bound both query count and the maximum returned points per HTTP call.
    const queryBatch = Math.min(16, Math.max(1, Math.floor(1024 / limit)));
    // For very crowded images, exclude only scores that could never win
    // or affect the acceptance margin. Do not treat these as complete scopes.
    const scoreFloor = vectors.length > 64 ? Math.max(-1,
      (kind === 'person' ? this.personSimilarity() : this.globalPersonSimilarity()) -
      this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3) - 0.00001) : undefined;
    for (let offset = 0; offset < valid.length; offset += queryBatch) {
      signal?.throwIfAborted();
      const response = await this.qdrant.searchBatch(this.groupVectorCollection(), {
        searches: valid.slice(offset, offset + queryBatch).map(({ vector }) => ({
          vector, limit, params: { exact: true }, with_payload: true, with_vector: true,
          ...(scoreFloor !== undefined ? { score_threshold: scoreFloor } : {}),
          filter: { must: [{ key: 'kind', match: { value: kind } }, { key: 'scope', match: { value: scope } }] },
        })),
      });
      if (response.length !== Math.min(queryBatch, valid.length - offset)) throw new Error('Incomplete Qdrant group search');
      results.push(...response);
    }
    signal?.throwIfAborted();
    const all = new Map<string, number[]>();
    let invalid = false;
    const keysByQuery = results.map(points => points.flatMap(point => {
      const parsed = this.readGroupPoint(point, kind, scope);
      if (!parsed) { invalid = true; return []; }
      all.set(parsed.key, parsed.vector);
      return [parsed.key];
    }));
    const field = kind === 'person' ? 'personKey' : 'identityKey';
    const rows: any[] = [];
    const keys = [...all.keys()];
    for (let offset = 0; offset < keys.length; offset += 512) {
      signal?.throwIfAborted();
      rows.push(...await this.groupMetadataQuery(kind, scope, keys.slice(offset, offset + 512)));
    }
    const candidates = new Map(rows.flatMap(row => {
      const key = String(row[field]);
      const vector = all.get(key);
      return vector ? [[key, this.groupCandidate(kind, row, vector)] as const] : [];
    }));
    if (invalid || candidates.size !== all.size) {
      // A stale/orphaned point can consume a top-K slot. Fall back to the
      // exact metadata-backed scan rather than losing the real runner-up.
      return this.rankCandidates(this.streamStoredGroupCandidates(kind, scope), vectors, signal);
    }
    for (let index = 0; index < valid.length; index++) {
      const candidatesForQuery = keysByQuery[index].map(key => candidates.get(key)!);
      // Recompute ordering in Node using the normalized actual vectors.
      ranked[valid[index].index] = (await this.rankCandidates(candidatesForQuery, [valid[index].vector], signal, limit))[0];
    }
    // Cache only provably complete scopes (every exact query returned fewer
    // than the requested limit). Updates extend the snapshot, not its TTL.
    if (scoreFloor === undefined && results.every(points => points.length < limit)) {
      if (kind === 'person' && revision !== undefined && candidates.size <= COLLECTION_PEOPLE_CACHE_LIMIT) {
        this.collectionPeopleCache.set(scope, { revision, people: candidates as Map<string, PersonCandidate> }, GROUPING_CACHE_TTL_MS, candidates.size);
      } else if (kind === 'identity' && candidates.size <= IDENTITY_CACHE_LIMIT) {
        this.identityCache.set(scope, [...candidates.values()], GROUPING_CACHE_TTL_MS, candidates.size);
      }
    }
    return ranked;
  }

  private async runLegacyCentroidMigration() {
    if (this.legacyCentroidMigrationPaused) return false;
    const started = Date.now();
    try {
      for (let batch = 0; batch < 8 && Date.now() - started < 5000; batch++) {
        this.legacyCentroidMigrationComplete = await this.migrateLegacyCentroidBatch();
        this.legacyCentroidMigrationFailures = 0;
        if (this.legacyCentroidMigrationComplete) return true;
      }
    } catch (error) {
      const failures = ++this.legacyCentroidMigrationFailures;
      const reason = error instanceof Error ? error.message : 'Migration storage request failed';
      if (failures >= LEGACY_MIGRATION_MAX_FAILURES) {
        this.legacyCentroidMigrationPaused = true;
        this.logger.error('Legacy centroid migration PAUSED after ' + failures +
          ' consecutive failed attempts. Unverified MongoDB values retained; face indexing is paused. ' +
          'Stop old backend workers, check MongoDB/Qdrant, then restart the backend. Reason: ' + reason);
      } else {
        const retryMs = Math.min(60_000, 5000 * 2 ** (failures - 1));
        this.nextBackgroundSweepAt = Date.now() + retryMs;
        this.logger.warn('Legacy centroid migration retry ' + failures + '/' + LEGACY_MIGRATION_MAX_FAILURES +
          ' in ' + retryMs + 'ms; no unverified values will be removed. Reason: ' + reason);
      }
    }
    return false;
  }

  private legacyCentroidStores() {
    return this.configuredModels().flatMap(model => {
      const stores = this.groupingModels(model);
      return (['person', 'identity'] as const).map(kind => ({
        model, kind, name: model + '/' + kind,
        collection: (kind === 'person' ? stores.people : stores.identities).collection as any,
      }));
    });
  }

  private async migrateLegacyCentroidBatch() {
    if (!this.qdrant) throw new Error('Qdrant group store unavailable');
    const stores = this.legacyCentroidStores();
    const legacyFilter = { centroid: { $exists: true } };
    for (const { model, kind, name, collection } of stores) {
      let state = this.legacyCentroidMigrationStates.get(name);
      if (!state) {
        // Count once, not after every batch. The number is advisory; actual
        // completion is established by the final existence checks below.
        let remainingEstimate: number | null = null;
        try {
          remainingEstimate = await collection.countDocuments(legacyFilter, { maxTimeMS: LEGACY_MIGRATION_QUERY_TIMEOUT_MS, readPreference: 'primary' });
        } catch {
          this.logger.warn('Legacy centroid migration count unavailable for ' + name + '; continuing with bounded reads');
        }
        state = { exhausted: false, remainingEstimate, cleared: 0 };
        this.legacyCentroidMigrationStates.set(name, state);
        this.logger.log('Legacy centroid migration starting ' + name +
          ' remaining=' + (state.remainingEstimate ?? 'unknown'));
      }
      if (state.exhausted) continue;
      // The native collection API is intentional: centroid is not part of
      // the current Mongoose schema. Use the existing _id index as a keyset
      // checkpoint so we do not rescan already-cleared prefixes every batch.
      const scopeField = kind === 'person' ? 'collectionId' : 'userId';
      const keyField = kind === 'person' ? 'personKey' : 'identityKey';
      const filter = { ...legacyFilter, ...(state.after !== undefined ? { _id: { $gt: state.after } } : {}) };
      const rows: any[] = await collection.find(filter, {
        projection: { _id: 1, centroid: 1, [scopeField]: 1, [keyField]: 1 },
        hint: { _id: 1 }, maxTimeMS: LEGACY_MIGRATION_QUERY_TIMEOUT_MS, readPreference: 'primary',
      }).sort({ _id: 1 }).limit(GROUP_VECTOR_BATCH).toArray();
      if (!rows.length) {
        state.exhausted = true;
        this.logger.log('Legacy centroid migration reached end of ' + name + ' clearedThisRun=' + state.cleared);
        continue;
      }
      const points = rows.filter(row => !(Array.isArray(row.centroid) && row.centroid.length === 0))
        .map(row => this.groupVectorPoint(kind, String(row[scopeField] || ''), String(row[keyField] || ''), row.centroid));
      if (new Set(points.map(point => point.id)).size !== points.length) {
        throw new Error('Duplicate legacy group keys in ' + name + '; MongoDB values retained');
      }
      await this.writeGroupVectors(points, model);
      const stored = points.length ? await this.qdrant.retrieve(this.groupVectorCollection(model), {
        ids: points.map(point => point.id), with_payload: true, with_vector: true,
      }) : [];
      const verified = new Map(stored.map(point => [String(point.id), point]));
      for (const point of points) {
        const actual = this.readGroupPoint(verified.get(point.id) || {}, kind, point.payload.scope);
        if (!actual || actual.key !== point.payload.key || this.cosine(point.vector, actual.vector) < .99999) {
          throw new Error('Legacy centroid verification failed for ' + name + '; MongoDB values retained');
        }
      }
      // Remove only the exact old values just verified in Qdrant. The
      // compare-and-set protects against a concurrently changed value.
      // A majority-acknowledged write is required before reporting success.
      const result = await collection.bulkWrite(rows.map(row => ({
        updateOne: { filter: { _id: row._id, centroid: row.centroid }, update: { $unset: { centroid: '' } } },
      })), { ordered: true, writeConcern: { w: 'majority' } });
      const modified = result?.modifiedCount;
      if (!Number.isInteger(modified) || modified < 0 || modified > rows.length) {
        throw new Error('Legacy centroid cleanup returned no valid modifiedCount for ' + name);
      }
      // Normally modifiedCount proves the unset. If some rows were not
      // modified, verify their absence using only ids (never copy again
      // merely because the attempted batch size was 128).
      let pending = 0;
      if (modified !== rows.length) {
        const remaining: any[] = await collection.find({
          _id: { $in: rows.map(row => row._id) }, ...legacyFilter,
        }, { projection: { _id: 1 }, maxTimeMS: LEGACY_MIGRATION_QUERY_TIMEOUT_MS, readPreference: 'primary' }).limit(rows.length).toArray();
        pending = remaining.length;
      }
      const cleared = rows.length - pending;
      state.cleared += cleared;
      if (state.remainingEstimate !== null) state.remainingEstimate = Math.max(0, state.remainingEstimate - cleared);
      if (pending) {
        this.logger.warn('Legacy centroid migration incomplete ' + name + ' attempted=' + rows.length +
          ' mongoModified=' + modified + ' stillPresent=' + pending + ' clearedThisRun=' + state.cleared);
        // Never advance past uncleared rows. The bounded retry handler will
        // back off and eventually pause instead of endlessly claiming success.
        throw new Error('Legacy centroid cleanup left ' + pending + ' records in ' + name +
          '; check for old concurrent workers or MongoDB write failures');
      }
      state.after = rows[rows.length - 1]._id;
      this.logger.log('Legacy centroid migration ' + name + ' verifiedQdrant=' + points.length +
        ' mongoModified=' + modified + ' confirmedCleared=' + cleared + ' clearedThisRun=' + state.cleared +
        ' remainingEstimate=' + (state.remainingEstimate ?? 'unknown'));
      return false;
    }
    // The keyset is only an in-memory optimization. The durable checkpoint
    // is the unset field itself. Verify every registered store from the
    // beginning once before allowing new grouping writes; if an older writer
    // reintroduced a field behind a checkpoint, do not declare completion.
    const residual: string[] = [];
    for (const { name, collection } of stores) {
      const remaining = await collection.findOne(legacyFilter, {
        projection: { _id: 1 }, maxTimeMS: LEGACY_MIGRATION_QUERY_TIMEOUT_MS, readPreference: 'primary',
      });
      if (remaining) residual.push(name);
    }
    if (residual.length) {
      // Allow one corrective pass for an interrupted/concurrent legacy
      // write, but never reset the checkpoint indefinitely if an older
      // writer keeps restoring these fields. Further failures consume
      // the same bounded retry budget, requiring operator intervention.
      if (!this.legacyCentroidMigrationRepairPassUsed) {
        this.legacyCentroidMigrationRepairPassUsed = true;
        for (const name of residual) this.legacyCentroidMigrationStates.delete(name);
      }
      throw new Error('Legacy centroid fields reappeared behind a checkpoint in ' + residual.join(', ') +
        '; stop older backend workers before retrying');
    }
    this.logger.log('Legacy MongoDB centroid migration complete; grouping vectors are stored in Qdrant (all stores verified empty)');
    return true;
  }

  private async rankCandidates<T extends { centroid: number[] }>(
    source: AsyncIterable<T> | Iterable<T>, vectors: (number[] | undefined)[], signal?: AbortSignal, limitOverride?: number,
  ): Promise<T[][]> {
    const ranked: { candidate: T; score: number }[][] = vectors.map(() => []);
    const limit = limitOverride ?? vectors.length + 1;
    let processed = 0;
    for await (const candidate of source) {
      signal?.throwIfAborted();
      for (let index = 0; index < vectors.length; index++) {
        const vector = vectors[index];
        if (!vector || candidate.centroid?.length !== vector.length) continue;
        const score = this.cosine(vector, candidate.centroid);
        if (!Number.isFinite(score)) continue;
        const list = ranked[index];
        if (list.length === limit && score <= list[list.length - 1].score) continue;
        const position = list.findIndex(item => score > item.score);
        list.splice(position === -1 ? list.length : position, 0, { candidate, score });
        if (list.length > limit) list.pop();
      }
      // A giant gallery must not monopolize the HTTP event loop.
      if (++processed % 64 === 0) await new Promise<void>(resolve => setImmediate(resolve));
    }
    return ranked.map(list => list.map(item => item.candidate));
  }

  private async backfillLegacyFacePersons(userId: string, signal?: AbortSignal) {
    if (this.backfilledUsers.get(userId) || this.backfillingUsers.has(userId)) return;
    this.backfillingUsers.add(userId);
    try {
      const collections = await this.collectionModel.find({ userId }).select('_id').lean();
      const collectionIds = collections.map((item) => item._id.toString());
      if (!collectionIds.length) {
        this.backfilledUsers.set(userId, true, 600_000);
        return;
      }
      const legacy = this.facePersonModel.find({
        collectionId: { $in: collectionIds },
        $or: [{ identityKey: { $exists: false } }, { identityKey: '' }],
      }).select('collectionId personKey faceCount imageCount representativeImageId representativeFaceId representativeUrl representativeBox').lean().cursor({ batchSize: 32 });
      try {
      for await (const person of legacy) {
        signal?.throwIfAborted();
        const collectionId = String(person.collectionId);
        const vector = (await this.readGroupVectors('person', collectionId, [person.personKey])).get(person.personKey);
        if (!vector) throw new Error('Missing migrated legacy group vector');
        const [candidates] = await this.rankStoredGroupCandidates('identity', userId, [vector], undefined, signal);
        signal?.throwIfAborted();
        const best = candidates[0];
        const match = best && this.cosine(vector, best.centroid) >= this.globalPersonSimilarity() ? best : undefined;
        const identityKey = match?.identityKey ?? this.newIdentityKey(userId, person.personKey);
        const faceWeight = Math.max(1, Number(person.faceCount || 1));
        const imageWeight = Math.max(1, Number(person.imageCount || 1));
        const nextFaceCount = (match?.faceCount ?? 0) + faceWeight;
        const centroid = match
          ? this.normalizeVector(match.centroid.map((value, index) =>
            ((value * match.faceCount) + (vector[index] * faceWeight)) / nextFaceCount)) ?? vector
          : vector;
        const area = this.boxArea(person.representativeBox);

        await this.writeGroupVectors([this.groupVectorPoint('identity', userId, identityKey, centroid)]);
        await this.faceIdentityModel.updateOne(
          { userId, identityKey },
          {
            $set: {
              userId,
              identityKey,
              lastSeenAt: new Date(),
              ...(!match || area >= match.representativeArea ? {
                representativeImageId: person.representativeImageId,
                representativeFaceId: person.representativeFaceId,
                representativeUrl: person.representativeUrl,
                representativeBox: person.representativeBox,
              } : {}),
            },
            $addToSet: { collectionIds: collectionId },
            $inc: { faceCount: faceWeight, imageCount: imageWeight },
          },
          { upsert: true },
        );
        await this.facePersonModel.updateOne(
          { _id: person._id },
          { $set: { userId, identityKey } },
        );

        this.updateCachedIdentity(userId, {
          identityKey, centroid, faceCount: nextFaceCount,
          representativeArea: Math.max(area, match?.representativeArea ?? 0),
        });
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      } finally {
        await legacy.close();
      }
      this.identityCache.delete(userId);
      this.backfilledUsers.set(userId, true, 600_000);
    } finally {
      this.backfillingUsers.delete(userId);
    }
  }

  private async collectionFaceIndexProgress(collectionId: string) {
    const timeoutMs = this.configNumber('FACE_PROGRESS_QUERY_TIMEOUT_MS', 8000, 1000, 30000);
    // One collection-scoped snapshot, including photos with zero detected faces.
    const indexed = { $and: [
      { $eq: ['$faceIndexVersion', this.faceIndexVersion()] },
      { $ne: [{ $ifNull: ['$faceIndexedAt', null] }, null] },
    ] };
    const skipped = { $and: [{ $not: [indexed] }, { $eq: ['$faceIndexBlockedVersion', this.faceIndexVersion()] }] };
    try {
      const [row] = await this.imageModel.aggregate<{
        totalImages: number; indexedImages: number; retryingImages: number; skippedImages: number;
        failedImages: number; lastIndexedAt?: Date;
      }>([
        { $match: { collectionId, mediaType: { $ne: 'video' } } },
        { $group: {
          _id: null,
          totalImages: { $sum: 1 },
          indexedImages: { $sum: { $cond: [indexed, 1, 0] } },
          skippedImages: { $sum: { $cond: [skipped, 1, 0] } },
          retryingImages: { $sum: { $cond: [{ $and: [{ $not: [indexed] }, { $gt: ['$faceIndexNextAttemptAt', new Date()] }] }, 1, 0] } },
          failedImages: { $sum: { $cond: [{ $and: [{ $not: [indexed] }, { $not: [skipped] }, { $gt: ['$faceIndexAttempts', 0] }] }, 1, 0] } },
          lastIndexedAt: { $max: { $cond: [indexed, '$faceIndexedAt', null] } },
        } },
      ]).option({ maxTimeMS: timeoutMs }).exec();
      const total = row?.totalImages ?? 0;
      const done = row?.indexedImages ?? 0;
      return {
        totalImages: total, indexedImages: done, missingImages: total - done,
        skippedImages: row?.skippedImages ?? 0,
        retryingImages: row?.retryingImages ?? 0, failedImages: row?.failedImages ?? 0,
        lastIndexedAt: row?.lastIndexedAt ?? undefined,
      };
    } catch (error) {
      this.logger.warn('Face progress unavailable collection=' + collectionId + ': ' + (error instanceof Error ? error.message : String(error)));
      throw new ServiceUnavailableException('Face indexing progress is temporarily unavailable. Please retry.');
    }
  }

  private async faceProgressSnapshot(collection: { _id: unknown; faceReindexStatus?: string; faceReindexRequestedAt?: Date; faceEmbeddingModel?: string }) {
    const collectionId = String(collection._id);
    const progress = await this.collectionFaceIndexProgress(collectionId);
    const storedStatus = collection.faceReindexStatus || '';
    const status = !this.collectionUsesModel(collection) ? 'preparing' : storedStatus === 'queued' && progress.indexedImages > 0 ? 'processing' : storedStatus;
    const counts = status === 'preparing' ? {
      ...progress, indexedImages: 0, missingImages: progress.totalImages,
      retryingImages: 0, failedImages: 0, skippedImages: 0, lastIndexedAt: undefined,
    } : progress;
    return {
      collectionId, ...counts, status, model: this.expectedImageModelName(), requestedAt: collection.faceReindexRequestedAt,
      indexing: ['preparing', 'queued', 'processing'].includes(status) || counts.missingImages > (counts.skippedImages ?? 0),
      sidebarCountsRevision: (collection as { faceSidebarCompletedRevision?: string }).faceSidebarCompletedRevision ?? '',
    };
  }

  async getPublicFaceIndexProgress(collectionId: string) {
    const collection = await this.assertCollectionFeature(collectionId, 'advancedFaceSearch', 'Advanced Face Search');
    return this.faceProgressSnapshot(collection);
  }

  private cacheFaceSidebar(
    collectionId: string,
    payload: Record<string, any>,
  ) {
    const complete = !payload.indexing && !payload.sidebarCountsPending && !payload.sidebarPreviewUnavailable && payload.faces?.every((face: SidebarFaceCard) =>
      Number.isSafeInteger(face.verifiedPhotoCount));
    this.faceSidebarCache.set(collectionId, payload, complete ? 30_000 : 5_000, payload.faces?.length ?? 1);
    return payload;
  }

  private sidebarMinPhotos() {
    return Math.floor(this.configNumber('FACE_SIDEBAR_MIN_PHOTOS', DEFAULT_MIN_SIDEBAR_PHOTOS, 2, 10));
  }

  private sidebarPageSize() {
    return Math.floor(this.configNumber('FACE_SIDEBAR_PAGE_SIZE', 96, 16, MAX_SIDEBAR_PAGE_SIZE));
  }

  async listCollectionFaces(collectionIdOrSlug: string, cursor?: string) {
    if (cursor && (!/^\d{1,9}:[a-f0-9]{24}$/i.test(cursor) || Number(cursor.split(':')[0]) < this.sidebarMinPhotos())) {
      throw new BadRequestException('Invalid face list cursor');
    }
    const collection = await this.assertCollectionFeature(collectionIdOrSlug, 'advancedFaceSearch', 'Advanced Face Search');
    const collectionId = String(collection._id);
    const progress = await this.faceProgressSnapshot(collection);
    const key = cursor ? collectionId + ':' + cursor : collectionId;
    const minPhotos = this.sidebarMinPhotos();
    if (progress.status === 'preparing') {
      this.faceSidebarCache.delete(collectionId);
      return { ...progress, count: 0, ready: true, faces: [], nextCursor: null, minPhotos };
    }
    const cached = this.faceSidebarCache.get(key);
    const sameRevision = cached && String(cached.requestedAt || '') === String(progress.requestedAt || '') &&
      cached.model === progress.model && cached.totalImages === progress.totalImages &&
      cached.indexing === progress.indexing && cached.indexedImages === progress.indexedImages &&
      cached.sidebarCountsRevision === progress.sidebarCountsRevision &&
      String(cached.lastIndexedAt || '') === String(progress.lastIndexedAt || '');
    if (sameRevision) return { ...cached, ...progress };
    // Collapse concurrent viewers of the same page; cap distinct outstanding
    // pages per API process rather than retaining an unbounded request queue.
    const requestKey = JSON.stringify([key, progress.model, progress.requestedAt, progress.indexedImages,
      progress.lastIndexedAt, progress.totalImages, progress.indexing, progress.sidebarCountsRevision]);
    const pending = this.sidebarRequests.get(requestKey);
    if (pending) return pending;
    if (this.sidebarRequests.size >= 4) throw new ServiceUnavailableException('Face list is busy. Retrying shortly.');
    const request = this.readSidebarPage(collection, progress, key, cursor);
    this.sidebarRequests.set(requestKey, request);
    try { return await request; }
    finally { this.sidebarRequests.delete(requestKey); }
  }

  private sidebarMaterializationRevision(progress: Awaited<ReturnType<FaceSearchService['faceProgressSnapshot']>>) {
    return createHash('sha256').update(JSON.stringify([
      'sidebar-materialized-v2', FACE_SEARCH_POLICY_VERSION, this.faceIndexVersion(),
      progress.collectionId, progress.model, progress.requestedAt ?? '', progress.indexedImages,
      progress.totalImages, progress.skippedImages ?? 0, progress.lastIndexedAt ?? '', this.matchSimilarity(),
      this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3),
      this.configService.get<string>('FACE_SEARCH_EXACT') ?? 'true',
      this.configNumber('FACE_SEARCH_SCAN_LIMIT', 100000, 1, 100000),
      this.configNumber('FACE_APPROXIMATE_MAX_RESULTS', 2048, 1, 4096),
      this.sidebarMinPhotos(),
    ])).digest('hex');
  }

  private async enqueueSidebarMaterialization(collectionId: string) {
    // Do not reset an in-progress job on each scan or each viewer.
    await this.collectionModel.updateOne({ _id: collectionId, faceSidebarPendingAt: { $exists: false } },
      { $set: { faceSidebarPendingAt: new Date() } }, { timestamps: false });
  }

  @Interval(2_000)
  async processSidebarMaterializationTick() {
    if (!backgroundWorkerEnabled() || this.sidebarVerificationRunning ||
        !this.legacyCentroidMigrationComplete || Date.now() < this.nextSidebarWorkerAt) return;
    // Find work before joining the shared background lane. An idle metadata
    // worker must not steal indexing time from the existing worker.
    let collection: any;
    try {
      const model = this.expectedImageModelName();
      collection = await this.collectionModel.findOne({
        faceSidebarPendingAt: { $lte: new Date() },
        ...(model === 'buffalo_s' ? { $or: [{ faceEmbeddingModel: 'buffalo_s' }, { faceEmbeddingModel: { $exists: false } }] } : { faceEmbeddingModel: model }),
      })
        .sort({ faceSidebarPendingAt: 1 }).select(
          '_id faceEmbeddingModel faceReindexStatus faceReindexRequestedAt faceSidebarPendingAt faceSidebarJobRevision faceSidebarJobCursor faceSidebarCompletedRevision',
        ).lean();
    } catch {
      this.nextSidebarWorkerAt = Date.now() + 5000;
      return;
    }
    if (!collection || this.sidebarVerificationRunning || !tryAcquireBackgroundWork('face-sidebar')) return;
    this.sidebarVerificationRunning = true;
    try {
      if (!(await this.ensureReady()) || !this.qdrant) {
        this.nextSidebarWorkerAt = Date.now() + 5000;
        return;
      }
      await this.materializeSidebarBatch(collection);
    } catch (error) {
      this.logger.warn('Sidebar metadata worker failed: ' + (error instanceof Error ? error.message : String(error)));
      await this.collectionModel.updateOne({ _id: collection._id, faceSidebarPendingAt: collection.faceSidebarPendingAt },
        { $set: { faceSidebarPendingAt: new Date(Date.now() + 30_000) } }).catch(() => undefined);
    } finally {
      this.sidebarVerificationRunning = false;
      this.nextSidebarWorkerAt = Date.now() + 2000;
      releaseBackgroundWork();
    }
  }

  private async materializeSidebarBatch(collection: any) {
    if (!this.qdrant) throw new Error('Qdrant unavailable');
    const collectionId = String(collection._id);
    const progress = await this.faceProgressSnapshot(collection);
    const jobFilter = { _id: collection._id, faceSidebarPendingAt: collection.faceSidebarPendingAt };
    if (!this.collectionUsesModel(collection) || progress.indexing) {
      // Leave the job durable; wait until the current gallery is stable.
      await this.collectionModel.updateOne(jobFilter, { $set: { faceSidebarPendingAt: new Date(Date.now() + 15_000) },
        $unset: { faceSidebarJobRevision: 1, faceSidebarJobCursor: 1 } });
      return;
    }
    const revision = this.sidebarMaterializationRevision(progress);
    if (collection.faceSidebarCompletedRevision === revision) {
      await this.collectionModel.updateOne(jobFilter, { $unset: { faceSidebarPendingAt: 1, faceSidebarJobRevision: 1, faceSidebarJobCursor: 1 } });
      return;
    }
    const after = collection.faceSidebarJobRevision === revision ? collection.faceSidebarJobCursor : undefined;
    const rows = await this.facePersonModel.aggregate<{
      _id: unknown; personKey: string; representativeFaceId: string;
      representativeImageId: string; photoCount: number;
    }>([
      { $match: { collectionId, ...(after && Types.ObjectId.isValid(after) ? { _id: { $gt: new Types.ObjectId(after) } } : {}) } },
      { $sort: { _id: 1 } },
      { $project: { personKey: 1, representativeFaceId: 1, representativeImageId: 1,
        photoCount: { $size: { $setDifference: [{ $ifNull: ['$imageIds', []] }, [null, '']] } },
      } },
      // Single-photo groups cannot appear in the sidebar. Do not spend
      // worker batches retrieving their vectors; a later index revision
      // will pick them up when they become eligible.
      { $match: { photoCount: { $gte: this.sidebarMinPhotos() } } },
      { $limit: SIDEBAR_MATERIALIZE_BATCH },
    ]).option({ maxTimeMS: 5000 }).exec();
    const ids = [...new Set(rows.map(row => String(row.representativeFaceId || '')).filter(Boolean))];
    const points = ids.length ? await this.qdrant.retrieve(this.vectorCollection(), {
      ids, with_payload: true, with_vector: true,
    }) as FacePoint[] : [];
    const byId = new Map(points.map(point => [String(point.id), point]));
    const cards: SidebarFaceCard[] = [];
    const previewRows = new Map<string, { point: FacePoint; reference: string }>();
    for (const row of rows) {
      const point = byId.get(String(row.representativeFaceId));
      if (!point || point.payload?.collectionId !== collectionId ||
          point.payload.personId !== row.personKey || point.payload.imageId !== row.representativeImageId) continue;
      const reference = this.faceReference(point);
      if (!reference || !point.payload.box) continue;
      previewRows.set(row.personKey, { point, reference });
      if (row.photoCount >= this.sidebarMinPhotos()) cards.push({
        id: String(point.id), personId: row.personKey, imageId: row.representativeImageId,
        photoCount: row.photoCount, reference,
      });
    }
    if (cards.length) await this.verifySidebarCounts(collectionId, cards, points);
    // Recheck the revision before publishing anything. A new upload, delete,
    // model switch or rebuild invalidates the entire gallery's count snapshot.
    const latest = await this.collectionModel.findOne({ _id: collection._id })
      .select('_id faceEmbeddingModel faceReindexStatus faceReindexRequestedAt faceSidebarPendingAt').lean();
    if (!latest) return;
    const current = await this.faceProgressSnapshot(latest);
    if (current.indexing || this.sidebarMaterializationRevision(current) !== revision ||
        String(latest.faceSidebarPendingAt) !== String(collection.faceSidebarPendingAt)) {
      await this.collectionModel.updateOne(jobFilter, { $set: { faceSidebarPendingAt: new Date(Date.now() + 2000) },
        $unset: { faceSidebarJobRevision: 1, faceSidebarJobCursor: 1 } });
      return;
    }
    const counts = new Map(cards.map(card => [card.personId, card]));
    const writes = rows.map(row => {
      const saved = previewRows.get(row.personKey);
      const count = counts.get(row.personKey);
      const validCount = count && Number.isSafeInteger(count.verifiedPhotoCount) &&
        count.verifiedMatches?.length === count.verifiedPhotoCount;
      const set: Record<string, any> = {};
      const unset: Record<string, 1> = {};
      if (saved) {
        set.representativeBox = saved.point.payload!.box;
        set.representativeReferenceVersion = saved.point.payload!.referenceVersion ?? '';
        if (saved.point.payload!.quality) set.representativeFaceQuality = saved.point.payload!.quality;
        else unset.representativeFaceQuality = 1;
      } else {
        unset.representativeReferenceVersion = 1;
        unset.representativeFaceQuality = 1;
      }
      if (validCount) {
        set.verifiedPhotoCount = count!.verifiedPhotoCount;
        set.verifiedCountRevision = revision;
        set.verifiedCountReference = count!.reference;
        set.verifiedMatches = count!.verifiedMatches;
      } else {
        unset.verifiedPhotoCount = 1;
        unset.verifiedCountRevision = 1;
        unset.verifiedCountReference = 1;
        unset.verifiedMatches = 1;
      }
      return { updateOne: {
        filter: { _id: String(row._id), collectionId, representativeFaceId: row.representativeFaceId, representativeImageId: row.representativeImageId },
        update: { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      } };
    });
    if (writes.length) {
      const result = await this.facePersonModel.bulkWrite(writes, { ordered: true, timestamps: false });
      if (result.matchedCount !== writes.length) throw new Error('Sidebar representative changed during materialization');
    }
    this.logger.log('Sidebar saved-count batch collection=' + collectionId +
      ' groups=' + rows.length + ' previews=' + previewRows.size +
      ' verified=' + cards.filter(card => card.verifiedMatches?.length === card.verifiedPhotoCount &&
        Number.isSafeInteger(card.verifiedPhotoCount)).length);
    const finished = rows.length < SIDEBAR_MATERIALIZE_BATCH;
    if (finished) {
      await this.collectionModel.updateOne(jobFilter, {
        $set: { faceSidebarCompletedRevision: revision },
        $unset: { faceSidebarPendingAt: 1, faceSidebarJobRevision: 1, faceSidebarJobCursor: 1 },
      });
      this.faceSidebarCache.delete(collectionId);
      this.logger.log('Sidebar metadata materialization complete collection=' + collectionId);
    } else {
      await this.collectionModel.updateOne(jobFilter, { $set: { faceSidebarJobRevision: revision,
        faceSidebarJobCursor: String(rows[rows.length - 1]._id), faceSidebarPendingAt: new Date() } });
    }
  }

  private async readSidebarPage(collection: any, progress: Awaited<ReturnType<FaceSearchService['faceProgressSnapshot']>>, key: string, cursor?: string) {
    const collectionId = String(collection._id);
    const minPhotos = this.sidebarMinPhotos();
    const revision = this.sidebarMaterializationRevision(progress);
    const countsReady = !progress.indexing && collection.faceSidebarCompletedRevision === revision;
    if (progress.indexing) void this.collectionModel.updateOne(
      { _id: collection._id }, { $set: { faceIndexPriorityAt: new Date() } },
    ).catch(() => undefined);
    // Existing galleries queue a metadata-only backfill. A queue failure
    // must not prevent the gallery's already-indexed faces from appearing.
    if (!countsReady && !collection.faceSidebarPendingAt && !progress.indexing) {
      await this.enqueueSidebarMaterialization(collectionId).catch(error =>
        this.logger.warn('Sidebar metadata enqueue failed: ' + (error instanceof Error ? error.message : String(error))));
    }
    const pageSize = this.sidebarPageSize();
    const boundary = cursor?.split(':');
    const people = await this.facePersonModel.aggregate<{
      _id: unknown; personKey: string; representativeFaceId: string; representativeImageId: string;
      photoCount: number; representativeBox?: NonNullable<FacePoint['payload']>['box'];
      representativeReferenceVersion?: string; representativeFaceQuality?: FaceQuality;
      verifiedPhotoCount?: number; verifiedCountRevision?: string; verifiedCountReference?: string;
      previewImage?: any;
    }>([
      { $match: { collectionId } },
      { $project: {
        personKey: 1, representativeFaceId: 1, representativeImageId: 1,
        representativeBox: 1, representativeReferenceVersion: 1, representativeFaceQuality: 1,
        verifiedPhotoCount: 1, verifiedCountRevision: 1, verifiedCountReference: 1,
        photoCount: { $size: { $setDifference: [{ $ifNull: ['$imageIds', []] }, [null, '']] } },
        cursorId: { $toString: '$_id' },
      } },
      { $match: { photoCount: { $gte: minPhotos }, ...(boundary ? {
        $or: [
          { photoCount: { $lt: Number(boundary[0]) } },
          { photoCount: Number(boundary[0]), cursorId: { $lt: boundary[1] } },
        ],
      } : {}) } },
      { $sort: { photoCount: -1, _id: -1 } },
      { $limit: pageSize + 1 },
      // One indexed Mongo aggregate for the whole page, including the current
      // representative image metadata. Never store expiring derivative URLs.
      { $addFields: { previewImageObjectId: { $convert: { input: '$representativeImageId', to: 'objectId', onError: null, onNull: null } } } },
      { $lookup: { from: this.imageModel.collection.name, localField: 'previewImageObjectId', foreignField: '_id',
        pipeline: [
          { $match: { collectionId, mediaType: { $ne: 'video' } } },
          { $project: { _id: 1, originalObjectKey: 1, url: 1, thumbnailUrl: 1, metadata: 1, width: 1, height: 1, mediaType: 1, watermarked: 1 } },
        ], as: 'previewImage' } },
      { $set: { previewImage: { $arrayElemAt: ['$previewImage', 0] } } },
    ]).option({ maxTimeMS: 5000 }).exec();
    const page = people.slice(0, pageSize);
    const last = page[page.length - 1];
    const nextCursor = people.length > pageSize && last ? String(last.photoCount) + ':' + String(last._id) : null;
    // Upgraded galleries already have valid Qdrant points but may not yet
    // have the new preview fields in MongoDB. Hydrate only the missing
    // representatives in ONE payload-only retrieve, then persist metadata.
    // Never wait for the count worker or fetch embeddings on a sidebar read.
    const missing = page.filter(person => person.previewImage &&
      (typeof person.representativeReferenceVersion !== 'string' || !person.representativeBox) &&
      person.representativeFaceId && person.representativeImageId && person.personKey);
    let sidebarPreviewUnavailable = false;
    if (missing.length) {
      try {
        if (!this.qdrant) throw new Error('Qdrant preview store is not ready');
        const points = await this.qdrant.retrieve(this.vectorCollection(), {
          ids: [...new Set(missing.map(person => person.representativeFaceId))],
          with_payload: ['collectionId', 'imageId', 'personId', 'box', 'quality', 'referenceVersion'],
          with_vector: false, timeout: 5,
        }) as FacePoint[];
        const byId = new Map(points.map(point => [String(point.id), point]));
        const writes: any[] = [];
        for (const person of missing) {
          const point = byId.get(String(person.representativeFaceId));
          const payload = point?.payload;
          if (!point || !payload || payload.collectionId !== collectionId ||
              payload.personId !== person.personKey || payload.imageId !== person.representativeImageId ||
              !payload.box || !this.faceReference(point)) continue;
          const fields = {
            representativeReferenceVersion: payload.referenceVersion ?? '',
            representativeBox: payload.box,
            ...(payload.quality ? { representativeFaceQuality: payload.quality } : {}),
          };
          // Match the previous reference as well as the representative IDs:
          // never overwrite a newer representative saved by an indexing worker.
          writes.push({ updateOne: {
            filter: { _id: String(person._id), collectionId, personKey: person.personKey,
              representativeFaceId: person.representativeFaceId,
              representativeImageId: person.representativeImageId,
              representativeReferenceVersion: person.representativeReferenceVersion === undefined
                ? { $exists: false } : person.representativeReferenceVersion },
            update: { $set: fields, ...(!payload.quality ? { $unset: { representativeFaceQuality: 1 } } : {}) },
          } });
          Object.assign(person, fields);
          if (!payload.quality) delete person.representativeFaceQuality;
        }
        if (writes.length) {
          // Validated point payloads can be served now even if persistence
          // is temporarily unavailable. The durable worker can retry later.
          await this.facePersonModel.bulkWrite(writes, { ordered: true, timestamps: false });
          this.logger.log('Sidebar preview metadata hydrated collection=' + collectionId + ' groups=' + writes.length);
        }
      } catch (error) {
        sidebarPreviewUnavailable = true;
        this.logger.warn('Sidebar preview metadata temporarily unavailable: ' +
          (error instanceof Error ? error.message : String(error)));
      }
    }
    const faces = page.flatMap((person, index) => {
      const image = person.previewImage;
      // Use only scoped, authoritative preview metadata. Counts may still
      // be pending but these existing cards are already safe to select.
      if (!image || typeof person.representativeReferenceVersion !== 'string' ||
          !person.representativeBox || !Number.isSafeInteger(person.photoCount) || person.photoCount < minPhotos ||
          !this.hasSidebarFaceDetail(person.representativeBox, image, person.representativeFaceQuality)) return [];
      const point: FacePoint = { id: person.representativeFaceId, payload: {
        collectionId, imageId: person.representativeImageId, personId: person.personKey,
        box: person.representativeBox, referenceVersion: person.representativeReferenceVersion,
      } };
      const reference = this.faceReference(point);
      const imageUrl = this.publicFaceResultImage(image, collection).url;
      if (!reference || !imageUrl || String(image._id) !== person.representativeImageId) return [];
      const verified = !progress.indexing && person.verifiedCountRevision === revision &&
        person.verifiedCountReference === reference && Number.isSafeInteger(person.verifiedPhotoCount) &&
        Number(person.verifiedPhotoCount) >= 0;
      return [{ id: String(point.id), personId: person.personKey, imageId: person.representativeImageId,
        box: person.representativeBox, reference, imageUrl, label: 'Face ' + (index + 1),
        photoCount: person.photoCount, ...(verified ? { verifiedPhotoCount: person.verifiedPhotoCount } : {}),
      }];
    });
    // Old Qdrant-only galleries (without person records) cannot provide
    // durable sidebar metadata until the existing reindex flow rebuilds them.
    const legacyLimited = !cursor && !people.length && !progress.indexing && progress.indexedImages > 0 &&
      !(await this.facePersonModel.exists({ collectionId }));
    return this.cacheFaceSidebar(key, { ...progress, count: faces.length, ready: true, faces,
      nextCursor, minPhotos, legacyLimited, sidebarCountsPending: !countsReady && !progress.indexing,
      sidebarPreviewUnavailable });
  }

  private faceReference(point: FacePoint) {
    const payload = point.payload;
    const box = payload?.box;
    if (!payload?.collectionId || !payload.imageId || !box ||
        ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
        box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 ||
        box.x + box.width > 100.001 || box.y + box.height > 100.001) return undefined;
    // This is a reference revision, not a biometric identifier. A re-indexed
    // face can reuse its point ID; the old card must not select a new point.
    return createHash('sha256').update(JSON.stringify([
      ...(this.expectedImageModelName() === 'buffalo_s' ? [] : [this.expectedEmbeddingVersion()]), String(point.id), payload.collectionId, payload.imageId,
      box.x, box.y, box.width, box.height, payload.referenceVersion ?? '',
    ])).digest('hex').slice(0, 32);
  }

  private sidebarMinPixels() {
    return this.configNumber('FACE_SIDEBAR_MIN_FACE_PIXELS', 64, 48, 256);
  }

  private hasClearPreviewQuality(quality?: FaceQuality) {
    if (!quality) return false;
    return Number.isFinite(quality.minPixels) && quality.minPixels >= this.sidebarMinPixels() &&
      Number.isFinite(quality.confidence) && quality.confidence >= this.configNumber('FACE_SIDEBAR_MIN_CONFIDENCE', 0.75, 0.55, 0.99) &&
      Number.isFinite(quality.sharpness) && quality.sharpness >= this.configNumber('FACE_SIDEBAR_MIN_SHARPNESS', 70, 35, 1000) &&
      Number.isFinite(quality.visibleFraction) && quality.visibleFraction >= 0 && quality.visibleFraction <= 1.001 &&
      // Respect the configured sidebar visibility threshold across its full
      // valid range. The image-model has a separate detection-time gate.
      quality.visibleFraction >= this.configNumber('FACE_SIDEBAR_MIN_VISIBLE', 0.98, 0, 1);
  }

  private hasSidebarFaceDetail(box: NonNullable<NonNullable<FacePoint['payload']>['box']>, image: { width?: number; height?: number; originalObjectKey?: string; metadata?: Record<string, unknown> }, quality?: FaceQuality) {
    // Unknown legacy quality is not a guarantee of a clear portrait. Only
    // measured, eligible representatives are displayed after the upgrade.
    if (!this.hasClearPreviewQuality(quality)) return false;
    const width = Number(image.width);
    const height = Number(image.height);
    // When dimensions are missing the browser validates the delivered crop.
    if (!(width > 0 && height > 0)) return true;
    const usesImagor = this.imagorService.isEnabled() && Boolean(image.originalObjectKey || image.metadata?.directUploadObjectKey);
    const viewWidth = this.configNumber('IMAGOR_VIEW_WIDTH', 1800, 1200, 3200);
    const viewHeight = this.configNumber('IMAGOR_VIEW_HEIGHT', 1800, 1200, 3200);
    const scale = usesImagor ? Math.min(1, viewWidth / width, viewHeight / height) : 1;
    return Math.min(box.width / 100 * width * scale, box.height / 100 * height * scale) >= this.sidebarMinPixels();
  }

  private async verifiedSidebarFaces(
    collection: any,
    representatives: Array<{ id: string; personId: string; imageId: string; photoCount: number }>,
    points: FacePoint[],
  ) {
    const collectionId = collection._id.toString();
    const byId = new Map(points.map(point => [String(point.id), point]));
    const valid = representatives.flatMap(person => {
      if (!Number.isFinite(person.photoCount) || person.photoCount < this.sidebarMinPhotos()) return [];
      const point = byId.get(person.id);
      const payload = point?.payload;
      if (!point || !payload || payload.collectionId !== collectionId ||
          payload.imageId !== person.imageId || payload.personId !== person.personId) return [];
      const reference = this.faceReference(point);
      if (!reference || !payload.box) return [];
      return [{ ...person, box: payload.box, reference, quality: payload.quality }];
    });
    const imageIds = [...new Set(valid.map(person => person.imageId))];
    const images = imageIds.length ? await this.imageModel.find({
      _id: { $in: imageIds }, collectionId, mediaType: { $ne: 'video' },
    }).select('+originalObjectKey _id url thumbnailUrl metadata width height mediaType watermarked')
      .lean() : [];
    const byImageId = new Map(images.map(image => [String(image._id), image]));
    return valid.flatMap((person, index) => {
      const image = byImageId.get(person.imageId);
      if (!image || !this.hasSidebarFaceDetail(person.box, image, person.quality)) return [];
      const delivery = this.publicFaceResultImage(image, collection);
      // Fit-in gallery derivatives retain the whole image coordinate space.
      // Small faces get a sharper existing derivative; no original is exposed.
      const imageUrl = delivery.url;
      if (!imageUrl) return [];
      // Quality metrics are internal; clients receive only safe preview data.
      const { quality: _quality, ...publicPerson } = person;
      return [{ ...publicPerson, imageUrl, label: `Face ${index + 1}` }];
    });
  }

  private async readMaterializedFaceMatches(collection: any, faceId: string, reference: string) {
    if (!collection.faceSidebarCompletedRevision) return undefined;
    const collectionId = String(collection._id);
    const progress = await this.faceProgressSnapshot(collection);
    if (progress.indexing) return undefined;
    const revision = this.sidebarMaterializationRevision(progress);
    if (collection.faceSidebarCompletedRevision !== revision) return undefined;
    const person = await this.facePersonModel.findOne({
      collectionId, representativeFaceId: faceId, verifiedCountRevision: revision, verifiedCountReference: reference,
    }).select('representativeImageId verifiedPhotoCount verifiedMatches').lean();
    if (!person || !Array.isArray(person.verifiedMatches) ||
        !Number.isSafeInteger(person.verifiedPhotoCount) || person.verifiedMatches.length !== person.verifiedPhotoCount ||
        person.verifiedMatches.length > SIDEBAR_VERIFY_POINT_BUDGET + SIDEBAR_SEARCH_BATCH_POINTS) return undefined;
    const threshold = this.matchSimilarity();
    const matches = new Map<string, number>();
    for (const item of person.verifiedMatches) {
      if (typeof item.imageId !== 'string' || !item.imageId || !Number.isFinite(item.score) ||
          item.score < threshold || item.score > 1 || matches.has(item.imageId)) return undefined;
      matches.set(item.imageId, item.score);
    }
    if (!matches.has(person.representativeImageId)) return undefined;
    // Reuse the exact saved, verified membership. Load current delivery
    // metadata (including watermark settings) instead of stale stored URLs.
    const images: any[] = [];
    const ids = [...matches.keys()];
    for (let offset = 0; offset < ids.length; offset += 512) {
      images.push(...await this.imageModel.find({
        _id: { $in: ids.slice(offset, offset + 512) }, collectionId,
      }).select('+originalObjectKey userId collectionId setId url thumbnailUrl blurDataUrl originalName filename mimetype mediaType width height watermarked order metadata').lean());
    }
    const resolved = images.filter(image => image.mediaType !== 'video' && matches.has(String(image._id)));
    if (new Set(resolved.map(image => String(image._id))).size !== matches.size || resolved.length !== matches.size) return undefined;
    const exact = !['false','0','off','no'].includes(String(
      this.configService.get<string>('FACE_SEARCH_EXACT') ?? 'true',
    ).trim().toLowerCase());
    return { collectionId, count: resolved.length, truncated: false,
      matching: { policyVersion: FACE_SEARCH_POLICY_VERSION, similarityThreshold: threshold,
        metric: 'cosine' as const, verifiedVectors: true, exact },
      images: resolved.map(image => ({ ...this.publicFaceResultImage(image, collection),
        faceScore: matches.get(String(image._id))! })).sort((a, b) => b.faceScore - a.faceScore),
      cacheHit: true,
    };
  }

  async searchCollectionByFaceId(collectionIdOrSlug: string, faceId: string, reference?: string) {
    const collection = await this.assertCollectionFeature(
      collectionIdOrSlug, 'advancedFaceSearch', 'Advanced Face Search',
    );
    const collectionId = collection._id.toString();
    if (collection.faceReindexStatus === 'preparing' || !this.collectionUsesModel(collection)) throw new HttpException('Gallery face index is rebuilding for the selected model. Please retry shortly.', HttpStatus.CONFLICT);
    // The completed materialized result is tied to this exact reference,
    // gallery revision and matching configuration. No Qdrant work on a hit.
    if (reference && collection.faceSidebarCompletedRevision) {
      const saved = await this.readMaterializedFaceMatches(collection, faceId, reference);
      if (saved) return saved;
    }
    if (!(await this.ensureReady()) || !this.qdrant) {
      throw new BadRequestException('Face search is not ready');
    }

    // A cached person/identity membership is not proof of a face match.
    // Always verify against the exact face selected in this gallery.
    const points = await this.qdrant.retrieve(this.vectorCollection(), {
      ids: [faceId], with_vector: true, with_payload: true,
    });
    const target = points[0] as FacePoint | undefined;
    const vector = target ? this.pointVector(target) : undefined;
    if (!target || String(target.id) !== faceId || target.payload?.collectionId !== collectionId ||
        !vector || vector.length !== INSIGHT_VECTOR_SIZE || !this.normalizeVector(vector) || !this.faceReference(target)) {
      throw new BadRequestException('Face not found. Refresh the face list and try again.');
    }

    if (reference !== undefined && reference !== this.faceReference(target)) {
      throw new HttpException('Face reference changed. Refresh the face list and select it again.', HttpStatus.CONFLICT);
    }
    const personKey = target.payload?.personId;
    let groupReference: GroupSearchReference | undefined;
    if (personKey) {
      groupReference = { personKey };
      try {
        const centroid = (await this.readGroupVectors('person', collectionId, [personKey])).get(personKey);
        const selected = this.normalizeVector(vector);
        // A second reference is allowed only for the selected group's own
        // members, and only if its centroid agrees with the selected crop.
        // Never include a photo simply because it was put into a group.
        if (centroid && selected && this.cosine(selected, centroid) >= this.matchSimilarity()) {
          groupReference = { personKey, vector: centroid };
        }
      } catch (error) {
        this.logger.warn('Group reference unavailable; using the selected crop only');
      }
    }
    const result = await this.searchByVectors(
      collectionId, [vector], collection, target.payload?.imageId, groupReference,
    );
    if (!result.images.some(image => String(image._id) === target.payload?.imageId)) {
      throw new HttpException('Face reference changed. Refresh the face list and select it again.', HttpStatus.CONFLICT);
    }
    return { ...result, cacheHit: false };
  }

  private async assertCollectionFeature(
    collectionIdOrSlug: string,
    feature: string,
    label: string,
  ) {
    const collection = await this.findCollection(collectionIdOrSlug);
    const owner = await this.userModel
      .findById(collection.userId)
      .select('planFeatures')
      .lean();
    if (!owner?.planFeatures?.[feature]) {
      throw new BadRequestException(`Current plan does not allow ${label}.`);
    }
    return collection;
  }

  private async indexMissingFaces(images: IndexedImage[]) {
    for (const image of images) {
      await this.indexImage(image).catch((error) => {
        this.logger.warn(`Missing face index failed: ${error?.message ?? error}`);
      });

      // Yield to the event loop between images so public requests can still run.
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  private scheduleCollectionReindex(collectionId: string, images: IndexedImage[], fullReindex: boolean) {
    if (this.reindexingCollections.has(collectionId)) return;
    this.reindexingCollections.add(collectionId);

    setTimeout(() => {
      const work = fullReindex ? this.reindexCollectionFaces(collectionId) : this.indexMissingFaces(images);
      void work.finally(() => this.reindexingCollections.delete(collectionId));
    }, this.configNumber('FACE_BACKGROUND_START_DELAY_MS', 10000, 0, 60000));
  }

  private publicFaceResultImage(image: any, collection: any) {
    const metadata = (image?.metadata ?? {}) as Record<string, any>;
    const sourceObjectKey =
      String(image?.originalObjectKey ?? '').trim() ||
      String(metadata.directUploadObjectKey ?? '').trim();
    const watermark =
      (metadata.imagorWatermark ??
        metadata.imgproxyWatermark) as ImagorWatermark | undefined;
    const imagorUrls =
      sourceObjectKey && this.imagorService.isEnabled() && image?.mediaType !== 'video'
        ? this.imagorService.imageUrls(
            sourceObjectKey,
            watermark,
            {
              width: Number(image?.width) || undefined,
              height: Number(image?.height) || undefined,
            },
          )
        : null;

    const imageCache = (metadata.imageCache ?? {}) as Record<string, any>;
    const cacheUrls = (imageCache.urls ?? {}) as Record<string, any>;
    const collectionCacheVersion = Number(collection?.imageCacheVersion ?? 0);
    const directCacheReady =
      collection?.imageCacheStatus === 'ready' &&
      collectionCacheVersion > 0 &&
      Number(imageCache.version ?? 0) === collectionCacheVersion &&
      imageCache.status === 'ready' &&
      String(cacheUrls.view ?? '').trim() &&
      String(cacheUrls.small ?? '').trim();

    const directView = String(cacheUrls.view ?? '').trim();
    const directSmall = String(cacheUrls.small ?? '').trim();
    const url = directCacheReady
      ? directView
      : String(imagorUrls?.url || image?.url || '').trim();
    const thumbnailUrl = directCacheReady
      ? String(imagorUrls?.thumbnailUrl || directSmall || image?.thumbnailUrl || url)
      : String(imagorUrls?.thumbnailUrl || image?.thumbnailUrl || url);
    const responsive = directCacheReady
      ? {
          small: directSmall,
          medium: directView,
          large: directView,
        }
      : imagorUrls?.responsive;

    // Public face-search responses expose only gallery-safe fields. Originals
    // remain private; purchased/downloaded originals still use the dedicated
    // original-delivery endpoint.
    const storedUrl = String(image?.url ?? '').trim();
    const storedThumbnailUrl = String(image?.thumbnailUrl ?? '').trim();
    const hasWatermark = this.imagorService.hasWatermark(watermark);

    return {
      _id: image?._id,
      setId: image?.setId,
      url,
      thumbnailUrl,
      fallbackUrl:
        !directCacheReady && storedUrl && storedUrl !== url
          ? storedUrl
          : undefined,
      fallbackThumbnailUrl:
        !directCacheReady &&
        storedThumbnailUrl &&
        storedThumbnailUrl !== thumbnailUrl
          ? storedThumbnailUrl
          : undefined,
      fallbackWatermarked: Boolean(image?.watermarked),
      blurDataUrl: image?.blurDataUrl,
      originalName: image?.originalName,
      filename: image?.filename,
      mimetype: image?.mimetype,
      mediaType: image?.mediaType,
      width: image?.width,
      height: image?.height,
      order: image?.order,
      responsive,
      watermarked: hasWatermark,
      watermark: hasWatermark ? watermark : undefined,
      cacheDelivery: directCacheReady ? 'imagor-r2-result' : 'imagor',
      metadata: {
        filename: metadata.filename,
        fileTitle: metadata.fileTitle,
        title: metadata.title,
        description: metadata.description,
        caption: metadata.caption,
      },
    };
  }

  private matchSimilarity() {
    // Independent precision floor applies even to old deployments that
    // explicitly set the former 0.60 acceptance threshold.
    return Math.max(
      this.faceThreshold('FACE_MATCH_SIMILARITY', 'FACE_MATCH_DISTANCE', 0.68),
      this.configNumber('FACE_MATCH_MIN_SIMILARITY', 0.68, 0.1, 0.99),
    );
  }

  private searchByVectors(
    collectionId: string, vectors: number[][], collection?: any, selectedImageId?: string,
    groupReference?: GroupSearchReference,
  ) {
    return this.faceQueryPool.run(() => this.searchByVectorsNow(collectionId, vectors, collection, selectedImageId, groupReference));
  }

  private async searchByVectorsNow(
    collectionId: string, vectors: number[][], collection?: any, selectedImageId?: string,
    groupReference?: GroupSearchReference,
  ) {
    if (!this.qdrant) throw new BadRequestException('Face search is not ready');
    const minSimilarity = this.matchSimilarity();
    const exact = !['false','0','off','no'].includes(String(
      this.configService.get<string>('FACE_SEARCH_EXACT') ?? 'true',
    ).trim().toLowerCase());
    const matching = {
      policyVersion: FACE_SEARCH_POLICY_VERSION,
      similarityThreshold: minSimilarity,
      metric: 'cosine' as const,
      verifiedVectors: true,
      exact,
    };
    const queries = vectors.filter(vector => vector.length === INSIGHT_VECTOR_SIZE)
      .map(vector => this.normalizeVector(vector))
      .filter((vector): vector is number[] => Boolean(vector));
    if (!queries.length) return { collectionId, count: 0, images: [], truncated: false, matching };

    const maxResults = Math.floor(this.configNumber('FACE_SEARCH_SCAN_LIMIT', 100000, 1, 100000));
    const approximateLimit = Math.min(maxResults, Math.floor(this.configNumber('FACE_APPROXIMATE_MAX_RESULTS', 2048, 1, 4096)));
    const similarityMap = new Map<string, number>();
    const anchors: VerifiedGroupAnchor[] = [];
    let truncated = false;
    // The selected point itself is a verified reference from this gallery.
    if (selectedImageId) similarityMap.set(String(selectedImageId), 1);

    const searchQueries = [
      ...queries.map(vector => ({ vector, personKey: undefined as string | undefined })),
      ...(groupReference?.vector ? [{ vector: groupReference.vector, personKey: groupReference.personKey }] : []),
    ];
    for (const { vector, personKey } of searchQueries) {
      let limit = Math.min(512, exact ? maxResults : approximateLimit);
      let offset = 0;
      while (true) {
        const results = await this.qdrant.search(this.vectorCollection(), {
          vector, limit, score_threshold: minSimilarity,
          ...(exact && offset > 0 ? { offset } : {}),
          params: exact ? { exact: true } : { hnsw_ef: 128 },
          with_payload: ['collectionId', 'imageId', 'box', ...(groupReference ? ['personId'] : [])],
          with_vector: true,
          filter: { must: [
            { key: 'collectionId', match: { value: collectionId } },
            ...(personKey ? [{ key: 'personId', match: { value: personKey } }] : []),
          ] },
        });
        this.collectVerifiedFaceHits(collectionId, results as FacePoint[], vector, queries[0], minSimilarity,
          similarityMap, anchors, groupReference, personKey, selectedImageId);
        if (results.length < limit) break;
        if (exact) {
          // Keep vector transfer bounded. Exact queries support stable offset
          // pagination; do not send an unbounded 100,000-vector response.
          offset += results.length;
          if (offset >= maxResults) { truncated = true; break; }
          limit = Math.min(512, maxResults - offset);
        } else {
          // Approximate rankings can shift between offset pages.
          if (limit >= approximateLimit) { truncated = true; break; }
          limit = Math.min(approximateLimit, limit * 4);
        }
      }
    }

    // Recover pose/lighting variations using multiple independent direct
    // matches in the selected group. Never trust Mongo membership alone.
    // Keep the reference set fixed: recovered candidates cannot become
    // anchors, which prevents transitive drift to unrelated groups.
    if (groupReference && anchors.length >= 2) {
      const live = await this.imageModel.find({
        _id: { $in: anchors.map(anchor => anchor.imageId) }, collectionId, mediaType: { $ne: 'video' },
      }).select('_id mediaType').lean();
      const liveIds = new Set(live.filter(image => image.mediaType !== 'video').map(image => String(image._id)));
      const verifiedAnchors = anchors.filter(anchor => liveIds.has(anchor.imageId));
      if (verifiedAnchors.length >= 2) {
        const recovered = await this.recoverGroupMatches(collectionId, queries[0], groupReference, verifiedAnchors,
          similarityMap, minSimilarity, exact ? maxResults : approximateLimit);
        truncated ||= recovered.truncated;
        if (recovered.count) this.logger.log('Face search recovered ' + recovered.count + ' corroborated group photos');
      }
    }

    const imageIds = [...similarityMap.keys()];
    const images = imageIds.length ? await this.imageModel
      .find({ _id: { $in: imageIds }, collectionId })
      .select('+originalObjectKey userId collectionId setId url thumbnailUrl blurDataUrl originalName filename mimetype mediaType width height watermarked order metadata')
      .lean() : [];
    const resolvedCollection = collection ?? await this.findCollection(collectionId);
    const matchedImages = images.filter(image =>
      image.mediaType !== 'video' && similarityMap.has(image._id.toString()),
    ).map(image => ({
      ...this.publicFaceResultImage(image, resolvedCollection),
      faceScore: similarityMap.get(image._id.toString())!,
    })).sort((left, right) => right.faceScore - left.faceScore);
    return { collectionId, count: matchedImages.length, truncated, matching, images: matchedImages };
  }

  private async liveFaceImageIds(collectionId: string, ids: Iterable<string>) {
    const unique = [...new Set(ids)];
    const live = new Set<string>();
    for (let offset = 0; offset < unique.length; offset += 512) {
      const rows = await this.imageModel.find({
        _id: { $in: unique.slice(offset, offset + 512) }, collectionId, mediaType: { $ne: 'video' },
      }).select('_id mediaType').lean();
      for (const row of rows) if (row.mediaType !== 'video') live.add(String(row._id));
    }
    return live;
  }

  private async verifySidebarCounts(collectionId: string, cards: SidebarFaceCard[], points: FacePoint[]) {
    if (!this.qdrant) return;
    const started = Date.now();
    const threshold = this.matchSimilarity();
    const exact = !['false','0','off','no'].includes(String(
      this.configService.get<string>('FACE_SEARCH_EXACT') ?? 'true',
    ).trim().toLowerCase());
    const maxResults = Math.floor(this.configNumber('FACE_SEARCH_SCAN_LIMIT', 100000, 1, 100000));
    const searchLimit = exact ? maxResults : Math.min(maxResults,
      Math.floor(this.configNumber('FACE_APPROXIMATE_MAX_RESULTS', 2048, 1, 4096)));
    const pointById = new Map(points.map(point => [String(point.id), point]));
    const states: SidebarMatchState[] = [];
    for (const card of cards) {
      const point = pointById.get(card.id);
      if (!point || point.payload?.collectionId !== collectionId || point.payload?.personId !== card.personId ||
          point.payload?.imageId !== card.imageId || this.faceReference(point) !== card.reference) continue;
      const raw = this.pointVector(point);
      const selected = raw.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(raw) : undefined;
      if (!selected) continue;
      states.push({
        card, selected, group: { personKey: card.personId },
        matches: new Map([[card.imageId, 1]]), anchors: [], complete: true, recoveryScanned: 0,
      });
    }
    if (!states.length) return;
    // All centroid vectors on the page are fetched together.
    const centroids = await this.readGroupVectors('person', collectionId, [...new Set(states.map(state => state.group.personKey))]);
    for (const state of states) {
      const centroid = centroids.get(state.group.personKey);
      if (centroid && this.cosine(state.selected, centroid) >= threshold) state.group.vector = centroid;
    }

    type Query = { state: SidebarMatchState; vector: number[]; personKey?: string; limit: number; offset: number };
    // Direct queries precede centroid queries, exactly as in a selected-face
    // search; direct-only anchors are never promoted from recovered matches.
    const firstLimit = Math.min(512, searchLimit);
    let pending: Query[] = [
      ...states.map(state => ({ state, vector: state.selected, limit: firstLimit, offset: 0 })),
      ...states.flatMap(state => state.group.vector ? [{
        state, vector: state.group.vector, personKey: state.group.personKey, limit: firstLimit, offset: 0,
      }] : []),
    ];
    let received = 0;
    let batchCalls = 0;
    while (pending.length && received < SIDEBAR_VERIFY_POINT_BUDGET && Date.now() - started < SIDEBAR_VERIFY_TIME_MS) {
      const batch: Query[] = [];
      let potential = 0;
      while (pending.length && batch.length < 16) {
        const next = pending[0];
        if (batch.length && potential + next.limit > SIDEBAR_SEARCH_BATCH_POINTS) break;
        batch.push(pending.shift()!);
        potential += next.limit;
      }
      const response = await this.qdrant.searchBatch(this.vectorCollection(), {
        searches: batch.map(query => ({
          vector: query.vector, limit: query.limit, score_threshold: threshold,
          ...(exact && query.offset > 0 ? { offset: query.offset } : {}),
          params: exact ? { exact: true } : { hnsw_ef: 128 },
          with_payload: ['collectionId', 'imageId', 'box', 'personId'], with_vector: true,
          filter: { must: [
            { key: 'collectionId', match: { value: collectionId } },
            ...(query.personKey ? [{ key: 'personId', match: { value: query.personKey } }] : []),
          ] },
        })),
      });
      batchCalls++;
      if (response.length !== batch.length) throw new Error('Incomplete Qdrant sidebar batch');
      for (let i = 0; i < batch.length; i++) {
        const query = batch[i];
        const hits = response[i] as FacePoint[];
        received += hits.length;
        this.collectVerifiedFaceHits(collectionId, hits, query.vector, query.state.selected, threshold,
          query.state.matches, query.state.anchors, query.state.group, query.personKey, query.state.card.imageId);
        if (hits.length < query.limit) continue;
        if (exact) {
          const offset = query.offset + hits.length;
          if (offset >= searchLimit) query.state.complete = false;
          else pending.push({ ...query, offset, limit: Math.min(512, searchLimit - offset) });
        } else {
          if (query.limit >= searchLimit) query.state.complete = false;
          else pending.push({ ...query, limit: Math.min(searchLimit, query.limit * 4) });
        }
      }
    }
    // Budget exhaustion is unknown, not zero. Never advertise a partial total.
    for (const query of pending) query.state.complete = false;

    const candidates = states.filter(state => state.complete && state.anchors.length >= 2);
    const liveAnchors = await this.liveFaceImageIds(collectionId, candidates.flatMap(state => state.anchors.map(anchor => anchor.imageId)));
    const recovery = new Map<string, SidebarMatchState[]>();
    for (const state of candidates) {
      state.anchors = state.anchors.filter(anchor => liveAnchors.has(anchor.imageId));
      if (state.anchors.length < 2) continue;
      const bucket = recovery.get(state.group.personKey) ?? [];
      bucket.push(state);
      recovery.set(state.group.personKey, bucket);
    }
    // One bounded scroll across all eligible groups, instead of N separate
    // recovery scrolls. Every candidate still passes the same per-group math.
    if (recovery.size) {
      const margin = this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3);
      const nearFloor = Math.max(.1, threshold - Math.min(margin, .06));
      const extendedFloor = Math.max(.1, threshold - Math.min(2 * margin, .12));
      let offset: string | number | undefined;
      let finished = false;
      do {
        if (received >= SIDEBAR_VERIFY_POINT_BUDGET || Date.now() - started >= SIDEBAR_VERIFY_TIME_MS) break;
        const page = await this.qdrant.scroll(this.vectorCollection(), {
          limit: 256, offset, with_vector: true,
          with_payload: ['collectionId', 'imageId', 'personId', 'box'],
          filter: { must: [
            { key: 'collectionId', match: { value: collectionId } },
            { key: 'personId', match: { any: [...recovery.keys()] } },
          ] },
        });
        received += page.points.length;
        for (const point of page.points as FacePoint[]) {
          if (point.payload?.collectionId !== collectionId) continue;
          for (const state of recovery.get(String(point.payload?.personId ?? '')) ?? []) {
            if (++state.recoveryScanned > searchLimit) { state.complete = false; continue; }
            this.recoverVerifiedGroupPoint(collectionId, point, state.selected, state.group,
              state.anchors, state.matches, threshold, nearFloor, extendedFloor);
          }
        }
        const next = page.next_page_offset ?? undefined;
        if (next === undefined) { finished = true; break; }
        if (!page.points.length || (typeof next !== 'string' && typeof next !== 'number') || next === offset) break;
        offset = next;
      } while (offset !== undefined);
      if (!finished) for (const bucket of recovery.values()) for (const state of bucket) state.complete = false;
    }
    // Deduplicate photo IDs across all people, then verify existence once
    // in bounded Mongo batches, not one database query per person.
    const complete = states.filter(state => state.complete);
    const live = await this.liveFaceImageIds(collectionId, complete.flatMap(state => [...state.matches.keys()]));
    for (const state of complete) {
      if (!live.has(state.card.imageId)) continue;
      const verified = [...state.matches.entries()].flatMap(([imageId, score]) =>
        live.has(imageId) ? [{ imageId, score }] : []);
      state.card.verifiedMatches = verified;
      state.card.verifiedPhotoCount = verified.length;
    }
    this.logger.log('Sidebar count batch cards=' + cards.length + ' verified=' +
      complete.filter(state => state.card.verifiedPhotoCount !== undefined).length +
      ' qdrantSearchBatches=' + batchCalls + ' points=' + received + ' elapsedMs=' + (Date.now() - started));
  }

  private collectVerifiedFaceHits(
    collectionId: string, results: FacePoint[], vector: number[], selected: number[], minSimilarity: number,
    similarityMap: Map<string, number>, anchors: VerifiedGroupAnchor[],
    groupReference?: GroupSearchReference, personKey?: string, selectedImageId?: string,
  ) {
    for (const item of results) {
      const point = item as FacePoint;
      const payload = point.payload;
      const imageId = String(payload?.imageId ?? '');
      // Native search is candidate retrieval, not the final acceptance check.
      // Refuse malformed points and recompute the same metric using the actual vector.
      if (!imageId || payload?.collectionId !== collectionId || !this.faceReference(point) ||
          (personKey && payload.personId !== personKey) ||
          typeof item.score !== 'number' || !Number.isFinite(item.score) || item.score < minSimilarity) continue;
      const raw = this.pointVector(point);
      const candidate = raw.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(raw) : undefined;
      if (!candidate) continue;
      // Group support may recover a borderline reference match, but cannot
      // override strongly conflicting evidence from the selected crop.
      if (personKey && this.cosine(selected, candidate) <
          minSimilarity - this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3)) continue;
      const score = Number(Math.min(1, this.cosine(vector, candidate)).toFixed(6));
      if (!Number.isFinite(score) || score < minSimilarity) continue;
      similarityMap.set(imageId, Math.max(similarityMap.get(imageId) ?? 0, score));
      if (!personKey && groupReference && payload?.personId === groupReference.personKey &&
          imageId !== selectedImageId) {
        this.rememberGroupAnchor(anchors, { imageId, vector: candidate, score });
      }
    }
  }

  private rememberGroupAnchor(anchors: VerifiedGroupAnchor[], candidate: VerifiedGroupAnchor) {
    if (anchors.some(anchor => anchor.imageId === candidate.imageId)) return;
    // The first four are strong direct matches. The last four cover a
    // wider range of already-verified poses near the search boundary.
    if (anchors.length < 8) anchors.push(candidate);
    else {
      anchors.splice(4, 1);
      anchors.push(candidate);
    }
  }

  private recoverVerifiedGroupPoint(
    collectionId: string, point: FacePoint, selected: number[], group: GroupSearchReference,
    anchors: VerifiedGroupAnchor[], matches: Map<string, number>, threshold: number,
    nearFloor: number, extendedFloor: number,
  ) {
    const imageId = String(point.payload?.imageId ?? '');
    if (!imageId || matches.has(imageId) || point.payload?.collectionId !== collectionId ||
        point.payload?.personId !== group.personKey || !this.faceReference(point)) return false;
    const raw = this.pointVector(point);
    const candidate = raw.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(raw) : undefined;
    if (!candidate) return false;
    const selectedScore = this.cosine(selected, candidate);
    if (selectedScore < extendedFloor) return false;
    if (selectedScore < nearFloor && (!group.vector || this.cosine(group.vector, candidate) < threshold)) return false;
    let best = -Infinity;
    let second = -Infinity;
    for (const anchor of anchors) {
      if (anchor.imageId === imageId) continue;
      const score = this.cosine(anchor.vector, candidate);
      if (score > best) { second = best; best = score; }
      else if (score > second) second = score;
    }
    if (second < threshold) return false;
    matches.set(imageId, Math.min(1, Math.max(threshold, Number(second.toFixed(6)))));
    return true;
  }

  private async recoverGroupMatches(
    collectionId: string, selected: number[], group: GroupSearchReference,
    anchors: VerifiedGroupAnchor[], matches: Map<string, number>, threshold: number, maxResults: number,
  ) {
    if (!this.qdrant) throw new BadRequestException('Face search is not ready');
    const margin = this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3);
    // A small, bounded extension is allowed only when the centroid AND
    // two independently direct-verified photos corroborate the candidate.
    // Ordinary direct search keeps its exact configured threshold.
    const nearFloor = Math.max(0.1, threshold - Math.min(margin, .06));
    const extendedFloor = Math.max(0.1, threshold - Math.min(2 * margin, .12));
    let offset: string | number | undefined;
    let scanned = 0;
    let count = 0;
    let truncated = false;
    do {
      const page = await this.qdrant.scroll(this.vectorCollection(), {
        limit: Math.min(256, maxResults - scanned), offset,
        with_vector: true, with_payload: ['collectionId', 'imageId', 'personId', 'box'],
        filter: { must: [
          { key: 'collectionId', match: { value: collectionId } },
          { key: 'personId', match: { value: group.personKey } },
        ] },
      });
      for (const point of page.points as FacePoint[]) {
        if (this.recoverVerifiedGroupPoint(collectionId, point, selected, group, anchors, matches,
          threshold, nearFloor, extendedFloor)) count++;
      }
      scanned += page.points.length;
      const next = page.next_page_offset ?? undefined;
      if (scanned >= maxResults) { truncated = next !== undefined; break; }
      if (!page.points.length || next === undefined) break;
      if ((typeof next !== 'string' && typeof next !== 'number') || next === offset) {
        // Never claim an exhaustive count from an invalid/nonadvancing cursor.
        truncated = true;
        break;
      }
      offset = next;
    } while (offset !== undefined);
    return { count, truncated };
  }

  /**
   * Core clustering pipeline — groups face points by person identity.
   *
   * Handles all photo types uniformly:
   *   • Solo portrait (1 face per image) — creates or joins 1 cluster
   *   • Duo photo (2 faces per image) — each face creates/joins its own cluster
   *   • Group photo (many faces per image) — each face creates/joins clusters
   *
   * Pipeline:
   *   Pass 1: Greedy assignment (quality-sorted, largest faces seed clusters first)
   *   Pass 2: Standard merge at 75% threshold
   *   Pass 3: Confident absorption (same threshold but requires confidence gap)
   *   Pass 4: Final merge to catch groups that became similar after absorption
   */
  private clusterPoints(points: FacePoint[]): FaceGroup[] {
    const minSimilarity = this.faceThreshold('FACE_CLUSTER_SIMILARITY', 'FACE_CLUSTER_DISTANCE', 0.60);
    const minPairSimilarity = this.faceThreshold('FACE_CLUSTER_PAIR_SIMILARITY', 'FACE_CLUSTER_DISTANCE', 0.55);

    const uniquePoints = this.dedupeSameImageFaces(points);
    let groups = this.personIdGroups(uniquePoints);
    const groupedPointIds = new Set(groups.flatMap((group) => group.points.map((point) => String(point.id))));
    const ungroupedPoints = uniquePoints.filter((point) => !groupedPointIds.has(String(point.id)));
    groups.push(...this.vectorConnectedGroups(ungroupedPoints, minPairSimilarity));

    groups = this.mergeFaceGroups(groups, minSimilarity, minPairSimilarity);
    this.absorbSmallGroups(groups, minSimilarity, minPairSimilarity);
    groups = this.mergeFaceGroups(groups, minSimilarity, minPairSimilarity);

    return groups;
  }

  private personIdGroups(points: FacePoint[]): FaceGroup[] {
    const byPerson = new Map<string, FacePoint[]>();
    for (const point of points) {
      const personId = String(point.payload?.personId ?? '');
      if (!personId) continue;
      byPerson.set(personId, [...(byPerson.get(personId) ?? []), point]);
    }

    return [...byPerson.entries()]
      .map(([personId, personPoints]) => ({
        personId,
        points: personPoints,
        representative: this.bestRepresentative(personPoints),
        centroid: this.centroid(personPoints),
      }))
      .filter((group) => group.centroid.length > 0);
  }

  private visibleFaceGroups(groups: FaceGroup[]) {
    const sortedGroups = [...groups].sort((a, b) => this.groupPhotoCount(b) - this.groupPhotoCount(a));
    const duplicateSimilarity = this.configNumber('FACE_SIDEBAR_DUPLICATE_SIMILARITY', 0.72, 0.1, 0.99);
    const conflictDuplicateSimilarity = this.configNumber('FACE_SIDEBAR_CONFLICT_DUPLICATE_SIMILARITY', 0.95, 0.1, 0.99);
    const visible: FaceGroup[] = [];

    for (const group of sortedGroups) {
      const photoCount = this.groupPhotoCount(group);
      const duplicateOfLargerGroup = visible.some((candidate) => {
        if (this.groupPhotoCount(candidate) < photoCount) return false;
        const score = this.bestGroupPairSimilarity(group, candidate);
        const threshold = this.groupsConflictInSameImage(group, candidate)
          ? conflictDuplicateSimilarity
          : duplicateSimilarity;
        return score >= threshold;
      });

      if (!duplicateOfLargerGroup) visible.push(group);
    }

    return visible;
  }

  private groupPhotoCount(group: FaceGroup) {
    return new Set(group.points.map((point) => point.payload?.imageId).filter(Boolean)).size;
  }

  private dedupeSameImageFaces(points: FacePoint[]) {
    const byImage = new Map<string, FacePoint[]>();
    for (const point of points) {
      const imageId = String(point.payload?.imageId ?? '');
      byImage.set(imageId || String(point.id), [...(byImage.get(imageId || String(point.id)) ?? []), point]);
    }

    const unique: FacePoint[] = [];
    for (const imagePoints of byImage.values()) {
      const accepted: FacePoint[] = [];
      for (const point of this.sortFacePointsByQuality(imagePoints)) {
        const duplicate = accepted.some((existing) => this.samePhysicalFacePoint(existing, point));
        if (!duplicate) accepted.push(point);
      }
      unique.push(...accepted);
    }

    return unique;
  }

  private sortFacePointsByQuality(points: FacePoint[]) {
    return [...points].sort((left, right) => {
      const leftBox = left.payload?.box;
      const rightBox = right.payload?.box;
      const leftArea = Number(leftBox?.width ?? 0) * Number(leftBox?.height ?? 0);
      const rightArea = Number(rightBox?.width ?? 0) * Number(rightBox?.height ?? 0);
      return rightArea - leftArea;
    });
  }

  private vectorConnectedGroups(points: FacePoint[], minPairSimilarity: number) {
    const groups: FaceGroup[] = this.sortFacePointsByQuality(points)
      .map((point) => {
        const vector = this.pointVector(point);
        const normalized = vector ? this.normalizeVector(vector) : undefined;
        return normalized ? { representative: point, points: [point], centroid: normalized } : null;
      })
      .filter((group): group is FaceGroup => Boolean(group));

    let changed = true;
    while (changed) {
      changed = false;
      for (let leftIndex = 0; leftIndex < groups.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < groups.length; rightIndex += 1) {
          const left = groups[leftIndex];
          const right = groups[rightIndex];
          const bestScore = this.bestGroupPairSimilarity(left, right);
          const conflict = this.groupsConflictInSameImage(left, right);
          if (bestScore < minPairSimilarity) continue;
          if (conflict) continue;
          left.points.push(...right.points);
          left.centroid = this.centroid(left.points);
          left.representative = this.bestRepresentative(left.points);
          groups.splice(rightIndex, 1);
          changed = true;
          rightIndex -= 1;
        }
      }
    }

    return groups;
  }

  private bestGroupPairSimilarity(left: FaceGroup, right: FaceGroup) {
    let best = Number.NEGATIVE_INFINITY;
    for (const leftPoint of left.points) {
      for (const rightPoint of right.points) {
        const score = this.samePointSimilarity(leftPoint, rightPoint);
        best = Math.max(best, score);
      }
    }

    return best;
  }

  private unambiguousMatch<T extends { centroid: number[] }>(candidates: T[], vector: number[], threshold: number): T | undefined {
    const gap = this.configNumber('FACE_MATCH_MARGIN', 0.06, 0, 0.3);
    let best: T | undefined;
    let bestScore = -Infinity;
    let secondScore = -Infinity;
    for (const candidate of candidates) {
      if (candidate.centroid.length !== vector.length) continue;
      const score = this.cosine(vector, candidate.centroid);
      if (!Number.isFinite(score)) continue;
      if (score > bestScore) {
        secondScore = bestScore;
        bestScore = score;
        best = candidate;
      } else if (score > secondScore) {
        secondScore = score;
      }
    }
    if (!best || bestScore < threshold || bestScore - secondScore < gap) return undefined;
    return best;
  }

  private conflictMergeSimilarity() {
    return this.configNumber('FACE_CLUSTER_CONFLICT_SIMILARITY', 0.80, 0.1, 0.99);
  }

  private personSimilarity() {
    return this.configNumber('FACE_PERSON_SIMILARITY', 0.58, 0.1, 0.99);
  }

  private globalPersonSimilarity() {
    return this.configNumber('FACE_GLOBAL_PERSON_SIMILARITY', 0.62, 0.1, 0.99);
  }

  private faceIndexGapMs(priority = false) {
    if (priority) {
      return this.configNumber(
        'FACE_ACTIVE_BACKGROUND_GAP_MS',
        0,
        0,
        30000,
      );
    }
    return this.configNumber('FACE_BACKGROUND_GAP_MS', 100, 0, 30000);
  }

  private faceIndexImageSources(image: IndexedImage): string[] {
    const metadata = (image.metadata ?? {}) as Record<string, any>;
    const key = String(image.originalObjectKey ?? '').trim() || String(metadata.directUploadObjectKey ?? '').trim();
    const useThumbnail = !['0', 'false', 'no', 'off'].includes(String(
      this.configService.get<string>('FACE_INDEX_USE_THUMBNAIL') ?? 'false',
    ).trim().toLowerCase());
    const cached = metadata.imageCache?.status === 'ready' ? metadata.imageCache?.urls : undefined;
    const watermark = (metadata.imagorWatermark ?? metadata.imgproxyWatermark) as ImagorWatermark | undefined;
    const urls = key && this.imagorService.isEnabled() ? this.imagorService.imageUrls(key, watermark, {
      width: Number(image.width) || undefined, height: Number(image.height) || undefined,
    }) : null;
    // Prefer a full-frame high-resolution derivative. Only use the small
    // previews as a last resort for a file rejected before inference.
    const primary = useThumbnail
      ? urls?.responsive?.small || cached?.small || image.thumbnailUrl || image.url
      : urls?.url || cached?.view || image.url;
    return [...new Set([primary, cached?.view, urls?.responsive?.small, cached?.small, urls?.thumbnailUrl, cached?.thumbnail, image.thumbnailUrl]
      .filter((value): value is string => typeof value === 'string' && /^https?:\/\//i.test(value.trim()))
      .map(value => value.trim()))];
  }

  private faceIndexImageUrl(image: IndexedImage) {
    return this.faceIndexImageSources(image)[0] ?? image.url;
  }

  private newPersonKey(collectionId: string, imageId: string, faceIndex: number) {
    return `person_${createHash('sha1')
      .update(`${collectionId}:${imageId}:${faceIndex}:${Date.now()}:${Math.random()}`)
      .digest('hex')
      .slice(0, 16)}`;
  }

  private newIdentityKey(userId: string, personKey: string) {
    return 'identity_' + createHash('sha1')
      .update(userId + ':' + personKey)
      .digest('hex')
      .slice(0, 20);
  }

  private representativeQuality(quality?: FaceQuality) {
    if (!quality) return undefined;
    // Dimensionless ranking for preview quality, not an identity-match score.
    return (this.hasClearPreviewQuality(quality) ? 2 : 0) +
      Math.min(1, quality.sharpness / 160) * 0.5 +
      Math.min(1, quality.minPixels / 100) * 0.3 + quality.confidence * 0.2;
  }

  private boxArea(box?: { width: number; height: number }) {
    return Math.max(0, Number(box?.width ?? 0)) * Math.max(0, Number(box?.height ?? 0));
  }

  private vectorCollection(model: RecognitionModel = this.expectedImageModelName()) {
    const base = this.configService.get<string>('IMAGE_MODEL_QDRANT_COLLECTION')?.trim() || DEFAULT_INSIGHT_COLLECTION;
    return model === 'buffalo_s' ? base : base + '__' + model + '_v1';
  }

  private vectorSize() {
    return INSIGHT_VECTOR_SIZE;
  }

  private imageModelUrl() {
    return (
      this.configService.get<string>('IMAGE_MODEL_URL')?.trim()
      || this.configService.get<string>('INSIGHTFACE_URL')?.trim()
    );
  }

  private async initQdrant() {
    const url = this.configService.get<string>('QDRANT_URL')?.trim();

    if (!url) {
      this.logger.error('QDRANT_URL not found. Face search is disabled until QDRANT_URL is set.');
      return;
    }

    this.qdrant = new QdrantClient({
      url,
      apiKey: this.configService.get<string>('QDRANT_API_KEY')?.trim() || undefined,
      checkCompatibility: false,
      timeout: 30_000,
    });

    await this.ensureQdrantCollection(this.vectorCollection(), ['collectionId', 'personId', 'imageId', 'identityKey']);
    if (!this.qdrant) return;
    for (const model of this.configuredModels()) {
      await this.ensureQdrantCollection(this.groupVectorCollection(model), ['kind', 'scope', 'key']);
      if (!this.qdrant) return;
    }
  }

  private async ensureQdrantCollection(collection: string, fields: string[]) {
    if (!this.qdrant) return;
    const exists = await this.qdrant.collectionExists(collection).catch((error) => {
      this.qdrant = undefined;
      this.logger.error(`Qdrant connection failed: ${error?.message ?? error}`);
      return null;
    });

    if (!exists) return;

    if (!exists.exists) {
      const created = await this.qdrant
        .createCollection(collection, {
          vectors: { size: this.vectorSize(), distance: 'Cosine', on_disk: true },
          on_disk_payload: true,
          optimizers_config: { max_optimization_threads: 1 },
        })
        .then(() => true)
        .catch(async (error) => {
          // PM2 workers may race on the very first boot. If another worker
          // created the collection first, treat that as success.
          const after = await this.qdrant
            ?.collectionExists(collection)
            .catch(() => null);
          if (after?.exists) return true;
          this.logger.error(
            `Qdrant collection create failed: ${error?.message ?? error}`,
          );
          return false;
        });
      if (!created) {
        this.qdrant = undefined;
        return;
      }

    }

    // Existing collections may have been created with different vector settings.
    // Never interpret distances from another metric as cosine similarity.
    const info = await this.qdrant.getCollection(collection).catch(() => null);
    if (!this.isCompatibleVectorSchema(info?.config?.params?.vectors)) {
      this.logger.error('Face index must use a single 512-dimensional Cosine vector. No data was changed; configure a compatible face index.');
      this.qdrant = undefined;
      this.ready = false;
      return;
    }

    // Keep payload filters fast even for an existing Qdrant collection. Older
    // deployments only indexed collectionId, which made personId-based clicks
    // degrade into payload scans on large galleries.
    await Promise.all(
      fields.filter(field => !info?.payload_schema?.[field]).map((field_name) =>
        this.qdrant!
          .createPayloadIndex(collection, {
            field_name,
            field_schema: 'keyword',
            wait: true,
          })
          .catch(error => this.logger.warn('Qdrant payload index ' + field_name + ' failed: ' + (error?.message ?? error))),
      ),
    );

    const settings = info?.config?.params?.vectors as { on_disk?: boolean } | undefined;
    if (settings?.on_disk !== true) this.logger.warn('Existing face vectors are not configured for on-disk access. See FACE_SEARCH_SETUP.md for an explicit migration.');
    this.logger.log(`Qdrant connected; collection ready: ${collection}`);
  }

  private isCompatibleVectorSchema(schema: unknown): boolean {
    if (!schema || typeof schema !== 'object') return false;
    const vector = schema as { size?: unknown; distance?: unknown };
    return vector.size === INSIGHT_VECTOR_SIZE && vector.distance === 'Cosine';
  }

  private expectedImageModelName(): RecognitionModel {
    const model = this.configService.get<string>('FACE_MODEL_EXPECTED_NAME')?.trim() || 'buffalo_s';
    const precision = this.configService.get<string>('FACE_MODEL_EXPECTED_PRECISION')?.trim().toLowerCase() || 'fp32';
    if (model !== 'buffalo_s' && model !== 'facelivtv2_m') throw new Error('FACE_MODEL_EXPECTED_NAME must be buffalo_s or facelivtv2_m');
    if (precision !== 'fp32' && precision !== 'int8') throw new Error('FACE_MODEL_EXPECTED_PRECISION must be fp32 or int8');
    if (precision === 'int8' && model !== 'facelivtv2_m') throw new Error('INT8 is only supported for facelivtv2_m');
    return precision === 'int8' ? 'facelivtv2_m_int8' : model;
  }

  private expectedEmbeddingVersion() {
    const expected = this.expectedImageModelName();
    return expected === 'buffalo_s' ? 'buffalo_s' : expected === 'facelivtv2_m_int8' ? FACELIVTV2_INT8_EMBEDDING_VERSION : FACELIVTV2_EMBEDDING_VERSION;
  }

  private matchesModelContract(payload: any, allowLegacy = false) {
    const expected = this.expectedImageModelName();
    if (expected === 'buffalo_s') return payload?.model === expected || (allowLegacy && !payload?.model);
    return payload?.model === 'facelivtv2_m' && payload?.embeddingModelVersion === this.expectedEmbeddingVersion() &&
      (payload?.modelPrecision === undefined || payload.modelPrecision === (expected === 'facelivtv2_m_int8' ? 'int8' : 'fp32'));
  }

  private async checkImageModel() {
    const url = this.imageModelUrl();
    if (!url) {
      this.ready = false;
      this.logger.error('IMAGE_MODEL_URL not found. Face search disabled.');
      return;
    }

    this.logger.log(`Checking external image model health: ${url}/health`);
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.configNumber('FACE_MODEL_HEALTH_TIMEOUT_MS', 5000, 1000, 15000),
    );
    const response = await fetch(`${url.replace(/\/$/, '')}/health`, {
      signal: controller.signal,
    }).catch((error) => {
      this.logger.error(`Image model connection failed: ${error?.message ?? error}`);
      return null;
    }).finally(() => clearTimeout(timeout));

    if (!response?.ok) {
      this.ready = false;
      this.logger.error(`Image model health check failed${response ? `: HTTP ${response.status}` : ''}`);
      return;
    }

    const health = await response.json().catch(() => null);
    const expectedModel = this.expectedImageModelName();
    if (!health?.ok || !this.matchesModelContract(health)) {
      this.ready = false;
      this.logger.error(`Face model mismatch or unhealthy model; expected ${expectedModel}. Use the existing embedding model until a separate index has been rebuilt.`);
      return;
    }
    this.ready = Boolean(this.qdrant);
    if (this.ready) {
      this.logger.log(`External image model connected: ${url}; qdrant collection=${this.vectorCollection()}`);
    } else {
      this.logger.error('External image model connected, but Qdrant is not ready. Face search disabled.');
    }
  }

  private async extractFaces(buffer: Buffer, scan?: FaceScan): Promise<DetectedFace[]> {
    // The Python service already handles decode/orientation/downscaling. Avoid a
    // second full-resolution Sharp decode in Nest, which was a major RAM/CPU spike.
    return this.extractFacesWithImageModel(buffer, scan);
  }

  private imageModelHeaders(contentType?: string) {
    const headers: Record<string, string> = {};
    const apiKey = (
      this.configService.get<string>('IMAGE_MODEL_API_KEY')?.trim()
      || this.configService.get<string>('INSIGHTFACE_API_KEY')?.trim()
    );
    if (apiKey) headers['x-api-key'] = apiKey;
    if (contentType) headers['content-type'] = contentType;
    return headers;
  }

  private readFaceQuality(value: unknown): FaceQuality | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'object') throw new Error('Invalid face quality metadata');
    const { minPixels, confidence, sharpness, visibleFraction } = value as FaceQuality;
    if (![minPixels, confidence, sharpness, visibleFraction].every(Number.isFinite) ||
        minPixels <= 0 || confidence < 0 || confidence > 1 || sharpness < 0 ||
        visibleFraction < 0 || visibleFraction > 1.001) throw new Error('Invalid face quality metadata');
    return { minPixels, confidence, sharpness, visibleFraction };
  }

  private detectedFacesFromPayload(payload: any): DetectedFace[] {
    if (!Array.isArray(payload?.faces)) throw new Error('Invalid face model response');
    // Older model deployments omit this response field, but must still pass
    // the model-name check at /health. New deployments verify every response.
    if (!this.matchesModelContract(payload, true)) {
      this.ready = false;
      throw new Error('Face embedding model changed; do not mix incompatible vectors');
    }
    const faces = payload.faces;
    return faces
      .map((face: any) => ({
        vector: Array.isArray(face.embedding) ? face.embedding.map(Number) : [],
        quality: this.readFaceQuality(face.quality),
        box: {
          x: Number(face.boxPercent?.x ?? 0),
          y: Number(face.boxPercent?.y ?? 0),
          width: Number(face.boxPercent?.width ?? 0),
          height: Number(face.boxPercent?.height ?? 0),
        },
      }))
      .map((face: DetectedFace) => {
        const vector = face.vector.length === INSIGHT_VECTOR_SIZE ? this.normalizeVector(face.vector) : undefined;
        if (!vector || !Object.values(face.box).every(Number.isFinite) || face.box.width <= 0 || face.box.height <= 0) {
          throw new Error('Invalid face embedding or box; retry the image instead of dropping faces');
        }
        return { ...face, vector };
      });
  }

  private async extractFacesFromImageUrl(
    sourceUrl: string,
    scan?: FaceScan,
  ): Promise<DetectedFace[] | undefined> {
    const url = this.imageModelUrl();
    if (!url || !sourceUrl) return undefined;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.configNumber('FACE_MODEL_SCAN_TIMEOUT_MS', 180000, 5000, 300000),
    );

    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/v1/faces/url`, {
        method: 'POST',
        headers: { ...this.imageModelHeaders('application/json'), ...(scan ? { 'x-face-scan-id': scan.scanId } : {}) },
        body: JSON.stringify({ url: sourceUrl }),
        signal: scan ? AbortSignal.any([controller.signal, scan.signal]) : controller.signal,
      });
      if (response.status === 404 || response.status === 405) return undefined;
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 502 && String(payload?.detail ?? '').startsWith('Could not fetch source image')) {
          throw new FaceSourceFetchError(String(payload.detail));
        }
        throw modelInputError(payload, response.status, 'Image model URL scan HTTP ' + response.status);
      }
      return this.detectedFacesFromPayload(payload);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async extractFacesWithImageModel(buffer: Buffer, scan?: FaceScan): Promise<DetectedFace[]> {
    const url = this.imageModelUrl();
    if (!url) return [];

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)]), 'image.jpg');

    const timeoutSignal = AbortSignal.timeout(this.configNumber('FACE_MODEL_SCAN_TIMEOUT_MS', 180000, 5000, 300000));
    const response = await fetch(`${url.replace(/\/$/, '')}/v1/faces`, {
      method: 'POST',
      headers: { ...this.imageModelHeaders(), ...(scan ? { 'x-face-scan-id': scan.scanId } : {}) },
      body: form,
      signal: scan ? AbortSignal.any([timeoutSignal, scan.signal]) : timeoutSignal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw modelInputError(payload, response.status, 'Image model HTTP ' + response.status);
    }

    return this.detectedFacesFromPayload(payload);
  }

  private async readImage(url: string, signal?: AbortSignal) {
    const timeoutMs = this.configNumber('FACE_IMAGE_FETCH_TIMEOUT_MS', 15000, 1000, 60000);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal });
      if (!response.ok) return null;
      const maxBytes = 16 * 1024 * 1024;
      if (!response.body) return null;
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) {
            await reader.cancel();
            throw new Error('Face image exceeds 16 MiB download limit');
          }
          chunks.push(value);
        }
        return Buffer.concat(chunks, size);
      } finally {
        reader.releaseLock();
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  private async findCollection(identifier: string) {
    const query = /^[a-f\d]{24}$/i.test(identifier) ? { _id: identifier } : { $or: [{ slug: identifier }, { name: identifier }] };
    const collection = await this.collectionModel
      .findOne(query)
      .select('_id userId imageCacheStatus imageCacheVersion faceReindexStatus faceReindexRequestedAt faceEmbeddingModel faceSidebarPendingAt faceSidebarJobRevision faceSidebarJobCursor faceSidebarCompletedRevision')
      .maxTimeMS(1500)
      .lean();
    if (!collection) throw new BadRequestException('Collection not found');

    return collection;
  }

  private configNumber(
    key: string,
    fallback: number,
    min: number,
    max: number,
  ) {
    const raw = this.configService.get<string>(key);
    const value = raw === undefined || raw === null || raw.trim() === ''
      ? fallback
      : Number(raw);

    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  }

  private pointId(value: string) {
    const namespace = this.expectedImageModelName() === 'buffalo_s' ? value : this.expectedEmbeddingVersion() + ':' + value;
    const hex = createHash('sha1').update(namespace).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  private pointVector(point: unknown) {
    const typed = point as { vector?: number[] | Record<string, unknown> };

    if (Array.isArray(typed.vector)) return typed.vector;

    if (typed.vector && typeof typed.vector === 'object') {
      const values = Object.values(typed.vector).find((item) => Array.isArray(item));
      return Array.isArray(values) ? values as number[] : [];
    }

    return [];
  }

  private normalizeVector(vector: number[]) {
    let sum = 0;
    for (const value of vector) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      sum += value * value;
    }
    const norm = Math.sqrt(sum);
    if (!Number.isFinite(norm) || norm <= 0) return undefined;
    return vector.map((value) => value / norm);
  }

  private centroid(points: FacePoint[]) {
    const entries = points
      .map((point) => {
        const vector = this.pointVector(point);
        const normalized = vector ? this.normalizeVector(vector) : undefined;
        // Weight by face area: larger faces produce better embeddings.
        const box = point.payload?.box;
        const area = Number(box?.width ?? 0) * Number(box?.height ?? 0);
        const weight = Math.max(area, 0.01); // avoid zero weight
        return normalized ? { vector: normalized, weight } : undefined;
      })
      .filter((entry): entry is { vector: number[]; weight: number } => Boolean(entry));

    if (!entries.length) return [];

    const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
    const length = entries[0].vector.length;
    const centroid = Array.from({ length }, (_, index) =>
      entries.reduce((sum, entry) => sum + entry.vector[index] * entry.weight, 0) / totalWeight,
    );
    return this.normalizeVector(centroid) ?? centroid;
  }

  private mergeFaceGroups(groups: FaceGroup[], minSimilarity: number, minPairSimilarity: number) {
    const merged = [...groups];
    let changed = true;

    while (changed) {
      changed = false;
      for (let leftIndex = 0; leftIndex < merged.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < merged.length; rightIndex += 1) {
          if (!this.groupsMatch(merged[leftIndex], merged[rightIndex], minSimilarity, minPairSimilarity)) continue;
          merged[leftIndex].points.push(...merged[rightIndex].points);
          merged[leftIndex].centroid = this.centroid(merged[leftIndex].points);
          merged[leftIndex].representative = this.bestRepresentative(merged[leftIndex].points);
          merged.splice(rightIndex, 1);
          changed = true;
          rightIndex -= 1;
        }
      }
    }

    return merged;
  }

  /**
   * Confident singleton absorption pass.
   *
   * Small groups (≤2 face points) try to merge into a larger group, but ONLY
   * if the match is unambiguous — the best-matching group must score
   * significantly higher than the second-best.  This prevents a face from
   * being absorbed into the WRONG person's group (which would make that
   * person disappear from the face sheet entirely).
   *
   * Key rule: it's better to leave a duplicate than to lose a face.
   */
  private absorbSmallGroups(groups: FaceGroup[], minSimilarity: number, minPairSimilarity: number) {
    const maxSmallGroupSize = 2;
    const minConfidenceGap = 0.08; // best match must beat second-best by this much
    let changed = true;

    while (changed) {
      changed = false;
      for (let index = groups.length - 1; index >= 0; index -= 1) {
        const small = groups[index];
        if (small.points.length > maxSmallGroupSize) continue;

        // Score every other group and track the top two.
        const scores: Array<{ target: FaceGroup; score: number }> = [];

        for (const candidate of groups) {
          if (candidate === small) continue;

          let bestCandidateScore = Number.NEGATIVE_INFINITY;

          // Check centroid similarity.
          const centroidScore = this.cosine(small.centroid, candidate.centroid);
          if (centroidScore > bestCandidateScore) bestCandidateScore = centroidScore;

          // Check best pairwise match.
          for (const smallPoint of small.points) {
            const smallVector = this.pointVector(smallPoint);
            const normalizedSmall = smallVector ? this.normalizeVector(smallVector) : undefined;
            if (!normalizedSmall) continue;
            for (const candidatePoint of candidate.points) {
              const candidateVector = this.pointVector(candidatePoint);
              const normalizedCandidate = candidateVector ? this.normalizeVector(candidateVector) : undefined;
              if (!normalizedCandidate) continue;
              const pairScore = this.cosine(normalizedSmall, normalizedCandidate);
              if (pairScore > bestCandidateScore) bestCandidateScore = pairScore;
            }
          }

          const conflict = this.groupsConflictInSameImage(small, candidate);
          if (conflict) continue;

          scores.push({ target: candidate, score: bestCandidateScore });
        }

        // Sort by score descending.
        scores.sort((a, b) => b.score - a.score);
        const best = scores[0];
        const secondBest = scores[1];

        if (!best || best.score < minSimilarity) continue;

        // Only absorb if there's a clear winner (confidence gap).
        // If two groups score similarly, we can't tell which is correct,
        // so we leave the small group alone — better a duplicate than a missing face.
        const gap = secondBest ? best.score - secondBest.score : 1.0;
        if (gap < minConfidenceGap) continue;

        best.target.points.push(...small.points);
        best.target.centroid = this.centroid(best.target.points);
        best.target.representative = this.bestRepresentative(best.target.points);
        groups.splice(index, 1);
        changed = true;
      }
    }
  }

  private groupsMatch(left: FaceGroup, right: FaceGroup, minSimilarity: number, minPairSimilarity: number) {
    const bestPairScore = this.bestGroupPairSimilarity(left, right);
    const conflict = this.groupsConflictInSameImage(left, right);

    if (conflict) return false;
    if (this.cosine(left.centroid, right.centroid) < minSimilarity) return false;
    if (bestPairScore >= minPairSimilarity) return true;

    // Collect all cross-pair similarities to check both best-pair and average.
    const pairSimilarities: number[] = [];
    for (const leftPoint of left.points) {
      const leftVector = this.pointVector(leftPoint);
      const normalizedLeft = leftVector ? this.normalizeVector(leftVector) : undefined;
      if (!normalizedLeft) continue;
      for (const rightPoint of right.points) {
        const rightVector = this.pointVector(rightPoint);
        const normalizedRight = rightVector ? this.normalizeVector(rightVector) : undefined;
        if (!normalizedRight) continue;
        const similarity = this.cosine(normalizedLeft, normalizedRight);
        if (similarity >= minPairSimilarity) return true;
        pairSimilarities.push(similarity);
      }
    }

    // If the average cross-pair similarity exceeds the centroid threshold,
    // groups likely belong to the same person even though no single pair
    // exceeded the stricter pair threshold.
    if (pairSimilarities.length > 0) {
      const avgSimilarity = pairSimilarities.reduce((sum, score) => sum + score, 0) / pairSimilarities.length;
      if (avgSimilarity >= minSimilarity) return true;
    }

    return false;
  }

  private groupsConflictInSameImage(left: FaceGroup, right: FaceGroup) {
    for (const leftPoint of left.points) {
      const leftImageId = String(leftPoint.payload?.imageId ?? '');
      if (!leftImageId) continue;
      for (const rightPoint of right.points) {
        if (String(rightPoint.payload?.imageId ?? '') !== leftImageId) continue;
        if (this.samePhysicalFacePoint(leftPoint, rightPoint)) continue;
        return true;
      }
    }
    return false;
  }

  private samePointSimilarity(left: FacePoint, right: FacePoint) {
    const leftVector = this.pointVector(left);
    const rightVector = this.pointVector(right);
    const normalizedLeft = leftVector ? this.normalizeVector(leftVector) : undefined;
    const normalizedRight = rightVector ? this.normalizeVector(rightVector) : undefined;
    return normalizedLeft && normalizedRight ? this.cosine(normalizedLeft, normalizedRight) : Number.NEGATIVE_INFINITY;
  }

  private samePhysicalFacePoint(left: FacePoint, right: FacePoint) {
    if (this.sameFaceBox(left.payload?.box, right.payload?.box)) return true;
    if (!this.faceBoxesClose(left.payload?.box, right.payload?.box, 1.25)) return false;
    return this.samePointSimilarity(left, right) >= 0.78;
  }

  private sameFaceBox(
    left?: { x: number; y: number; width: number; height: number },
    right?: { x: number; y: number; width: number; height: number },
  ) {
    if (!left || !right) return false;
    const iou = this.boxIou(left, right);
    if (iou >= 0.22) return true;

    const leftCenter = { x: left.x + left.width / 2, y: left.y + left.height / 2 };
    const rightCenter = { x: right.x + right.width / 2, y: right.y + right.height / 2 };
    const distance = Math.hypot(leftCenter.x - rightCenter.x, leftCenter.y - rightCenter.y);
    const faceSize = Math.max(left.width, left.height, right.width, right.height, 1);
    return distance <= faceSize * 0.45;
  }

  private faceBoxesClose(
    left?: { x: number; y: number; width: number; height: number },
    right?: { x: number; y: number; width: number; height: number },
    multiplier = 1,
  ) {
    if (!left || !right) return false;
    const leftCenter = { x: left.x + left.width / 2, y: left.y + left.height / 2 };
    const rightCenter = { x: right.x + right.width / 2, y: right.y + right.height / 2 };
    const distance = Math.hypot(leftCenter.x - rightCenter.x, leftCenter.y - rightCenter.y);
    const faceSize = Math.max(left.width, left.height, right.width, right.height, 1);
    return distance <= faceSize * multiplier;
  }

  private boxIou(
    left: { x: number; y: number; width: number; height: number },
    right: { x: number; y: number; width: number; height: number },
  ) {
    const leftX2 = left.x + left.width;
    const leftY2 = left.y + left.height;
    const rightX2 = right.x + right.width;
    const rightY2 = right.y + right.height;
    const intersectionWidth = Math.max(0, Math.min(leftX2, rightX2) - Math.max(left.x, right.x));
    const intersectionHeight = Math.max(0, Math.min(leftY2, rightY2) - Math.max(left.y, right.y));
    const intersection = intersectionWidth * intersectionHeight;
    const union = left.width * left.height + right.width * right.height - intersection;
    return union > 0 ? intersection / union : 0;
  }

  private bestRepresentative(points: FacePoint[]) {
    return [...points].sort((left, right) => {
      const leftBox = left.payload?.box;
      const rightBox = right.payload?.box;
      const leftArea = Number(leftBox?.width ?? 0) * Number(leftBox?.height ?? 0);
      const rightArea = Number(rightBox?.width ?? 0) * Number(rightBox?.height ?? 0);
      return rightArea - leftArea;
    })[0] ?? points[0];
  }

  private cosine(a: number[], b: number[]) {
    let sum = 0;
    const length = Math.min(a.length, b.length);

    for (let index = 0; index < length; index += 1) {
      sum += a[index] * b[index];
    }

    return sum;
  }

  private faceThreshold(similarityKey: string, distanceKey: string, fallback: number) {
    const similarityRaw = this.configService.get<string>(similarityKey);
    if (similarityRaw !== undefined && similarityRaw !== null && similarityRaw.trim() !== '') {
      return this.configNumber(similarityKey, fallback, 0.1, 0.99);
    }

    const distanceRaw = this.configService.get<string>(distanceKey);
    if (distanceRaw !== undefined && distanceRaw !== null && distanceRaw.trim() !== '') {
      const distance = Number(distanceRaw);
      if (Number.isFinite(distance)) {
        // Historical env used "distance" as a loose threshold. Qdrant uses cosine similarity here.
        // 0.95 old distance maps to a sane similarity floor instead of merging every person.
        if (distance >= 0.9) return fallback;
        return Math.min(0.99, Math.max(0.1, 1 - distance));
      }
    }

    return fallback;
  }

}
