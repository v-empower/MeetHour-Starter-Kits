// Stripe webhooks (Stripe dashboard › Developers › Webhooks, event checkout.session.completed): a paid Checkout Session
// marks its booking or order paid. The Stripe-Signature header is checked (STRIPE_WEBHOOK_SECRET) before anything changes.
import { NextRequest, NextResponse } from 'next/server';
import * as kit from '@/lib/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    return NextResponse.json(kit.receiveStripeWebhook(raw, req.headers.get('stripe-signature')));
  } catch (e) {
    if (e instanceof kit.KitError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
    throw e;
  }
}
