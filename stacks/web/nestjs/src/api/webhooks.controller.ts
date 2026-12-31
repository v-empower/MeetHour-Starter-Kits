// The webhook receivers. Signatures are checked on the raw request body before anything is stored:
//  - Meet Hour (Developers › Webhooks): X-Signature, HMAC-SHA256 with MEETHOUR_WEBHOOK_SECRET; bad: 401.
//  - Stripe (event checkout.session.completed): Stripe-Signature with STRIPE_WEBHOOK_SECRET; bad: 400.
import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { KitService } from '../kit/kit.service';

/** The body exactly as it was sent (main.ts creates the app with rawBody: true). */
function raw(req: RawBodyRequest<Request>): string {
  if (req.rawBody) return req.rawBody.toString('utf8');
  if (typeof req.body === 'string') return req.body;
  return req.body && Object.keys(req.body).length ? JSON.stringify(req.body) : '';
}

@Controller('api/webhooks')
export class WebhooksController {
  constructor(private readonly kit: KitService) {}

  @Post('meethour')
  @HttpCode(200)
  meethour(@Req() req: RawBodyRequest<Request>) {
    return this.kit.receiveWebhook(raw(req), req.get('x-signature') ?? null);
  }

  @Post('stripe')
  @HttpCode(200)
  stripe(@Req() req: RawBodyRequest<Request>) {
    return this.kit.receiveStripeWebhook(raw(req), req.get('stripe-signature') ?? null);
  }
}
