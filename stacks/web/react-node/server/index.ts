// The kit server in production: npm run build, then npm start (node dist/server/index.js); the Docker image runs it.
// npm run dev runs server/dev.ts instead (Vite, reloads on changes).
import { loadKitEnv } from './env';

process.env.NODE_ENV ??= 'production';
loadKitEnv();
// Loaded after NODE_ENV is set, so React and Express start in production mode.
const { start } = await import('./main');
await start();
