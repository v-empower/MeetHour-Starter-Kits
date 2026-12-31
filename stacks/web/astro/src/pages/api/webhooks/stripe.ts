// Stripe webhooks (Stripe dashboard › Developers › Webhooks, event checkout.session.completed): a paid Checkout Session
// marks its booking or order paid. The Stripe-Signature header is checked (STRIPE_WEBHOOK_SECRET) before anything changes.
import type { APIRoute } from 'astro';
import { handleStripeWebhook } from '../../../lib/server/api';

export const POST: APIRoute = ({ request }) => handleStripeWebhook(request);
