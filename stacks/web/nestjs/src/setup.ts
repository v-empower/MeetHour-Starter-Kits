// The app's HTTP setup, shared by main.ts and the tests: public/ served at the site root (kit.css, the page scripts,
// the theme photos), the EJS views, no caching of API answers.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { appRoot } from './kit/settings';

export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const root = appRoot();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.useBodyParser('json', { limit: '1mb' });
  app.use('/api', (_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.useStaticAssets(join(root, 'public'), { index: false, maxAge: '1h' });
  app.setBaseViewsDir(join(root, 'views'));
  app.setViewEngine('ejs');
  return app;
}
