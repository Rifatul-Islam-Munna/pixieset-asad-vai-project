jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class ImageMetadataAiService {} }));
import { CollectionsService } from './collections.service';
import { AsyncTaskPool } from 'src/lib/async-task-pool';

function setup() {
  const service = Object.create(CollectionsService.prototype) as any;
  let active = 0;
  let peak = 0;
  const observed = async <T>(value: T) => {
    active++;
    peak = Math.max(active, peak);
    try { await new Promise(resolve => setImmediate(resolve)); return value; }
    finally { active--; }
  };
  const collection = { userId: 'owner', sets: [{ id: 'highlights' }], status: 'draft' };
  const query = (value: any) => ({ select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
  Object.assign(service, {
    directUploadIo: new AsyncTaskPool(16),
    collectionModel: { findOne: jest.fn(() => query(collection)), updateOne: jest.fn().mockResolvedValue({}) },
    imageModel: { findOne: jest.fn(() => query({ order: 10 })) },
    imageProcessingJobModel: { bulkWrite: jest.fn().mockResolvedValue({}), deleteMany: jest.fn().mockResolvedValue({}) },
    minioService: {
      createDirectUpload: jest.fn((_user, file) => observed({ objectKey: 'direct/' + file.name, strategy: 'single', uploadUrl: 'https://example.test/' + file.name, expiresInSeconds: 3600 })),
      verifyDirectUpload: jest.fn((_user, file) => observed({ ...file, url: 'https://example.test/' + file.name })),
      completeDirectMultipartUpload: jest.fn().mockResolvedValue(undefined),
    },
    imagorService: { isEnabled: () => true },
    configService: { get: jest.fn() },
    ensureStorageAvailable: jest.fn().mockResolvedValue(undefined),
    ensureVideoPlanAvailable: jest.fn().mockResolvedValue(undefined),
    resolveEffectiveWatermark: jest.fn().mockResolvedValue(null),
    saveDirectImageForImagor: jest.fn((file) => observed({ objectKey: file.objectKey, order: file.order })),
    publicImageRecord: jest.fn(image => image),
  });
  return { service, peak: () => peak };
}

const files = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({
  name: prefix + i + '.jpg', type: 'image/jpeg', size: 100, width: 1200, height: 800,
}));

describe('presigned collection upload contract', () => {
  it('returns every ticket in input order and persists all recovery rows across simultaneous requests', async () => {
    const { service, peak } = setup();
    const batches = [files('a', 60), files('b', 60), files('c', 60)];
    const results = await Promise.all(batches.map(batch => service.createDirectUploads('owner', 'gallery', batch)));
    for (let index = 0; index < batches.length; index++) {
      expect(results[index].map(ticket => ticket.objectKey)).toEqual(batches[index].map(file => 'direct/' + file.name));
      expect(results[index].every(ticket => ticket.strategy === 'single' && ticket.expiresInSeconds === 3600)).toBe(true);
    }
    expect(service.imageProcessingJobModel.bulkWrite).toHaveBeenCalledTimes(3);
    expect(service.imageProcessingJobModel.bulkWrite.mock.calls.map(call => call[0].length)).toEqual([60, 60, 60]);
    expect(peak()).toBe(16);
  });

  it('finalizes every directly uploaded image in the original order without serializing the batch', async () => {
    const { service, peak } = setup();
    const input = files('complete', 36).map(file => ({ ...file, objectKey: 'direct/' + file.name }));
    const result = await service.completeDirectUploads('owner', 'gallery', input);
    expect(result.queued).toBe(0);
    expect(result.items.map(image => image.objectKey)).toEqual(input.map(file => file.objectKey));
    expect(result.items.map(image => image.order)).toEqual(input.map((_, index) => index + 11));
    expect(service.minioService.verifyDirectUpload).toHaveBeenCalledTimes(36);
    expect(service.saveDirectImageForImagor).toHaveBeenCalledTimes(36);
    expect(service.imageProcessingJobModel.deleteMany).toHaveBeenCalledTimes(1);
    expect(peak()).toBe(12);
  });
});
