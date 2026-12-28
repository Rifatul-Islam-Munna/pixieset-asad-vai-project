jest.mock('./store-catalog.service', () => ({ StoreCatalogService: class {} }));
jest.mock('./store-pricing.service', () => ({ StorePricingService: class {} }));
jest.mock('./store-order-create.service', () => ({ StoreOrderCreateService: class {} }));
jest.mock('./store-payment-verify.service', () => ({ StorePaymentVerifyService: class {} }));

import { PublicStoreService } from './public-store.service';

describe('PublicStoreService catalog-only mode', () => {
  it('does not fetch photos for the mobile catalog', async () => {
    const data = { collection: { _id: 'gallery', name: 'Wedding' }, store: {}, products: [{ _id: 'print' }] };
    const catalog = { getPublicStore: jest.fn().mockResolvedValue(data) };
    const imageModel = { find: jest.fn() };
    const service = new PublicStoreService(catalog as any, {} as any, {} as any, {} as any, imageModel as any);
    await expect(service.getStore('event', 'studio', true)).resolves.toEqual({ ...data, collection: { ...data.collection, images: [] } });
    expect(catalog.getPublicStore).toHaveBeenCalledWith('event', true, 'studio');
    expect(imageModel.find).not.toHaveBeenCalled();
  });
  it('does not log a store view or fetch gallery images when preloading', async () => {
    const catalog = { getPublicStore: jest.fn().mockResolvedValue({ collection: { _id: 'gallery' }, products: [] }) };
    const imageModel = { find: jest.fn() };
    const service = new PublicStoreService(catalog as any, {} as any, {} as any, {} as any, imageModel as any);
    await service.getStore('event', 'studio', true, false);
    expect(catalog.getPublicStore).toHaveBeenCalledWith('event', false, 'studio');
    expect(imageModel.find).not.toHaveBeenCalled();
  });
  it('preserves the existing web response', async () => {
    const catalog = { getPublicStore: jest.fn().mockResolvedValue({ collection: { _id: 'gallery' }, products: [] }) };
    const images = [{ _id: 'photo' }];
    const imageModel = { find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(images) }) }) }) };
    const service = new PublicStoreService(catalog as any, {} as any, {} as any, {} as any, imageModel as any);
    const result = await service.getStore('event', 'studio');
    expect(result.collection.images).toEqual(images);
    expect(imageModel.find).toHaveBeenCalledWith({ collectionId: 'gallery' });
  });
});
