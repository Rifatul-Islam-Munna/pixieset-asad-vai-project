import { model } from 'mongoose';
import { normalizePlanCheckoutCustomer } from './plan-checkout-customer';
import { PlanCheckoutSchema } from './entities/plan-checkout.entity';
import { PlanPurchaseSchema } from './entities/plan-purchase.entity';

const contact = {
  name: '  Billing Buyer  ', email: ' BUYER@EXAMPLE.COM ', phone: '+880 1700 123456',
  address: { country: ' Bangladesh ', street: ' 12 Main Road ', city: ' Dhaka ' },
};

describe('plan checkout contact validation', () => {
  it('normalizes contact fields, allows optional address fields and drops unrelated input', () => {
    expect(normalizePlanCheckoutCustomer({ ...contact, userId: 'another-account', role: 'admin' })).toEqual({
      name: 'Billing Buyer', email: 'buyer@example.com', phone: '+880 1700 123456',
      address: { country: 'Bangladesh', street: '12 Main Road', city: 'Dhaka', apartment: '', state: '', postalCode: '' },
    });
  });

  it.each([
    undefined, null, [], {},
    { ...contact, name: '   ' },
    { ...contact, name: 'x'.repeat(161) },
    { ...contact, email: 'invalid-email' },
    { ...contact, phone: 'not a phone' },
    { ...contact, phone: '123' },
    { ...contact, email: { $ne: null } },
    { ...contact, address: [] },
    { ...contact, address: { ...contact.address, street: '' } },
    { ...contact, address: { ...contact.address, city: '' } },
    { ...contact, address: { ...contact.address, postalCode: 'x'.repeat(33) } },
  ])('rejects missing or malformed details before payment: %j', (input) => {
    expect(() => normalizePlanCheckoutCustomer(input)).toThrow();
  });

  it('retains complete snapshots in checkout and purchase documents', async () => {
    const customer = normalizePlanCheckoutCustomer(contact);
    const Checkout = model('PlanCheckoutContactTest', PlanCheckoutSchema);
    const Purchase = model('PlanPurchaseContactTest', PlanPurchaseSchema);
    const checkout = new Checkout({ userId: 'owner', planId: 'plan', stripeSessionId: 'session', customer, expiresAt: new Date() });
    const purchase = new Purchase({ userId: 'owner', planId: 'plan', planName: 'Pro', source: 'checkout', status: 'paid', customer });
    await expect(checkout.validate()).resolves.toBeUndefined();
    await expect(purchase.validate()).resolves.toBeUndefined();
    expect(checkout.toObject().customer).toEqual(customer);
    expect(purchase.toObject().customer).toEqual(customer);
  });

  it('expires temporary checkout details at the stored expiry time', () => {
    const expiryIndex = PlanCheckoutSchema.indexes().find(([fields]) => fields.expiresAt === 1);
    expect(expiryIndex?.[1].expireAfterSeconds).toBe(0);
  });
});
