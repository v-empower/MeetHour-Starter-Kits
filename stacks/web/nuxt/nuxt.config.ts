// Meet Hour starter kit: the pages (Vue, rendered on the server) and the kit API (Nitro server routes in server/api).
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  telemetry: false,
  // The pages are rendered on the server. In the browser they run the kit's plain scripts from public/js (the same files
  // as the other server-rendered kits), so Nuxt sends no client bundle and nothing is hydrated (see README.md).
  features: { noScripts: 'all' },
  experimental: { speculationRules: false },
  app: { head: { htmlAttrs: { lang: 'en' } } },
  // Plain strict TypeScript, as in the other TypeScript kits (Nuxt 4 also turns on noUncheckedIndexedAccess).
  typescript: { tsConfig: { compilerOptions: { noUncheckedIndexedAccess: false } } },
});
