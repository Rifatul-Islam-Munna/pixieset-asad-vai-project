import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { Collection, CollectionSchema } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageSchema } from 'src/collections/entities/collection-image.entity';
import { DashboardSetting, DashboardSettingSchema } from 'src/settings/entities/dashboard-setting.entity';
import { User, UserSchema } from 'src/user/entities/user.entity';
import { BookingSetting, BookingSettingSchema } from 'src/bookings/entities/booking-setting.entity';
import { Plan, PlanSchema } from 'src/admin/entities/plan.entity';
import { Homepage, HomepageSchema } from './entities/homepage.entity';
import { HomepageController, PublicHomepageController } from './homepage.controller';
import { HomepageService } from './homepage.service';
import { MinioService } from 'src/lib/minio.service';
import { ImagorService } from 'src/lib/imagor.service';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }]),
    MongooseModule.forFeature([
      { name: Homepage.name, schema: HomepageSchema },
      { name: User.name, schema: UserSchema },
      { name: Collection.name, schema: CollectionSchema },
      { name: CollectionImage.name, schema: CollectionImageSchema },
      { name: DashboardSetting.name, schema: DashboardSettingSchema },
      { name: BookingSetting.name, schema: BookingSettingSchema },
      { name: Plan.name, schema: PlanSchema },
    ]),
  ],
  controllers: [HomepageController, PublicHomepageController],
  providers: [
    HomepageService,

  ],
  exports: [HomepageService],
})
export class HomepageModule {}
