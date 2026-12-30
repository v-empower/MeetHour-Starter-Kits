<?php

namespace App\Http\Controllers;

use App\Support\KitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
 * (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
 */
class WebhookController
{
    public function __invoke(Request $request, KitService $kit): JsonResponse
    {
        return response()->json($kit->receiveWebhook($request->getContent(), $request->header('X-Signature')));
    }
}
