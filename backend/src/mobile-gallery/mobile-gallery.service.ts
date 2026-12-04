import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { unlink } from 'fs/promises';
import { Model, Types } from 'mongoose';
import { extname } from 'path';
import { CollectionImage, CollectionImageDocument } from 'src/collections/entities/collection-image.entity';
import { MinioService } from 'src/lib/minio.service';
import { streamPhotoZip, type PhotoZipEntry } from 'src/lib/stream-photo-zip';
import { User, UserDocument } from 'src/user/entities/user.entity';
import { MobileGalleryApp, MobileGalleryAppDocument } from './entities/mobile-gallery-app.entity';
import { MobileGalleryImage, MobileGalleryImageDocument } from './entities/mobile-gallery-image.entity';
import { MobileGallerySetting, MobileGallerySettingDocument } from './entities/mobile-gallery-setting.entity';

const defaultDesign = {
  coverStyle: 'none',
  focal: { x: 50, y: 50 },
  theme: 'lark',
  layout: 'vertical',
  gridStyle: 'masonry',
  backgroundColor: '#ffffff',
  textColor: '#222222',
  coverText: {},
};

const defaultSettings = {
  callToAction: {
    enabled: true,
    label: 'Visit Website',
    url: '',
  },
};

type DirectUploadFile = {
  objectKey: string;
  name: string;
  type: string;
  size: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
};

@Injectable()
export class MobileGalleryService {
  private activeArchiveDownloads = 0;
  constructor(
    @InjectModel(MobileGalleryApp.name) private readonly appModel: Model<MobileGalleryAppDocument>,
    @InjectModel(MobileGalleryImage.name) private readonly imageModel: Model<MobileGalleryImageDocument>,
    @InjectModel(MobileGallerySetting.name) private readonly settingModel: Model<MobileGallerySettingDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(CollectionImage.name) private readonly collectionImageModel: Model<CollectionImageDocument>,
    private readonly minioService: MinioService,
  ) {}

  async create(userId: string, body: Record<string, any>) {
    const owner = await this.userModel.findById(userId).select('planFeatures').lean();
    if (!owner?.planFeatures?.mobileGallery) {
      throw new BadRequestException('Current plan does not allow Mobile Gallery.');
    }
    const name = String(body.name ?? '').trim();
    if (!name) throw new BadRequestException('App name is required');
    const app = await this.appModel.create({
      userId,
      name,
      slug: await this.uniqueSlug(name),
      eventDate: body.eventDate ? new Date(body.eventDate) : new Date(),
      status: body.status === 'draft' ? 'draft' : 'published',
      design: { ...defaultDesign, ...(body.design ?? {}) },
      settings: { ...defaultSettings, ...(body.settings ?? {}) },
      imageCount: 0,
    });
    return app.toObject();
  }

  async findAll(userId: string, searchValue?: string, pageValue?: string, limitValue?: string) {
    const search = String(searchValue ?? '').trim();
    const page = Math.max(1, Number.isFinite(Number(pageValue)) ? Math.floor(Number(pageValue)) : 1);
    const limit = Math.min(48, Math.max(1, Number.isFinite(Number(limitValue)) ? Math.floor(Number(limitValue)) : 6));
    const filter: Record<string, any> = { userId };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { slug: { $regex: escaped, $options: 'i' } },
        { status: { $regex: escaped, $options: 'i' } },
        {
          $expr: {
            $regexMatch: {
              input: { $dateToString: { date: '$eventDate', format: '%Y-%m-%d' } },
              regex: escaped,
              options: 'i',
            },
          },
        },
      ];
    }
    const offset = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.appModel.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
      this.appModel.countDocuments(filter),
    ]);
    return this.minioService.signBrowserAssetUrls({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasMore: offset + items.length < total,
    });
  }

  async findOne(userId: string, id: string, limit?: string, offset?: string) {
    const app = await this.appModel.findOne({ _id: id, userId }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    const imagesPage = await this.findImages(userId, id, limit, offset);
    return this.minioService.signBrowserAssetUrls({ ...app, images: imagesPage.items, imagesPage });
  }

  async findPublic(identifier: string, limit?: string, offset?: string) {
    const app = await this.appModel.findOne({
      $or: [{ slug: identifier }, ...(identifier.match(/^[a-f\d]{24}$/i) ? [{ _id: identifier }] : [])],
      status: 'published',
    }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    const [imagesPage, profile] = await Promise.all([
      this.findPublicImages(app._id.toString(), limit, offset),
      this.settingModel.findOne({ userId: app.userId }).lean(),
    ]);
    return this.minioService.signBrowserAssetUrls({ ...app, images: imagesPage.items, imagesPage, profile: profile ?? {} });
  }

  async findImages(userId: string, appId: string, limit?: string, offset?: string) {
    const app = await this.appModel.findOne({ _id: appId, userId }).select('_id').lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    return this.findImagesPage({ appId, userId }, limit, offset);
  }

  async findPublicImages(identifier: string, limit?: string, offset?: string) {
    const app = await this.appModel.findOne({
      $or: [{ slug: identifier }, ...(identifier.match(/^[a-f\d]{24}$/i) ? [{ _id: identifier }] : [])],
      status: 'published',
    }).select('_id').lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    return this.findImagesPage({ appId: app._id.toString() }, limit, offset);
  }

  private async publishedApp(identifier: string) {
    const app = await this.appModel.findOne({
      $or: [{ slug: identifier }, ...(Types.ObjectId.isValid(identifier) ? [{ _id: identifier }] : [])],
      status: 'published',
    }).select('_id slug').lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    return app;
  }

  /** Native Safari single-file download with an attachment Content-Disposition. */
  async publicPhotoFile(identifier: string, imageId: string) {
    const app = await this.publishedApp(identifier);
    if (!Types.ObjectId.isValid(imageId)) throw new NotFoundException('Photo not found');
    const photo = await this.imageModel.findOne({
      appId: String(app._id),
      _id: imageId,
    }).select('url originalName filename').lean();
    if (!photo) throw new NotFoundException('Photo not found');
    return this.minioService.createDownloadUrl(
      String(photo.url),
      String(photo.originalName || photo.filename || 'photo'),
      86400,
      false,
    );
  }

  /**
   * Serve a bounded, native ZIP attachment for browsers without a file picker.
   * Photo URLs are taken from published app records, never supplied by clients.
   */
  async downloadPublicArchive(identifier: string, selectedValue: string | undefined, response: Response) {
    const app = await this.publishedApp(identifier);
    const rawIds = String(selectedValue || '').trim();
    const selectedIds = rawIds
      ? [...new Set(rawIds.split(',').map((id) => id.trim()).filter(Boolean))]
      : [];
    if (selectedValue !== undefined && (!selectedIds.length || selectedIds.length > 250 ||
        selectedIds.some((id) => !Types.ObjectId.isValid(id)))) {
      throw new BadRequestException('Invalid selected photos for download');
    }
    if (this.activeArchiveDownloads >= 2) {
      response.setHeader('Retry-After', '10');
      throw new ServiceUnavailableException('Downloads are busy. Try again shortly.');
    }
    this.activeArchiveDownloads++;
    const controller = new AbortController();
    const disconnected = () => {
      if (!response.writableFinished) controller.abort(new Error('Client disconnected'));
    };
    response.once('close', disconnected);
    response.once('error', disconnected);
    if (response.destroyed) disconnected();
    try {
      const folder = String(app.slug || 'mobile-gallery').replace(/[^a-z0-9_-]/gi, '-').slice(0, 100);
      const entries = this.mobileZipEntries(String(app._id), folder, selectedIds, controller.signal);
      const first = await entries.next();
      if (first.done) throw new NotFoundException('No downloadable photos found');
      const allEntries = (async function* () {
        yield first.value;
        yield* entries;
      })();
      const zipName = folder + (selectedIds.length ? '-selected' : '-all-photos') + '.zip';
      response.setHeader('Cache-Control', 'private, no-store, no-transform');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Content-Type', 'application/zip');
      response.setHeader('Content-Disposition', 'attachment; filename="' + zipName + '"');
      response.setHeader('X-Accel-Buffering', 'no');
      await streamPhotoZip(allEntries, response, controller.signal);
    } catch (error) {
      if (response.headersSent || response.destroyed) {
        if (!controller.signal.aborted) {
          // Headers may already be sent; terminate the interrupted archive.
          response.destroy(error instanceof Error ? error : undefined);
        }
      } else {
        throw error;
      }
    } finally {
      controller.abort();
      response.off('close', disconnected);
      response.off('error', disconnected);
      this.activeArchiveDownloads--;
    }
  }

  private async *mobileZipEntries(
    appId: string,
    folder: string,
    selectedIds: string[],
    signal: AbortSignal,
  ): AsyncGenerator<PhotoZipEntry> {
    const filter: Record<string, unknown> = { appId };
    if (selectedIds.length) filter._id = { $in: selectedIds };
    const cursor = this.imageModel.find(filter)
      .sort({ order: 1, _id: 1 })
      .select('url originalName filename')
      .lean()
      .cursor();
    const usedNames = new Set<string>();
    for await (const photo of cursor) {
      signal.throwIfAborted();
      const raw = String(photo.originalName || photo.filename || 'photo').split(/[\\/]/).pop() || 'photo';
      const base = raw.replace(/[<>:"|?*\x00-\x1f]+/g, '-').replace(/^\.+$/, '-').slice(0, 160) || 'photo';
      const dot = base.lastIndexOf('.');
      const stem = dot > 0 ? base.slice(0, dot) : base;
      const ext = dot > 0 ? base.slice(dot) : '';
      let name = base;
      let index = 2;
      while (usedNames.has(name.toLowerCase())) name = stem + '-' + index++ + ext;
      usedNames.add(name.toLowerCase());
      const url = await this.minioService.createDownloadUrl(String(photo.url), raw, 86400, false);
      yield {
        name: folder + '/' + name,
        open: async (entrySignal) => {
          const result = await fetch(url, { signal: entrySignal, cache: 'no-store' });
          if (!result.ok || !result.body) {
            await result.body?.cancel();
            throw new Error('Photo download failed from object storage (' + result.status + ')');
          }
          return Readable.fromWeb(result.body as any);
        },
      };
    }
  }

  async update(userId: string, id: string, body: Record<string, any>) {
    const app = await this.appModel.findOne({ _id: id, userId });
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('App name is required');
      app.name = name;
    }
    if (body.eventDate !== undefined) app.eventDate = body.eventDate ? new Date(body.eventDate) : undefined;
    if (body.coverImage !== undefined) app.coverImage = body.coverImage || undefined;
    if (body.iconUrl !== undefined) app.iconUrl = body.iconUrl || undefined;
    if (body.status !== undefined) app.status = body.status === 'draft' ? 'draft' : 'published';
    if (body.design !== undefined) app.design = { ...defaultDesign, ...(app.design ?? {}), ...body.design };
    if (body.settings !== undefined) app.settings = { ...defaultSettings, ...(app.settings ?? {}), ...body.settings };
    await app.save();
    return app.toObject();
  }

  async remove(userId: string, id: string) {
    const app = await this.appModel.findOne({ _id: id, userId }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    const images = await this.imageModel.find({ appId: id, userId }).select({ url: 1, thumbnailUrl: 1, filename: 1, sizeBytes: 1 }).lean();
    const reclaimedBytes = images.reduce((sum, image) => sum + Math.max(0, Number(image.sizeBytes ?? 0)), 0);
    const filesToDelete = new Set<string>();
    for (const image of images) {
      [image.url, image.thumbnailUrl, image.filename].filter(Boolean).forEach((reference) => filesToDelete.add(String(reference)));
    }
    if (app.iconUrl) filesToDelete.add(app.iconUrl);
    const customFontUrl = String((app.design as any)?.coverText?.customFontUrl || '');
    if (customFontUrl) filesToDelete.add(customFontUrl);

    await Promise.all([
      this.imageModel.deleteMany({ appId: id, userId }),
      this.appModel.deleteOne({ _id: id, userId }),
    ]);
    await Promise.all(Array.from(filesToDelete).map((url) => this.minioService.deleteService(url).catch(() => null)));
    await this.decrementStorageUsedBytes(userId, reclaimedBytes);
    return { deleted: true, appId: id };
  }

  async uploadImages(userId: string, appId: string, files: Express.Multer.File[]) {
    if (!files?.length) throw new BadRequestException('Files are required');
    this.assertImageFiles(files);
    await this.ensureStorageAvailable(userId, files.reduce((sum, file) => sum + (file.size ?? 0), 0));
    const app = await this.appModel.findOne({ _id: appId, userId }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    const last = await this.imageModel.findOne({ appId, userId }).sort({ order: -1 }).lean();
    const start = Number(last?.order ?? 0);
    const uploaded: any[] = [];
    for (const [index, file] of files.entries()) {
      let url = '';
      try {
        url = await this.minioService.uploadFile(file);
      } finally {
        await unlink(file.path).catch(() => null);
      }
      const image = await this.imageModel.create({
        userId,
        appId,
        url,
        thumbnailUrl: url,
        originalName: file.originalname,
        filename: file.filename,
        mimetype: file.mimetype,
        mediaType: 'image',
        sizeBytes: file.size ?? 0,
        order: start + index + 1,
      });
      await this.userModel.updateOne(
        { _id: userId },
        { $inc: { storageUsedBytes: Math.max(0, Number(image.sizeBytes ?? file.size ?? 0)) } },
      );
      uploaded.push(image.toObject());
    }
    await this.appModel.updateOne(
      { _id: appId, userId },
      {
        $inc: { imageCount: uploaded.length },
        ...(app.coverImage ? {} : { $set: { coverImage: uploaded[0]?.url } }),
      },
    );
    return uploaded;
  }

  async createDirectUploads(userId: string, appId: string, files: Array<{ name: string; type: string; size: number; durationSeconds?: number; width?: number; height?: number }>) {
    if (!Array.isArray(files) || !files.length || files.length > 100) throw new BadRequestException('1 to 100 files are required');
    const app = await this.appModel.exists({ _id: appId, userId });
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    await this.ensureStorageAvailable(userId, files.reduce((sum, file) => sum + Math.max(0, Number(file.size)), 0));
    await this.ensureVideoPlanAvailable(userId, files);
    return Promise.all(files.map((file) => this.minioService.createDirectUpload(userId, file)));
  }

  async completeDirectUploads(userId: string, appId: string, files: DirectUploadFile[]) {
    if (!Array.isArray(files) || !files.length || files.length > 10) throw new BadRequestException('1 to 10 completed files are required');
    const verified: Array<DirectUploadFile & { url: string }> = [];
    for (const file of files) verified.push({ ...file, ...(await this.minioService.verifyDirectUpload(userId, file)) });
    await this.ensureStorageAvailable(userId, verified.reduce((sum, file) => sum + file.size, 0));
    await this.ensureVideoPlanAvailable(userId, verified);
    const app = await this.appModel.findOne({ _id: appId, userId }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    const last = await this.imageModel.findOne({ appId, userId }).sort({ order: -1 }).lean();
    const start = Number(last?.order ?? 0);
    const uploaded: any[] = [];
    for (const [index, file] of verified.entries()) {
      const image = await this.imageModel.create({
        userId,
        appId,
        url: file.url,
        thumbnailUrl: file.url,
        originalName: file.name,
        filename: file.objectKey,
        mimetype: file.type,
        mediaType: this.mediaType(file.type),
        sizeBytes: file.size,
        durationSeconds: this.safeSeconds(file.durationSeconds),
        width: this.safeDimension(file.width),
        height: this.safeDimension(file.height),
        order: start + index + 1,
      });
      await this.userModel.updateOne({ _id: userId }, { $inc: { storageUsedBytes: file.size } });
      uploaded.push(image.toObject());
    }
    const firstImageUrl = uploaded.find((item) => item.mediaType !== 'video')?.url;
    await this.appModel.updateOne(
      { _id: appId, userId },
      {
        $inc: { imageCount: uploaded.length },
        ...(app.coverImage || !firstImageUrl ? {} : { $set: { coverImage: firstImageUrl } }),
      },
    );
    return uploaded;
  }

  async reorderImages(userId: string, appId: string, imageIds: string[]) {
    if (!Array.isArray(imageIds) || !imageIds.length) throw new BadRequestException('Image order is required');
    const app = await this.appModel.findOne({ _id: appId, userId }).lean();
    if (!app) throw new NotFoundException('Mobile gallery app not found');
    await this.imageModel.bulkWrite(
      imageIds.map((imageId, index) => ({
        updateOne: {
          filter: { _id: imageId, appId, userId },
          update: { $set: { order: index + 1 } },
        },
      })),
    );
    return { updated: imageIds.length };
  }

  async removeImage(userId: string, appId: string, imageId: string) {
    const image = await this.imageModel.findOne({ _id: imageId, appId, userId });
    if (!image) throw new NotFoundException('Image not found');
    await this.imageModel.deleteOne({ _id: imageId, appId, userId });
    const [next, remaining, app] = await Promise.all([
      this.imageModel.findOne({ appId, userId }).sort({ order: 1 }).lean(),
      this.imageModel.countDocuments({ appId, userId }),
      this.appModel.findOne({ _id: appId, userId }).lean(),
    ]);
    const update: Record<string, any> = { $set: { imageCount: remaining } };
    if (app?.coverImage === image.url) update.$set.coverImage = next?.url ?? '';
    await this.appModel.updateOne({ _id: appId, userId }, update);
    await this.deleteStoredImageFiles(image);
    await this.decrementStorageUsedBytes(userId, image.sizeBytes ?? 0);
    return image.toObject();
  }

  private async deleteStoredImageFiles(image: MobileGalleryImageDocument) {
    const references = [image.url, image.thumbnailUrl, image.filename].filter(Boolean) as string[];
    await Promise.all([...new Set(references)].map((reference) => this.minioService.deleteService(reference).catch(() => null)));
  }

  async uploadAsset(userId: string, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('File is required');
    this.assertAssetFile(file);
    let url = '';
    try {
      url = await this.minioService.uploadFile(file);
    } finally {
      await unlink(file.path).catch(() => null);
    }
    return {
      url,
      userId,
      originalName: file.originalname,
      mimetype: file.mimetype,
      kind: this.isFontFile(file) ? 'font' : 'image',
    };
  }

  async getSettings(userId: string) {
    const setting = await this.settingModel.findOne({ userId }).lean();
    return this.minioService.signBrowserAssetUrls(setting ?? {
      userId,
      logoUrl: '',
      biography: '',
      socialLinks: {},
      contactEmail: '',
      phoneNumber: '',
      businessAddress: '',
      website: '',
    });
  }

  async updateSettings(userId: string, body: Record<string, any>) {
    const socialLinks = Object.fromEntries(
      Object.entries(body.socialLinks ?? {}).map(([key, value]) => [String(key).slice(0, 40), String(value ?? '').trim().slice(0, 500)]),
    );
    const setting = await this.settingModel.findOneAndUpdate(
      { userId },
      {
        $set: {
          logoUrl: String(body.logoUrl ?? '').trim(),
          biography: String(body.biography ?? '').slice(0, 5000),
          socialLinks,
          contactEmail: String(body.contactEmail ?? '').trim(),
          phoneNumber: String(body.phoneNumber ?? '').trim(),
          businessAddress: String(body.businessAddress ?? '').slice(0, 1000),
          website: String(body.website ?? '').trim(),
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).lean();
    return this.minioService.signBrowserAssetUrls(setting);
  }

  private assertImageFiles(files: Express.Multer.File[]) {
    const invalid = files.find((file) => !String(file.mimetype || '').toLowerCase().startsWith('image/'));
    if (invalid) throw new BadRequestException(`${invalid.originalname || 'File'} is not a supported image`);
  }

  private async ensureStorageAvailable(userId: string, incomingBytes: number) {
    const user = await this.userModel.findById(userId).select('planName storageLimitGb storageUsedBytes planExpiresAt').lean();
    if (user?.planExpiresAt && user.planExpiresAt <= new Date()) {
      throw new BadRequestException('Plan expired. Purchase a plan to continue uploading images.');
    }
    const limitGb = Math.max(0, Number(user?.storageLimitGb ?? 0));
    const limitBytes = limitGb * 1024 * 1024 * 1024;
    const used = Number(user?.storageUsedBytes ?? 0);
    if (used + incomingBytes > limitBytes) {
      throw new BadRequestException('Storage limit exceeded. Upgrade plan to upload more images.');
    }
  }

  private async ensureVideoPlanAvailable(userId: string, files: Array<{ type?: string; durationSeconds?: number; width?: number; height?: number }>) {
    const incomingVideos = files.filter((file) => this.mediaType(file.type) === 'video');
    if (!incomingVideos.length) return;
    const user = await this.userModel.findById(userId).select('videoUploadLimitMinutes videoUploadQuality planExpiresAt').lean();
    if (user?.planExpiresAt && user.planExpiresAt <= new Date()) throw new BadRequestException('Plan expired. Purchase a plan to continue uploading videos.');
    const limitSeconds = Math.max(0, Number(user?.videoUploadLimitMinutes ?? 0)) * 60;
    const incomingSeconds = incomingVideos.reduce((sum, file) => sum + this.safeSeconds(file.durationSeconds), 0);
    if (incomingSeconds <= 0) throw new BadRequestException('Video duration metadata is required.');
    const [mobile, collections] = await Promise.all([
      this.imageModel.aggregate([{ $match: { userId, mediaType: 'video' } }, { $group: { _id: null, total: { $sum: '$durationSeconds' } } }]),
      this.collectionImageModel.aggregate([{ $match: { userId, mediaType: 'video' } }, { $group: { _id: null, total: { $sum: '$durationSeconds' } } }]),
    ]);
    const usedSeconds = Number(mobile[0]?.total ?? 0) + Number(collections[0]?.total ?? 0);
    if (limitSeconds <= 0 || usedSeconds + incomingSeconds > limitSeconds) {
      throw new BadRequestException('Video minute limit exceeded. Upgrade plan to upload more video.');
    }
    const allowedQuality = user?.videoUploadQuality === '4k' ? '4k' : 'hd';
    for (const file of incomingVideos) {
      const quality = this.videoQuality(file.width, file.height);
      if (quality === 'unknown') throw new BadRequestException('Video resolution metadata is required.');
      if (quality === 'over-4k') throw new BadRequestException('Videos larger than 4K are not supported.');
      if (allowedQuality === 'hd' && quality !== 'hd') throw new BadRequestException('Your plan only allows HD video uploads.');
    }
  }

  private mediaType(type?: string) {
    return String(type || '').toLowerCase().startsWith('video/') ? 'video' : 'image';
  }

  private safeSeconds(value: unknown) {
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  }

  private safeDimension(value: unknown) {
    const dimension = Number(value);
    return Number.isFinite(dimension) && dimension > 0 ? Math.round(dimension) : 0;
  }

  private videoQuality(width?: number, height?: number): 'hd' | '4k' | 'over-4k' | 'unknown' {
    const w = this.safeDimension(width);
    const h = this.safeDimension(height);
    if (!w || !h) return 'unknown';
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    if (long <= 1920 && short <= 1080) return 'hd';
    if (long <= 3840 && short <= 2160) return '4k';
    return 'over-4k';
  }

  private async decrementStorageUsedBytes(userId: string, bytes: number) {
    const safeBytes = Math.max(0, Number(bytes ?? 0));
    if (safeBytes > 0) {
      const user = await this.userModel.findById(userId).select('storageUsedBytes').lean();
      const nextUsedBytes = Math.max(0, Number(user?.storageUsedBytes ?? 0) - safeBytes);
      await this.userModel.updateOne({ _id: userId }, { $set: { storageUsedBytes: nextUsedBytes } });
    }
    await this.clearStorageIfNoImages(userId);
  }

  private async clearStorageIfNoImages(userId: string) {
    const [collectionImages, mobileImages] = await Promise.all([
      this.collectionImageModel.exists({ userId }),
      this.imageModel.exists({ userId }),
    ]);
    if (!collectionImages && !mobileImages) {
      await this.userModel.updateOne({ _id: userId }, { $set: { storageUsedBytes: 0 } });
    }
  }

  private assertAssetFile(file: Express.Multer.File) {
    if (String(file.mimetype || '').toLowerCase().startsWith('image/')) return;
    if (this.isFontFile(file)) return;
    throw new BadRequestException(`${file.originalname || 'File'} must be an image or a WOFF, WOFF2, TTF, or OTF font`);
  }

  private isFontFile(file: Express.Multer.File) {
    const extension = extname(file.originalname || file.filename || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    return ['.woff', '.woff2', '.ttf', '.otf'].includes(extension) || [
      'font/woff',
      'font/woff2',
      'font/ttf',
      'font/otf',
      'application/font-woff',
      'application/x-font-ttf',
      'application/x-font-opentype',
      'application/octet-stream',
    ].includes(mime) && ['.woff', '.woff2', '.ttf', '.otf'].includes(extension);
  }

  private async findImagesPage(query: Record<string, unknown>, limitValue?: string, offsetValue?: string) {
    const limit = this.pageLimit(limitValue);
    const offset = this.pageOffset(offsetValue);
    const [items, total] = await Promise.all([
      this.imageModel.find(query).sort({ order: 1, createdAt: -1 }).skip(offset).limit(limit).lean(),
      this.imageModel.countDocuments(query),
    ]);
    return this.minioService.signBrowserAssetUrls({ items, total, limit, offset, hasMore: offset + items.length < total });
  }

  private pageLimit(value?: string) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 48;
    return Math.min(120, Math.max(1, Math.floor(parsed)));
  }

  private pageOffset(value?: string) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.floor(parsed);
  }

  private async uniqueSlug(name: string) {
    const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mobile-gallery';
    let slug = base;
    let index = 2;
    while (await this.appModel.exists({ slug })) slug = `${base}-${index++}`;
    return slug;
  }
}
