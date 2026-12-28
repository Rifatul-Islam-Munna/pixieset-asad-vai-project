import { Module } from '@nestjs/common';
import { ExpiryReminderJob, ExpiryReminderJobSchema, ExpiryReminderSetting, ExpiryReminderSettingSchema } from './plan-expiry-reminder/expiry-reminder.entity';
import { ExpiryReminderService } from './plan-expiry-reminder/expiry-reminder.service';
import { ExpiryReminderController } from './plan-expiry-reminder/expiry-reminder.controller';
import { StudioSubscriptionModule } from '../studio/studio-subscription.module';
import { MongooseModule } from '@nestjs/mongoose';
import { Collection, CollectionSchema } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageSchema } from 'src/collections/entities/collection-image.entity';
import { User, UserSchema } from 'src/user/entities/user.entity';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminStudioLanguageController, StudioLanguageController, StudioLanguageService, StudioLanguageSettings, StudioLanguageSettingsSchema } from './studio-language.service';
import { ThumbnailCleanupService } from './thumbnail-cleanup.service';
import { ThumbnailCleanupJob, ThumbnailCleanupJobSchema } from './entities/thumbnail-cleanup-job.entity';
import { BillingController } from './billing.controller';
import { AdminStripeSetting, AdminStripeSettingSchema } from './entities/admin-stripe-setting.entity';
import { AdminPayPalSetting, AdminPayPalSettingSchema } from './entities/admin-paypal-setting.entity';
import { Plan, PlanSchema } from './entities/plan.entity';
import { StoreOrder, StoreOrderSchema } from 'src/store/entities/store-order.entity';
import { FaceSearchModule } from 'src/face-search/face-search.module';
import { StoreModule } from 'src/store/store.module';
import { PlanPurchase, PlanPurchaseSchema } from './entities/plan-purchase.entity';
import { PlanCheckout, PlanCheckoutSchema } from './entities/plan-checkout.entity';

@Module({
  imports: [
    StudioSubscriptionModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: ExpiryReminderJob.name, schema: ExpiryReminderJobSchema },
      { name: ExpiryReminderSetting.name, schema: ExpiryReminderSettingSchema },
      { name: StudioLanguageSettings.name, schema: StudioLanguageSettingsSchema },
      { name: Collection.name, schema: CollectionSchema },
      { name: CollectionImage.name, schema: CollectionImageSchema },
      { name: ThumbnailCleanupJob.name, schema: ThumbnailCleanupJobSchema },
      { name: Plan.name, schema: PlanSchema },
      { name: AdminStripeSetting.name, schema: AdminStripeSettingSchema },
      { name: AdminPayPalSetting.name, schema: AdminPayPalSettingSchema },
      { name: StoreOrder.name, schema: StoreOrderSchema },
      { name: PlanPurchase.name, schema: PlanPurchaseSchema },
      { name: PlanCheckout.name, schema: PlanCheckoutSchema },
    ]),
    FaceSearchModule,
    StoreModule,
  ],
  controllers: [ExpiryReminderController, AdminController, BillingController, StudioLanguageController, AdminStudioLanguageController],
  providers: [ExpiryReminderService, AdminService, ThumbnailCleanupService, StudioLanguageService],
})
export class AdminModule {}
