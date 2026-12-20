import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Collection, CollectionDocument } from 'src/collections/entities/collection.entity';
import { explicitCollectionSheet, resolveCollectionPriceSheet } from './collection-price-sheet';
import { DEFAULT_STORE_PRODUCTS } from './store-defaults';
import { StorePriceSheet, StorePriceSheetDocument } from './entities/store-price-sheet.entity';
import { StoreProduct, StoreProductDocument } from './entities/store-product.entity';

@Injectable()
export class StoreCollectionCatalogService {
  constructor(
    @InjectModel(Collection.name)
    private readonly collectionModel: Model<CollectionDocument>,
    @InjectModel(StorePriceSheet.name)
    private readonly priceSheetModel: Model<StorePriceSheetDocument>,
    @InjectModel(StoreProduct.name)
    private readonly productModel: Model<StoreProductDocument>,
  ) {}

  async getCatalog(userId: string, collectionId: string, includePaidDefault = true) {
    const raw = await this.getCollectionStore(userId, collectionId);
    const sheet = await resolveCollectionPriceSheet(
      this.priceSheetModel, userId, collectionId, raw, includePaidDefault && Boolean(raw.enabled || raw.storeStatus),
    );
    return sheet ? this.withProducts(userId, sheet) : null;
  }

  async ensureCatalog(userId: string, collectionId: string, options: { minimumOrderAmount?: number } = {}) {
    const raw = await this.getCollectionStore(userId, collectionId);
    const existing = await resolveCollectionPriceSheet(this.priceSheetModel, userId, collectionId, raw);
    if (existing) return this.withProducts(userId, existing);
    if (explicitCollectionSheet(raw).id) {
      throw new BadRequestException('The selected price sheet is unavailable. Choose another price sheet.');
    }
    const minimum = Number(options.minimumOrderAmount ?? raw.minimumOrderAmount ?? 0);
    if (!Number.isFinite(minimum) || minimum < 0) throw new BadRequestException('Minimum order must be a non-negative number');
    const collection = await this.collectionModel.findOne({ _id: collectionId, userId }).select('name').lean();
    if (!collection) throw new NotFoundException('Collection not found');
    const created = await this.priceSheetModel.create({
      userId,
      name: `${collection.name || 'Collection'} Print Store`,
      isDefault: false,
      collectionIds: [],
      minimumOrderAmount: minimum,
      fulfillment: 'self-fulfilled',
    });
    const priceSheetId = created._id.toString();
    try {
      await this.productModel.bulkWrite(
        DEFAULT_STORE_PRODUCTS.map((item) => ({
          updateOne: {
            filter: { userId, priceSheetId, slug: item.slug },
            update: { $setOnInsert: { userId, priceSheetId, ...item } },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      const assignment = await this.collectionModel.updateOne(
        {
          _id: collectionId,
          userId,
          'settings.store.priceSheetId': raw.priceSheetId === undefined ? { $exists: false } : raw.priceSheetId,
          'settings.store.priceSheet': raw.priceSheet === undefined ? { $exists: false } : raw.priceSheet,
        },
        { $set: { 'settings.store.priceSheetId': priceSheetId } },
      );
      if (!assignment.matchedCount) throw new ConflictException('The collection changed. Reload it before setting up its catalog.');
    } catch (error) {
      await Promise.allSettled([
        this.productModel.deleteMany({ userId, priceSheetId }),
        this.priceSheetModel.deleteOne({ _id: priceSheetId, userId, collectionIds: { $size: 0 } }),
      ]);
      throw error;
    }
    await this.priceSheetModel.updateOne({ _id: priceSheetId, userId }, { $addToSet: { collectionIds: collectionId } });
    return this.getCatalog(userId, collectionId, false);
  }

  private async getCollectionStore(userId: string, collectionId: string) {
    const collection = await this.collectionModel.findOne({ _id: collectionId, userId }).lean();
    if (!collection) throw new NotFoundException('Collection not found');
    return ((collection.settings as any)?.store ?? {}) as Record<string, any>;
  }

  private async withProducts(userId: string, sheet: Awaited<ReturnType<typeof resolveCollectionPriceSheet>> & {}) {
    const products = await this.productModel.find({ userId, priceSheetId: sheet._id.toString() })
      .sort({ category: 1, sortOrder: 1, createdAt: 1 }).lean();
    return { ...sheet, productCount: products.length, collectionCount: sheet.collectionIds?.length ?? 0, products };
  }
}
