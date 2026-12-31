// The kit API (contract/kit-api.md 1.1): every /api/kit/* route, for the web pages and the mobile app alike.
import type { APIRoute } from 'astro';
import { handleKitApi } from '../../../lib/server/api';

export const ALL: APIRoute = (context) => handleKitApi(context.request, context.params.path ?? '', () => context.clientAddress);
