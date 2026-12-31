// Every page is rendered on the server. static/js/*.js (plain JavaScript shared with the other server-rendered kits)
// makes the booking, waiting room, meeting and host dashboard work with the kit API, so SvelteKit sends no client app.
import { frame } from '$lib/server/pages';
import type { LayoutServerLoad } from './$types';

export const csr = false;

export const load: LayoutServerLoad = () => frame();
