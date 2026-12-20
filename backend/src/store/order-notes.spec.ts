import { StoreOrderSchema } from './entities/store-order.entity';
import { StoreOrderCreateService } from './store-order-create.service';
import { StoreService } from './store.service';

const buyer = { name: 'Test Buyer', email: 'buyer@example.test', phone: '5550100', address: { line1: '1 Test Lane', city: 'Valletta', country: 'Malta' } };
const ownerId = 'studio-owner';
const id = '64f000000000000000000001';

describe('order notes and customer details', () => {
  it('saves checkout contact and delivery details with a buyer note, never a seller note', async () => {
    const create = jest.fn(async (row: object) => ({ ...row, _id: id, save: jest.fn(), toObject: () => row }));
    const findOneAndUpdate = jest.fn().mockResolvedValue({ _id: 'customer' });
    const pricing = { price: jest.fn().mockResolvedValue({
      resolved: { userId: ownerId, collection: { _id: 'gallery' }, config: {}, settings: {} },
      customer: buyer, items: [], total: 20, currency: 'EUR', requiresShipping: false,
    }) };
    const catalog = {
      log: jest.fn(), stripeReady: jest.fn().mockReturnValue(true),
      paypalReady: jest.fn().mockReturnValue(false),
      ownerStripe: jest.fn(), ownerPayPal: jest.fn(),
    };
    const stripe = { createCheckoutSession: jest.fn().mockResolvedValue({ id: 'test-session', url: 'https://example.test/pay' }) };
    const checkout = new StoreOrderCreateService(catalog as any, pricing as any, stripe as any,
      { create } as any, { findOneAndUpdate } as any, {} as any, {} as any);
    const result = await checkout.checkout('gallery', {
      customer: buyer, note: '  Keep these prints together.\nThank you.  ', sellerNote: 'Do not allow this',
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: ownerId, customer: buyer, note: 'Keep these prints together.\nThank you.' }));
    expect(create.mock.calls[0][0]).not.toHaveProperty('sellerNote');
    expect(result.order).not.toHaveProperty('sellerNote');
    expect(stripe.createCheckoutSession).toHaveBeenCalledTimes(1);
    await expect(checkout.checkout('gallery', { note: 'x'.repeat(1001) })).rejects.toThrow('at most 1000');
    expect(create).toHaveBeenCalledTimes(1);

    pricing.price.mockResolvedValueOnce({
      resolved: { userId: ownerId, collection: { _id: 'gallery' }, config: {}, settings: {} },
      customer: { ...buyer, phone: '', address: { line1: '', city: '', country: '' } },
      items: [], total: 20, currency: 'EUR', requiresShipping: true,
    });
    await expect(checkout.checkout('gallery', { customer: buyer })).rejects.toThrow('delivery address');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('adds, replaces, or clears the private note only on an owned order', async () => {
    const doc = {
      customer: { email: '' }, note: 'Original buyer note', sellerNote: '',
      save: jest.fn(), toObject() { return { note: this.note, sellerNote: this.sellerNote }; },
    };
    const findOne = jest.fn().mockImplementation(async (query) => query.userId === ownerId ? doc : null);
    const query = { select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([doc]) };
    const find = jest.fn().mockReturnValue(query);
    const service = new StoreService({} as any, {} as any, { findOne, find } as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    jest.spyOn(service as any, 'deleteExpiredUnpaidOrders').mockResolvedValue(undefined);
    await expect(service.updateOrder(ownerId, id, {
      sellerNote: ' Pack separately ', note: 'Cannot change buyer instructions',
    })).resolves.toEqual({ sellerNote: 'Pack separately', note: 'Original buyer note' });
    await expect(service.findOrders(ownerId)).resolves.toEqual([doc]);
    expect(find).toHaveBeenCalledWith({ userId: ownerId });
    expect(query.select).toHaveBeenCalledWith('+sellerNote');
    expect(StoreOrderSchema.path('sellerNote').options.select).toBe(false);
    await expect(service.updateOrder('different-studio', id, { sellerNote: 'Denied' })).rejects.toThrow('Order not found');
    await expect(service.updateOrder(ownerId, id, { sellerNote: ['not text'] })).rejects.toThrow('must be text');
    await expect(service.updateOrder(ownerId, id, { sellerNote: '' })).resolves.toMatchObject({ sellerNote: '' });
    expect(findOne).toHaveBeenCalledWith({ _id: id, userId: ownerId });
    expect(doc.save).toHaveBeenCalledTimes(2);
  });
});
