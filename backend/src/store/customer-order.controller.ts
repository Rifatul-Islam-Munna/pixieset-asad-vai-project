import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { CustomerOrderService } from './customer-order.service';

@Controller('public/customer-orders')
export class PublicCustomerOrderController {
  constructor(private readonly orders: CustomerOrderService) {}

  @Get(':orderId')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async track(@Param('orderId') orderId: string, @Query('token') token?: string) {
    if (!token) throw new NotFoundException('Order unavailable');
    return { data: await this.orders.getTracking(orderId, token) };
  }
}
