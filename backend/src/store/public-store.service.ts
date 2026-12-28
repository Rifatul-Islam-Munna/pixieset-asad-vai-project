import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CollectionImage, CollectionImageDocument } from 'src/collections/entities/collection-image.entity';
import { StoreCatalogService } from './store-catalog.service';
import { StorePricingService } from './store-pricing.service';
import { StoreOrderCreateService } from './store-order-create.service';
import { StorePaymentVerifyService } from './store-payment-verify.service';

@Injectable()
export class PublicStoreService {
  constructor(
    private readonly catalog: StoreCatalogService,
    private readonly pricing: StorePricingService,
    private readonly orders: StoreOrderCreateService,
    private readonly payments: StorePaymentVerifyService,
    @InjectModel(CollectionImage.name)
    private readonly imageModel: Model<CollectionImageDocument>,
  ) {}

  async getStore(identifier: string, siteSlug?: string, catalogOnly = false, logView = true) {
    const data = await this.catalog.getPublicStore(identifier, logView, siteSlug);
    // Native galleries already have an access-checked, paginated photo API.
    // Do not query or transfer every collection image just to open a catalog.
    if (catalogOnly) return { ...data, collection: { ...data.collection, images: [] } };
    const images = await this.imageModel
      .find({ collectionId: String(data.collection._id) })
      .sort({ order: 1, createdAt: 1 })
      .select('_id setId url thumbnailUrl blurDataUrl originalName metadata order')
      .lean();
    return {
      ...data,
      collection: {
        ...data.collection,
        images,
      },
    };
  }

  getProduct(identifier: string, slug: string, siteSlug?: string) {
    return this.catalog.getPublicProduct(identifier, slug, siteSlug);
  }

  async getCartPrice(identifier: string, body: any, siteSlug?: string) {
    const priced = await this.pricing.price(identifier, body, siteSlug);
    const { resolved: _privateOwnerConfiguration, ...publicTotals } = priced;
    return publicTotals;
  }

  createCheckout(identifier: string, body: any, siteSlug?: string) {
    return this.orders.checkout(identifier, body, siteSlug);
  }

  getCheckoutResult(sessionId: string) {
    return this.payments.checkoutSession(sessionId);
  }

  capturePayPalCheckout(orderId: string) {
    return this.payments.capturePayPalCheckout(orderId);
  }

  handlePayPalWebhook(headers: any, event: any, rawBody?: Buffer) {
    return this.payments.handlePayPalWebhook(headers, event, rawBody);
  }
  makePublicIntent(identifier: string, body: any, siteSlug?: string) {
    return this.payments.createPublicIntent(identifier, body, siteSlug);
  }

  checkPublicIntent(identifier: string, intentId: string, siteSlug?: string) {
    return this.payments.verifyPublicIntent(identifier, intentId, siteSlug);
  }

  makeOwnerIntent(userId: string, body: any) {
    return this.payments.createOwnerIntent(userId, body);
  }

  checkOwnerIntent(userId: string, intentId: string) {
    return this.payments.verifyOwnerIntent(userId, intentId);
  }

  saveActivity(identifier: string, body: any, siteSlug?: string) {
    return this.catalog.recordPublicActivity(identifier, body, siteSlug);
  }

  getActivity(userId: string, collectionId: string) {
    return this.catalog.listActivity(userId, collectionId);
  }

  addDefaults(userId: string, priceSheetId: string, replace = false) {
    return this.catalog.seedDefaults(userId, priceSheetId, replace);
  }
}
