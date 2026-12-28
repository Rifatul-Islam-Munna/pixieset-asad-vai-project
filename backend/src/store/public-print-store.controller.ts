import { BadRequestException, Body, Controller, Get, Header, Headers, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PublicStoreService } from './public-store.service';
import { PrintLabNotificationService } from './print-lab-notification.service';

@Controller('public/collections')
export class PublicPrintStoreController {
  constructor(private readonly store: PublicStoreService) {}

  @Get('store/checkout-session/:sessionId')
  async checkoutResult(@Param('sessionId') sessionId: string) {
    return { data: await this.store.getCheckoutResult(sessionId) };
  }

  @Post('store/paypal-order/:orderId/capture')
  async capturePayPal(@Param('orderId') orderId: string) {
    return { data: await this.store.capturePayPalCheckout(orderId) };
  }

  @Post('store/paypal/webhook')
  async paypalWebhook(
    @Headers('paypal-auth-algo') authAlgo: string | undefined,
    @Headers('paypal-cert-url') certUrl: string | undefined,
    @Headers('paypal-transmission-id') transmissionId: string | undefined,
    @Headers('paypal-transmission-sig') transmissionSig: string | undefined,
    @Headers('paypal-transmission-time') transmissionTime: string | undefined,
    @Req() req: Request,
  ) {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    let event: Record<string, unknown>;
    try { event = JSON.parse(rawBody.toString('utf8')); }
    catch { throw new BadRequestException('Invalid PayPal webhook body'); }
    return this.store.handlePayPalWebhook(
      { authAlgo, certUrl, transmissionId, transmissionSig, transmissionTime },
      event,
      rawBody,
    );
  }
  @Get(':identifier/store')
  @Header('Cache-Control', 'no-store')
  async storefront(@Param('identifier') identifier: string, @Query('siteSlug') siteSlug?: string, @Query('catalogOnly') catalogOnly?: string, @Query('prefetch') prefetch?: string) {
    return { data: await this.store.getStore(identifier, siteSlug, catalogOnly === '1', prefetch !== '1') };
  }

  @Get(':identifier/store/products/:slug')
  @Header('Cache-Control', 'no-store')
  async product(@Param('identifier') identifier: string, @Param('slug') slug: string, @Query('siteSlug') siteSlug?: string) {
    return { data: await this.store.getProduct(identifier, slug, siteSlug) };
  }

  @Post(':identifier/store/cart/price')
  async cartPrice(@Param('identifier') identifier: string, @Body() body: any, @Query('siteSlug') siteSlug?: string) {
    return { data: await this.store.getCartPrice(identifier, body, siteSlug) };
  }

  @Post(':identifier/store/checkout')
  async checkout(@Param('identifier') identifier: string, @Body() body: any, @Query('siteSlug') siteSlug?: string) {
    return { message: 'Checkout created', data: await this.store.createCheckout(identifier, body, siteSlug) };
  }

  @Post(':identifier/store/stripe-intent')
  async createIntent(@Param('identifier') identifier: string, @Body() body: any, @Query('siteSlug') siteSlug?: string) {
    return { message: 'Payment intent created', data: await this.store.makePublicIntent(identifier, body, siteSlug) };
  }

  @Post(':identifier/store/stripe-verify')
  async verifyIntent(
    @Param('identifier') identifier: string,
    @Body('paymentIntentId') paymentIntentId: string,
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.store.checkPublicIntent(identifier, paymentIntentId, siteSlug);
    return { message: data.success ? 'Payment succeeded' : 'Payment not completed', data };
  }

  @Post(':identifier/store/activity')
  async activity(@Param('identifier') identifier: string, @Body() body: any, @Query('siteSlug') siteSlug?: string) {
    return { data: await this.store.saveActivity(identifier, body, siteSlug) };
  }
}



@Controller('public/print-lab')
export class PublicPrintLabController {
  constructor(private readonly printLab: PrintLabNotificationService) {}

  @Get('orders/:orderId')
  async printLabOrder(
    @Param('orderId') orderId: string,
    @Query('token') token?: string,
  ) {
    if (!token) throw new NotFoundException('Print order unavailable');
    return { data: await this.printLab.getPublicOrder(orderId, token) };
  }

  @Get('orders/:orderId/items/:itemIndex/print-file')
  async printLabItem(@Param('orderId') orderId: string, @Param('itemIndex') itemIndex: string, @Query('token') token: string | undefined, @Res() response: Response) {
    if (!token || !/^\d+$/.test(itemIndex)) throw new NotFoundException('Print order unavailable');
    const asset = await this.printLab.openPrintItem(orderId, Number(itemIndex), token);
    response.setHeader('Content-Disposition', 'attachment; filename="' + asset.filename.replace(/["\r\n]/g, '_') + '"');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Type', asset.contentType);
    if (asset.contentLength > 0) response.setHeader('Content-Length', String(asset.contentLength));
    asset.body.on('error', error => response.destroy(error));
    asset.body.pipe(response);
    return response;
  }

  @Get('orders/:orderId/images/:imageId')
  async printLabImage(
    @Param('orderId') orderId: string,
    @Param('imageId') imageId: string,
    @Query('token') token: string | undefined,
    @Res() response: Response,
  ) {
    if (!token) throw new NotFoundException('Print order unavailable');
    const asset = await this.printLab.openPrintImage(orderId, imageId, token);
    const filename = asset.filename.replace(/["\r\n]/g, '_');
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Type', asset.contentType);
    if (asset.contentLength > 0) {
      response.setHeader('Content-Length', String(asset.contentLength));
    }
    asset.body.pipe(response);
    return response;
  }
}
