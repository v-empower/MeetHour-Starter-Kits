// Stripe webhooks (Stripe dashboard › Developers › Webhooks, event checkout.session.completed): a paid Checkout Session
// marks its booking or order paid. The Stripe-Signature header is checked (STRIPE_WEBHOOK_SECRET) before anything changes.
import { json, type RequestHandler } from '@sveltejs/kit';
import * as kit from '$lib/server/service';

export const POST: RequestHandler = async ({ request }) => {
  const raw = await request.text();
  try {
    return json(kit.receiveStripeWebhook(raw, request.headers.get('stripe-signature')));
  } catch (e) {
    if (e instanceof kit.KitError) return json({ error: e.code, message: e.message }, { status: e.status });
    throw e;
  }
};
