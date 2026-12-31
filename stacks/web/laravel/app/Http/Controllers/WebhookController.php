<?php

namespace App\Http\Controllers;

use App\Support\KitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
 * (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored. Stripe webhooks mark payments paid.
 */
class WebhookController
{
    public function __invoke(Request $request, KitService $kit): JsonResponse
    {
        return response()->json($kit->receiveWebhook($request->getContent(), $request->header('X-Signature')));
    }

    /**
     * Stripe (Developers › Webhooks, event checkout.session.completed): Stripe-Signature (t=..., v1=HMAC-SHA256 of
     * "t.raw body" with STRIPE_WEBHOOK_SECRET) is checked before anything changes; a bad one answers 400.
     */
    public function stripe(Request $request, KitService $kit): JsonResponse
    {
        return response()->json($kit->receiveStripeWebhook($request->getContent(), $request->header('Stripe-Signature')));
    }
}
