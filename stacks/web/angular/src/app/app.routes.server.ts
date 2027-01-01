import { RenderMode, ServerRoute } from '@angular/ssr';

// Every page is rendered on the server for each request (theme, use case and mode come from .env at run time).
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Server },
  { path: 'book', renderMode: RenderMode.Server },
  { path: 'visit/:id/waiting', renderMode: RenderMode.Server },
  { path: 'visit/:id', renderMode: RenderMode.Server },
  { path: 'host', renderMode: RenderMode.Server },
  { path: 'host/session/:id', renderMode: RenderMode.Server },
  { path: '**', renderMode: RenderMode.Server, status: 404 },
];
