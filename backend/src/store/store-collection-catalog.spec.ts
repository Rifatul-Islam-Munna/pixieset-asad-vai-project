import { StoreCollectionCatalogService } from './store-collection-catalog.service';

const gallery = '64f000000000000000000011';
const sheet = '64f000000000000000000001';
const owner = 'owner';
const query = (value: unknown) => ({ select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });

function setup(store: Record<string, unknown>) {
  const collections = { findOne: jest.fn().mockReturnValue(query({ _id: gallery, name: 'Wedding', settings: { store } })), updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }) };
  const sheets = { findOne: jest.fn().mockReturnValue(query(null)), create: jest.fn().mockResolvedValue({ _id: sheet }), updateOne: jest.fn() };
  const products = { find: jest.fn().mockReturnValue(query([])), bulkWrite: jest.fn() };
  return { collections, sheets, products, service: new StoreCollectionCatalogService(collections as any, sheets as any, products as any) };
}

it('reads exact assigned catalog with zero products, never seeds or changes even explicit false flags', async () => {
  const { collections, sheets, products, service } = setup({ priceSheetId: sheet, showPrintStoreNav: false, allowBulkBuy: false });
  sheets.findOne.mockReturnValue(query({ _id: sheet, collectionIds: [] }));
  await expect(service.getCatalog(owner, gallery)).resolves.toMatchObject({ _id: sheet, products: [], productCount: 0 });
  expect(products.find).toHaveBeenCalledWith({ userId: owner, priceSheetId: sheet });
  expect(sheets.create).not.toHaveBeenCalled();
  expect(products.bulkWrite).not.toHaveBeenCalled();
  expect(sheets.updateOne).not.toHaveBeenCalled();
  expect(collections.updateOne).not.toHaveBeenCalled();
});

it('GET never provisions an unassigned gallery; explicit ensure writes only the catalog pointer', async () => {
  const { collections, sheets, products, service } = setup({ priceSheetId: '', showPrintStoreNav: false });
  await expect(service.getCatalog(owner, gallery)).resolves.toBeNull();
  expect(sheets.create).not.toHaveBeenCalled();
  await service.ensureCatalog(owner, gallery);
  expect(products.bulkWrite).toHaveBeenCalledTimes(1);
  expect(collections.updateOne).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, 'settings.store.priceSheetId': '' }), { $set: { 'settings.store.priceSheetId': sheet } });
});

it('ensure cannot replace a missing explicit catalog by guessing or creating', async () => {
  const { collections, sheets, service } = setup({ priceSheetId: sheet, enabled: true });
  await expect(service.ensureCatalog(owner, gallery)).rejects.toThrow('selected price sheet is unavailable');
  expect(sheets.findOne).toHaveBeenCalledTimes(1);
  expect(sheets.create).not.toHaveBeenCalled();
  expect(collections.updateOne).not.toHaveBeenCalled();
});
