import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StorePriceSheet, StorePriceSheetSchema } from './entities/store-price-sheet.entity';
import { StoreProduct, StoreProductSchema } from './entities/store-product.entity';
import { StoreCoupon, StoreCouponSchema } from './entities/store-coupon.entity';
import { StoreCustomer, StoreCustomerSchema } from './entities/store-customer.entity';
import { StoreOrder, StoreOrderSchema } from './entities/store-order.entity';
import { StoreShipping, StoreShippingSchema } from './entities/store-shipping.entity';
import { StoreSetting, StoreSettingSchema } from './entities/store-setting.entity';
import { StoreTax, StoreTaxSchema } from './entities/store-tax.entity';
import { StoreActivity, StoreActivitySchema } from './entities/store-activity.entity';
import { StoreDefaultProduct, StoreDefaultProductSchema } from './entities/store-default-product.entity';
import { PublicStoreController, StoreController } from './store.controller';
import { PublicPrintLabController, PublicPrintStoreController } from './public-print-store.controller';
import { StorePrintAdminController } from './store-print-admin.controller';
import { StoreService } from './store.service';
import { PublicStoreService } from './public-store.service';
import { StoreCatalogService } from './store-catalog.service';
import { StoreCollectionCatalogService } from './store-collection-catalog.service';
import { StoreCollectionProductService } from './store-collection-product.service';
import { StorePricingService } from './store-pricing.service';
import { StoreStripeService } from './store-stripe.service';
import { StorePayPalService } from './store-paypal.service';
import { StoreOrderCreateService } from './store-order-create.service';
import { StorePaymentVerifyService } from './store-payment-verify.service';
import { StoreDefaultProductService } from './store-default-product.service';
import { PrintLabNotificationService } from './print-lab-notification.service';
import { CustomerOrderService } from './customer-order.service';
import { PublicCustomerOrderController } from './customer-order.controller';
import { Collection, CollectionSchema } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageSchema } from 'src/collections/entities/collection-image.entity';
import { User, UserSchema } from 'src/user/entities/user.entity';
import { Homepage, HomepageSchema } from 'src/homepage/entities/homepage.entity';
import { DashboardSetting, DashboardSettingSchema } from 'src/settings/entities/dashboard-setting.entity';
import { MinioService } from 'src/lib/minio.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StorePriceSheet.name, schema: StorePriceSheetSchema },
      { name: StoreProduct.name, schema: StoreProductSchema },
      { name: StoreOrder.name, schema: StoreOrderSchema },
      { name: StoreCustomer.name, schema: StoreCustomerSchema },
      { name: StoreCoupon.name, schema: StoreCouponSchema },
      { name: StoreTax.name, schema: StoreTaxSchema },
      { name: StoreShipping.name, schema: StoreShippingSchema },
      { name: StoreSetting.name, schema: StoreSettingSchema },
      { name: StoreActivity.name, schema: StoreActivitySchema },
      { name: StoreDefaultProduct.name, schema: StoreDefaultProductSchema },
      { name: Collection.name, schema: CollectionSchema },
      { name: CollectionImage.name, schema: CollectionImageSchema },
      { name: User.name, schema: UserSchema },
      { name: Homepage.name, schema: HomepageSchema },
      { name: DashboardSetting.name, schema: DashboardSettingSchema },
    ]),
  ],
  controllers: [
    PublicStoreController,
    StoreController,
    PublicPrintStoreController,
    PublicPrintLabController,
    PublicCustomerOrderController,
    StorePrintAdminController,
  ],
  providers: [
    StoreService,
    PublicStoreService,
    StoreCatalogService,
    StoreCollectionCatalogService,
    StoreCollectionProductService,
    StorePricingService,
    StoreStripeService,
    StorePayPalService,
    StoreOrderCreateService,
    StorePaymentVerifyService,
    StoreDefaultProductService,
    PrintLabNotificationService,
    CustomerOrderService,

  ],
  exports: [StoreDefaultProductService, PrintLabNotificationService],
})
export class StoreModule {}
