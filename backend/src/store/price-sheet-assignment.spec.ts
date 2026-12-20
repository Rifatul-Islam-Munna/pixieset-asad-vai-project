import { StoreService } from './store.service';
import { StorePriceSheetSchema } from './entities/store-price-sheet.entity';

const owner = 'owner';
const sheetId = '64f000000000000000000001';
const otherSheet = '64f000000000000000000002';
const a = '64f000000000000000000011';
const b = '64f000000000000000000012';

function chain(value: any) {
  return { select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) };
}
function fixture() {
  const collections = { countDocuments: jest.fn().mockResolvedValue(2), updateMany: jest.fn().mockResolvedValue({ matchedCount: 2 }), exists: jest.fn().mockResolvedValue(null), find: jest.fn() };
  const sheets = { exists: jest.fn().mockResolvedValue(true), updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }), updateMany: jest.fn().mockResolvedValue({}), find: jest.fn(), create: jest.fn(async row => ({ toObject: () => row, _id: sheetId })), findOne: jest.fn() };
  const users = { findById: jest.fn().mockReturnValue(chain({ planFeatures: { store: true, multipleGalleryStores: true } })) };
  const products = {
    insertMany: jest.fn(),
    create: jest.fn(async row => ({ toObject: () => row })),
  };
  const defaults = { listActiveData: jest.fn().mockResolvedValue([]) };
  const service = new StoreService(sheets as any, products as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, collections as any, users as any, defaults as any);
  return { service, collections, sheets, users, products };
}

describe('price sheet gallery assignment', () => {
  it('updates only selected owned galleries and moves their assignment away from other sheets', async () => {
    const { service, collections, sheets, users } = fixture();
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: [a, b, a], activateStore: false })).resolves.toEqual({ assigned: 2 });
    expect(collections.updateMany).toHaveBeenCalledWith({ userId: owner, _id: { $in: [a, b] } }, { $set: { 'settings.store.priceSheetId': sheetId } });
    expect(sheets.updateOne).toHaveBeenCalledWith({ _id: sheetId, userId: owner }, { $addToSet: { collectionIds: { $each: [a, b] } } });
    expect(sheets.updateMany).toHaveBeenCalledWith({ userId: owner, _id: { $ne: sheetId }, collectionIds: { $in: [a, b] } }, { $pull: { collectionIds: { $in: [a, b] } } });
    expect(users.findById).not.toHaveBeenCalled();
  });
  it('rejects a foreign or deleted gallery before modifying any records', async () => {
    const { service, collections, sheets } = fixture(); collections.countDocuments.mockResolvedValue(1);
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: [a, b] })).rejects.toThrow('no longer available');
    expect(collections.updateMany).not.toHaveBeenCalled(); expect(sheets.updateOne).not.toHaveBeenCalled();
  });
  it('rejects foreign sheets and malformed gallery IDs', async () => {
    const { service, collections, sheets } = fixture();
    sheets.exists.mockResolvedValueOnce(false);
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: [a] })).rejects.toThrow('Price sheet not found');
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: ['bad-id'] })).rejects.toThrow('valid galleries');
    expect(collections.updateMany).not.toHaveBeenCalled();
  });
  it('only activates paid sales with explicit opt-in and enforces store and multi-gallery entitlements', async () => {
    const { service, collections, users } = fixture();
    users.findById.mockReturnValueOnce(chain({ planFeatures: { store: false } }));
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: [a, b], activateStore: true })).rejects.toThrow('not included');
    users.findById.mockReturnValueOnce(chain({ planFeatures: { store: true, multipleGalleryStores: false } }));
    await expect(service.assignPriceSheet(owner, sheetId, { collectionIds: [a, b], activateStore: true })).rejects.toThrow('one active gallery');
    expect(collections.updateMany).not.toHaveBeenCalled();
    await service.assignPriceSheet(owner, sheetId, { collectionIds: [a, b], activateStore: true });
    const wasActive = { $or: [
      { $eq: ['$settings.store.enabled', true] },
      { $eq: ['$settings.store.storeStatus', true] },
    ] };
    expect(collections.updateMany).toHaveBeenCalledWith({ userId: owner, _id: { $in: [a, b] } }, [{ $set: {
      'settings.store.priceSheetId': sheetId,
      'settings.store.enabled': true,
      'settings.store.storeStatus': true,
      'settings.store.showPrintStoreNav': { $ifNull: [{ $cond: [wasActive, '$settings.store.showPrintStoreNav', true] }, true] },
      'settings.store.showBuyPhotoButton': { $ifNull: [{ $cond: [wasActive, '$settings.store.showBuyPhotoButton', true] }, true] },
    } }], { updatePipeline: true });
  });
  it('uses bounded server-side pages and escapes regex search, showing the explicit assignment before legacy references', async () => {
    const { service, collections, sheets } = fixture();
    const galleryQuery = chain([{ _id: a, name: 'Wedding [2026]', coverImage: 'https://example.com/photo.jpg', status: 'published', settings: { store: { priceSheetId: otherSheet, enabled: true } } }]);
    collections.countDocuments.mockResolvedValue(25); collections.find.mockReturnValue(galleryQuery);
    sheets.find.mockReturnValue(chain([{ _id: sheetId, name: 'Legacy', collectionIds: [a], isDefault: true }, { _id: otherSheet, name: 'Actual', collectionIds: [] }]));
    const result = await service.priceSheetGalleries(owner, sheetId, '2', '[2026]');
    expect(collections.countDocuments).toHaveBeenCalledWith({ userId: owner, name: { $regex: '\\[2026\\]', $options: 'i' } });
    expect(galleryQuery.skip).toHaveBeenCalledWith(12); expect(galleryQuery.limit).toHaveBeenCalledWith(12);
    expect(result).toMatchObject({ page: 2, total: 25, pageSize: 12, items: [{ _id: a, currentSheetId: otherSheet, currentSheetName: 'Actual', storeEnabled: true }] });
  });
  it('persists a cover image, supports removal, and rejects unsafe URLs', async () => {
    const { service, sheets } = fixture();
    expect(StorePriceSheetSchema.path('coverImage')).toBeDefined();
    await service.createPriceSheet(owner, { name: 'Wedding', coverImage: 'https://cdn.example.com/cover.jpg', fulfillment: 'self-fulfilled' });
    expect(sheets.create).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, coverImage: 'https://cdn.example.com/cover.jpg' }));
    const doc = { name: 'Wedding', coverImage: '', save: jest.fn().mockResolvedValue(undefined), toObject() { return { coverImage: this.coverImage }; } };
    sheets.findOne.mockResolvedValue(doc);
    await expect(service.updatePriceSheet(owner, sheetId, { coverImage: '/assets/cover.png' })).resolves.toEqual({ coverImage: '/assets/cover.png' });
    await expect(service.updatePriceSheet(owner, sheetId, { coverImage: '' })).resolves.toEqual({ coverImage: '' });
    await expect(service.updatePriceSheet(owner, sheetId, { coverImage: 'javascript:alert(1)' })).rejects.toThrow('Invalid cover image');
  });

  it('stores names, descriptions and custom categories on multiple products in one sheet', async () => {
    const { service } = fixture();
    const inputs = {
      name: 'Photo Keepsake',
      category: ' Keepsakes ',
      description: '<p>Handmade keepsake using your selected photo.</p>',
      price: 25,
      type: 'self-fulfilled' as const,
    };
    const first = await service.createProduct(owner, sheetId, inputs);
    const second = await service.createProduct(owner, sheetId, inputs);
    expect(first).toMatchObject({
      priceSheetId: sheetId,
      name: inputs.name,
      category: 'Keepsakes',
      description: inputs.description,
    });
    expect(first.slug).toMatch(/^product-[a-f\d]{24}$/);
    expect(second.slug).not.toBe(first.slug);
  });
});
