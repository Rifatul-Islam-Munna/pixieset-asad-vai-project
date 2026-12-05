import { ThumbnailCleanupService } from './thumbnail-cleanup.service';
import { MinioService } from 'src/lib/minio.service';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

const base = 'https://public.example.test/';
const thumbKey = 'thumb-1796245707420-556106775.jpg';
const galleryKey = 'gallery-1796245707420-556106776.jpg';
const thumb = base + thumbKey;
const gallery = base + galleryKey;
const row = { _id: '507f1f77bcf86cd799439011', userId: 'owner', collectionId: 'collection', url: gallery, thumbnailUrl: thumb, originalObjectKey: 'originals/owner/collection/original.jpg', mediaType: 'image' };
const thumbHead = { key: thumbKey, bytes: 45, contentType: 'image/jpeg', etag: '"thumbnail"' };
const galleryHead = { key: galleryKey, bytes: 500, contentType: 'image/jpeg', etag: '"gallery"' };
const pending = { imageId: row._id, userId: row.userId, collectionId: row.collectionId, thumbnailUrl: thumb, galleryUrl: gallery, bytes: 45, etag: '"thumbnail"', rewired: false };

function setup(photo: any = { ...row }) {
  const jobs = { updateOne: jest.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }) };
  const images = {
    exists: jest.fn().mockResolvedValue(null),
    findById: jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockImplementation(async () => ({ ...photo })) }),
    updateOne: jest.fn().mockImplementation(async (_filter, update) => { photo.thumbnailUrl = update.$set.thumbnailUrl; return { matchedCount: 1 }; }),
  };
  const storage = {
    cleanupPublicKey: jest.fn((url: string) => typeof url === 'string' && url.startsWith(base) ? url.slice(base.length) : null),
    cleanupPublicAliases: jest.fn((key: string) => [key, base + key]),
    inspectCleanupPublicObject: jest.fn(async (url: string) => url === gallery ? galleryHead : url === thumb ? thumbHead : null),
    deleteVerifiedLegacyThumbnail: jest.fn().mockResolvedValue(undefined),
  };
  const connection = { models: {} as any };
  const service = new ThumbnailCleanupService(jobs as any, images as any, connection as any, storage as any) as any;
  return { service, jobs, images, storage, connection, photo };
}

describe('legacy thumbnail cleanup', () => {
  it('requires explicit admin confirmation', async () => {
    const { service, jobs } = setup();
    await expect(service.start(false)).rejects.toThrow('confirmation');
    expect(jobs.updateOne).not.toHaveBeenCalled();
  });

  it('verifies the gallery and thumbnail then rewires the DB before deleting only the legacy thumbnail', async () => {
    const { service, images, jobs, storage, photo } = setup();
    expect(await service.prepare(photo)).toEqual(pending);
    storage.deleteVerifiedLegacyThumbnail.mockImplementation(async () => {
      expect(photo.thumbnailUrl).toBe(gallery);
      expect(jobs.updateOne).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ $set: expect.objectContaining({ 'pending.rewired': true }) }));
    });
    expect(await service.finishPending(pending, 'lease')).toBe('deleted');
    expect(images.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: row._id, url: gallery, thumbnailUrl: thumb }), { $set: { thumbnailUrl: gallery } });
    expect(storage.deleteVerifiedLegacyThumbnail).toHaveBeenCalledTimes(1);
    expect(storage.deleteVerifiedLegacyThumbnail).toHaveBeenCalledWith(thumb, '"thumbnail"', 45);
  });

  it.each([
    { thumbnailUrl: gallery },
    { thumbnailUrl: 'https://imagor.example.test/' + thumbKey },
    { thumbnailUrl: base + 'private-direct/owner/' + thumbKey },
    { originalObjectKey: thumbKey },
    { filename: thumbKey },
    { mediaType: 'video' },
    { metadata: { storageMode: 'original-imagor' } },
    { metadata: { imageCache: { urls: { view: thumb } } } },
    { url: base + thumbKey },
  ])('refuses unsafe candidates: %j', async (changes) => {
    const { service, storage } = setup();
    expect(await service.prepare({ ...row, ...changes })).toBeNull();
    expect(storage.deleteVerifiedLegacyThumbnail).not.toHaveBeenCalled();
    expect(storage.inspectCleanupPublicObject).not.toHaveBeenCalled();
  });

  it('skips a missing gallery, shared thumbnail, or changed object', async () => {
    const { service, storage, images } = setup();
    images.exists.mockResolvedValueOnce({ _id: 'another' });
    expect(await service.prepare(row)).toBeNull();
    storage.inspectCleanupPublicObject.mockResolvedValueOnce(null);
    expect(await service.prepare(row)).toBeNull();
    storage.inspectCleanupPublicObject.mockImplementation(async (url: string) => url === gallery ? galleryHead : { ...thumbHead, etag: '"changed"' });
    expect(await service.finishPending(pending, 'lease')).toBe('skipped');
    expect(storage.deleteVerifiedLegacyThumbnail).not.toHaveBeenCalled();
  });

  it('protects saved references in orders, covers and face records', async () => {
    const { service, connection, storage } = setup();
    connection.models.StoreOrder = { exists: jest.fn().mockResolvedValue({ _id: 'order' }) };
    expect(await service.prepare(row)).toBeNull();
    expect(storage.deleteVerifiedLegacyThumbnail).not.toHaveBeenCalled();
    expect(connection.models.StoreOrder.exists).toHaveBeenCalled();
  });

  it('rechecks shared references after rewiring and never deletes when the reference is still used', async () => {
    const { service, images, storage } = setup();
    images.exists.mockResolvedValueOnce(null).mockResolvedValueOnce({ _id: 'other' });
    expect(await service.finishPending(pending, 'lease')).toBe('skipped');
    expect(storage.deleteVerifiedLegacyThumbnail).not.toHaveBeenCalled();
  });

  it('resumes a journaled deletion after a restart without rewriting the gallery or deleting it', async () => {
    const { service, images, storage } = setup({ ...row, thumbnailUrl: gallery });
    expect(await service.finishPending({ ...pending, rewired: true }, 'lease')).toBe('deleted');
    expect(images.updateOne).not.toHaveBeenCalled();
    expect(storage.deleteVerifiedLegacyThumbnail).toHaveBeenCalledWith(thumb, '"thumbnail"', 45);
  });
});

describe('strict public bucket deletion guard', () => {
  function storageSetup() {
    const service = new MinioService(new ConfigService()) as any;
    const send = jest.fn().mockResolvedValue({ ContentLength: 45, ContentType: 'image/jpeg', ETag: '"thumbnail"' });
    Object.assign(service, { publicBaseUrl: base.slice(0, -1), endpointUrl: 'https://account.r2.cloudflarestorage.com', bucketName: 'public-bucket', privateBucketName: 'private-bucket', s3: { send } });
    return { service, send };
  }
  it('only sends DeleteObject for a verified generated thumbnail in the public bucket', async () => {
    const { service, send } = storageSetup();
    await service.deleteVerifiedLegacyThumbnail(thumb, '"thumbnail"', 45);
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
    expect(send.mock.calls[1][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(send.mock.calls[1][0].input).toEqual({ Bucket: 'public-bucket', Key: thumbKey });
  });

  it.each([gallery, base + 'originals/owner/' + thumbKey, 'https://other.example.test/' + thumbKey, base + thumbKey + '?signature=foo'])('rejects unsafe object URL %s', async url => {
    const { service, send } = storageSetup();
    await expect(service.deleteVerifiedLegacyThumbnail(url, '"thumbnail"', 45)).rejects.toThrow('Unsafe');
    expect(send).not.toHaveBeenCalled();
  });

  it('does not delete if object identity or content changed', async () => {
    const { service, send } = storageSetup();
    await expect(service.deleteVerifiedLegacyThumbnail(thumb, '"different"', 45)).rejects.toThrow('changed');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
