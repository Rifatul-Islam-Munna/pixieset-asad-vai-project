import { ConfigService } from '@nestjs/config';
import { CustomerOrderService, createOrderTrackingToken, validOrderTrackingToken } from './customer-order.service';
import { StoreService } from './store.service';
import { StoreOrderSchema } from './entities/store-order.entity';
import { model } from 'mongoose';

const id = '64f000000000000000000111';
const secret = 'a-long-test-only-tracking-secret';
const order = {
  _id: id, userId: 'owner', orderNumber: 'ORD-1001', status: 'processing', paymentStatus: 'paid', checkoutSource: 'public-store',
  customerTrackingEnabled: true, customerConfirmationRequested: true,
  customer: { name: 'Customer', email: 'customer@example.test', phone: '123456' },
  items: [{ name: 'Fine art print', variantLabel: '8 x 10', quantity: 2, total: 25, imageId: 'private-image', imageUrl: 'private-url' }],
  currency: 'EUR', total: 25, subtotal: 25, shipping: 0, tax: 0, discount: 0,
  printLabAccessTokenHash: 'private-token', stripePaymentIntentId: 'private-payment',
};
const config = new ConfigService({ ORDER_TRACKING_SECRET: secret, FRONTEND_URL: 'https://gallery.test' });
const query = (value: any) => ({ lean: jest.fn().mockResolvedValue(value) });

function setup(value: any = order) {
  const orders = { findById: jest.fn(() => query(value)), exists: jest.fn().mockResolvedValue(true), findOneAndUpdate: jest.fn(() => query(value)), updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }) };
  const mail = { getWebsiteBranding: jest.fn().mockResolvedValue({ brandText: 'Gallerista', logoUrl: '' }), isConfigured: jest.fn(() => true), send: jest.fn().mockResolvedValue({ sent: true }) };
  const service = new CustomerOrderService(orders as any, config, mail as any);
  return { service, orders, mail };
}

describe('secure customer order tracking', () => {
  it('validates a token only for the specific order and customer, and rejects expired or modified tokens', () => {
    const now = Date.now();
    const token = createOrderTrackingToken(secret, order, now);
    expect(validOrderTrackingToken(secret, order, token, now)).toBe(true);
    expect(validOrderTrackingToken(secret, { ...order, _id: 'other' }, token, now)).toBe(false);
    expect(validOrderTrackingToken(secret, { ...order, customer: { email: 'different@example.test' } }, token, now)).toBe(false);
    expect(validOrderTrackingToken(secret, order, token + 'x', now)).toBe(false);
    expect(validOrderTrackingToken(secret, order, token, now + 366 * 86400000)).toBe(false);
  });

  it('only exposes a customer-safe projection and current status', async () => {
    const { service } = setup();
    const result = await service.getTracking(id, createOrderTrackingToken(secret, order));
    expect(result).toMatchObject({ orderNumber: 'ORD-1001', status: 'processing', total: 25, items: [{ name: 'Fine art print', quantity: 2 }] });
    expect(JSON.stringify(result)).not.toMatch(/private-token|private-payment|private-url|private-image|customer@example.test|userId/);
    await expect(service.getTracking(id, 'invalid')).rejects.toThrow('Order unavailable');
  });

  it('does not expose a pending unpaid order even with a valid token', async () => {
    const unpaid = { ...order, paymentStatus: 'unpaid', status: 'pending' };
    const { service } = setup(unpaid);
    await expect(service.getTracking(id, createOrderTrackingToken(secret, unpaid))).rejects.toThrow('Order unavailable');
  });

  it.each([['confirmed', 'Your order is confirmed'], ['cancelled', 'Your order has been cancelled'], ['delivered', 'Your order has been delivered']])('sends a tracking button in the %s email', async (event, title) => {
    const { service } = setup();
    const email = await (service as any).buildEmail(event, order);
    expect(email.to).toBe('customer@example.test');
    expect(email.subject).toContain(title);
    expect(email.html).toContain('Track your order');
    expect(email.html).toContain('https://gallery.test/track-order/access/' + id);
    expect(email.text).toContain('ORD-1001');
    expect(email.html).not.toContain('private-token');
  });

  it('uses atomic claim and completion writes for queued customer notifications', async () => {
    const { service, orders, mail } = setup();
    orders.exists.mockResolvedValueOnce(true).mockResolvedValue(false);
    await service.tick();
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(orders.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ customerConfirmationRequested: true, paymentStatus: { $in: ['paid', 'not-required'] }, 'customerEmailDelivery.confirmed.state': { $ne: 'sent' } }),
      expect.objectContaining({ $set: expect.objectContaining({ 'customerEmailDelivery.confirmed.state': 'sending' }) }),
      expect.anything(),
    );
    expect(orders.updateOne).toHaveBeenCalledWith(expect.objectContaining({ 'customerEmailDelivery.confirmed.state': 'sending' }), expect.objectContaining({ $set: expect.objectContaining({ 'customerEmailDelivery.confirmed.state': 'sent' }) }));
  });

  it('persists failure and schedules a retry rather than claiming that email was sent', async () => {
    const { service, orders, mail } = setup();
    orders.exists.mockResolvedValueOnce(true).mockResolvedValue(false);
    mail.send.mockResolvedValueOnce({ sent: false });
    await service.tick();
    expect(orders.updateOne).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ $set: expect.objectContaining({
      'customerEmailDelivery.confirmed.state': 'failed', 'customerEmailDelivery.confirmed.nextAttemptAt': expect.any(Date),
    }) }));
  });

  it('allows Mongoose to cast dynamic embedded outbox updates', () => {
    const Order = model('CustomerOrderOutboxTest', StoreOrderSchema);
    const update: any = { $set: { 'customerEmailDelivery.confirmed.state': 'sending', 'customerEmailDelivery.confirmed.nextAttemptAt': new Date() }, $inc: { 'customerEmailDelivery.confirmed.attempts': 1 } };
    const q = Order.findOneAndUpdate({ customerTrackingEnabled: true, 'customerEmailDelivery.confirmed.state': { $ne: 'sent' } }, update);
    expect((q as any)._castUpdate(update)).toMatchObject(update);
  });

  it('records cancelled and delivered events exactly once when the owner changes status', async () => {
    const saved: any = { ...order, customer: { email: '' }, save: jest.fn().mockResolvedValue(undefined), toObject: () => saved };
    const service = Object.create(StoreService.prototype) as any;
    service.orderModel = { findOne: jest.fn().mockResolvedValue(saved) };
    await service.updateOrder('owner', id, { status: 'delivered' });
    expect(saved.customerDeliveredAt).toBeInstanceOf(Date);
    const deliveredAt = saved.customerDeliveredAt;
    await service.updateOrder('owner', id, { status: 'delivered' });
    expect(saved.customerDeliveredAt).toBe(deliveredAt);
    await service.updateOrder('owner', id, { status: 'cancelled' });
    expect(saved.customerCancelledAt).toBeInstanceOf(Date);
    expect(saved.customerTrackingEnabled).toBe(true);
    await expect(service.updateOrder('owner', id, { status: 'forged' })).rejects.toThrow('Invalid order status');
  });
});
