// Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
// (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
import { KitError, receiveWebhook } from '../../utils/service';

export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? '';
  setResponseHeader(event, 'Cache-Control', 'no-store');
  try {
    return receiveWebhook(raw, getRequestHeader(event, 'x-signature') ?? null);
  } catch (e) {
    if (!(e instanceof KitError)) throw e;
    setResponseStatus(event, e.status);
    return { error: e.code, message: e.message };
  }
});
