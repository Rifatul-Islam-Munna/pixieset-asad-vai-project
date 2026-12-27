import { productImagePatch } from './store-product-images';
import { explicitCollectionSheet } from './collection-price-sheet';
import { normalizeProductOptions } from './product-options';
import { normalizeOrderNote } from './order-note';
import { calculateStoreTax } from './store-tax';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssignPriceSheetDto } from './dto/assign-price-sheet.dto';
import Stripe from 'stripe';
import { CreatePriceSheetDto } from './dto/create-price-sheet.dto';
import { CreateStoreProductDto } from './dto/create-store-product.dto';
import { UpdatePriceSheetDto } from './dto/update-price-sheet.dto';
import { UpdateStoreProductDto } from './dto/update-store-product.dto';
import { StoreCoupon, StoreCouponDocument } from './entities/store-coupon.entity';
import { StoreCustomer, StoreCustomerDocument } from './entities/store-customer.entity';
import { StoreOrder, StoreOrderDocument } from './entities/store-order.entity';
import { StorePriceSheet, StorePriceSheetDocument } from './entities/store-price-sheet.entity';
import { StoreProduct, StoreProductDocument } from './entities/store-product.entity';
import { StoreSetting, StoreSettingDocument } from './entities/store-setting.entity';
import { StoreShipping, StoreShippingDocument } from './entities/store-shipping.entity';
import { StoreTax, StoreTaxDocument } from './entities/store-tax.entity';
import { Collection, CollectionDocument } from '../collections/entities/collection.entity';
import { StoreDefaultProductService } from './store-default-product.service';
import { User, UserDocument } from '../user/entities/user.entity';
import { paypalAccessToken, type PayPalConfig } from '../lib/paypal';

@Injectable()
export class StoreService {
  constructor(
    @InjectModel(StorePriceSheet.name)
    private readonly priceSheetModel: Model<StorePriceSheetDocument>,
    @InjectModel(StoreProduct.name)
    private readonly productModel: Model<StoreProductDocument>,
    @InjectModel(StoreOrder.name)
    private readonly orderModel: Model<StoreOrderDocument>,
    @InjectModel(StoreCustomer.name)
    private readonly customerModel: Model<StoreCustomerDocument>,
    @InjectModel(StoreCoupon.name)
    private readonly couponModel: Model<StoreCouponDocument>,
    @InjectModel(StoreTax.name)
    private readonly taxModel: Model<StoreTaxDocument>,
    @InjectModel(StoreShipping.name)
    private readonly shippingModel: Model<StoreShippingDocument>,
    @InjectModel(StoreSetting.name)
    private readonly settingModel: Model<StoreSettingDocument>,
    @InjectModel(Collection.name)
    private readonly collectionModel: Model<CollectionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly defaultProducts: StoreDefaultProductService,
  ) {}

  async dashboard(userId: string) {
    const [orders, customers, products, coupons] = await Promise.all([
      this.orderModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      this.customerModel.countDocuments({ userId }),
      this.productModel.countDocuments({ userId }),
      this.couponModel.countDocuments({ userId }),
    ]);
    const paidOrders = orders.filter((order) => order.paymentStatus === 'paid' && order.status !== 'cancelled');
    const revenue = paidOrders.reduce((sum, order) => sum + (order.total ?? 0), 0);
    const pending = orders.filter((order) => ['pending', 'processing'].includes(order.status)).length;
    const statusCounts = orders.reduce<Record<string, number>>((acc, order) => {
      acc[order.status] = (acc[order.status] ?? 0) + 1;
      return acc;
    }, {});

    return {
      revenue,
      orderCount: orders.length,
      customerCount: customers,
      productCount: products,
      couponCount: coupons,
      pending,
      averageOrderValue: paidOrders.length ? revenue / paidOrders.length : 0,
      statusCounts,
      recentOrders: orders.slice(0, 6),
    };
  }

  async getSettings(userId: string) {
    const settings = await this.settingModel.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          globalStatus: false,
          currency: 'EUR',
          orderDelay: '6 Hours',
          maintainMarkup: true,
          roundPricesUpTo: '.00',
          paymentMethods: {
            stripe: { enabled: false, publishableKey: '', secretKey: '', accountLink: '' },
            paypal: { enabled: false, environment: 'sandbox', clientId: '', clientSecret: '', webhookId: '' },
          },
          links: [],
          giftCardSharingEmail: '',
          termsOfSale: '',
          digitalImageLicense: '',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return this.hideStripeSecret(settings.toObject());
  }

  async updateSettings(userId: string, dto: any) {
    if (dto.globalStatus) await this.assertStoreAllowed(userId);
    const existing = await this.settingModel.findOne({ userId }).lean();
    const incomingStripe = dto.paymentMethods?.stripe ?? {};
    const stripe = {
      enabled: Boolean(incomingStripe.enabled),
      publishableKey: incomingStripe.publishableKey ?? existing?.paymentMethods?.stripe?.publishableKey ?? '',
      accountLink: incomingStripe.accountLink ?? existing?.paymentMethods?.stripe?.accountLink ?? '',
      secretKey: incomingStripe.secretKey && incomingStripe.secretKey !== '********'
        ? incomingStripe.secretKey
        : existing?.paymentMethods?.stripe?.secretKey ?? '',
    };
    const incomingPayPal = dto.paymentMethods?.paypal ?? {};
    const paypal = {
      enabled: Boolean(incomingPayPal.enabled),
      environment: incomingPayPal.environment === 'live' ? 'live' : 'sandbox',
      clientId: incomingPayPal.clientId ?? existing?.paymentMethods?.paypal?.clientId ?? '',
      clientSecret: incomingPayPal.clientSecret && incomingPayPal.clientSecret !== '********'
        ? incomingPayPal.clientSecret
        : existing?.paymentMethods?.paypal?.clientSecret ?? '',
      webhookId: incomingPayPal.webhookId ?? existing?.paymentMethods?.paypal?.webhookId ?? '',
    };
    const settings = await this.settingModel.findOneAndUpdate(
      { userId },
      {
        $set: {
          globalStatus: Boolean(dto.globalStatus),
          currency: 'EUR',
          orderDelay: dto.orderDelay ?? '6 Hours',
          maintainMarkup: Boolean(dto.maintainMarkup),
          roundPricesUpTo: dto.roundPricesUpTo ?? '.00',
          paymentMethods: { stripe, paypal },
          links: dto.links ?? [],
          giftCardSharingEmail: dto.giftCardSharingEmail ?? '',
          termsOfSale: dto.termsOfSale ?? '',
          digitalImageLicense: dto.digitalImageLicense ?? '',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return this.hideStripeSecret(settings.toObject());
  }

  async testPayPalConnection(userId: string) {
    const settings = await this.settingModel.findOne({ userId }).lean();
    const paypal = settings?.paymentMethods?.paypal;
    const config: PayPalConfig = {
      enabled: Boolean(paypal?.enabled),
      environment: paypal?.environment === 'live' ? 'live' : 'sandbox',
      clientId: String(paypal?.clientId ?? '').trim(),
      clientSecret: String(paypal?.clientSecret ?? '').trim(),
      webhookId: String(paypal?.webhookId ?? '').trim(),
    };
    if (!config.clientId || !config.clientSecret) {
      throw new BadRequestException('Save a PayPal Client ID and Client Secret first');
    }
    await paypalAccessToken(config);
    return { success: true, environment: config.environment, message: `PayPal ${config.environment} credentials are valid` };
  }

  async createStripePaymentIntent(userId: string, dto: any) {
    const settings = await this.settingModel.findOne({ userId }).lean();
    const stripeConfig = this.resolveStripeConfig(settings);
    if (!stripeConfig.enabled || !stripeConfig.secretKey || !stripeConfig.publishableKey) {
      throw new BadRequestException('Stripe is not configured');
    }
    const amount = Math.round(Number(dto.amount ?? 0) * 100);
    if (amount < 50) throw new BadRequestException('Payment amount is too low');
    const stripe = new Stripe(stripeConfig.secretKey);
    const intent = await stripe.paymentIntents.create({
      amount,
      currency: 'eur',
      automatic_payment_methods: { enabled: true },
      metadata: {
        ownerUserId: userId,
        orderId: dto.orderId ?? '',
      },
    });

    return {
      publishableKey: stripeConfig.publishableKey,
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      status: intent.status,
    };
  }

  async verifyStripePayment(userId: string, paymentIntentId: string) {
    const settings = await this.settingModel.findOne({ userId }).lean();
    const secretKey = this.resolveStripeConfig(settings).secretKey;
    if (!secretKey) throw new BadRequestException('Stripe is not configured');
    const stripe = new Stripe(secretKey);
    const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
    const success = intent.status === 'succeeded';
    return {
      paymentIntentId: intent.id,
      status: intent.status,
      success,
      amount: intent.amount / 100,
      currency: intent.currency.toUpperCase(),
    };
  }

  async findPriceSheets(userId: string, collectionId?: string) {
    const query = collectionId ? { userId, collectionIds: collectionId } : { userId };
    const sheets = await this.priceSheetModel.find(query).sort({ createdAt: -1 }).lean();
    const ids = sheets.map((sheet) => sheet._id.toString());
    const counts = await this.productModel.aggregate([
      { $match: { userId, priceSheetId: { $in: ids } } },
      { $group: { _id: '$priceSheetId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((item) => [item._id, item.count]));

    return sheets.map((sheet) => ({
      ...sheet,
      productCount: countMap.get(sheet._id.toString()) ?? 0,
      collectionCount: sheet.collectionIds?.length ?? 0,
    }));
  }

  async createPriceSheet(userId: string, dto: CreatePriceSheetDto) {
    if (typeof dto.name !== 'string' || !dto.name.trim() || dto.name.trim().length > 150) throw new BadRequestException('Enter a price sheet name (up to 150 characters)');
    const coverImage = this.validatePriceSheetCover(dto.coverImage);
    this.validatePriceSheetMinimum(dto.minimumOrderAmount);
    if (dto.isDefault) await this.priceSheetModel.updateMany({ userId }, { $set: { isDefault: false } });

    const fulfillment = dto.fulfillment === 'auto' ? 'auto' : 'self-fulfilled';
    const sheet = await this.priceSheetModel.create({
      userId,
      name: dto.name.trim(),
      coverImage,
      isDefault: Boolean(dto.isDefault),
      collectionIds: dto.collectionIds ?? [],
      minimumOrderAmount: dto.minimumOrderAmount ?? 0,
      fulfillment,
    });
    if (fulfillment === 'auto') {
      const defaults = await this.defaultProducts.listActiveData();
      await this.productModel.insertMany(
        defaults.map((item: any) => ({
          userId,
          priceSheetId: sheet._id.toString(),
          defaultTemplateSlug: item.slug,
          ...item,
        })),
      );
    }

    return sheet.toObject();
  }

  async findPriceSheet(userId: string, id: string) {
    const sheet = await this.priceSheetModel.findOne({ _id: id, userId }).lean();
    if (!sheet) throw new NotFoundException('Price sheet not found');
    const products = await this.productModel
      .find({ userId, priceSheetId: id })
      .sort({ type: 1, category: 1, createdAt: -1 })
      .lean();
    const freePrintEnabled = Boolean(await this.collectionModel.exists({
      userId,
      'settings.store.printRequestsEnabled': true,
      $or: [
        { 'settings.store.priceSheetId': id },
        { _id: { $in: sheet.collectionIds ?? [] } },
      ],
    }));

    return {
      ...sheet,
      freePrintEnabled,
      productCount: products.length,
      collectionCount: sheet.collectionIds?.length ?? 0,
      products,
    };
  }

  async publicStore(identifier: string) {
    const query: Record<string, string>[] = [{ slug: identifier }, { name: identifier }];
    if (identifier.match(/^[a-f\d]{24}$/i)) query.unshift({ _id: identifier });
    const collection = await this.collectionModel.findOne({ $or: query }).lean();
    if (!collection) throw new NotFoundException('Collection not found');

    const settings = await this.settingModel.findOne({ userId: collection.userId }).lean();
    const stripe = this.resolveStripeConfig(settings);
    const sheets = await this.priceSheetModel
      .find({ userId: collection.userId })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    const sheetIds = sheets.map((sheet) => sheet._id.toString());
    const products = sheetIds.length
      ? await this.productModel
          .find({ userId: collection.userId, priceSheetId: { $in: sheetIds } })
          .sort({ type: 1, category: 1, createdAt: -1 })
          .lean()
      : [];
    const [shipping, taxes, coupons] = await Promise.all([
      this.shippingModel.find({ userId: collection.userId, active: true }).sort({ createdAt: -1 }).lean(),
      this.taxModel.find({ userId: collection.userId, active: true }).sort({ createdAt: -1 }).lean(),
      this.couponModel
        .find({
          userId: collection.userId,
          active: true,
          $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: new Date() } }],
        })
        .select('code name discountType amount')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    return {
      collection: { _id: collection._id, name: collection.name, slug: collection.slug },
      store: {
        ...this.hideStripeSecret(settings ?? {}),
        canCheckout: Boolean(stripe.enabled && stripe.secretKey && stripe.publishableKey),
        checkoutMessage: this.stripeMissingMessage(stripe),
      },
      priceSheets: sheets,
      products,
      shipping,
      taxes,
      coupons,
    };
  }

  async publicCheckout(identifier: string, dto: any) {
    const query: Record<string, string>[] = [{ slug: identifier }, { name: identifier }];
    if (identifier.match(/^[a-f\d]{24}$/i)) query.unshift({ _id: identifier });
    const collection = await this.collectionModel.findOne({ $or: query }).lean();
    if (!collection) throw new NotFoundException('Collection not found');

    const settings = await this.settingModel.findOne({ userId: collection.userId }).lean();
    const items = Array.isArray(dto.items) ? dto.items : [];
    const productIds = items.map((item) => item.productId).filter(Boolean);
    const products = await this.productModel
      .find({ userId: collection.userId, _id: { $in: productIds } })
      .lean();
    const productMap = new Map(products.map((product) => [product._id.toString(), product]));
    const orderItems = items
      .map((item) => {
        const product = productMap.get(item.productId);
        if (!product) return null;
        const quantity = Math.max(1, Number(item.quantity ?? 1));
        if (product.variants?.length && !item.variantId) {
          throw new BadRequestException('Product variation is required');
        }
        const variant = product.variants?.find((entry: any) => entry.id === item.variantId && !entry.hidden);
        if (product.variants?.length && !variant) {
          throw new BadRequestException('Product variation is not available');
        }
        const unitPrice = variant ? Number(variant.price ?? 0) : Number(product.price ?? 0);
        return {
          productId: product._id.toString(),
          name: product.name,
          type: product.type,
          exemptFromSalesTax: product.exemptFromSalesTax,
          variantId: variant?.id ?? item.variantId,
          variantLabel: variant?.label ?? item.variantLabel ?? '',
          options: variant?.options ?? item.options,
          quantity,
          unitPrice,
          total: quantity * unitPrice,
        };
      })
      .filter(Boolean) as any[];
    if (!orderItems.length) throw new BadRequestException('Cart is empty');

    const rawCustomer = dto.customer ?? {};
    const customer = {
      ...rawCustomer,
      address: {
        ...(rawCustomer.address ?? {}),
        country: rawCustomer.country ?? rawCustomer.address?.country ?? '',
      },
    };
    if (!customer.email?.trim()) throw new BadRequestException('Email is required');
    if (!String(customer.address.country).trim()) throw new BadRequestException('Billing country is required');
    const subtotal = orderItems.reduce((sum, item) => sum + item.total, 0);
    const shippingMethod = dto.shippingMethodId
      ? await this.shippingModel.findOne({ _id: dto.shippingMethodId, userId: collection.userId, active: true }).lean()
      : null;
    const shipping = Number(shippingMethod?.price ?? 0);
    const couponCode = String(dto.couponCode ?? '').trim().toUpperCase();
    const coupon = couponCode
      ? await this.couponModel.findOne({
          userId: collection.userId,
          code: couponCode,
          active: true,
          $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: new Date() } }],
        })
      : null;
    const discount = coupon
      ? coupon.discountType === 'percent'
        ? Math.min(subtotal, (subtotal * Number(coupon.amount ?? 0)) / 100)
        : Math.min(subtotal, Number(coupon.amount ?? 0))
      : 0;
    const tax = await this.resolveTax(collection.userId, orderItems, subtotal, shipping, customer.address, discount, settings?.currency ?? 'EUR');
    const total = Math.max(0, subtotal + tax + shipping - discount);
    const stripeConfig = this.resolveStripeConfig(settings);
    if (!stripeConfig.enabled || !stripeConfig.secretKey || !stripeConfig.publishableKey) {
      throw new BadRequestException(this.stripeMissingMessage(stripeConfig));
    }

    const order = await this.createOrder(collection.userId, {
      customer,
      items: orderItems,
      subtotal,
      tax,
      shipping,
      shippingMethodId: shippingMethod?._id?.toString(),
      shippingMethodName: shippingMethod?.name ?? '',
      shippingNote: shippingMethod?.region ?? '',
      discount,
      total,
      paymentStatus: 'unpaid',
      status: 'pending',
    });

    const stripe = new Stripe(stripeConfig.secretKey);
    const currency = 'eur';
    const stripeCoupon = discount > 0
      ? await stripe.coupons.create(
          {
            amount_off: this.stripeAmount(discount, currency),
            currency,
            duration: 'once',
            name: couponCode || 'Discount',
          },
        )
      : null;
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: orderItems.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency,
          unit_amount: this.stripeAmount(item.unitPrice, currency),
          product_data: {
            name: item.variantLabel ? `${item.name} - ${item.variantLabel}` : item.name,
          },
        },
      })).concat([
        ...(shipping > 0
          ? [{
              quantity: 1,
              price_data: {
                currency,
                unit_amount: this.stripeAmount(shipping, currency),
                product_data: { name: shippingMethod?.name ?? 'Shipping' },
              },
            }]
          : []),
        ...(tax > 0
          ? [{
              quantity: 1,
              price_data: {
                currency,
                unit_amount: this.stripeAmount(tax, currency),
                product_data: { name: 'Tax' },
              },
            }]
          : []),
      ]),
      discounts: stripeCoupon ? [{ coupon: stripeCoupon.id }] : undefined,
      customer_email: customer.email,
      payment_intent_data: {
        receipt_email: customer.email,
      },
      success_url:
        dto.successUrl ||
        `${process.env.FRONTEND_URL ?? 'https://gallerista.app'}/store/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:
        dto.cancelUrl ||
        `${process.env.FRONTEND_URL ?? 'https://gallerista.app'}/store/cancel`,
      metadata: {
        orderId: order._id?.toString(),
        ownerUserId: collection.userId,
        couponId: coupon?._id?.toString() ?? '',
      },
    });

    return {
      order,
      paymentUnavailable: false,
      checkoutUrl: session.url,
      sessionId: session.id,
    };
  }

  async publicCheckoutSession(sessionId: string) {
    const settings = await this.settingModel.findOne({ 'paymentMethods.stripe.enabled': true }).lean();
    const stripeConfig = this.resolveStripeConfig(settings);
    if (!stripeConfig.secretKey) throw new BadRequestException('Stripe secret key is missing.');
    const stripe = new Stripe(stripeConfig.secretKey);
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId = session.metadata?.orderId;
    if (orderId && session.payment_status === 'paid') {
      await this.orderModel.updateOne(
        { _id: orderId },
        { $set: { paymentStatus: 'paid', status: 'processing' } },
      );
      if (session.metadata?.couponId) {
        await this.couponModel.updateOne(
          { _id: session.metadata.couponId },
          { $inc: { usageCount: 1 } },
        );
      }
    }
    return {
      sessionId: session.id,
      paymentStatus: session.payment_status,
      status: session.status,
      orderId,
      success: session.payment_status === 'paid',
    };
  }

  async updatePriceSheet(userId: string, id: string, dto: UpdatePriceSheetDto) {
    const sheet = await this.priceSheetModel.findOne({ _id: id, userId });
    if (!sheet) throw new NotFoundException('Price sheet not found');
    this.validatePriceSheetMinimum(dto.minimumOrderAmount);
    const coverImage = dto.coverImage === undefined ? undefined : this.validatePriceSheetCover(dto.coverImage);
    if (dto.name !== undefined) {
      if (typeof dto.name !== 'string' || !dto.name.trim() || dto.name.trim().length > 150) throw new BadRequestException('Enter a price sheet name (up to 150 characters)');
      sheet.name = dto.name.trim();
    }
    if (coverImage !== undefined) sheet.coverImage = coverImage;
    if (dto.isDefault) await this.priceSheetModel.updateMany({ userId, _id: { $ne: id } }, { $set: { isDefault: false } });
    if (dto.isDefault !== undefined) sheet.isDefault = dto.isDefault;
    if (dto.collectionIds !== undefined) sheet.collectionIds = dto.collectionIds;
    if (dto.minimumOrderAmount !== undefined) sheet.minimumOrderAmount = dto.minimumOrderAmount;
    if (dto.fulfillment !== undefined) sheet.fulfillment = dto.fulfillment;
    if (dto.freePrintSizes !== undefined) sheet.freePrintSizes = dto.freePrintSizes.map((value) => value.trim()).filter(Boolean);
    if (dto.freePrintPapers !== undefined) sheet.freePrintPapers = dto.freePrintPapers.map((value) => value.trim()).filter(Boolean);
    await sheet.save();
    return sheet.toObject();
  }

  private validatePriceSheetMinimum(value?: number) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new BadRequestException('Minimum order must be a nonnegative amount');
  }

  private validatePriceSheetCover(value?: string) {
    if (value === undefined || value === '') return '';
    if (typeof value !== 'string' || value.length > 4096) throw new BadRequestException('Invalid cover image URL');
    if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return value;
    try {
      const url = new URL(value);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return value;
    } catch {}
    throw new BadRequestException('Invalid cover image URL');
  }

  async priceSheetGalleries(userId: string, id: string, rawPage?: string, rawSearch?: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Price sheet not found');
    await this.assertPriceSheet(userId, id);
    const pageSize = 12;
    const requested = Math.max(1, Math.min(1_000_000, Math.floor(Number(rawPage) || 1)));
    const search = String(rawSearch ?? '').trim().slice(0, 120);
    const query: any = { userId };
    if (search) query.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const total = await this.collectionModel.countDocuments(query);
    const page = Math.min(requested, Math.max(1, Math.ceil(total / pageSize)));
    const rows = await this.collectionModel.find(query).select('_id name status coverImage settings.store.priceSheetId settings.store.priceSheet settings.store.enabled settings.store.storeStatus').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean();
    const pageIds = rows.map(row => String(row._id));
    const explicitIds = rows.map(row => explicitCollectionSheet((row.settings as any)?.store ?? {}).id).filter(value => Types.ObjectId.isValid(value));
    const sheets = await this.priceSheetModel.find({ userId, $or: [{ collectionIds: { $in: pageIds } }, { _id: { $in: explicitIds } }] }).select('_id name collectionIds isDefault createdAt').sort({ isDefault: -1, createdAt: -1 }).lean();
    const byId = new Map(sheets.map(sheet => [String(sheet._id), sheet]));
    const legacy = new Map<string, typeof sheets[number]>();
    const pageIdSet = new Set(pageIds);
    for (const sheet of sheets) for (const collectionId of sheet.collectionIds ?? []) if (pageIdSet.has(collectionId) && !legacy.has(collectionId)) legacy.set(collectionId, sheet);
    return {
      page, pageSize, total,
      items: rows.map(row => {
        const raw = (row.settings as any)?.store ?? {};
        const assignment = explicitCollectionSheet(raw);
        const current = assignment.present ? byId.get(assignment.id) : legacy.get(String(row._id));
        return { _id: String(row._id), name: row.name, status: row.status, coverImage: row.coverImage, currentSheetId: current ? String(current._id) : '', currentSheetName: current?.name || '', storeEnabled: Boolean(raw.enabled || raw.storeStatus) };
      }),
    };
  }

  async assignPriceSheet(userId: string, id: string, dto: AssignPriceSheetDto) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Price sheet not found');
    await this.assertPriceSheet(userId, id);
    if (!Array.isArray(dto.collectionIds) || !dto.collectionIds.length || dto.collectionIds.length > 1000 || dto.collectionIds.some(value => typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value))) throw new BadRequestException('Select between 1 and 1000 valid galleries');
    const ids = [...new Set(dto.collectionIds.map(value => value.toLowerCase()))];
    const selected = { userId, _id: { $in: ids } };
    if (await this.collectionModel.countDocuments(selected) !== ids.length) throw new BadRequestException('One or more selected galleries are no longer available');
    if (dto.activateStore === true) {
      const owner = await this.userModel.findById(userId).select('planFeatures').lean();
      if (!owner?.planFeatures?.store) throw new BadRequestException('Store is not included in your current plan');
      if (!owner.planFeatures.multipleGalleryStores) {
        const other = await this.collectionModel.exists({ userId, _id: { $nin: ids }, $or: [{ 'settings.store.enabled': true }, { 'settings.store.storeStatus': true }] });
        if (ids.length > 1 || other) throw new BadRequestException('Your plan allows one active gallery store. Turn off activation to assign pricing only, or upgrade.');
      }
    }
    const set: Record<string, unknown> = { 'settings.store.priceSheetId': id };
    // Launching a store must expose a way to shop, even when a preset hides it.
    // Reassigning the sheet of an already active gallery keeps its visibility settings.
    const wasActive = {
      $or: [
        { $eq: ['$settings.store.enabled', true] },
        { $eq: ['$settings.store.storeStatus', true] },
      ],
    };
    const result = dto.activateStore === true
      ? await this.collectionModel.updateMany(selected, [{ $set: {
          ...set,
          'settings.store.enabled': true,
          'settings.store.storeStatus': true,
          'settings.store.showPrintStoreNav': {
            $ifNull: [{ $cond: [wasActive, '$settings.store.showPrintStoreNav', true] }, true],
          },
          'settings.store.showBuyPhotoButton': {
            $ifNull: [{ $cond: [wasActive, '$settings.store.showBuyPhotoButton', true] }, true],
          },
        } }], { updatePipeline: true })
      : await this.collectionModel.updateMany(selected, { $set: set });
    if (result.matchedCount !== ids.length) throw new BadRequestException('Gallery selection changed. Refresh and try again.');
    await this.priceSheetModel.updateOne({ _id: id, userId }, { $addToSet: { collectionIds: { $each: ids } } });
    await this.priceSheetModel.updateMany({ userId, _id: { $ne: id }, collectionIds: { $in: ids } }, { $pull: { collectionIds: { $in: ids } } });
    return { assigned: ids.length };
  }

  async removePriceSheet(userId: string, id: string) {
    const sheet = await this.priceSheetModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!sheet) throw new NotFoundException('Price sheet not found');
    await this.productModel.deleteMany({ userId, priceSheetId: id });
    await this.collectionModel.updateMany({ userId, $or: [
      { 'settings.store.priceSheetId': id },
      { 'settings.store.priceSheetId': { $exists: false }, 'settings.store.priceSheet': id },
    ] }, { $set: { 'settings.store.priceSheetId': '' } });
    return sheet;
  }

  async createProduct(userId: string, priceSheetId: string, dto: CreateStoreProductDto) {
    await this.assertPriceSheet(userId, priceSheetId);
    if (!dto.name?.trim()) throw new BadRequestException('Product name is required');

    const productId = new Types.ObjectId();
    const product = await this.productModel.create({
      _id: productId,
      userId,
      priceSheetId,
      ...dto,
      slug: `product-${productId}`,
      name: dto.name.trim(),
      description: dto.description ?? '',
      price: dto.price ?? 0,
      extraShipping: dto.extraShipping ?? 0,
      category: dto.type === 'digital-download'
        ? 'Digital Downloads'
        : dto.type === 'package' ? 'Packages' : dto.category?.trim() || 'Prints',
      images: [],
      previewImages: [],
      ...productImagePatch(dto),
      downloadType: dto.type === 'digital-download' ? dto.downloadType ?? 'single-photo' : undefined,
      downloadSize: dto.type === 'digital-download' ? dto.downloadSize ?? 'High Resolution Original (Full res)' : undefined,
      options: normalizeProductOptions(dto.options ?? [], dto.variants ?? []),
      variants: dto.variants ?? [],
      noImageRequired: Boolean(dto.noImageRequired),
      exemptFromSalesTax: Boolean(dto.exemptFromSalesTax),
      limitOnePerCheckout: Boolean(dto.limitOnePerCheckout),
      allowBulkPurchase: Boolean(dto.allowBulkPurchase),
      packageItems: Array.isArray(dto.packageItems) ? dto.packageItems : [],
      estimatedCost: Number(dto.estimatedCost ?? 0),
      labCost: Number(dto.labCost ?? 0),
      singleImageRestriction: Boolean(dto.singleImageRestriction),
    });

    return product.toObject();
  }

  async updateProduct(userId: string, priceSheetId: string, productId: string, dto: UpdateStoreProductDto) {
    await this.assertPriceSheet(userId, priceSheetId);
    const product = await this.productModel.findOne({ _id: productId, userId, priceSheetId });
    if (!product) throw new NotFoundException('Product not found');
    if (dto.name !== undefined && !dto.name?.trim()) throw new BadRequestException('Product name is required');
    const options = dto.options !== undefined || dto.variants !== undefined
      ? normalizeProductOptions(dto.options ?? product.options ?? [], dto.variants ?? product.variants ?? [])
      : undefined;
    const { images, previewImages, ...productPatch } = dto;
    Object.assign(product, productPatch, productImagePatch({ images, previewImages }));
    if (options !== undefined) product.options = options;
    if (dto.name !== undefined) product.name = dto.name.trim();
    if (!product.slug) product.slug = `product-${product._id}`;
    if (dto.type === 'digital-download' && !product.downloadSize) {
      product.downloadSize = 'High Resolution Original (Full res)';
    }
    if (dto.type === 'digital-download') product.category = 'Digital Downloads';
    if (dto.type === 'package') product.category = 'Packages';
    if (product.type === 'self-fulfilled' && dto.category !== undefined) product.category = dto.category?.trim() || 'Prints';
    await product.save();
    return product.toObject();
  }

  async removeProduct(userId: string, priceSheetId: string, productId: string) {
    const product = await this.productModel.findOneAndDelete({ _id: productId, userId, priceSheetId }).lean();
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async findOrders(userId: string, collectionId?: string) {
    await this.deleteExpiredUnpaidOrders(userId);
    return this.orderModel.find({ userId, ...(collectionId ? { collectionId } : {}) }).select('+sellerNote').sort({ createdAt: -1 }).lean();
  }

  async createOrder(userId: string, dto: any) {
    const note = normalizeOrderNote(dto.note);
    const sellerNote = normalizeOrderNote(dto.sellerNote);
    const customer = await this.upsertCustomerFromOrder(userId, dto.customer ?? {});
    if (!customer) throw new BadRequestException('Customer is required');
    const items = await Promise.all((dto.items ?? []).map(async (item) => {
      const quantity = Number(item.quantity ?? 1);
      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const product = item.productId
        ? await this.productModel.findOne({ _id: item.productId, userId }).lean()
        : null;
      if (product?.variants?.length && !item.variantId) {
        throw new BadRequestException('Product variation is required');
      }
      const variant = product?.variants?.find((entry: any) => entry.id === item.variantId && !entry.hidden);
      if (product?.variants?.length && !variant) {
        throw new BadRequestException('Product variation is not available');
      }
      const resolvedUnitPrice = variant ? Number(variant.price ?? 0) : unitPrice;
      return {
        productId: item.productId,
        name: item.name ?? product?.name ?? 'Product',
        type: item.type ?? product?.type ?? 'self-fulfilled',
        exemptFromSalesTax: product?.exemptFromSalesTax ?? false,
        variantId: variant?.id ?? item.variantId,
        variantLabel: variant?.label ?? item.variantLabel ?? '',
        options: variant?.options ?? item.options,
        quantity,
        unitPrice: resolvedUnitPrice,
        total: quantity * resolvedUnitPrice,
      };
    }));
    const shippingMethod = dto.shippingMethodId
      ? await this.shippingModel.findOne({ _id: dto.shippingMethodId, userId }).lean()
      : null;
    const extraShipping = await this.resolveExtraShipping(userId, items);
    const subtotal = Number(dto.subtotal ?? items.reduce((sum, item) => sum + item.total, 0));
    const shipping =
      dto.shipping !== undefined
        ? Number(dto.shipping)
        : Number(shippingMethod?.price ?? extraShipping ?? 0);
    const discount = Number(dto.discount ?? 0);
    const tax =
      dto.tax !== undefined
        ? Number(dto.tax)
        : await this.resolveTax(userId, items, subtotal, shipping, customer.address, discount, dto.currency ?? 'EUR');
    const total = Number(dto.total ?? Math.max(0, subtotal + tax + shipping - discount));
    const order = await this.orderModel.create({
      userId,
      orderNumber: dto.orderNumber || `ORD-${Date.now()}`,
      customerId: customer._id.toString(),
      customer: {
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        address: customer.address,
      },
      items,
      subtotal,
      tax,
      shipping,
      shippingMethodId: shippingMethod?._id?.toString() ?? dto.shippingMethodId,
      shippingMethodName: shippingMethod?.name ?? dto.shippingMethodName ?? '',
      shippingNote: dto.shippingNote ?? shippingMethod?.region ?? '',
      discount,
      total,
      status: dto.status ?? 'pending',
      paymentStatus: dto.paymentStatus ?? 'paid',
      trackingNumber: dto.trackingNumber ?? '',
      trackingUrl: dto.trackingUrl ?? '',
      note,
      sellerNote,
    });
    await this.recalculateCustomer(userId, customer.email);
    return order.toObject();
  }

  async updateOrder(userId: string, id: string, dto: any) {
    const order = await this.orderModel.findOne({ _id: id, userId });
    if (!order) throw new NotFoundException('Order not found');
    // Only these owner-editable fields are accepted. Buyer notes are not editable here.
    if (dto.sellerNote !== undefined) order.sellerNote = normalizeOrderNote(dto.sellerNote);
    if (dto.trackingNumber !== undefined) {
      if (typeof dto.trackingNumber !== 'string' || dto.trackingNumber.length > 200) throw new BadRequestException('Invalid tracking number');
      order.trackingNumber = dto.trackingNumber.trim();
    }
    if (dto.trackingUrl !== undefined) {
      if (typeof dto.trackingUrl !== 'string' || dto.trackingUrl.length > 1500) throw new BadRequestException('Invalid tracking URL');
      const value = dto.trackingUrl.trim();
      if (value) {
        let parsed: URL;
        try { parsed = new URL(value); } catch { throw new BadRequestException('Invalid tracking URL'); }
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new BadRequestException('Invalid tracking URL');
      }
      order.trackingUrl = value;
    }
    if (dto.status !== undefined) {
      if (!['pending', 'processing', 'fulfilled', 'shipped', 'delivered', 'cancelled'].includes(dto.status)) throw new BadRequestException('Invalid order status');
      if (order.status !== dto.status) {
        if (dto.status === 'cancelled' && !order.customerCancelledAt) {
          order.customerCancelledAt = new Date();
          order.customerTrackingEnabled = true;
        }
        if (dto.status === 'delivered' && !order.customerDeliveredAt) {
          order.customerDeliveredAt = new Date();
          order.customerTrackingEnabled = true;
        }
        order.status = dto.status;
      }
    }
    await order.save();
    if (order.customer?.email) await this.recalculateCustomer(userId, order.customer.email);
    return order.toObject();
  }

  async removeOrder(userId: string, id: string) {
    const order = await this.orderModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!order) throw new NotFoundException('Order not found');
    if (order.customer?.email) await this.recalculateCustomer(userId, order.customer.email);
    return order;
  }

  async findCustomers(userId: string) {
    return this.customerModel.find({ userId }).sort({ totalSpent: -1, createdAt: -1 }).lean();
  }

  async createCustomer(userId: string, dto: any) {
    if (!dto.email?.trim()) throw new BadRequestException('Customer email is required');
    const customer = await this.customerModel.findOneAndUpdate(
      { userId, email: dto.email.toLowerCase().trim() },
      {
        $set: {
          name: dto.name?.trim() || dto.email,
          phone: dto.phone ?? '',
          address: dto.address ?? {},
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return customer.toObject();
  }

  async updateCustomer(userId: string, id: string, dto: any) {
    const customer = await this.customerModel.findOneAndUpdate(
      { _id: id, userId },
      { $set: dto },
      { returnDocument: 'after' },
    ).lean();
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async findCoupons(userId: string) {
    return this.couponModel.find({ userId }).sort({ createdAt: -1 }).lean();
  }

  async saveCoupon(userId: string, dto: any) {
    if (!dto.code?.trim()) throw new BadRequestException('Coupon code is required');
    const coupon = await this.couponModel.findOneAndUpdate(
      { userId, code: dto.code.toUpperCase().trim() },
      {
        $set: {
          name: dto.name?.trim() || dto.code.toUpperCase().trim(),
          discountType: dto.discountType ?? 'percent',
          amount: Number(dto.amount ?? 0),
          active: dto.active ?? true,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return coupon.toObject();
  }

  async deleteCoupon(userId: string, id: string) {
    const coupon = await this.couponModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!coupon) throw new NotFoundException('Coupon not found');
    return coupon;
  }

  async findTaxes(userId: string) {
    return this.taxModel.find({ userId }).sort({ createdAt: -1 }).lean();
  }

  async saveTax(userId: string, dto: any) {
    const region = typeof dto.region === 'string' ? dto.region.trim() : '';
    const rate = Number(dto.rate);
    if (!region) throw new BadRequestException('Choose a country for this tax rate');
    if (dto.rate === '' || dto.rate == null || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new BadRequestException('Tax rate must be between 0 and 100');
    }
    const payload = {
      name: typeof dto.name === 'string' && dto.name.trim() ? dto.name.trim() : `${region} Tax`,
      region,
      rate,
      applyShipping: dto.applyShipping ?? true,
      applyDigitalDownloads: dto.applyDigitalDownloads ?? true,
      active: dto.active ?? true,
    };
    const tax = dto._id
      ? await this.taxModel.findOneAndUpdate({ _id: dto._id, userId }, { $set: payload }, { returnDocument: 'after' })
      : await this.taxModel.create({
          userId,
          ...payload,
        });
    if (!tax) throw new NotFoundException('Tax rate not found');
    return tax.toObject();
  }

  async deleteTax(userId: string, id: string) {
    const tax = await this.taxModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!tax) throw new NotFoundException('Tax rate not found');
    return tax;
  }

  async findShipping(userId: string) {
    return this.shippingModel.find({ userId }).sort({ createdAt: -1 }).lean();
  }

  async saveShipping(userId: string, dto: any) {
    const { _id, ...payload } = dto;
    const shipping = dto._id
      ? await this.shippingModel.findOneAndUpdate({ _id: dto._id, userId }, { $set: payload }, { returnDocument: 'after' })
      : await this.shippingModel.create({
          userId,
          name: dto.name?.trim() || 'Standard Shipping',
          region: dto.region ?? '',
          shipInternational: Boolean(dto.shipInternational),
          price: Number(dto.price ?? 0),
          freeOver: Number(dto.freeOver ?? 0),
          active: dto.active ?? true,
        });
    if (!shipping) throw new NotFoundException('Shipping rate not found');
    return shipping.toObject();
  }

  async deleteShipping(userId: string, id: string) {
    const shipping = await this.shippingModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!shipping) throw new NotFoundException('Shipping rate not found');
    return shipping;
  }

  private async assertPriceSheet(userId: string, priceSheetId: string) {
    const sheet = await this.priceSheetModel.exists({ _id: priceSheetId, userId });
    if (!sheet) throw new NotFoundException('Price sheet not found');
  }

  private async upsertCustomerFromOrder(userId: string, customer: any) {
    const email = customer.email?.toLowerCase().trim();
    if (!email) throw new BadRequestException('Customer email is required');
    return this.customerModel.findOneAndUpdate(
      { userId, email },
      {
        $set: {
          name: customer.name?.trim() || email,
          phone: customer.phone ?? '',
          address: customer.address ?? {},
          lastOrderAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }

  private async recalculateCustomer(userId: string, email: string) {
    const orders = await this.orderModel.find({ userId, 'customer.email': email }).lean();
    const paidOrders = orders.filter((order) => order.paymentStatus === 'paid' && order.status !== 'cancelled');
    await this.customerModel.updateOne(
      { userId, email },
      {
        $set: {
          orderCount: orders.length,
          totalSpent: paidOrders.reduce((sum, order) => sum + (order.total ?? 0), 0),
          lastOrderAt: (orders[0] as any)?.createdAt,
        },
      },
    );
  }

  private async resolveExtraShipping(
    userId: string,
    items: { productId?: string; quantity: number }[],
  ) {
    const productIds = items
      .map((item) => item.productId)
      .filter((id): id is string => Boolean(id));
    if (!productIds.length) return 0;
    const products = await this.productModel
      .find({ userId, _id: { $in: productIds } })
      .select('_id extraShipping')
      .lean();
    const shippingMap = new Map(
      products.map((product) => [product._id.toString(), product.extraShipping ?? 0]),
    );
    return items.reduce(
      (sum, item) => sum + (item.productId ? shippingMap.get(item.productId) ?? 0 : 0) * item.quantity,
      0,
    );
  }

  private async deleteExpiredUnpaidOrders(userId: string) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    await this.orderModel.deleteMany({
      userId,
      paymentStatus: 'unpaid',
      status: 'pending',
      customerCancelledAt: { $exists: false },
      customerDeliveredAt: { $exists: false },
      createdAt: { $lt: cutoff },
    });
  }

  private async resolveTax(
    userId: string,
    items: { type: string; total: number; exemptFromSalesTax?: boolean }[],
    subtotal: number,
    shipping: number,
    address?: Record<string, unknown>,
    discount = 0,
    currency = 'EUR',
  ) {
    const rules = await this.taxModel
      .find({ userId, active: true })
      .sort({ createdAt: -1 })
      .lean();
    return calculateStoreTax({ rules, country: address?.country, items, subtotal, shipping, discount, currency }).tax;
  }

  private hideStripeSecret(settings: any) {
    const stripe = settings.paymentMethods?.stripe ?? {};
    const paypal = settings.paymentMethods?.paypal ?? {};
    return {
      ...settings,
      paymentMethods: {
        stripe: {
          ...stripe,
          secretKey: '',
          hasSecretKey: Boolean(stripe.secretKey),
        },
        paypal: {
          ...paypal,
          clientSecret: '',
          hasClientSecret: Boolean(paypal.clientSecret),
        },
      },
    };
  }

  private resolveStripeConfig(settings: any) {
    const stripe = settings?.paymentMethods?.stripe ?? {};
    return {
      enabled: Boolean(stripe.enabled || process.env.STRIPE_ENABLED === 'true'),
      publishableKey:
        stripe.publishableKey ||
        process.env.STRIPE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
        '',
      secretKey:
        stripe.secretKey ||
        process.env.STRIPE_SECRET_KEY ||
        process.env.STRIPE_SK ||
        '',
    };
  }

  private stripeMissingMessage(stripe: { enabled: boolean; publishableKey?: string; secretKey?: string }) {
    if (!stripe.enabled) return 'Stripe is turned off.';
    if (!stripe.publishableKey) return 'Stripe publishable key is missing.';
    if (!stripe.secretKey) return 'Stripe secret key is missing.';
    return 'No payment method active at this moment.';
  }

  private stripeAmount(value: number, currency: string) {
    const zeroDecimal = new Set([
      'bif',
      'clp',
      'djf',
      'gnf',
      'jpy',
      'kmf',
      'krw',
      'mga',
      'pyg',
      'rwf',
      'ugx',
      'vnd',
      'vuv',
      'xaf',
      'xof',
      'xpf',
    ]);
    const amount = Number(value ?? 0);
    return Math.max(1, Math.round(amount * (zeroDecimal.has(currency) ? 1 : 100)));
  }

  private async assertStoreAllowed(userId: string) {
    const user = await this.userModel.findById(userId).select('planFeatures').lean();
    if (!user?.planFeatures?.store) {
      throw new BadRequestException('Current plan does not allow Store.');
    }
  }
}
