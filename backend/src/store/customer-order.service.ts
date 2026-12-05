import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { MailService } from '../mail/mail.service';
import { buildSystemNotificationEmail } from '../mail/system-notification-email';
import { backgroundWorkerEnabled, releaseBackgroundWork, tryAcquireBackgroundWork } from '../lib/runtime-role';
import { StoreOrder, StoreOrderDocument } from './entities/store-order.entity';

const EVENTS = ['confirmed', 'cancelled', 'delivered'] as const;
type OrderEvent = typeof EVENTS[number];
const LINK_TTL_SECONDS = 365 * 24 * 60 * 60;
const LEASE_MS = 10 * 60 * 1000;

function trackingEligible(order: any) {
  return order.customerTrackingEnabled === true && (['paid', 'not-required', 'refunded'].includes(order.paymentStatus) ||
    Boolean(order.customerCancelledAt || order.customerDeliveredAt));
}

function sign(secret: string, order: any, expires: string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['gallerista-customer-order-v1', String(order._id), String(order.customer?.email || '').trim().toLowerCase(), expires]))
    .digest('base64url');
}

export function createOrderTrackingToken(secret: string, order: any, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + LINK_TTL_SECONDS);
  return expires + '.' + sign(secret, order, expires);
}

export function validOrderTrackingToken(secret: string, order: any, token: string, now = Date.now()) {
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || Number(match[1]) <= Math.floor(now / 1000) || Number(match[1]) > Math.floor(now / 1000) + LINK_TTL_SECONDS + 60) return false;
  const actual = Buffer.from(match[2]);
  const expected = Buffer.from(sign(secret, order, match[1]));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

@Injectable()
export class CustomerOrderService {
  private running = false;
  private nextEvent = 0;
  private readonly logger = new Logger(CustomerOrderService.name);
  constructor(
    @InjectModel(StoreOrder.name) private readonly orders: Model<StoreOrderDocument>,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  private secret() {
    const value = this.config.get<string>('ORDER_TRACKING_SECRET') || this.config.get<string>('ACCESS_TOKEN') || '';
    return value && value !== 'dev-secret' ? value : '';
  }

  async getTracking(orderId: string, token: string) {
    const secret = this.secret();
    if (!secret || !Types.ObjectId.isValid(orderId) || !token || token.length > 80) throw new NotFoundException('Order unavailable');
    const order = await this.orders.findById(orderId).lean();
    if (!order || !trackingEligible(order) || !validOrderTrackingToken(secret, order, token)) throw new NotFoundException('Order unavailable');
    // Explicit allowlist: no internal IDs, email addresses, originals, payment IDs or print-lab tokens.
    return {
      orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus,
      printRequest: order.checkoutSource === 'print-request', currency: order.currency || 'EUR',
      subtotal: order.subtotal, shipping: order.shipping, tax: order.tax, discount: order.discount, total: order.total,
      shippingMethodName: order.shippingMethodName, trackingNumber: order.trackingNumber,
      trackingUrl: /^https?:\/\//i.test(order.trackingUrl || '') ? order.trackingUrl : '',
      items: (order.items || []).map(item => ({
        name: item.name, variantLabel: item.variantLabel, quantity: item.quantity, total: item.total,
      })),
      createdAt: (order as any).createdAt,
    };
  }

  private eligible(event: OrderEvent) {
    return event === 'confirmed'
      ? { customerConfirmationRequested: true, paymentStatus: { $in: ['paid' as const, 'not-required' as const] } }
      : { [event === 'cancelled' ? 'customerCancelledAt' : 'customerDeliveredAt']: { $type: 'date' } };
  }

  @Interval(3000)
  async tick() {
    if (this.running || !backgroundWorkerEnabled() || !this.secret() || !this.mail.isConfigured()) return;
    this.running = true;
    try {
      // Per-event leases are atomic across processes. Orders themselves act as a durable outbox.
      const first = this.nextEvent;
      this.nextEvent = (first + 1) % EVENTS.length;
      for (let offset = 0; offset < EVENTS.length; offset++) {
        const event = EVENTS[(first + offset) % EVENTS.length];
        const path = 'customerEmailDelivery.' + event;
        const now = new Date();
        const filter = {
          customerTrackingEnabled: true,
          ...this.eligible(event),
          'customer.email': { $regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
          [path + '.state']: { $ne: 'sent' },
          $or: [{ [path + '.nextAttemptAt']: { $exists: false } }, { [path + '.nextAttemptAt']: { $lte: now } }],
        };
        if (!(await this.orders.exists(filter))) continue;
        if (!tryAcquireBackgroundWork('customer-order-email')) return;
        try {
          const claim = randomUUID();
          const order = await this.orders.findOneAndUpdate(filter, {
            $set: { [path + '.state']: 'sending', [path + '.claim']: claim, [path + '.nextAttemptAt']: new Date(Date.now() + LEASE_MS) },
            $inc: { [path + '.attempts']: 1 },
          }, { sort: { _id: 1 }, returnDocument: 'after' }).lean();
          if (!order) continue;
          const owned = { _id: order._id, [path + '.claim']: claim, [path + '.state']: 'sending' };
          let sent = false;
          try {
            const payload = await this.buildEmail(event, order);
            sent = (await this.mail.send(payload)).sent;
          } catch (error) {
            this.logger.warn('Customer order email attempt failed: ' + event);
          }
          if (sent) {
            await this.orders.updateOne(owned, {
              $set: { [path + '.state']: 'sent', [path + '.sentAt']: new Date() },
              $unset: { [path + '.claim']: 1, [path + '.nextAttemptAt']: 1, [path + '.lastError']: 1 },
            });
          } else {
            const attempts = Number(order.customerEmailDelivery?.[event]?.attempts || 1);
            const delay = Math.min(6 * 60 * 60 * 1000, 15000 * Math.pow(2, Math.min(12, attempts - 1)));
            await this.orders.updateOne(owned, {
              $set: { [path + '.state']: 'failed', [path + '.nextAttemptAt']: new Date(Date.now() + delay), [path + '.lastError']: 'Email delivery failed; will retry' },
              $unset: { [path + '.claim']: 1 },
            });
          }
        } finally { releaseBackgroundWork(); }
      }
    } catch (error) {
      this.logger.warn('Customer order email worker deferred');
    } finally { this.running = false; }
  }

  private async buildEmail(event: OrderEvent, order: any) {
    const brand = await this.mail.getWebsiteBranding();
    const free = order.checkoutSource === 'print-request';
    const heading = event === 'cancelled' ? 'Your order has been cancelled'
      : event === 'delivered' ? 'Your order has been delivered'
      : free ? 'Your print request is confirmed' : 'Your order is confirmed';
    const intro = event === 'cancelled' ? 'Your photographer has cancelled your order. Contact them with any questions about payment or refunds.'
      : event === 'delivered' ? 'Your photographer has marked your order as delivered. Thank you for your order.'
      : free ? 'We received your print request. No payment was collected.'
      : 'Thank you for your purchase. Your payment has been confirmed and the photographer has received your order.';
    const frontend = (this.config.get<string>('FRONTEND_URL') || 'https://gallerista.app').replace(/\/+$/, '');
    const token = createOrderTrackingToken(this.secret(), order);
    const actionUrl = frontend + '/track-order/access/' + encodeURIComponent(String(order._id)) + '?token=' + encodeURIComponent(token);
    const details = [
      { label: 'Order number', value: String(order.orderNumber) },
      { label: 'Customer', value: String(order.customer?.name || '') },
      ...((order.items || []).slice(0, 25).map((item: any) => ({
        label: 'Item', value: [item.name, item.variantLabel, 'Qty ' + item.quantity].filter(Boolean).join(' - '),
      }))),
      { label: 'Total', value: (order.currency || 'EUR') + ' ' + Number(order.total || 0).toFixed(2) },
      { label: 'Payment', value: order.paymentStatus === 'not-required' ? 'Not required' : String(order.paymentStatus) },
    ];
    if (order.trackingNumber) details.push({ label: 'Tracking number', value: String(order.trackingNumber) });
    const email = buildSystemNotificationEmail({
      brand: brand.brandText, logoUrl: brand.logoUrl, subject: heading + ' - ' + order.orderNumber,
      heading, intro, details, actionText: 'Track your order', actionUrl,
      recipientReason: 'You are receiving this email because you placed an order.',
      footerText: 'Use the secure tracking link to check the latest order status.',
    });
    return { to: order.customer.email, ...email };
  }
}
