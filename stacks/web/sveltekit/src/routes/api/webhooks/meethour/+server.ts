// Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
// (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
import { json, type RequestHandler } from '@sveltejs/kit';
import * as kit from '$lib/server/service';

export const POST: RequestHandler = async ({ request }) => {
  const raw = await request.text();
  try {
    return json(kit.receiveWebhook(raw, request.headers.get('x-signature')));
  } catch (e) {
    if (e instanceof kit.KitError) return json({ error: e.code, message: e.message }, { status: e.status });
    throw e;
  }
};
