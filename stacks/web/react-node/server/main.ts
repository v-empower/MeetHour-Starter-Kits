// Production: serves dist/client (vite build) and renders the pages from its index.html.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, staticFiles } from './app';
import { listen } from './listen';

export async function start(): Promise<void> {
  const client = join(dirname(fileURLToPath(import.meta.url)), '..', 'client');
  const template = readFileSync(join(client, 'index.html'), 'utf8');
  await listen(createApp({ template: async () => template, assets: [staticFiles(client)] }));
}
