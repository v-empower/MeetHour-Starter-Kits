// Stripe webhooks (Stripe dashboard › Developers › Webhooks, event checkout.session.completed): a paid Checkout Session
// marks its booking or order paid. The Stripe-Signature header is checked (STRIPE_WEBHOOK_SECRET) before anything changes.
import { KitError, receiveStripeWebhook } from '../../utils/service';

export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? '';
  setResponseHeader(event, 'Cache-Control', 'no-store');
  try {
    return receiveStripeWebhook(raw, getRequestHeader(event, 'stripe-signature') ?? null);
  } catch (e) {
    if (!(e instanceof KitError)) throw e;
    setResponseStatus(event, e.status);
    return { error: e.code, message: e.message };
  }
});
