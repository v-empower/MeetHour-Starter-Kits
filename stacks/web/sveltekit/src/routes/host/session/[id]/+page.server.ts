import { hostSession } from '$lib/server/pages';
import type { PageServerLoad } from './$types';

/** The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). */
export const load: PageServerLoad = ({ params }) => hostSession(params.id)!;
