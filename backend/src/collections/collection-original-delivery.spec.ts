jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class {} }));
import { CollectionsService } from './collections.service';

function fixture(enabled = true) {
  const service = Object.create(CollectionsService.prototype) as any;
  const query = (value: unknown) => ({ select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
  const originalUrl = 'https://originals.example.test/private-direct/owner/photo.png';
  const urls = {
    url: 'https://images.example.test/signed/view',
    thumbnailUrl: 'https://images.example.test/signed/thumbnail',
    responsive: { small: 'https://images.example.test/signed/small', medium: 'https://images.example.test/signed/view', large: 'https://images.example.test/signed/view' },
  };
  Object.assign(service, {
    directImagorSaveLocks: new Map(),
    configService: { get: jest.fn() },
    imageModel: {
      findOne: jest.fn(() => query(null)),
      create: jest.fn(async (record: object) => ({ toObject: () => record })),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    },
    collectionModel: {
      findOne: jest.fn(() => query({ sets: [{ id: 'highlights' }] })),
      updateOne: jest.fn().mockResolvedValue({}),
    },
    userModel: { updateOne: jest.fn().mockResolvedValue({}) },
    minioService: {
      uploadPrivateFile: jest.fn().mockResolvedValue({}),
      uploadFile: jest.fn(),
      promoteDirectUploadToPublic: jest.fn(),
      getOriginalStorageUrl: jest.fn(() => originalUrl),
      createBrowserOriginalUrl: jest.fn(async () => originalUrl),
      signBrowserAssetUrls: jest.fn(async (value) => value),
      isBunnyStorage: jest.fn(() => true),
      isPublicCacheUrl: jest.fn((url: string) => url.startsWith('https://cache.example.test/')),
    },
    imagorService: {
      isEnabled: jest.fn(() => enabled),
      hasWatermark: jest.fn(() => false),
      resolveSourceDimensions: jest.fn().mockResolvedValue({ width: 1200, height: 800 }),
      imageUrls: jest.fn(() => enabled ? urls : null),
    },
    resolveEffectiveWatermark: jest.fn().mockResolvedValue(null),
    extractMetadata: jest.fn().mockResolvedValue({ width: 1200, height: 800, credit: 'Photographer' }),
    safeUnlink: jest.fn().mockResolvedValue(undefined),
  });
  return { service, originalUrl, urls };
}

describe('original-only collection storage', () => {
  it.each([true, false])('uploads one unchanged original with Imagor enabled=%s', async (enabled) => {
    const { service, originalUrl, urls } = fixture(enabled);
    const file = { path: 'C:/uploads/photo.png', originalname: 'photo.png', mimetype: 'image/png', size: 82722 };
    const response = await service.processAndSaveImage('owner', 'gallery', file, null, 'highlights', 1);

    expect(service.minioService.uploadPrivateFile).toHaveBeenCalledTimes(1);
    expect(service.minioService.uploadPrivateFile.mock.calls[0][0]).toBe(file);
    expect(service.minioService.uploadFile).not.toHaveBeenCalled();
    const stored = service.imageModel.create.mock.calls[0][0];
    expect(stored).toMatchObject({ url: originalUrl, thumbnailUrl: originalUrl, sizeBytes: 82722, originalSizeBytes: 82722, mimetype: 'image/png' });
    expect(stored.metadata.imageCache.status).toBe('on-demand');
    expect(stored.metadata.credit).toBe('Photographer');
    expect(service.userModel.updateOne).toHaveBeenCalledWith({ _id: 'owner' }, { $inc: { storageUsedBytes: 82722 } });
    expect(response.url).toBe(enabled ? urls.url : originalUrl);
    expect(service.safeUnlink).toHaveBeenCalledWith(file.path);
  });

  it('reuses a direct original without uploading or promoting another copy', async () => {
    const { service, originalUrl } = fixture();
    const image = await service.saveDirectImageForImagor({ userId: 'owner', collectionId: 'gallery', objectKey: 'private-direct/owner/photo.png', name: 'photo.png', type: 'image/png', size: 82722, order: 1 });
    expect(image.url).toBe(originalUrl);
    expect(image.thumbnailUrl).toBe(originalUrl);
    expect(image.metadata.imageCache.transformUrls.thumbnail).toContain('/signed/thumbnail');
    expect(service.minioService.uploadPrivateFile).not.toHaveBeenCalled();
    expect(service.minioService.uploadFile).not.toHaveBeenCalled();
    expect(service.minioService.promoteDirectUploadToPublic).not.toHaveBeenCalled();
  });

  it('does not claim/prewarm transforms by default', async () => {
    const { service } = fixture();
    await expect(service.claimImagorResultCacheJob()).resolves.toBeNull();
    expect(service.imageModel.findOne).not.toHaveBeenCalled();
  });

  it('uses an available watermarked cache without waiting for the whole gallery', async () => {
    const { service, originalUrl } = fixture();
    const image = {
      url: originalUrl, thumbnailUrl: originalUrl, originalObjectKey: 'private-direct/owner/photo.png', mediaType: 'image',
      metadata: { imageCache: { version: 3, status: 'ready', urls: { view: 'https://cache.example.test/view.avif', small: 'https://cache.example.test/small.avif' } } },
    };
    const response = await service.publicImageRecord(image, undefined, undefined, false);
    expect(response.url).toBe('https://cache.example.test/view.avif');
    expect(response.thumbnailUrl).toBe('https://cache.example.test/small.avif');
    expect(image.url).toBe(originalUrl);
  });

  it('keeps raw-fallback recovery from duplicating the original', async () => {
    const { service } = fixture();
    const save = jest.spyOn(service, 'saveDirectImageForImagor').mockResolvedValue({ url: 'original' });
    const job = { objectKey: 'private-direct/owner/photo.png' };
    await service.saveDirectRawFallback(job, 'old optimization failed');
    expect(save).toHaveBeenCalledWith(job);
    expect(service.minioService.promoteDirectUploadToPublic).not.toHaveBeenCalled();
  });

  it('includes every on-demand result in image deletion cleanup', () => {
    const { service, urls } = fixture();
    expect(service.onDemandCacheTransformUrls({ originalObjectKey: 'private-direct/owner/photo.png' })).toEqual(expect.arrayContaining([urls.url, urls.thumbnailUrl, urls.responsive.small]));
  });

  it('normalizes an existing expiring URL without deleting its original or changing cache URLs', async () => {
    const { service, originalUrl } = fixture();
    const image = {
      _id: 'image', collectionId: 'gallery', originalObjectKey: 'private-direct/owner/photo.png',
      url: 'https://de-s3.storage.bunnycdn.com/originals/gallery-old.jpg?X-Amz-Signature=expired',
      thumbnailUrl: 'https://de-s3.storage.bunnycdn.com/originals/thumb-old.jpg?X-Amz-Signature=expired',
      metadata: { imageCache: { status: 'ready', urls: { view: 'https://cache.example.test/view' } } },
    };
    const query = { select: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([image]) };
    service.imageModel.find = jest.fn(() => query);
    service.minioService.isBunnyStorageObjectUrl = jest.fn(() => true);
    await service.normalizeOriginalImageUrls();
    const update = service.imageModel.updateOne.mock.calls[0][1].$set;
    expect(update).toMatchObject({ url: originalUrl, thumbnailUrl: originalUrl });
    expect(update['metadata.imageCache.legacyUrls']).toEqual([image.url, image.thumbnailUrl]);
    expect(update['metadata.imageCache']).toBeUndefined();
    expect(service.collectionModel.updateOne).toHaveBeenCalledWith({ _id: 'gallery', coverImage: { $in: [image.url, image.thumbnailUrl] } }, { $set: { coverImage: originalUrl } });
  });
});
