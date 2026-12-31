// Resource route: the kit API under /api/kit/* (contract/kit-api.md 1.1), GET and POST. No page: it answers JSON.
import type { Route } from './+types/api.kit';
import { handleKitApi } from '../.server/api';

export const loader = ({ request, params }: Route.LoaderArgs) => handleKitApi(request, params['*'] ?? '');
export const action = ({ request, params }: Route.ActionArgs) => handleKitApi(request, params['*'] ?? '');
