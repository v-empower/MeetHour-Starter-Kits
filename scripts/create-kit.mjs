#!/usr/bin/env node
// Assemble a starter kit project: web/ (a web stack with its own backend), mobile/ (a mobile stack), the theme catalog,
// the 22 theme photos, kit.config.json, README.md, .env.example and docker-compose.yml.
//
//   node scripts/create-kit.mjs --theme clinic --use-case telehealth --web nextjs --mobile react-native [--out out/clinic-telehealth]
//   node scripts/create-kit.mjs --in-place            put catalog, photos and kit.config.json into stacks/* to develop there
//   node scripts/create-kit.mjs --release --web nextjs --mobile react-native --out out/release/nextjs-react-native   (no theme: default kit)
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));

const catalog = JSON.parse(readFileSync(join(root, 'catalog/kit-catalog.json'), 'utf8'));
export const STACKS = {
  web: { nextjs: { dir: 'stacks/web/nextjs', port: 3000, kitDir: 'kit', photos: 'public/themes', label: 'Next.js' },
         laravel: { dir: 'stacks/web/laravel', port: 8000, kitDir: 'kit', photos: 'public/themes', label: 'Laravel' } },
  mobile: { 'react-native': { dir: 'stacks/mobile/react-native', kitDir: 'kit', label: 'React Native', platforms: true },
            flutter: { dir: 'stacks/mobile/flutter', kitDir: 'kit', label: 'Flutter', platforms: true } },
};
const SKIP = new Set(['node_modules', '.next', 'vendor', '.expo', 'build', '.dart_tool', '.gradle', 'Pods', 'DerivedData', '.idea', '.turbo', 'coverage', 'ios', 'android', '.env', '.env.local', 'kit-store.json', 'database.sqlite', 'test-results', 'next-env.d.ts', 'tsconfig.tsbuildinfo',
  'kit.sqlite', 'kit.sqlite-journal', 'kit.sqlite-wal', 'kit.sqlite-shm', '.phpunit.result.cache', '.phpunit.cache']);
// ios/ and android/ are generated (expo prebuild); Flutter keeps its own platform folders, copied below.

function copyStack(from, to, keepPlatforms = false) {
  cpSync(join(root, from), to, {
    recursive: true,
    filter: (src) => {
      const rel = relative(join(root, from), src);
      if (!rel) return true;
      const parts = rel.split(/[\\/]/);
      const top = parts[0];
      if (keepPlatforms && (top === 'ios' || top === 'android')) return !parts.some((p) => ['build', 'Pods', '.gradle', '.cxx', 'DerivedData', 'Flutter/ephemeral'].includes(p)) && !rel.includes('ephemeral');
      if (parts.some((p) => SKIP.has(p))) return false;
      if (top === 'kit' || (parts[0] === 'public' && parts[1] === 'themes')) return false;
      if (top === 'storage' && parts.length > 2 && !rel.endsWith('.gitignore')) return false;
      if (rel.startsWith('bootstrap/cache/') && !rel.endsWith('.gitignore')) return false;
      return true;
    },
  });
}

function writeKitFiles(dir, stack, config) {
  mkdirSync(join(dir, stack.kitDir), { recursive: true });
  writeFileSync(join(dir, stack.kitDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
  writeFileSync(join(dir, 'kit.config.json'), JSON.stringify(config, null, 2) + '\n');
  if (stack.photos) {
    mkdirSync(join(dir, stack.photos), { recursive: true });
    for (const f of readdirSync(join(root, 'catalog/photos'))) cpSync(join(root, 'catalog/photos', f), join(dir, stack.photos, f));
  }
}

const envExample = (web, theme) => `# Meet Hour starter kit. Copy to .env, fill in what you have, then: docker compose up
# Leave the four MEETHOUR_ account values empty to run in DEMO MODE: sample data and a 10-minute test meeting.

# Meet Hour dashboard › Developers (Developer plan and up; trials work too)
MEETHOUR_CLIENT_ID=
MEETHOUR_CLIENT_SECRET=
# The Meet Hour account that owns the meetings (e-mail and password)
MEETHOUR_USERNAME=
MEETHOUR_PASSWORD=
# Developers › API key: lets the web page load the meeting (add your site's domain there)
MEETHOUR_API_KEY=
# Developers › Webhooks: the signing secret of the webhook that points at <your URL>/api/webhooks/meethour
MEETHOUR_WEBHOOK_SECRET=

# Code the host types to open the host dashboard (demo mode: "demo" when empty)
HOST_ACCESS_CODE=

# Optional
KIT_TIMEZONE=UTC
KIT_JOIN_EARLY_MINUTES=10
KIT_PUBLIC_URL=http://localhost:${STACKS.web[web].port}
# The look: one of the 22 themes, or my-brand with the KIT_BRAND_ values (the Meet Hour Studio fills these in)
KIT_THEME=${theme}
KIT_BRAND_NAME=
KIT_BRAND_PRIMARY=
KIT_BRAND_ACCENT=
KIT_BRAND_LOGO_URL=
# Use case: empty = the one in kit.config.json
KIT_USE_CASE=
MEETHOUR_API_BASE=https://api.meethour.io
MEETHOUR_CONFERENCE_DOMAIN=meethour.io
MEETHOUR_SDK_RELEASE=v2.4.6
MEETHOUR_DEMO_TOKEN_URL=https://api.meethour.io/api/v1.2/starter-kits/demo/token
`;

const compose = (web) => web === 'nextjs' ? `# docker compose up: the web app and kit API on http://localhost:3000
services:
  web:
    build: ./web
    ports: ["3000:3000"]
    env_file: [.env]
    environment:
      KIT_STORE_PATH: /app/data/kit-store.json
    volumes: [kit-data:/app/data]
    restart: unless-stopped
volumes:
  kit-data:
` : `# docker compose up: the web app and kit API on http://localhost:8000
services:
  web:
    build: ./web
    ports: ["8000:8000"]
    env_file: [.env]
    volumes: [kit-data:/app/database/data]
    restart: unless-stopped
volumes:
  kit-data:
`;

function readme({ theme, useCase, web, mobile }) {
  const t = catalog.themes.find((x) => x.key === theme) ?? { name: 'My brand' };
  const u = catalog.useCases[useCase];
  const w = STACKS.web[web];
  const port = w.port;
  const mobileRun = mobile === 'react-native'
    ? '```bash\ncd mobile\nnpm install\ncd ios && pod install && cd ..\nnpx react-native run-ios      # or: npx react-native run-android\n```\nThe app uses the Meet Hour React Native SDK (react-native-meet-hour-sdk) on React Native 0.84, the version the SDK is built for. The name on the phone comes from \`mobile/kit.config.json\` (\`npm run set-app-name\` runs after \`npm install\`). With Ruby\'s bundler you can use \`bundle exec pod install\` instead.'
    : '```bash\ncd mobile\nflutter pub get\nflutter run\n```\nThe app uses the Meet Hour Flutter SDK (`meet_hour` on pub.dev).';
  return `# ${t.name} · ${u.name}

A complete video app built on [Meet Hour](https://meethour.io): a **${w.label}** web app and a **${STACKS.mobile[mobile].label}** mobile app
sharing one backend. Theme: **${t.name}** (the same look as the Meet Hour dashboard theme). Use case: **${u.name}**: ${u.summary}

It runs right away in **demo mode** (sample data and a 10-minute test meeting, no keys needed). Add your Meet Hour
keys to use your own account.

## Run it

\`\`\`bash
cp .env.example .env
docker compose up
\`\`\`

Open http://localhost:${port}. The host dashboard is at http://localhost:${port}/host (code \`demo\` in demo mode).

Without Docker:
\`\`\`bash
${web === 'nextjs' ? 'cd web\nnpm install\nnpm run dev' : 'cd web\ncomposer install\nphp artisan kit:setup\nphp artisan serve'}
\`\`\`

### Mobile app
Start the web app first (the mobile app uses its API), then:
${mobileRun}

The mobile app finds the backend at \`http://localhost:${port}\` (iOS Simulator) or \`http://10.0.2.2:${port}\` (Android emulator).
On a phone, set \`apiUrl\` in \`mobile/kit.config.json\` to your computer's address (for example \`http://192.168.1.20:${port}\`). The app name and icon colour on the phone come from \`mobile/kit.config.json\` when the app is built; the screens follow the server's theme.

## What's inside
| Folder | What |
|---|---|
| \`web/\` | ${w.label}: pages (home, ${u.pages.filter((p) => p !== 'home').join(', ')}) and the kit API (\`/api/kit/*\`, \`/api/webhooks/meethour\`) |
| \`mobile/\` | ${STACKS.mobile[mobile].label}: the same screens, with the Meet Hour mobile SDK |
| \`kit.config.json\` | Theme and use case (also in \`web/\` and \`mobile/\`) |
| \`web/kit/catalog.json\` | The 22 themes and the use cases with their texts |

Change the theme any time: set \`"theme"\` in the three \`kit.config.json\` files (or \`KIT_THEME\` in \`.env\`) to one of
${catalog.themes.map((x) => `\`${x.key}\``).join(', ')}.

## Use your Meet Hour account
1. Sign up at https://meethour.io (Developer plan or a trial) and open **Developers** in the dashboard.
2. Put the Client ID, Client Secret, your account e-mail and password, and the API key in \`.env\`.
3. Add \`localhost\` (and later your real domain) to the allowed domains of your API key.
4. Webhooks: create one pointing at \`https://<your public URL>/api/webhooks/meethour\` and put its signing secret in \`MEETHOUR_WEBHOOK_SECRET\`.
5. Set a \`HOST_ACCESS_CODE\`, then \`docker compose up --build\`.

Meetings are then created on your account (Schedule Meeting API) and people join with tokens from Generate JWT.
API reference: https://portal.meethour.io/docs/api

## How people join (no Meet Hour contacts needed)
Everyone joins as an **app user**: a person of your own app, not a Meet Hour contact.
1. The kit schedules the meeting without an attendee list (nobody is added to your Meet Hour contacts) and keeps the
   meeting ID and passcode in its own data.
2. When someone joins, the kit server asks Meet Hour for a token for that person: your app's own id for them, their
   name and e-mail, and the role the server decides: **moderator** for the host, **participant** for everyone else.
   The role and id come from the kit's own records (the booking, the host sign-in), never from what the browser or
   phone sends, so nobody can give themselves host rights.
3. The web page embeds the meeting with that token; the mobile app passes it to the Meet Hour SDK. The join answer
   also has \`joinUrl\`, that person's own link to open the meeting in a browser or the Meet Hour app. Never share it:
   it carries their token.

### Using Meet Hour contacts instead
If you already manage the people as Meet Hour contacts, you can join them as contacts: add them with the Add Contact
API (or pick existing ones), schedule the meeting with them as attendees (\`attend\`), and ask for the token with
\`contact_id\` instead of the app user fields. This is off in the kit; change \`scheduleMeeting\` and \`joinToken\`
in the backend's Meet Hour client (${web === 'nextjs' ? '\`web/lib/meethour.ts\`' : '\`web/app/Support/MeetHour.php\`'}) if you need it.
See https://portal.meethour.io/docs/api (Meetings › Generate JWT).

## How it works
- \`/api/kit/*\` is the kit API (see \`contract/kit-api.md\` in the starter kits repository): bookings, waiting room, join tokens, host dashboard.
- Joining: the backend creates the Meet Hour meeting and a join token; the web page embeds the meeting with
  \`meet-hour-react-web-sdk\` (or the external API script), the mobile app with the Meet Hour mobile SDK.
- Webhooks are checked with HMAC-SHA256 (\`X-Signature\`) before anything is stored.
- Data is kept in ${web === 'nextjs' ? 'a JSON file (`web/data/kit-store.json`)' : 'SQLite (`web/database/data/kit.sqlite`)'}; swap it for your database.

## Tests
\`\`\`bash
${web === 'nextjs' ? 'cd web && npm test' : 'cd web && php artisan test'}
${mobile === 'react-native' ? 'cd mobile && npm test' : 'cd mobile && flutter test'}
\`\`\`

Photos: Unsplash (free licence), credits in \`web/public/themes/CREDITS.md\`.
`;
}

function create({ theme, useCase, web, mobile, out }) {
  if (!STACKS.web[web] || !STACKS.mobile[mobile]) throw new Error(`Unknown stack: web=${web} mobile=${mobile}`);
  if (!catalog.useCases[useCase]) throw new Error(`Unknown use case ${useCase}`);
  if (theme !== 'my-brand' && !catalog.themes.some((t) => t.key === theme)) throw new Error(`Unknown theme ${theme}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const config = { theme, useCase, stacks: { web, mobile } };
  copyStack(STACKS.web[web].dir, join(out, 'web'));
  copyStack(STACKS.mobile[mobile].dir, join(out, 'mobile'), Boolean(STACKS.mobile[mobile].platforms));
  writeKitFiles(join(out, 'web'), STACKS.web[web], config);
  writeKitFiles(join(out, 'mobile'), STACKS.mobile[mobile], config);
  writeFileSync(join(out, 'kit.config.json'), JSON.stringify(config, null, 2) + '\n');
  writeFileSync(join(out, '.env.example'), envExample(web, theme === 'my-brand' ? 'my-brand' : theme));
  writeFileSync(join(out, 'docker-compose.yml'), compose(web));
  writeFileSync(join(out, 'README.md'), readme({ theme, useCase, web, mobile }));
  writeFileSync(join(out, '.gitignore'), '.env\nnode_modules/\n');
  console.log(`Kit ${theme}-${useCase} (${web} + ${mobile}) → ${relative(process.cwd(), out) || out}`);
}

if (args['in-place']) {
  const config = { theme: args.theme ?? 'clinic', useCase: args['use-case'] ?? 'telehealth' };
  for (const kind of ['web', 'mobile']) {
    for (const [, stack] of Object.entries(STACKS[kind])) {
      if (existsSync(join(root, stack.dir))) writeKitFiles(join(root, stack.dir), stack, { ...config, stacks: {} });
    }
  }
  console.log('Catalog, photos and kit.config.json written into stacks/*');
} else {
  const theme = args.theme ?? (args.release ? 'clinic' : undefined);
  const useCase = args['use-case'] ?? (args.release ? 'telehealth' : undefined);
  if (!theme || !useCase || !args.web || !args.mobile) {
    console.error('Usage: node scripts/create-kit.mjs --theme <key> --use-case <key> --web <nextjs|laravel> --mobile <react-native|flutter> [--out <dir>]');
    process.exit(1);
  }
  create({ theme, useCase, web: args.web, mobile: args.mobile, out: args.out ?? join(root, 'out', `${theme}-${useCase}`) });
}
