// Meet Hour starter kit (NestJS): the pages and the kit API on http://0.0.0.0:3000 (PORT moves it).
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setting } from './kit/settings';
import { configureApp } from './setup';

async function bootstrap() {
  // rawBody: the webhook receivers check signatures on the body exactly as it was sent.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  configureApp(app);
  app.enableShutdownHooks();
  const port = Number(setting('PORT') || 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`Meet Hour starter kit on http://localhost:${port} (host dashboard: /host)`);
}

void bootstrap();
