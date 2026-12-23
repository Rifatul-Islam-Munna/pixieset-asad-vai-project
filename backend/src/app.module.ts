import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { StorageModule } from './lib/storage.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ImageUploadModule } from './image-upload/image-upload.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from './user/user.module';
import { SettingsModule } from './settings/settings.module';
import { FreePlanSettingModule } from './admin/free-plan-setting.module';
import { CollectionsModule } from './collections/collections.module';
import { StoreModule } from './store/store.module';
import { AdminModule } from './admin/admin.module';
import { HomeCmsModule } from './home-cms/home-cms.module';
import { MobileGalleryModule } from './mobile-gallery/mobile-gallery.module';
import { MailModule } from './mail/mail.module';
import { HomepageModule } from './homepage/homepage.module';
import { BlogModule } from './blog/blog.module';
import { SupportModule } from './support/support.module';
import { MarketingScheduleModule } from './marketing-schedule/marketing-schedule.module';
import { BookingsModule } from './bookings/bookings.module';
import { StudioModule } from './studio/studio.module';
import { DynamicPageModule } from './dynamic-pages/dynamic-page.module';
import { BrowserStateModule } from './browser-state/browser-state.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    StorageModule,
    MailModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('ACCESS_TOKEN') ?? 'dev-secret',
        signOptions: { expiresIn: '10d' },
      }),
    }),
    MongooseModule.forRoot(
      process.env.MONGODB_URL ?? 'mongodb://127.0.0.1:27017/pixieset-asad-vai-project',
      { autoIndex: true },
    ),
    UserModule,
    SettingsModule,
    FreePlanSettingModule,
    CollectionsModule,
    ImageUploadModule,
    StoreModule,
    AdminModule,
    HomeCmsModule,
    MobileGalleryModule,
    HomepageModule,
    BlogModule,
    SupportModule,
    MarketingScheduleModule,
    BookingsModule,
    StudioModule,
    DynamicPageModule,
    BrowserStateModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
