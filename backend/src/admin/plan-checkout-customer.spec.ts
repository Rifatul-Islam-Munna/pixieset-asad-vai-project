import { model } from 'mongoose';
import { normalizePlanCheckoutCustomer } from './plan-checkout-customer';
import { PlanCheckoutSchema } from './entities/plan-checkout.entity';
import { PlanPurchaseSchema } from './entities/plan-purchase.entity';

const contact = {
  name: '  Billing Buyer  ', email: ' BUYER@EXAMPLE.COM ', phone: '+880 1700 123456',
  address: { country: ' Bangladesh ', street: ' 12 Main Road ', city: ' Dhaka ' },
};
const business = {
  companyName: ' ABC Photography IKE ', vatNumber: ' el 123456789 ',
  taxOffice: ' Thessaloniki ', businessActivity: ' Photography Services ',
};

describe('plan checkout contact validation', () => {
  it('normalizes contact fields, allows optional address fields and drops unrelated input', () => {
    expect(normalizePlanCheckoutCustomer({ ...contact, userId: 'another-account', role: 'admin' })).toEqual({
      customerType: 'individual', invoiceEmail: 'buyer@example.com',
      name: 'Billing Buyer', email: 'buyer@example.com', phone: '+880 1700 123456',
      address: { country: 'Bangladesh', street: '12 Main Road', city: 'Dhaka', apartment: '', state: '', postalCode: '' },
    });
  });

  it('normalizes business invoice details and a separate delivery email', () => {
    const customer = normalizePlanCheckoutCustomer({
      ...contact, customerType: 'business', business: { ...business, role: 'admin' }, invoiceEmail: ' INVOICES@EXAMPLE.COM ',
    });
    expect(customer).toMatchObject({
      customerType: 'business', invoiceEmail: 'invoices@example.com',
      business: { companyName: 'ABC Photography IKE', vatNumber: 'EL123456789', taxOffice: 'Thessaloniki', businessActivity: 'Photography Services' },
    });
    expect(customer.business).not.toHaveProperty('role');
  });

  it('allows businesses to omit country-specific tax office and activity fields', () => {
    expect(normalizePlanCheckoutCustomer({
      ...contact, customerType: 'business', business: { companyName: 'Studio', vatNumber: '123456789' },
    }).business).toEqual({ companyName: 'Studio', vatNumber: '123456789', taxOffice: '', businessActivity: '' });
  });

  it('drops stale business details after switching to Individual and defaults blank invoice email', () => {
    const customer = normalizePlanCheckoutCustomer({ ...contact, customerType: 'individual', business, invoiceEmail: ' ' });
    expect(customer.customerType).toBe('individual');
    expect(customer.invoiceEmail).toBe(customer.email);
    expect(customer).not.toHaveProperty('business');
  });

  it.each([
    undefined, null, [], {},
    { ...contact, name: '   ' },
    { ...contact, name: 'x'.repeat(161) },
    { ...contact, email: 'invalid-email' },
    { ...contact, phone: 'not a phone' },
    { ...contact, phone: '123' },
    { ...contact, email: { $ne: null } },
    { ...contact, customerType: 'company' },
    { ...contact, customerType: { $ne: null } },
    { ...contact, invoiceEmail: 'invalid-email' },
    { ...contact, invoiceEmail: { $ne: null } },
    { ...contact, invoiceEmail: 'x'.repeat(241) },
    { ...contact, address: [] },
    { ...contact, address: { ...contact.address, street: '' } },
    { ...contact, address: { ...contact.address, city: '' } },
    { ...contact, address: { ...contact.address, postalCode: 'x'.repeat(33) } },
  ])('rejects missing or malformed details before payment: %j', (input) => {
    expect(() => normalizePlanCheckoutCustomer(input)).toThrow();
  });

  it.each([
    undefined, [], {},
    { ...business, companyName: ' ' },
    { ...business, companyName: 'x'.repeat(201) },
    { ...business, companyName: { $ne: null } },
    { ...business, vatNumber: '' },
    { ...business, vatNumber: '1' },
    { ...business, vatNumber: 'not-a-number' },
    { ...business, vatNumber: '<123456789>' },
    { ...business, vatNumber: '1'.repeat(33) },
    { ...business, vatNumber: { $ne: null } },
    { ...business, taxOffice: 'x'.repeat(161) },
    { ...business, businessActivity: 'x'.repeat(201) },
  ])('rejects malformed business details: %j', (details) => {
    expect(() => normalizePlanCheckoutCustomer({ ...contact, customerType: 'business', business: details })).toThrow();
  });

  it.each(['individual', 'business'])('retains complete %s snapshots in checkout and purchase documents', async (customerType) => {
    const customer = normalizePlanCheckoutCustomer({ ...contact, customerType, business, invoiceEmail: 'invoices@example.com' });
    const Checkout = model(`PlanCheckoutContactTest_${customerType}`, PlanCheckoutSchema);
    const Purchase = model(`PlanPurchaseContactTest_${customerType}`, PlanPurchaseSchema);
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
