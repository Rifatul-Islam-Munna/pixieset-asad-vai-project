import { StoreService } from './store.service';
import { StoreCollectionProductService } from './store-collection-product.service';
import { productImagePatch } from './store-product-images';

const owner = 'studio';
const sheet = 'easy-sheet';
const gallery = 'easy';
const id = 'product';

function setup() {
  const product = {
    _id: id, slug: 'single-photo-download', category: 'Digital Downloads',
    name: 'Single Photo Download', price: 12,
    images: ['/wedding-template.jpg'], previewImages: ['/wedding-template.jpg'],
    save: jest.fn(), toObject() { return { ...this }; },
  };
  const sheets = { exists: jest.fn().mockResolvedValue(true) };
  const productModel = {
    exists: jest.fn().mockResolvedValue(false),
    findOne: jest.fn().mockResolvedValue(product),
    create: jest.fn().mockImplementation(async (data) => ({ toObject: () => data })),
  };
  const lookup = { getCatalog: jest.fn().mockResolvedValue({ _id: sheet }) };
  const empty: any = {};
  const ownerStore = new StoreService(sheets as any, productModel as any, empty, empty, empty, empty, empty, empty, empty, empty, empty);
  const galleryStore = new StoreCollectionProductService(lookup as any, productModel as any);
  return { product, productModel, ownerStore, galleryStore, lookup };
}

describe('price sheet product covers', () => {
  it('replaces the stale template cover and preserves the customized name and price when editing the exact product', async () => {
    const { productModel, ownerStore } = setup();
    const changed = await ownerStore.updateProduct(owner, sheet, id, {
      name: 'Easy Digital Photo', price: 27, images: ['/easy-logo.png'], previewImages: ['/old-preview.png'],
    });
    expect(productModel.findOne).toHaveBeenCalledWith({ _id: id, userId: owner, priceSheetId: sheet });
    expect(changed).toMatchObject({
      name: 'Easy Digital Photo', price: 27, images: ['/easy-logo.png'], previewImages: ['/easy-logo.png'],
    });
    await expect(ownerStore.updateProduct(owner, sheet, id, { images: [] }))
      .resolves.toMatchObject({ images: [], previewImages: [], price: 27 });
  });

  it('normalizes either write alias, preserving other fields on both gallery create and edit paths', async () => {
    const { lookup, galleryStore } = setup();
    await expect(galleryStore.createProduct(owner, gallery, {
      type: 'digital-download', name: 'Gallery download', price: 42, previewImages: ['/gallery-cover.png'],
    })).resolves.toMatchObject({ price: 42, priceSheetId: sheet, images: ['/gallery-cover.png'], previewImages: ['/gallery-cover.png'] });
    await expect(galleryStore.updateProduct(owner, gallery, id, { price: 55, previewImages: ['/fresh.png'] }))
      .resolves.toMatchObject({ price: 55, images: ['/fresh.png'], previewImages: ['/fresh.png'] });
    await expect(galleryStore.updateProduct(owner, gallery, id, { price: 40 }))
      .resolves.toMatchObject({ price: 40, images: ['/fresh.png'], previewImages: ['/fresh.png'] });
    expect(lookup.getCatalog).toHaveBeenCalledWith(owner, gallery, false);
  });

  it('marks no changed media if omitted, and prioritizes an explicitly empty current field', () => {
    expect(productImagePatch({})).toEqual({});
    expect(productImagePatch({ images: [], previewImages: ['/old.jpg'] })).toEqual({ images: [], previewImages: [] });
  });
});
