import { model } from 'mongoose';
import { StoreProductSchema } from './entities/store-product.entity';
import { normalizeProductOptions, StoreProductOption } from './product-options';
import { StorePricingService } from './store-pricing.service';

const options: StoreProductOption[] = [
  { name: 'Frame', values: ['Black', 'Oak'], displayLayout: 'dropdown' },
  { name: 'Mat', values: ['White'], displayLayout: 'radio' },
];
const variants = [
  { id: 'oak-white', label: 'Oak, White', price: 36, options: { Frame: 'Oak', Mat: 'White' }, hidden: false },
  { id: 'black-white', label: 'Black, White', price: 30, options: { Frame: 'Black', Mat: 'White' }, hidden: true },
];
const id = '64f000000000000000000001';

describe('price sheet product options', () => {
  it('validates dimensions and keeps both presentation choices in the stored product schema', async () => {
    const groups = normalizeProductOptions(options, variants);
    const Product = model('StoreProductOptionTest', StoreProductSchema);
    const saved = new Product({
      userId: 'owner', priceSheetId: 'sheet', name: 'Wall Art', type: 'self-fulfilled', price: 10, options: groups, variants,
    });
    await saved.validate();
    expect(saved.toObject().options.map(({ name, displayLayout }) => ({ name, displayLayout }))).toEqual([
      { name: 'Frame', displayLayout: 'dropdown' }, { name: 'Mat', displayLayout: 'radio' },
    ]);
  });

  it('rejects a duplicate option, invalid layout, negative price, or incomplete matrix', () => {
    expect(() => normalizeProductOptions([...options, options[0]], variants)).toThrow('unique, valid name');
    expect(() => normalizeProductOptions([{ ...options[0], displayLayout: 'unknown' as any }, options[1]], variants)).toThrow('radio buttons or a dropdown');
    expect(() => normalizeProductOptions(options, [{ ...variants[0], price: -4 }, variants[1]])).toThrow('non-negative price');
    expect(() => normalizeProductOptions(options, variants.slice(0, 1))).toThrow('Every option combination');
    expect(() => normalizeProductOptions(options, [variants[0], { ...variants[0], id: 'duplicate' }])).toThrow('Duplicate product variation');
  });

  it('keeps old Size/Paper metadata which did not generate every combination', () => {
    const legacy = [{ name: 'Size', values: ['4 x 6'] }, { name: 'Paper', values: ['Glossy', 'Matte'] }];
    expect(normalizeProductOptions(legacy, [{ id: 'old-custom-id', price: 4, options: { Size: '4 x 6' } }])).toEqual(legacy);
  });

  it('records configured option, authoritative price and canonical label; rejects hidden/all hidden choices', async () => {
    let available = variants;
    const product = { _id: id, type: 'self-fulfilled', name: 'Wall Art', price: 5, requiresPhoto: false };
    const productModel = { find: () => ({ lean: async () => [{ ...product, variants: available }] }) };
    const emptyModel = { find: () => ({ sort: () => ({ lean: async () => [] }) }) };
    const service = new StorePricingService({} as any, {} as any, productModel as any, {} as any, emptyModel as any, {} as any);
    const resolved = { collection: { _id: 'gallery' }, sheet: { _id: 'sheet' }, userId: 'owner', config: { currency: 'EUR', paidStoreEnabled: true } } as any;
    const body = (variantId?: string) => ({ items: [{
      variantId, productId: id, quantity: 2, unitPrice: 0.01, variantLabel: 'Changed', options: { Frame: 'Different' },
    }] });
    await expect(service.priceResolved(resolved, body('oak-white'))).resolves.toMatchObject({
      subtotal: 72, items: [{ unitPrice: 36, options: { Frame: 'Oak', Mat: 'White' }, variantLabel: 'Oak, White' }],
    });
    await expect(service.priceResolved(resolved, body('black-white'))).rejects.toThrow('choose an available variation');
    available = variants.map((variant) => ({ ...variant, hidden: true }));
    await expect(service.priceResolved(resolved, body('oak-white'))).rejects.toThrow('choose an available variation');
    await expect(service.priceResolved(resolved, body())).rejects.toThrow('choose an available variation');
    available = [];
    await expect(service.priceResolved(resolved, body())).resolves.toMatchObject({ items: [{ unitPrice: 5, options: {}, variantLabel: '' }] });
  });
});
