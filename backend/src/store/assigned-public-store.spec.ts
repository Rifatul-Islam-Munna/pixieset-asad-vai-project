import { StoreCatalogService } from './store-catalog.service';
import { PublicStoreService } from './public-store.service';

const owner = 'studio-owner';
const galleryId = '64f000000000000000000011';
const sheetId = '64f000000000000000000001';

function query<T>(data: T) {
  return { select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(data) };
}

describe('buyer catalog on an assigned gallery subdomain', () => {
  function fixture() {
    const collection = {
      _id: galleryId, userId: owner, slug: 'wedding', homepageSiteIds: ['weddings'],
      settings: { store: { priceSheetId: sheetId, enabled: true } },
    };
    const products = {
      find: jest.fn().mockReturnValue(query([
        { _id: 'keepsake', category: 'Keepsakes', name: 'Photo Keepsake', description: '<p>Handmade from your photo.</p>' },
        { _id: 'ornament', category: 'Keepsakes', name: 'Photo Ornament', description: '<p>Printed in color.</p>' },
      ])),
    };
    const collections = { findOne: jest.fn().mockReturnValue(query(collection)) };
    const homepage = { findOne: jest.fn().mockReturnValue(query({
      userId: owner, slug: 'main-studio', subdomains: [{ id: 'weddings', slug: 'wedding-studio' }],
    })) };
    const sheets = {
      findOne: jest.fn().mockReturnValue(query({ _id: sheetId, name: 'Wedding Prints' })),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const empty = { find: jest.fn().mockReturnValue(query([])) };
    const findOne = { findOne: jest.fn().mockReturnValue(query(null)) };
    const users = { findById: jest.fn().mockReturnValue(query({ name: 'Studio' })) };
    const activity = { create: jest.fn().mockResolvedValue({}) };
    const catalog = new StoreCatalogService(
      collections as any, users as any, sheets as any, products as any, empty as any, empty as any,
      empty as any, findOne as any, activity as any, homepage as any, findOne as any, {} as any,
    );
    const publicStore = new PublicStoreService(catalog, {} as any, {} as any, {} as any, { find: jest.fn() } as any);
    return { publicStore, catalog, products, sheets, collection, collections };
  }

  it('loads only the sheet assigned to this gallery and keeps each product description', async () => {
    const { publicStore, products, sheets } = fixture();
    const result = await publicStore.getStore(galleryId, 'wedding-studio', true);
    expect(sheets.findOne).toHaveBeenCalledTimes(1);
    expect(sheets.findOne).toHaveBeenCalledWith({ _id: sheetId, userId: owner });
    expect(products.find).toHaveBeenCalledWith({
      priceSheetId: sheetId, userId: owner, active: { $ne: false },
    });
    expect(result.store).toMatchObject({ paidStoreEnabled: true, priceSheetId: sheetId });
    expect(result.products).toMatchObject([
      { category: 'Keepsakes', name: 'Photo Keepsake', description: '<p>Handmade from your photo.</p>' },
      { category: 'Keepsakes', name: 'Photo Ornament', description: '<p>Printed in color.</p>' },
    ]);
  });

  it('uses the explicit secondary gallery sheet rather than the main/default sheet', async () => {
    const { catalog, collection, collections, products, sheets } = fixture();
    const mainSheetId = '64f000000000000000000099';
    const mainGallery = {
      ...collection, homepageSiteIds: ['main'],
      settings: { store: { enabled: true, priceSheetId: mainSheetId } },
    };
    collections.findOne.mockReturnValueOnce(query(mainGallery)).mockReturnValueOnce(query(collection));
    sheets.findOne
      .mockReturnValueOnce(query({ _id: mainSheetId, name: 'Main Prints' }))
      .mockReturnValueOnce(query({ _id: sheetId, name: 'Wedding Prints' }));
    products.find
      .mockReturnValueOnce(query([{ _id: 'main-print', name: 'Main Print', price: 12, images: ['/default.jpg'] }]))
      .mockReturnValueOnce(query([
        { _id: 'single-download', name: 'Custom Single Download', price: 21, images: ['/custom-logo.png'], previewImages: ['/stale-template.jpg'] },
        { _id: 'gallery-download', name: 'Custom Gallery Download', price: 56, images: [], previewImages: ['/stale-template.jpg'] },
        { _id: 'legacy-print', name: 'Legacy Print', price: 10, previewImages: ['/legacy-cover.jpg'] },
      ]));
    const main = await catalog.getPublicStore('main-gallery', false, 'main-studio');
    const secondary = await catalog.getPublicStore('wedding', false, 'wedding-studio');
    expect(main.store.priceSheetId).toBe(mainSheetId);
    expect(secondary.store.priceSheetId).toBe(sheetId);
    expect(secondary.products).toMatchObject([
      { _id: 'single-download', name: 'Custom Single Download', price: 21, images: ['/custom-logo.png'], previewImages: ['/custom-logo.png'] },
      { _id: 'gallery-download', name: 'Custom Gallery Download', price: 56, images: [], previewImages: [] },
      { _id: 'legacy-print', name: 'Legacy Print', price: 10, images: ['/legacy-cover.jpg'], previewImages: ['/legacy-cover.jpg'] },
    ]);
    expect(products.find).toHaveBeenNthCalledWith(2, {
      userId: owner, priceSheetId: sheetId, active: { $ne: false },
    });
  });

  it('never replaces a deleted or explicitly cleared assignment with another sheet', async () => {
    const { catalog, collection, sheets, products } = fixture();
    sheets.findOne.mockReturnValue(query(null));
    const missing = await catalog.getPublicStore(galleryId, false, 'wedding-studio');
    expect(missing.products).toEqual([]);
    expect(missing.store.canCheckout).toBe(false);
    expect(sheets.findOne).toHaveBeenCalledTimes(1);
    expect(sheets.findOne).toHaveBeenCalledWith({ _id: sheetId, userId: owner });
    expect(sheets.updateOne).not.toHaveBeenCalled();
    expect(products.find).not.toHaveBeenCalled();
    collection.settings.store.priceSheetId = '';
    sheets.findOne.mockClear();
    await expect(catalog.getPublicStore(galleryId, false, 'wedding-studio')).resolves.toMatchObject({ products: [] });
    expect(sheets.findOne).not.toHaveBeenCalled();
  });

  it('uses a legacy ObjectId or explicitly marked default only when no modern field exists', async () => {
    const { catalog, collection, sheets } = fixture();
    delete (collection.settings.store as any).priceSheetId;
    (collection.settings.store as any).priceSheet = sheetId;
    await catalog.getPublicStore(galleryId, false, 'wedding-studio');
    expect(sheets.findOne).toHaveBeenLastCalledWith({ _id: sheetId, userId: owner });
    sheets.findOne.mockClear();
    (collection.settings.store as any).priceSheet = 'Wedding Price Sheet';
    sheets.findOne.mockReturnValueOnce(query(null));
    await catalog.getPublicStore(galleryId, false, 'wedding-studio');
    expect(sheets.findOne.mock.calls).toEqual([[{ userId: owner, collectionIds: galleryId }], [{ userId: owner, isDefault: true }]]);
    expect(sheets.updateOne).not.toHaveBeenCalled();
  });

  it('does not expose assigned paid products when the selected gallery store is off', async () => {
    const { collection, catalog, products } = fixture();
    collection.settings.store.enabled = false;
    const result = await catalog.getPublicStore(galleryId, false, 'wedding-studio');
    expect(result.products).toEqual([]);
    expect(products.find).not.toHaveBeenCalled();
  });

  it('does not serve a gallery through a site it was not assigned to', async () => {
    const { collection, catalog, products } = fixture();
    collection.homepageSiteIds = ['main'];
    await expect(catalog.getPublicStore(galleryId, false, 'wedding-studio')).rejects.toThrow('Collection not found');
    expect(products.find).not.toHaveBeenCalled();
  });
});
