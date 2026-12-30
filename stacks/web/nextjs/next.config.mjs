import { resolve } from 'node:path';
import nextEnv from '@next/env';

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm run dev)
// load that file too; variables already set (Docker, the shell) win.
nextEnv.loadEnvConfig(resolve(process.cwd(), '..'));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Docker image runs the standalone server; npm start (next start) runs the normal build.
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  // kit.config.json and kit/catalog.json are read at runtime by the server (lib/kit.ts).
  outputFileTracingIncludes: { '/**': ['./kit.config.json', './kit/**/*'] },
};

export default nextConfig;
