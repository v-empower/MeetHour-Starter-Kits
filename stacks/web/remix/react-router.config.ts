import type { Config } from '@react-router/dev/config';

// Framework mode with server rendering: every page is rendered on the server (its loader reads the theme and texts),
// then hydrates. The kit API is resource routes in the same app (app/routes.ts).
export default {
  ssr: true,
} satisfies Config;
