// Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
// (X-Signature, HMAC-SHA256 of the raw body with MEETHOUR_WEBHOOK_SECRET) is checked before anything is stored.
import type { Route } from './+types/api.webhooks.meethour';
import { meethourWebhook } from '../.server/api';

export const action = ({ request }: Route.ActionArgs) => meethourWebhook(request);
