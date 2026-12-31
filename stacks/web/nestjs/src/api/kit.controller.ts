// The public kit API (contract/kit-api.md 1.1): health, config, slots, sessions, bookings (waiting room, join, pay),
// products and orders. The web pages and the mobile app both call it.
import { Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { KitConfigService } from '../kit/kit-config.service';
import { KitService } from '../kit/kit.service';
import { body, bookingToken, origin } from './request';

@Controller('api/kit')
export class KitController {
  constructor(private readonly kit: KitService, private readonly config: KitConfigService) {}

  @Get('health')
  health() {
    const c = this.config;
    return { ok: true, mode: c.mode(), theme: c.theme().key, useCase: c.useCase().key, version: c.catalog().version };
  }

  @Get('config')
  kitConfig(@Req() req: Request) {
    const c = this.config;
    const theme = c.theme();
    const photo = String(theme.photo ?? '');
    return {
      mode: c.mode(),
      appName: c.appName(),
      theme: { ...theme, photoUrl: /^https?:\/\//.test(photo) ? photo : `${origin(req, c.env.publicUrl)}/${photo.replace(/^\/+/, '')}` },
      useCase: c.useCase(),
      // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
      brand: theme.key === 'my-brand' ? { name: theme.name, logo: theme.logo ?? null, colors: theme.colors } : null,
      conference: { domain: c.env.domain },
      hostCodeHint: c.mode() === 'demo' ? c.hostCode() : null,
      timezone: c.env.timezone,
      // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
      payments: c.payments(),
    };
  }

  @Get('slots')
  slots(@Query('date') date?: string) {
    return this.kit.slots(typeof date === 'string' ? date : '');
  }

  @Get('sessions')
  sessions() {
    return this.kit.sessions();
  }

  @Post('bookings')
  createBooking(@Req() req: Request) {
    return this.kit.createBooking(body(req));
  }

  @Get('bookings/:id')
  booking(@Param('id') id: string, @Req() req: Request) {
    return this.kit.getBooking(id, bookingToken(req));
  }

  @Post('bookings/:id/checkin')
  @HttpCode(200)
  checkin(@Param('id') id: string, @Req() req: Request) {
    return this.kit.checkin(id, bookingToken(req));
  }

  @Post('bookings/:id/join')
  @HttpCode(200)
  join(@Param('id') id: string, @Req() req: Request) {
    return this.kit.join(id, bookingToken(req));
  }

  @Post('bookings/:id/pay')
  @HttpCode(200)
  pay(@Param('id') id: string, @Req() req: Request) {
    return this.kit.pay(id, bookingToken(req), body(req), origin(req, this.config.env.publicUrl));
  }

  @Get('products')
  products() {
    return this.kit.products();
  }

  @Post('orders')
  createOrder(@Req() req: Request) {
    return this.kit.createOrder(body(req), origin(req, this.config.env.publicUrl));
  }

  @Get('orders/:id')
  order(@Param('id') id: string, @Req() req: Request) {
    return this.kit.getOrder(id, req.get('x-order-token') || null);
  }
}
