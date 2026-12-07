jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class ImageMetadataAiService {} }));
import { CollectionsService } from './collections.service';

const id = 'a'.repeat(24);
const owner = 'owner';
const photo = { _id: 'photo', collectionId: id };
const fixture = (settings: any, status = 'published') => {
  const collection = { _id: id, userId: owner, status, settings, sets: [{ id: 'highlights' }] };
  const service = Object.create(CollectionsService.prototype) as any;
  const query = (value: unknown) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
  service.collectionModel = { findOne: jest.fn((filter) => query(filter._id === id && filter.userId === owner ? collection : null)) };
  service.findCollectionByIdentifier = jest.fn().mockResolvedValue(collection);
  service.settingModel = { findOne: jest.fn(() => query(null)) };
  service.userModel = { findById: jest.fn(() => query({ planFeatures: { downloads: true, store: true, aiFaceSearch: true } })) };
  service.currentCollectionCover = jest.fn().mockResolvedValue('cover');
  service.ensureCollectionPreviews = jest.fn();
  service.saveEmailRegistration = jest.fn().mockResolvedValue(undefined);
  service.imageModel = { updateMany: jest.fn().mockResolvedValue({}) };
  const page = { items: [photo], total: 1, limit: 60, offset: 0, hasMore: false };
  service.findImagesPage = jest.fn().mockResolvedValue(page);
  service.findVisiblePublicImagesPage = jest.fn().mockResolvedValue(page);
  return service;
};

describe('owner preview authorization', () => {
  it('loads protected published galleries for the exact owner without a PIN', async () => {
    const service = fixture({ access: { pinEnabled: true, pinCode: '123456' } });
    const preview = await service.findOwnerPreview(owner, id, '60', '0', '__all__');
    expect(preview.ownerPreview).toBe(true);
    expect(preview.settings.access).toMatchObject({ pinRequired: false, pinAuthorized: true, emailRequired: false, emailAuthorized: true });
    expect(preview.images).toEqual([photo]);
    expect(service.collectionModel.findOne).toHaveBeenCalledWith({ _id: id, userId: owner });
    expect(service.findCollectionByIdentifier).not.toHaveBeenCalled();
    expect(service.findImagesPage).toHaveBeenCalledWith({ collectionId: id }, '60', '0');
    expect(service.saveEmailRegistration).not.toHaveBeenCalled();
  });
  it('does not relax visitor PIN checks', async () => {
    const service = fixture({ access: { pinEnabled: true, pinCode: '123456' } });
    const locked = await service.findPublic(id);
    expect(locked.settings.access).toMatchObject({ pinRequired: true, pinAuthorized: false });
    expect(locked.images).toEqual([]);
    expect(service.findVisiblePublicImagesPage).not.toHaveBeenCalled();
    const unlocked = await service.findPublic(id, undefined, '123456');
    expect(unlocked.images).toEqual([photo]);
  });
  it('allows protected drafts for the owner without email registration, but not for guests', async () => {
    const service = fixture({ general: { emailRegistration: true }, access: { allowedEmails: ['client@example.com'] } }, 'draft');
    const preview = await service.findOwnerPreview(owner, id, '60', '60', 'other-set');
    expect(preview.images).toEqual([photo]);
    expect(service.findImagesPage).toHaveBeenCalledWith({ collectionId: id, setId: 'other-set' }, '60', '60');
    expect(service.saveEmailRegistration).not.toHaveBeenCalled();
    expect(service.imageModel.updateMany).not.toHaveBeenCalled();
    await expect(service.findPublic(id)).rejects.toThrow('Collection not found');
  });
  it('still enforces email registration for visitors', async () => {
    const service = fixture({ general: { emailRegistration: true }, access: { allowedEmails: ['client@example.com'] } });
    const locked = await service.findPublic(id);
    expect(locked.settings.access).toMatchObject({ emailRequired: true, emailAuthorized: false });
    expect(locked.images).toEqual([]);
    const unlocked = await service.findPublic(id, 'client@example.com');
    expect(unlocked.images).toEqual([photo]);
    expect(service.saveEmailRegistration).toHaveBeenCalledTimes(1);
  });
  it('rejects another account or an unverified unpublished bypass before reading photos or repairing rows', async () => {
    const service = fixture({ access: { pinEnabled: true, pinCode: '123456' } });
    await expect(service.findOwnerPreview('another-owner', id)).rejects.toThrow('Collection not found');
    await expect(service.findPublic(id, undefined, undefined, undefined, undefined, undefined, true)).rejects.toThrow('Collection not found');
    expect(service.findImagesPage).not.toHaveBeenCalled();
    expect(service.imageModel.updateMany).not.toHaveBeenCalled();
  });
});
