import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BrowserState, BrowserStateSchema } from './browser-state.entity';
import { BrowserStateController } from './browser-state.controller';
import { BrowserStateService } from './browser-state.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: BrowserState.name, schema: BrowserStateSchema }])],
  controllers: [BrowserStateController],
  providers: [BrowserStateService],
})
export class BrowserStateModule {}
