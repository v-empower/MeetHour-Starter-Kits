import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [reactRouter()],
  // meet-hour-react-web-sdk ships ES modules without "type": "module": let Vite bundle it for the server too.
  ssr: { noExternal: ['meet-hour-react-web-sdk'] },
  server: { port: Number(process.env.PORT) || 3000 },
});
