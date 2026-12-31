/**
 * WebhookController: the Meet Hour and Stripe webhook receivers. Both check their signature over the raw request body
 * (config/http.js keeps it as req.rawBody) before anything is stored.
 */
const kit = require('../lib/service');
const { answer } = require('../lib/respond');

module.exports = {
  // Meet Hour (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. X-Signature = HMAC-SHA256 of
  // the raw body with MEETHOUR_WEBHOOK_SECRET; bad or missing: 401.
  meethour: answer((req) => kit.receiveWebhook(req.rawBody ?? '', req.get('x-signature') ?? null)),

  // Stripe (checkout.session.completed): Stripe-Signature over the raw body with STRIPE_WEBHOOK_SECRET, t within 300 s;
  // bad or missing: 400.
  stripe: answer((req) => kit.receiveStripeWebhook(req.rawBody ?? '', req.get('stripe-signature') ?? null)),
};
