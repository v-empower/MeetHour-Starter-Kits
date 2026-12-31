// Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
// (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
import type { APIRoute } from 'astro';
import { handleMeetHourWebhook } from '../../../lib/server/api';

export const POST: APIRoute = ({ request }) => handleMeetHourWebhook(request);
