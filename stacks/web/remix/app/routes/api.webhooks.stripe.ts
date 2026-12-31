// Stripe webhooks (Stripe dashboard › Developers › Webhooks, event checkout.session.completed): a paid Checkout Session
// marks its booking or order paid. Stripe-Signature is checked with STRIPE_WEBHOOK_SECRET before anything changes.
import type { Route } from './+types/api.webhooks.stripe';
import { stripeWebhook } from '../.server/api';

export const action = ({ request }: Route.ActionArgs) => stripeWebhook(request);
