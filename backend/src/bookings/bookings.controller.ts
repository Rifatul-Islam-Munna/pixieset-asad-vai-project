import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type ExpressRequest } from 'src/lib/auth.guard';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { BookingsService } from './bookings.service';

@Controller('bookings')
@UseGuards(AuthGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('overview')
  async overview(@Req() req: ExpressRequest, @Query('from') from?: string, @Query('to') to?: string) {
    return { data: await this.bookings.overview(req.user.id, from, to) };
  }

  @Get('workflow-report')
  async workflowReport(@Req() req: ExpressRequest) {
    return { data: await this.bookings.workflowReport(req.user.id) };
  }

  @Get('yearly-workflow-report')
  async yearlyWorkflowReport(@Req() req: ExpressRequest, @Query('year') year?: string) {
    return { data: await this.bookings.yearlyWorkflowReport(req.user.id, year) };
  }

  @Get('workflow-options')
  async workflowOptions(@Req() req: ExpressRequest) {
    return { data: await this.bookings.workflowOptions(req.user.id) };
  }

  @Patch('workflow-options')
  async updateWorkflowOptions(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.updateWorkflowOptions(req.user.id, body) };
  }

  @Patch('settings')
  async settings(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.updateSettings(req.user.id, body), message: 'Booking settings saved' };
  }

  @Post('share-links')
  async createShareLink(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.createShareLink(req.user.id, body), message: 'Booking link created' };
  }

  @Post('share-links/:id/send')
  async sendShareLinkEmail(@Req() req: ExpressRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    const data = await this.bookings.sendShareLinkEmail(req.user.id, id, body.frontendOrigin as string | undefined);
    return { data, message: data.emailSent ? 'SMTP accepted the invitation email' : 'Invitation created, but SMTP did not accept the email' };
  }

  @Delete('share-links/:id')
  async deleteShareLink(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.deleteShareLink(req.user.id, id), message: 'Booking link deleted' };
  }

  @Post('services')
  async createService(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.createService(req.user.id, body), message: 'Booking type created' };
  }

  @Patch('services/:id')
  async updateService(@Req() req: ExpressRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.updateService(req.user.id, id, body), message: 'Booking type updated' };
  }

  @Delete('services/:id')
  async deleteService(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.deleteService(req.user.id, id), message: 'Booking type deleted' };
  }

  @Post('coworkers')
  async createCoworker(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.createCoworker(req.user.id, body), message: 'Co-worker added' };
  }

  @Patch('coworkers/:id')
  async updateCoworker(@Req() req: ExpressRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.updateCoworker(req.user.id, id, body), message: 'Co-worker updated' };
  }

  @Delete('coworkers/:id')
  async deleteCoworker(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.deleteCoworker(req.user.id, id), message: 'Co-worker removed' };
  }

  @Get('events')
  async listEvents(@Req() req: ExpressRequest, @Query() query: Record<string, unknown>) {
    return { data: await this.bookings.listEvents(req.user.id, query) };
  }

  @Post('events')
  async createEvent(@Req() req: ExpressRequest, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.createEvent(req.user.id, body), message: 'Event created' };
  }

  @Get('events/:id')
  async getEvent(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.getEvent(req.user.id, id) };
  }

  @Patch('events/:id')
  async updateEvent(@Req() req: ExpressRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.updateEvent(req.user.id, id, body), message: 'Event updated' };
  }

  @Post('events/:id/notify-coworkers')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async notifyEventCollaborators(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.notifyEventCollaborators(req.user.id, id), message: 'Collaborator notifications processed' };
  }

  @Post('collaboration-invitations/:id/accept')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async acceptCollaborationInvitation(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.acceptCollaborationInvitation(req.user.id, id), message: 'Collaboration invitation accepted' };
  }

  @Post('collaboration-invitations/:id/decline')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async declineCollaborationInvitation(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.declineCollaborationInvitation(req.user.id, id), message: 'Collaboration invitation declined' };
  }

  @Delete('events/:id')
  async deleteEvent(@Req() req: ExpressRequest, @Param('id') id: string) {
    return { data: await this.bookings.deleteEvent(req.user.id, id), message: 'Event deleted' };
  }
}

@Controller('public/bookings')
export class PublicBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get(':identifier')
  async details(
    @Param('identifier') identifier: string,
    @Query('invite') invite?: string,
    @Query('service') serviceId?: string,
  ) {
    return { data: await this.bookings.publicDetails(identifier, invite, serviceId) };
  }

  @Get(':identifier/availability')
  async availability(
    @Param('identifier') identifier: string,
    @Query('serviceId') serviceId?: string,
    @Query('date') date?: string,
    @Query('invite') invite?: string,
  ) {
    return { data: await this.bookings.publicAvailability(identifier, serviceId, date, invite) };
  }

  @Post(':identifier')
  async create(@Param('identifier') identifier: string, @Body() body: Record<string, unknown>) {
    return { data: await this.bookings.createPublicBooking(identifier, body), message: 'Booking request received' };
  }
}
