import Stripe from 'stripe';
import { AdminService } from './admin.service';
import { createPayPalOrder, getPayPalOrder, paypalCaptureCompleted, verifyPayPalWebhookSignature } from '../lib/paypal';
import { normalizePlanCheckoutCustomer } from './plan-checkout-customer';
import { randomUUID } from 'node:crypto';
import { createConnection, type Connection } from 'mongoose';
import { PlanCheckout, PlanCheckoutSchema } from './entities/plan-checkout.entity';
import { PlanPurchase, PlanPurchaseSchema } from './entities/plan-purchase.entity';

jest.mock('stripe', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('src/mail/mail.service', () => ({ MailService: class {} }));
jest.mock('src/face-search/face-search.service', () => ({ FaceSearchService: class {} }));
jest.mock('src/store/store-default-product.service', () => ({ StoreDefaultProductService: class {} }));
jest.mock('./free-plan-setting.service', () => ({ FreePlanSettingService: class {} }));
jest.mock('../lib/paypal', () => ({
  createPayPalOrder: jest.fn(), getPayPalOrder: jest.fn(), capturePayPalOrder: jest.fn(),
  paypalCaptureCompleted: jest.fn(), verifyPayPalWebhookSignature: jest.fn(),
}));

const contact = {
  name: 'Billing Buyer', email: 'BUYER@example.com', phone: '+880 1700 123456',
  address: { country: 'Bangladesh', street: '12 Main Road', apartment: 'Suite 2', city: 'Dhaka', state: 'Dhaka', postalCode: '1207' },
};
const business = {
  companyName: 'ABC Photography IKE', vatNumber: 'EL123456789',
  taxOffice: 'Thessaloniki', businessActivity: 'Photography Services',
};

function setup(productType = 'client-gallery') {
  const plan = { _id: '507f1f77bcf86cd799439011', name: 'Pro', productType, active: true, priceMonthly: 25, priceYearly: 240, yearlyEnabled: true };
  const snapshots: any[] = [];
  const purchases: any[] = [];
  const match = (row: any, filter: any) => Object.entries(filter).every(([key, value]) => row[key] === value);
  const checkoutModel = {
    create: jest.fn(async (row) => { snapshots.push(row); return row; }),
    findOne: jest.fn((filter) => ({ lean: async () => snapshots.find((row) => match(row, filter)) ?? null })),
  };
  const purchaseModel = {
    exists: jest.fn(async (filter) => purchases.find((row) => match(row, filter)) ?? null),
    updateOne: jest.fn(async (filter, update) => { if (!purchases.some((row) => match(row, filter))) purchases.push(update.$setOnInsert); }),
    create: jest.fn(async (row) => { purchases.push(row); }),
  };
  const userModel = { findById: jest.fn().mockReturnValue({lean: async () => ({})}), updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }) };
  const service = Object.create(AdminService.prototype) as AdminService;
  Object.assign(service, {
    planModel: {
      findOne: () => ({ lean: async () => plan }),
      findById: () => ({ lean: async () => plan }),
    },
    planCheckoutModel: checkoutModel, planPurchaseModel: purchaseModel, userModel,
    getRawStripeSettings: async () => ({ enabled: true, secretKey: 'sk_test', publishableKey: 'pk_test', webhookSecret: 'whsec_test' }),
    getRawPayPalSettings: async () => ({ enabled: true, clientId: 'client', clientSecret: 'secret', environment: 'sandbox', webhookId: 'webhook' }),
  });
  const session: any = { id: 'cs_test', url: 'https://checkout.example.test/session', payment_status: 'paid' };
  const createSession = jest.fn(async (input) => { session.metadata = input.metadata; return session; });
  jest.mocked(Stripe).mockImplementation(() => ({
    checkout: { sessions: { create: createSession, retrieve: jest.fn(async () => session) } },
    webhooks: { constructEvent: () => ({ type: 'checkout.session.completed', data: { object: session } }) },
  }) as any);
  const order: any = { id: 'paypal_order', status: 'COMPLETED', purchase_units: [] };
  jest.mocked(createPayPalOrder).mockImplementation(async (_config, input) => {
    order.purchase_units = [{ custom_id: input.customId, amount: { currency_code: 'EUR', value: String(input.amount) }, payments: { captures: [{ status: 'COMPLETED', amount: { currency_code: 'EUR', value: String(input.amount) } }] } }];
    return { order, approveUrl: 'https://paypal.example.test/approve' };
  });
  jest.mocked(getPayPalOrder).mockResolvedValue(order);
  jest.mocked(paypalCaptureCompleted).mockReturnValue(true);
  jest.mocked(verifyPayPalWebhookSignature).mockResolvedValue({ verified: true } as any);
  return { service, plan, snapshots, purchases, checkoutModel, purchaseModel, userModel, createSession, session, order };
}

beforeEach(() => jest.clearAllMocks());

describe('plan checkout customer snapshots', () => {
  it.each(['stripe', 'paypal'])('requires valid details before creating %s payment', async (provider) => {
    const { service, createSession, checkoutModel, userModel } = setup();
    await expect(service.createPlanCheckout('owner', 'plan', 'month', undefined, undefined, provider)).rejects.toThrow('contact and billing');
    expect(createSession).not.toHaveBeenCalled();
    expect(createPayPalOrder).not.toHaveBeenCalled();
    expect(checkoutModel.create).not.toHaveBeenCalled();
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it.each(['stripe', 'paypal'])('does not return a %s payment link if saving checkout details fails', async (provider) => {
    const { service, plan, checkoutModel, userModel } = setup();
    checkoutModel.create.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, provider, contact)).rejects.toThrow('Database unavailable');
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it.each(['stripe', 'paypal'])('rejects another account attempting to confirm a %s payment', async (provider) => {
    const { service, plan, purchases, userModel } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, provider, contact);
    const confirm = provider === 'stripe'
      ? service.confirmPlanCheckout('cs_test', 'another-account')
      : service.confirmPayPalPlanCheckout('paypal_order', 'another-account');
    await expect(confirm).rejects.toThrow(/Invalid/);
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it('does not activate an unpaid Stripe checkout', async () => {
    const { service, plan, session, purchases, userModel } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'stripe', contact);
    session.payment_status = 'unpaid';
    await expect(service.confirmPlanCheckout('cs_test', 'owner')).rejects.toThrow('not paid');
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it.each(['amount', 'currency', 'capture'])('does not activate a PayPal payment with a mismatched %s', async (mismatch) => {
    const { service, plan, order, purchases, userModel } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'paypal', contact);
    if (mismatch === 'amount') order.purchase_units[0].amount.value = '1.00';
    if (mismatch === 'currency') order.purchase_units[0].amount.currency_code = 'USD';
    if (mismatch === 'capture') order.purchase_units[0].payments.captures[0].amount.value = '1.00';
    await expect(service.confirmPayPalPlanCheckout('paypal_order', 'owner')).rejects.toThrow(/amount/);
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it.each(([
    ['stripe', 'client-gallery', 'month'], ['stripe', 'client-gallery', 'year'],
    ['stripe', 'studio-manager', 'month'], ['stripe', 'studio-manager', 'year'],
    ['paypal', 'client-gallery', 'month'], ['paypal', 'client-gallery', 'year'],
    ['paypal', 'studio-manager', 'month'], ['paypal', 'studio-manager', 'year'],
  ] as const).flatMap(([provider, product, interval]) => (['individual', 'business'] as const).map((customerType) => [provider, product, interval, customerType] as const)))('preserves %s %s %s %s details through payment confirmation and retries', async (provider, product, interval, customerType) => {
    const { service, plan, snapshots, purchases, createSession, userModel } = setup(product);
    const customerInput = { ...contact, customerType, business, invoiceEmail: 'invoices@example.com' };
    await service.createPlanCheckout('owner', plan._id, interval, undefined, undefined, provider, customerInput);
    expect(snapshots[0].customer).toEqual(normalizePlanCheckoutCustomer(customerInput));
    expect(purchases).toHaveLength(0);
    const confirm = () => provider === 'stripe'
      ? service.confirmPlanCheckout('cs_test', 'owner')
      : service.confirmPayPalPlanCheckout('paypal_order', 'owner');
    await confirm();
    await confirm();
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toEqual(expect.objectContaining({
      customer: normalizePlanCheckoutCustomer(customerInput), productType: product, paymentProvider: provider,
      amount: interval === 'year' ? 240 : 25, billingInterval: interval, status: 'paid',
    }));
    expect(userModel.updateOne).toHaveBeenCalledTimes(1);
    if (provider === 'stripe') expect(createSession.mock.calls[0][0].customer_email).toBe('buyer@example.com');
  });

  it.each(['stripe', 'paypal'])('retains details when %s webhook completes payment before browser returns', async (provider) => {
    const { service, plan, purchases } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, provider, contact);
    if (provider === 'stripe') await service.handleStripeWebhook('signature', Buffer.from('{}'));
    else await service.handlePayPalWebhook({}, { event_type: 'CHECKOUT.ORDER.COMPLETED', resource: { id: 'paypal_order' } });
    expect(purchases[0].customer).toEqual(normalizePlanCheckoutCustomer(contact));
  });

  it('rejects Stripe webhooks when signature verification is not configured', async () => {
    const { service, plan, userModel, purchases } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'stripe', contact);
    Object.assign(service, { getRawStripeSettings: async () => ({ secretKey: 'sk_test', webhookSecret: '' }) });
    await expect(service.handleStripeWebhook(undefined, Buffer.from('{}'))).rejects.toThrow('webhook secret');
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it('rejects unsigned Stripe webhooks before activating a plan', async () => {
    const { service, userModel, purchases } = setup();
    await expect(service.handleStripeWebhook(undefined, Buffer.from('{}'))).rejects.toThrow('signature');
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it('requires a Stripe session ID even when the signed event contains paid metadata', async () => {
    const { service, plan, session, userModel, purchases } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'stripe', contact);
    delete session.id;
    await expect(service.handleStripeWebhook('signature', Buffer.from('{}'))).rejects.toThrow('session ID');
    expect(purchases).toHaveLength(0);
    expect(userModel.updateOne).not.toHaveBeenCalled();
  });

  it.each(['stripe', 'paypal'])('uses the original %s checkout price if an admin edits plan pricing before payment completes', async (provider) => {
    const { service, plan, purchases } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, provider, contact);
    plan.priceMonthly = 40;
    if (provider === 'stripe') await service.confirmPlanCheckout('cs_test', 'owner');
    else await service.confirmPayPalPlanCheckout('paypal_order', 'owner');
    expect(purchases[0].amount).toBe(25);
    expect(purchases[0].customer).toEqual(normalizePlanCheckoutCustomer(contact));
  });

  it('keeps separate customer details for simultaneous attempts', async () => {
    const { service, plan, snapshots, purchases } = setup();
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'stripe', contact);
    await service.createPlanCheckout('owner', plan._id, 'month', undefined, undefined, 'paypal', { ...contact, name: 'Another Buyer' });
    await service.confirmPlanCheckout('cs_test', 'owner');
    await service.confirmPayPalPlanCheckout('paypal_order', 'owner');
    expect(snapshots).toHaveLength(2);
    expect(purchases.map((purchase) => purchase.customer.name)).toEqual(['Billing Buyer', 'Another Buyer']);
  });

  it('does not collect billing details for free plan activation', async () => {
    const { service, plan, purchases, checkoutModel } = setup();
    plan.priceMonthly = 0;
    await expect(service.createPlanCheckout('owner', plan._id)).resolves.toMatchObject({ activated: true });
    expect(checkoutModel.create).not.toHaveBeenCalled();
    expect(purchases[0]).toMatchObject({ source: 'free', status: 'active' });
    expect(purchases[0].customer).toBeUndefined();
  });

  it('allows already-open legacy payments to complete without a customer snapshot', async () => {
    const { service, plan, purchases } = setup();
    await service.assignPlanToUser('owner', plan._id, 'checkout', 'legacy_session');
    expect(purchases[0].status).toBe('paid');
    expect(purchases[0].customer).toBeUndefined();
  });

  it.each(['all', 'plans'])('returns saved billing details in the %s admin view independently of the account profile', async (type) => {
    const { service, purchaseModel, userModel } = setup();
    const customer = normalizePlanCheckoutCustomer({ ...contact, customerType: 'business', business, invoiceEmail: 'invoices@example.com' });
    const chain = (rows: any[]) => ({
      sort: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(), lean: async () => rows,
    });
    const purchaseFind = jest.fn((_filter: unknown) => chain([{
      _id: 'purchase', userId: 'owner', planId: 'plan', planName: 'Pro', customer,
      amount: 25, source: 'checkout', status: 'paid', paymentProvider: 'stripe', createdAt: new Date(),
    }]));
    Object.assign(purchaseModel, { find: purchaseFind, countDocuments: async () => 1, aggregate: async () => [] });
    Object.assign(userModel, { find: () => chain([]) });
    Object.assign(service, { orderModel: { find: () => chain([]), countDocuments: async () => 0, aggregate: async () => [] } });
    const result = await service.adminPurchaseHistory({ type, search: 'buyer@example.com' });
    expect(result.items[0]).toMatchObject({ recordType: 'plan', user: null, details: { billingCustomer: customer } });
    expect(purchaseFind.mock.calls[0][0]).not.toHaveProperty('_id');
    expect(purchaseFind).toHaveBeenCalledWith(expect.objectContaining({
      $or: expect.arrayContaining([
        { 'customer.name': expect.any(RegExp) }, { 'customer.email': expect.any(RegExp) },
        { 'customer.phone': expect.any(RegExp) }, { 'customer.address.city': expect.any(RegExp) },
        { 'customer.invoiceEmail': expect.any(RegExp) }, { 'customer.business.companyName': expect.any(RegExp) },
        { 'customer.business.vatNumber': expect.any(RegExp) },
      ]),
    }));
  });

  it.each(['all', 'plans', 'store'])('keeps purchases visible when filtering admin history by %s', async (type) => {
    const { service, purchaseModel, userModel } = setup();
    const customer = normalizePlanCheckoutCustomer({ ...contact, customerType: 'business', business });
    const chain = (rows: any[]) => ({
      sort: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(), lean: async () => rows,
    });
    const planRows = [{ _id: 'plan-purchase', userId: 'owner', planName: 'Pro', customer, status: 'paid', amount: 25 }];
    const storeRows = [{ _id: 'store-order', userId: 'owner', orderNumber: 'ORD-1', total: 10, paymentStatus: 'paid' }];
    // Every persisted Mongo document has an _id. An impossible existence filter must hide it.
    const visible = (rows: any[], filter: any) => filter._id?.$exists === false ? [] : rows;
    const planFind = jest.fn((filter) => chain(visible(planRows, filter)));
    const orderFind = jest.fn((filter) => chain(visible(storeRows, filter)));
    Object.assign(purchaseModel, {
      find: planFind, countDocuments: async (filter) => visible(planRows, filter).length, aggregate: async () => [],
    });
    Object.assign(userModel, { find: () => chain([]) });
    Object.assign(service, { orderModel: {
      find: orderFind, countDocuments: async (filter) => visible(storeRows, filter).length, aggregate: async () => [],
    } });
    const result = await service.adminPurchaseHistory({ type });
    expect(result.items.map((item) => item.id).sort()).toEqual(type === 'plans' ? ['plan-purchase'] : type === 'store' ? ['store-order'] : ['plan-purchase', 'store-order']);
    expect(result.total).toBe(type === 'all' ? 2 : 1);
    if (type === 'store') expect(planFind).not.toHaveBeenCalled();
    else expect(result.items.find((item) => item.recordType === 'plan')?.details).toMatchObject({ billingCustomer: customer });
    if (type === 'plans') expect(orderFind).not.toHaveBeenCalled();
  });
});

// Opt in with a local/test Mongo URI. All writes use a new, isolated temporary database.
(process.env.PLAN_CHECKOUT_TEST_MONGO_URI ? describe : describe.skip)('plan checkout Mongo persistence', () => {
  let connection: Connection;
  let checkoutModel: ReturnType<Connection['model']>;
  let purchaseModel: ReturnType<Connection['model']>;
  const databaseName = `plan_checkout_verification_${randomUUID().replace(/-/g, '')}`;

  beforeAll(async () => {
    connection = await createConnection(process.env.PLAN_CHECKOUT_TEST_MONGO_URI!, {
      dbName: databaseName, serverSelectionTimeoutMS: 5000,
    }).asPromise();
    checkoutModel = connection.model(PlanCheckout.name, PlanCheckoutSchema);
    purchaseModel = connection.model(PlanPurchase.name, PlanPurchaseSchema);
    await Promise.all([checkoutModel.init(), purchaseModel.init()]);
  }, 15000);

  beforeEach(async () => {
    await Promise.all([checkoutModel.deleteMany({}), purchaseModel.deleteMany({})]);
  });

  afterAll(async () => {
    if (!connection) return;
    try {
      if (connection.name !== databaseName || !/^plan_checkout_verification_[a-f0-9]{32}$/.test(databaseName)) {
        throw new Error('Refusing to remove a database outside this test fixture');
      }
      await connection.dropDatabase();
    } finally {
      await connection.close();
    }
  });

  it.each([
    ['stripe', 'client-gallery'], ['stripe', 'studio-manager'],
    ['paypal', 'client-gallery'], ['paypal', 'studio-manager'],
  ] as const)('persists %s %s billing details once when webhook and browser confirmations overlap', async (provider, product) => {
    const { service, plan } = setup(product);
    Object.assign(service, { planCheckoutModel: checkoutModel, planPurchaseModel: purchaseModel });
    await service.createPlanCheckout('owner', plan._id, 'year', undefined, undefined, provider, contact);
    expect(await checkoutModel.countDocuments()).toBe(1);
    expect(await purchaseModel.countDocuments()).toBe(0);
    const browserConfirmation = () => provider === 'stripe'
      ? service.confirmPlanCheckout('cs_test', 'owner')
      : service.confirmPayPalPlanCheckout('paypal_order', 'owner');
    const webhookConfirmation = () => provider === 'stripe'
      ? service.handleStripeWebhook('signature', Buffer.from('{}'))
      : service.handlePayPalWebhook({}, { event_type: 'CHECKOUT.ORDER.COMPLETED', resource: { id: 'paypal_order' } });
    await Promise.all([browserConfirmation(), webhookConfirmation()]);
    const rows = await purchaseModel.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customer: normalizePlanCheckoutCustomer(contact), productType: product,
      billingInterval: 'year', amount: 240, paymentProvider: provider, status: 'paid',
    });
    // A delayed retry must leave the original purchase snapshot intact.
    await checkoutModel.updateOne({}, { $set: { 'customer.name': 'Later attempt' } });
    await browserConfirmation();
    expect((await purchaseModel.findOne().lean() as {customer?: {name: string}} | null)?.customer?.name).toBe('Billing Buyer');
  });
});

describe('Studio Manager Gallery offers at payment', () => {
  const galleryId = '507f1f77bcf86cd799439012';
  function offerSetup(percent: number, expiresAt = new Date(Date.now()+60000), targetId?: string) {
    const fixture = setup('studio-manager');
    const gallery = {_id:galleryId, name:'Gallery Pro', studioDiscountPercent:percent, studioOfferPlanId:targetId ?? fixture.plan._id};
    const user = {planId:galleryId, planExpiresAt:expiresAt};
    fixture.userModel.findById.mockReturnValue({lean:async()=>user});
    Object.assign(fixture.service, {planModel:{
      findOne: (filter:any)=>({lean:async()=>filter._id===galleryId ? gallery : filter._id===fixture.plan._id ? fixture.plan : null}),
      findById:()=>({lean:async()=>fixture.plan}),
    }});
    return fixture;
  }
  it.each([['stripe','month',3],['paypal','month',3],['stripe','year',28.8],['paypal','year',28.8]] as const)('charges the actual 88%% discounted amount with %s %s',async(provider,interval,amount)=>{
    const {service,plan,createSession,snapshots,purchases}=offerSetup(88);
    await service.createPlanCheckout('owner',plan._id,interval,undefined,undefined,provider,contact,amount);
    if(provider==='stripe'){
      expect(createSession).toHaveBeenCalledWith(expect.objectContaining({line_items:[expect.objectContaining({price_data:expect.objectContaining({unit_amount:Math.round(amount*100)})})]}));
      await service.confirmPlanCheckout('cs_test','owner');
    }else{
      expect(createPayPalOrder).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({amount}));
      await service.confirmPayPalPlanCheckout('paypal_order','owner');
    }
    expect(snapshots[0]).toMatchObject({amount,originalAmount:interval==='year'?240:25,discountPercent:88,galleryPlanId:galleryId});
    expect(purchases[0]).toMatchObject({amount,discountPercent:88,productType:'studio-manager',status:'paid'});
  });
  it.each(['stripe','paypal'])('charges full price when Gallery has expired (%s)',async(provider)=>{
    const {service,plan,snapshots}=offerSetup(88,new Date(Date.now()-1000));
    await service.createPlanCheckout('owner',plan._id,'month',undefined,undefined,provider,contact,25);
    expect(snapshots[0]).toMatchObject({amount:25});
    expect(snapshots[0].discountPercent).toBeUndefined();
  });
  it('does not accept a stale or forged discount quote',async()=>{
    const {service,plan,createSession,snapshots}=offerSetup(88,new Date(Date.now()-1000));
    await expect(service.createPlanCheckout('owner',plan._id,'month',undefined,undefined,'stripe',contact,3)).rejects.toThrow('price or discount changed');
    expect(createSession).not.toHaveBeenCalled();
    expect(snapshots).toHaveLength(0);
  });
  it('does not grant a discount on an unrelated Studio plan',async()=>{
    const {service,plan,snapshots}=offerSetup(88,undefined,'507f1f77bcf86cd799439013');
    await service.createPlanCheckout('owner',plan._id,'month',undefined,undefined,'stripe',contact,25);
    expect(snapshots[0].amount).toBe(25);
  });
  it('does not create payment or permanent independent entitlement for 100% offer',async()=>{
    const {service,plan,createSession,userModel,purchases}=offerSetup(100);
    await expect(service.createPlanCheckout('owner',plan._id,'month',undefined,undefined,'stripe',undefined,0)).resolves.toMatchObject({activated:true,checkoutUrl:null});
    expect(createSession).not.toHaveBeenCalled();
    expect(userModel.updateOne).not.toHaveBeenCalled();
    expect(purchases).toHaveLength(0);
  });
});
