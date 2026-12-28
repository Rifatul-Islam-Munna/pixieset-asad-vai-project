import { Body, Controller, Get, Header, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../lib/auth.guard';
import { Roles } from '../../lib/roles.decorator';
import { RolesGuard } from '../../lib/roles.guard';
import { UserType } from '../../user/entities/user.entity';
import { ExpiryReminderDto } from './expiry-reminder.dto';
import { ExpiryReminderService } from './expiry-reminder.service';

@Controller('admin/plan-expiry-reminders')
@UseGuards(AuthGuard,RolesGuard)
@Roles(UserType.ADMIN)
export class ExpiryReminderController {
  constructor(private readonly reminders:ExpiryReminderService){}
  @Get()
  @Header('Cache-Control','private, no-store')
  async status(){return {data:await this.reminders.status()};}
  @Patch()
  async save(@Body() dto:ExpiryReminderDto){return {data:await this.reminders.save(dto)};}
  @Post('preview')
  async preview(@Body() dto:ExpiryReminderDto){return {data:await this.reminders.preview(dto)};}
}
