import { type RouteConfig, index, route } from '@react-router/dev/routes';

// Pages (route modules with loaders and actions) and the kit API (resource routes at the contract's paths).
export default [
  index('routes/home.tsx'),
  route('book', 'routes/book.tsx'),
  route('visit/:id/waiting', 'routes/waiting.tsx'),
  route('visit/:id', 'routes/visit.tsx'),
  route('host', 'routes/host.tsx'),
  route('host/session/:id', 'routes/host-session.tsx', { id: 'host-session' }),
  route('host/session/:id/observe', 'routes/host-session.tsx', { id: 'host-observe' }),
  // contract/kit-api.md: /api/kit/* and the two webhook receivers.
  route('api/kit/*', 'routes/api.kit.ts'),
  route('api/webhooks/meethour', 'routes/api.webhooks.meethour.ts'),
  route('api/webhooks/stripe', 'routes/api.webhooks.stripe.ts'),
  // Anything else: the themed "not found" page.
  route('*', 'routes/not-found.tsx'),
] satisfies RouteConfig;
