// Any other address: the themed "This page could not be found" (root ErrorBoundary) with HTTP 404.
import { data } from 'react-router';
import type { Route } from './+types/not-found';
import { pageMeta } from '../lib/meta';

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, 'Not found');

export function loader() {
  throw data(null, { status: 404 });
}

export default function NotFound() {
  return null;
}
