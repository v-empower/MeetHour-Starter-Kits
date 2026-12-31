// Anything else under /api answers JSON (not the 404 page).
import type { APIRoute } from 'astro';
import { apiNotFound } from '../../lib/server/api';

export const ALL: APIRoute = () => apiNotFound();
