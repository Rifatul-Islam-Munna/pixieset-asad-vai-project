import { calculateStoreTax } from './store-tax';
import { StorePricingService } from './store-pricing.service';
import { StoreOrderCreateService } from './store-order-create.service';
import { StoreService } from './store.service';

const productId = '64f000000000000000000001';
const query = (value: unknown) => ({
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});

describe('country-based store tax added to product prices', () => {
  const base = {
    country: 'Bangladesh',
    rules: [{ region: 'Bangladesh', rate: 10, applyShipping: true }],
    items: [{ type: 'self-fulfilled', total: 100 }],
    subtotal: 100,
  };

  it('prioritizes the customer country over a newer default and ignores inactive rates', () => {
    expect(calculateStoreTax({
      ...base,
      country: '  BANGLADESH  ',
      rules: [
        { region: 'All', rate: 20 },
        { region: 'Bangladesh', rate: 30, active: false },
        { region: 'Bangladesh', rate: 10 },
      ],
    })).toEqual({ tax: 10, taxRate: 10 });
  });

  it('does not apply another country rate before a country is selected or when none matches', () => {
    expect(calculateStoreTax({ ...base, country: '' }).tax).toBe(0);
    expect(calculateStoreTax({ ...base, country: 'Japan' }).tax).toBe(0);
    expect(calculateStoreTax({ ...base, country: '', rules: [{ region: 'All', rate: 20 }] }).tax).toBe(0);
  });

  it('uses a configured default only when the chosen country has no specific rule', () => {
    expect(calculateStoreTax({ ...base, country: 'Japan', rules: [{ region: 'All', rate: 5 }] }).tax).toBe(5);
    expect(calculateStoreTax({ ...base, rules: [{ region: 'All', rate: 20 }, { region: 'Bangladesh', rate: 0 }] }).tax).toBe(0);
  });

  it('allocates discounts proportionally and respects product exemptions and digital/shipping switches', () => {
    const order = {
      ...base,
      items: [
        { type: 'self-fulfilled', total: 100 },
        { type: 'self-fulfilled', total: 100, exemptFromSalesTax: true },
        { type: 'digital-download', total: 100 },
      ],
      subtotal: 300,
      discount: 90,
      shipping: 20,
    };
    expect(calculateStoreTax({ ...order, rules: [{ region: 'Bangladesh', rate: 10, applyDigitalDownloads: false, applyShipping: false }] }).tax).toBe(7);
    expect(calculateStoreTax({ ...order, rules: [{ region: 'Bangladesh', rate: 10, applyDigitalDownloads: false, applyShipping: true }] }).tax).toBe(9);
    expect(calculateStoreTax({ ...order, rules: [{ region: 'Bangladesh', rate: 10, applyDigitalDownloads: true, applyShipping: true }] }).tax).toBe(16);
  });

  it('rounds fractional percentage tax to the currency precision', () => {
    expect(calculateStoreTax({ ...base, subtotal: 10, items: [{ type: 'digital-download', total: 10 }], rules: [{ region: 'Bangladesh', rate: 8.875 }] })).toEqual({ tax: 0.89, taxRate: 8.875 });
  });

  it('uses an adjusted order subtotal and allocates its discount to eligible products', () => {
    expect(calculateStoreTax({ ...base, subtotal: 200, discount: 20 }).tax).toBe(18);
  });

  it.each([
    ['Bangladesh', 20, 220],
    ['Canada', 10, 210],
    ['Japan', 0, 200],
  ])('recalculates authoritative totals for %s', async (country, tax, total) => {
    const product = { _id: productId, name: 'Print', price: 100, type: 'self-fulfilled', requiresPhoto: false };
    const products = { find: jest.fn().mockReturnValue(query([product])) };
    const taxes = { find: jest.fn().mockReturnValue(query([{ region: 'Bangladesh', rate: 10 }, { region: 'Canada', rate: 5 }])) };
    const service = new StorePricingService({} as any, {} as any, products as any, {} as any, taxes as any, {} as any);
    const resolved = { userId: 'owner', collection: { _id: 'gallery' }, sheet: { _id: 'sheet' }, config: { paidStoreEnabled: true, currency: 'EUR' } } as any;
    const result = await service.priceResolved(resolved, {
      customer: { address: { country } },
      items: [{ productId, quantity: 2, unitPrice: 0.01 }],
      tax: 0, total: 0.01,
    });
    expect(result).toMatchObject({ subtotal: 200, shipping: 0, discount: 0, tax, total });
    expect(taxes.find).toHaveBeenCalledWith({ userId: 'owner', active: true });
  });

  it('adds tax on discounted eligible products and shipping in the server quote', async () => {
    const products = [
      { _id: productId, type: 'self-fulfilled', price: 100 },
      { _id: '64f000000000000000000002', type: 'digital-download', price: 50 },
      { _id: '64f000000000000000000003', type: 'self-fulfilled', price: 25, exemptFromSalesTax: true },
    ].map((product) => ({ ...product, name: 'Product', requiresPhoto: false }));
    const service = new StorePricingService(
      {} as any, {} as any,
      { find: () => query(products) } as any,
      { findOne: () => query({ discountType: 'percent', amount: 10 }) } as any,
      { find: () => query([{ region: 'Bangladesh', rate: 20, applyShipping: true, applyDigitalDownloads: true }]) } as any,
      { findOne: () => query({ region: 'Bangladesh', price: 10 }) } as any,
    );
    const resolved = { userId: 'owner', collection: { _id: 'gallery' }, sheet: { _id: 'sheet' }, config: { paidStoreEnabled: true, currency: 'EUR' } } as any;
    await expect(service.priceResolved(resolved, {
      customer: { address: { country: 'Bangladesh' } },
      items: products.map((product) => ({ productId: product._id })),
      couponCode: 'SAVE10', shippingMethodId: 'shipping',
    })).resolves.toMatchObject({ subtotal: 175, discount: 17.5, shipping: 10, tax: 29, taxRate: 20, total: 196.5 });
  });

  it('requires a billing country for paid digital checkout before saving or contacting payment providers', async () => {
    const pricing = { price: jest.fn().mockResolvedValue({ resolved: {}, customer: { name: 'Buyer', email: 'buyer@example.test', address: { country: '' } }, requiresShipping: false }) };
    const orders = { create: jest.fn() };
    const service = new StoreOrderCreateService({} as any, pricing as any, {} as any, orders as any, {} as any, {} as any, {} as any);
    await expect(service.checkout('gallery', {})).rejects.toThrow('Billing country is required');
    expect(orders.create).not.toHaveBeenCalled();
  });
});

describe('store tax settings', () => {
  const fixture = () => {
    const taxes = { create: jest.fn(async (payload) => ({ toObject: () => payload })), findOneAndUpdate: jest.fn() };
    const service = new StoreService({} as any, {} as any, {} as any, {} as any, {} as any, taxes as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    return { service, taxes };
  };

  it.each([-1, 101, 'not a rate', '', null])('rejects invalid rate %s without writing', async (rate) => {
    const { service, taxes } = fixture();
    await expect(service.saveTax('owner', { region: 'Bangladesh', rate })).rejects.toThrow('between 0 and 100');
    expect(taxes.create).not.toHaveBeenCalled();
    expect(taxes.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('requires a country and saves fractional rates and tax switches', async () => {
    const { service, taxes } = fixture();
    await expect(service.saveTax('owner', { region: ' ', rate: 10 })).rejects.toThrow('Choose a country');
    await expect(service.saveTax('owner', { region: ' Bangladesh ', rate: '7.875', applyShipping: false, applyDigitalDownloads: false })).resolves.toMatchObject({ userId: 'owner', region: 'Bangladesh', rate: 7.875, applyShipping: false, applyDigitalDownloads: false });
    expect(taxes.create).toHaveBeenCalledTimes(1);
  });
});
