jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class ImageMetadataAiService {} }));
import { CollectionsService } from './collections.service';

function setup() {
  const service = Object.create(CollectionsService.prototype) as any;
  const galleryUrl = 'https://storage.test/gallery.jpg';
  const file = { originalname: 'original.jpg', filename: 'original.jpg', path: 'original.jpg', mimetype: 'image/jpeg', size: 100 };
  Object.assign(service, {
    imagorService: { isEnabled: jest.fn(() => false), hasWatermark: jest.fn(() => false), imageUrls: jest.fn() },
    minioService: {
      uploadPrivateFile: jest.fn().mockResolvedValue(undefined),
      uploadFile: jest.fn().mockResolvedValue(galleryUrl),
      deleteService: jest.fn().mockResolvedValue(undefined),
      deletePrivateFile: jest.fn().mockResolvedValue(undefined),
    },
    imageModel: {
      create: jest.fn(async (record) => ({ toObject: () => record })),
      bulkWrite: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([{ _id: 'legacy', url: galleryUrl }]),
      }),
    },
    userModel: { updateOne: jest.fn().mockResolvedValue(undefined) },
    extractMetadata: jest.fn().mockResolvedValue({}),
    buildReferenceMetadata: jest.fn().mockReturnValue({}),
    preparePrivateOriginal: jest.fn().mockResolvedValue({ file, size: 100, tempPath: '' }),
    createGalleryImage: jest.fn().mockResolvedValue({ path: 'gallery.jpg', filename: 'gallery.jpg', size: 40 }),
    createBlurDataUrl: jest.fn().mockResolvedValue('data:image/jpeg;base64,abc'),
    safeUnlink: jest.fn().mockResolvedValue(undefined),
  });
  return { service, galleryUrl, file };
}

describe('collection thumbnail references', () => {
  it('uploads only one public gallery image, uses its URL for the thumbnail and counts no thumbnail bytes', async () => {
    const { service, galleryUrl, file } = setup();
    const result = await service.processAndSaveImage('owner', 'collection', file, null);
    expect(service.minioService.uploadPrivateFile).toHaveBeenCalledTimes(1);
    expect(service.minioService.uploadFile).toHaveBeenCalledTimes(1);
    expect(service.minioService.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ filename: 'gallery.jpg', size: 40 }));
    expect(result).toMatchObject({ url: galleryUrl, thumbnailUrl: galleryUrl, sizeBytes: 140 });
    expect(service.userModel.updateOne).toHaveBeenCalledWith({ _id: 'owner' }, { $inc: { storageUsedBytes: 140 } });
  });

  it('cleans up the shared gallery object only once if saving fails', async () => {
    const { service, galleryUrl, file } = setup();
    service.imageModel.create.mockRejectedValueOnce(new Error('save failed'));
    await expect(service.processAndSaveImage('owner', 'collection', file, null)).rejects.toThrow('save failed');
    expect(service.minioService.deleteService).toHaveBeenCalledTimes(1);
    expect(service.minioService.deleteService).toHaveBeenCalledWith(galleryUrl);
    expect(service.minioService.deletePrivateFile).toHaveBeenCalledTimes(1);
  });

  it('repairs missing thumbnail references without uploading any files', async () => {
    const { service, galleryUrl } = setup();
    await service.prepareCollectionPreviews('collection');
    expect(service.minioService.uploadFile).not.toHaveBeenCalled();
    expect(service.minioService.uploadPrivateFile).not.toHaveBeenCalled();
    expect(service.imageModel.bulkWrite).toHaveBeenCalledWith([
      { updateOne: { filter: { _id: 'legacy', url: galleryUrl, thumbnailUrl: { $in: [null, ''] } }, update: { $set: { thumbnailUrl: galleryUrl } } } },
    ], { ordered: false });
  });

  it('uses the existing gallery URL for missing thumbnails without changing old thumbnails or videos', () => {
    const { service, galleryUrl } = setup();
    expect(service.publicImageRecord({ url: galleryUrl, thumbnailUrl: '', mediaType: 'image' }).thumbnailUrl).toBe(galleryUrl);
    expect(service.publicImageRecord({ url: galleryUrl, thumbnailUrl: 'old.jpg', mediaType: 'image' }).thumbnailUrl).toBe('old.jpg');
    expect(service.publicImageRecord({ url: galleryUrl, thumbnailUrl: '', mediaType: 'video' }).thumbnailUrl).toBe('');
  });

  it('keeps Imagor thumbnail and responsive URLs unchanged for original-backed images', () => {
    const { service, galleryUrl } = setup();
    const urls = { url: 'https://imagor.test/view', thumbnailUrl: 'https://imagor.test/thumb', responsive: { small: 'https://imagor.test/small' } };
    service.imagorService.isEnabled.mockReturnValue(true);
    service.imagorService.imageUrls.mockReturnValue(urls);
    const result = service.publicImageRecord({ url: galleryUrl, originalObjectKey: 'originals/owner/collection/photo.jpg', mediaType: 'image' });
    expect(result).toMatchObject(urls);
  });
});
