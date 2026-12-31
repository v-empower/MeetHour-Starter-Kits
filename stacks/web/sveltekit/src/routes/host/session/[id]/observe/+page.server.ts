import { error } from '@sveltejs/kit';
import { hostSession } from '$lib/server/pages';
import type { PageServerLoad } from './$types';

/** The silent observer (quality review): watches the session with the read-only ghost toolbar. */
export const load: PageServerLoad = ({ params }) => hostSession(params.id, true) ?? error(404, 'This page could not be found');
