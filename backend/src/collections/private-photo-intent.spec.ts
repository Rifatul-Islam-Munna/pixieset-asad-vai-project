jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class ImageMetadataAiService {} }));
import { CollectionsService } from './collections.service';

const collectionId = 'a'.repeat(24);
const imageId = 'b'.repeat(24);
const email = 'client@example.com';
function fixture(status?: string) {
  const service = Object.create(CollectionsService.prototype) as any;
  const query = (value: unknown) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
  service.findCollectionByIdentifier = jest.fn().mockResolvedValue({ _id: collectionId, status: 'published' });
  service.imageModel = { findOne: jest.fn(() => query({ _id: imageId })) };
  service.privatePhotoModel = { findOne: jest.fn(() => query(status ? { _id: 'request', status } : null)), deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }), updateOne: jest.fn().mockResolvedValue({}) };
  return service;
}

describe('explicit private photo request intent', () => {
  it('does not cancel a pending request when the app retries sending', async () => {
    const service = fixture('pending');
    const result = await service.togglePublicPrivateImage(collectionId, imageId, { email, requested: true });
    expect(result).toMatchObject({ requested: true, status: 'pending' });
    expect(service.privatePhotoModel.deleteOne).not.toHaveBeenCalled();
  });
  it('does not create a request when cancelling an already absent request', async () => {
    const service = fixture();
    expect(await service.togglePublicPrivateImage(collectionId, imageId, { email, requested: false })).toMatchObject({ requested: false, status: 'cancelled' });
    expect(service.privatePhotoModel.updateOne).not.toHaveBeenCalled();
  });
  it('preserves existing web toggle and explicit cancellation', async () => {
    for (const body of [{ email }, { email, requested: false }]) {
      const service = fixture('pending');
      expect(await service.togglePublicPrivateImage(collectionId, imageId, body)).toMatchObject({ requested: false, status: 'cancelled' });
      expect(service.privatePhotoModel.deleteOne).toHaveBeenCalledWith({ _id: 'request', status: 'pending' });
    }
  });
  it('never cancels an approved request', async () => {
    const service = fixture('approved');
    expect(await service.togglePublicPrivateImage(collectionId, imageId, { email, requested: false })).toMatchObject({ requested: true, status: 'approved', private: true });
    expect(service.privatePhotoModel.deleteOne).not.toHaveBeenCalled();
  });
});
