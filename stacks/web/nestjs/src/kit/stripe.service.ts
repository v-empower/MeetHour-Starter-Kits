// Stripe Checkout for paid bookings and orders (contract/kit-api.md "Payments") over plain HTTPS: no Stripe SDK needed.
// The kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work). Without a key the kit uses test payments and
// never calls Stripe. Webhooks: STRIPE_WEBHOOK_SECRET checks the Stripe-Signature header.
import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { FETCH, type Fetch, USER_AGENT } from './http';
import { KitConfigService } from './kit-config.service';

export class StripeError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
  }
}

export interface CheckoutInput {
  name: string; amount: number; currency: string; quantity?: number; email?: string;
  reference: string; metadata: Record<string, string>; successUrl: string; cancelUrl: string;
}

@Injectable()
export class StripeService {
  constructor(@Inject(FETCH) private readonly fetch: Fetch, private readonly kit: KitConfigService) {}

  private async call(method: 'GET' | 'POST', path: string, form?: Record<string, string | number>): Promise<any> {
    let res: Response;
    try {
      res = await this.fetch(`${this.kit.env.stripeApiBase}/v1/${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.kit.env.stripeSecretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: form ? new URLSearchParams(Object.entries(form).map(([k, v]): [string, string] => [k, String(v)])).toString() : undefined,
      });
    } catch {
      throw new StripeError('Stripe could not be reached.');
    }
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json) throw new StripeError(json?.error?.message || `Stripe answered HTTP ${res.status}`);
    return json;
  }

  /** A Checkout Session (mode payment) for one line item: its id and the URL to send the buyer to. */
  async createCheckout(o: CheckoutInput): Promise<{ id: string; url: string }> {
    const quantity = o.quantity ?? 1;
    const form: Record<string, string | number> = {
      mode: 'payment',
      'line_items[0][price_data][currency]': o.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': Math.round(o.amount / quantity),
      'line_items[0][price_data][product_data][name]': o.name,
      'line_items[0][quantity]': quantity,
      client_reference_id: o.reference,
      success_url: o.successUrl,
      cancel_url: o.cancelUrl,
    };
    // Only when the person gave one: Stripe refuses an empty customer_email.
    if (o.email) form.customer_email = o.email;
    for (const [k, v] of Object.entries(o.metadata)) form[`metadata[${k}]`] = v;
    const json = await this.call('POST', 'checkout/sessions', form);
    return { id: String(json.id), url: String(json.url) };
  }

  /** Has this Checkout Session been paid? (local development without webhooks) */
  async checkoutPaid(id: string): Promise<boolean> {
    const json = await this.call('GET', `checkout/sessions/${encodeURIComponent(id)}`);
    return json.payment_status === 'paid';
  }
}

/** Stripe-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">, within the tolerance, compared in constant time. */
export function verifyStripeSignature(raw: string, header: string | null | undefined, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const v1 = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || !v1.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex'), 'utf8');
  return v1.some((sig) => {
    const given = Buffer.from(sig.toLowerCase(), 'utf8');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The header Stripe would send for this body (tests, and trying the receiver by hand). */
export function stripeSignatureHeader(raw: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex')}`;
}
