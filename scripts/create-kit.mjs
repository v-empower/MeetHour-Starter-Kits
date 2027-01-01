#!/usr/bin/env node
// Assemble a starter kit project: web/ (a web stack with its own backend), mobile/ (a mobile stack), the theme catalog,
// the 22 theme photos, kit.config.json, README.md, .env.example and docker-compose.yml.
//
// Every stack describes itself in stacks/<kind>/<id>/kit.stack.json (see stacks/README.md); nothing here is per stack.
//
//   node scripts/create-kit.mjs --theme clinic --use-case telehealth --web nextjs --mobile react-native [--out out/clinic-telehealth]
//   node scripts/create-kit.mjs --in-place [--theme clinic --use-case telehealth] [--stack <id>]   catalog, photos, kit.config.json into stacks/*
//   node scripts/create-kit.mjs --part web --web nextjs --out out/web-nextjs           one half of a kit (release archives)
//   node scripts/create-kit.mjs --part mobile --mobile flutter --out out/mobile-flutter
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const catalog = JSON.parse(readFileSync(join(root, 'catalog/kit-catalog.json'), 'utf8'));

/** Every stack in stacks/<kind>/<id>/kit.stack.json, by kind and id. */
export function loadStacks() {
  const out = { web: {}, mobile: {}, desktop: {} };
  for (const kind of Object.keys(out)) {
    const base = join(root, 'stacks', kind);
    if (!existsSync(base)) continue;
    for (const id of readdirSync(base).sort()) {
      const file = [join(base, id, 'kit.stack.json'), join(base, id, 'kit-stack.json')].find((f) => existsSync(f));
      if (!file) continue;
      const d = fromLegacy(JSON.parse(readFileSync(file, 'utf8')));
      if (d.id !== id || d.kind !== kind) throw new Error(`${relative(root, file)}: id/kind must be ${id}/${kind}`);
      out[kind][id] = { kitDir: 'kit', status: 'building', run: [], test: [], limits: [], ...d, dir: `stacks/${kind}/${id}` };
    }
  }
  return out;
}
/** The first descriptor format (kit-stack.json: readme.dev/test/client/store, env, dataPath), read as kit.stack.json. */
function fromLegacy(d) {
  if (!d.readme && !d.dataPath && !(d.env && !Array.isArray(d.env))) return d;
  const { readme = {}, env, dataPath, ...rest } = d;
  const out = { ...rest };
  if (readme.dev) out.run = readme.dev;
  if (typeof readme.run === 'string') out.runBlock = readme.run;
  else if (Array.isArray(readme.run)) out.run = readme.run;
  if (readme.test) out.test = Array.isArray(readme.test) ? readme.test : [readme.test];
  if (readme.client) out.client = readme.client;
  if (readme.store) out.store = readme.store;
  if (d.kind === 'web') out.compose = { environment: env && !Array.isArray(env) ? env : {}, volumes: [`kit-data:${dataPath ?? '/app/data'}`], ...(rest.compose ?? {}) };
  return out;
}
export const STACKS = loadStacks();

const SKIP = new Set(['node_modules', '.next', 'vendor', '.expo', 'build', '.dart_tool', '.gradle', 'Pods', 'DerivedData', '.idea', '.turbo', 'coverage', 'ios', 'android', '.env', '.env.local', 'kit-store.json', 'database.sqlite', 'test-results', 'next-env.d.ts', 'tsconfig.tsbuildinfo',
  'kit.sqlite', 'kit.sqlite-journal', 'kit.sqlite-wal', 'kit.sqlite-shm', '.phpunit.result.cache', '.phpunit.cache', '__pycache__', '.venv', 'venv', '.pytest_cache', 'bin', 'obj', 'target', '.angular', 'dist', '.svelte-kit', '.nuxt', '.output', 'tmp', 'log', '_build', 'deps', '.mypy_cache', '.ruff_cache', 'kit.stack.json', 'kit-stack.json', '.vite', '.astro', '.react-router', '.nuxtrc', '.DS_Store', '.kotlin', 'kit.db', 'kit.db-journal', 'db.sqlite3', 'xcuserdata', '.build', 'local.properties']);

function copyStack(stack, to) {
  const from = join(root, stack.dir);
  const extraSkip = new Set(stack.skip ?? []);
  const keep = stack.keep ?? [];
  cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      const rel = relative(from, src);
      if (!rel) return true;
      const parts = rel.split(/[\\/]/);
      const top = parts[0];
      if (extraSkip.has(rel) || extraSkip.has(top)) return false;
      if (stack.platforms && (top === 'ios' || top === 'android')) return !parts.some((p) => ['build', 'Pods', '.gradle', '.cxx', 'DerivedData', 'xcuserdata', 'local.properties', '.kotlin'].includes(p)) && !rel.includes('ephemeral');
      if (parts.some((p) => SKIP.has(p)) && !keep.some((k) => rel === k || rel.startsWith(`${k}/`) || k.startsWith(`${rel}/`))) return false;
      if (top === stack.kitDir && parts[1] === 'catalog.json') return false;
      if (rel === (stack.configPath ?? 'kit.config.json')) return false;
      if (stack.photos && rel.startsWith(`${stack.photos}/`) && rel.endsWith('.jpg')) return false;
      // Laravel's storage/ keeps its folders (with their .gitignore), not their runtime files.
      if (top === 'storage' && parts.length > 2 && !rel.endsWith('.gitignore') && !statSync(src).isDirectory()) return false;
      if (rel.startsWith('bootstrap/cache/') && !rel.endsWith('.gitignore')) return false;
      return true;
    },
  });
  // A frontend-only stack runs on another stack's kit API server (descriptor "server": { "stack", "from", "to" }).
  if (stack.server) {
    const s = stack.server;
    const serverStack = STACKS.web[s.stack];
    if (!serverStack) throw new Error(`${stack.id}: server stack ${s.stack} not found`);
    const base = join(root, serverStack.dir, s.from ?? '.');
    cpSync(base, join(to, s.to ?? 'server'), {
      recursive: true,
      filter: (src) => !relative(base, src).split(/[\\/]/).some((p) => SKIP.has(p) || (s.skip ?? []).includes(p)),
    });
  }
}

function writeKitFiles(dir, stack, config) {
  mkdirSync(join(dir, stack.kitDir), { recursive: true });
  writeFileSync(join(dir, stack.kitDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
  const configPath = join(dir, stack.configPath ?? 'kit.config.json');
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  for (const extra of stack.kitCopies ?? []) {
    // Some stacks read the catalog / config from a second place too (an Android assets folder, an SPA's public/).
    mkdirSync(join(dir, extra), { recursive: true });
    writeFileSync(join(dir, extra, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
    writeFileSync(join(dir, extra, 'kit.config.json'), JSON.stringify(config, null, 2) + '\n');
  }
  if (stack.photos) {
    mkdirSync(join(dir, stack.photos), { recursive: true });
    for (const f of readdirSync(join(root, 'catalog/photos'))) cpSync(join(root, 'catalog/photos', f), join(dir, stack.photos, f));
  }
}

export function envExample(web, theme) {
  const extra = (web.env ?? []).length ? `\n# ${web.label}\n${web.env.join('\n')}\n` : '';
  return `# Meet Hour starter kit. Copy to .env, fill in what you have, then: docker compose up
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

# Payments (paid sessions, marketplace, live shopping, fundraising). Empty = test payments: nothing is charged.
# Stripe dashboard › Developers › API keys (test keys work), and the signing secret of a webhook to <your URL>/api/webhooks/stripe
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
# Price of a paid booking in cents (empty = the use case's price) and its currency
KIT_PRICE=
KIT_CURRENCY=

# Optional
KIT_TIMEZONE=UTC
KIT_JOIN_EARLY_MINUTES=10
KIT_PUBLIC_URL=http://localhost:${web.port}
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
${extra}`;
}

export function compose(web) {
  if (web.compose?.file) return readFileSync(join(root, web.dir, web.compose.file), 'utf8');
  const c = web.compose ?? {};
  const env = Object.entries(c.environment ?? {});
  const vols = c.volumes ?? [];
  const lines = [
    `# docker compose up: the web app and kit API on http://localhost:${web.port}`,
    'services:',
    '  web:',
    '    build: ./web',
    `    ports: ["${web.port}:${web.port}"]`,
    '    env_file: [.env]',
  ];
  if (env.length) lines.push('    environment:', ...env.map(([k, v]) => `      ${k}: ${JSON.stringify(String(v))}`));
  if (vols.length) lines.push(`    volumes: [${vols.join(', ')}]`);
  lines.push('    restart: unless-stopped');
  const named = [...new Set(vols.map((v) => v.split(':')[0]).filter((v) => !v.startsWith('.') && !v.startsWith('/')))];
  if (named.length) lines.push('volumes:', ...named.map((v) => `  ${v}:`));
  return lines.join('\n') + '\n';
}

const code = (lines) => '```bash\n' + lines.join('\n') + '\n```';

/** The kit's README. Without a mobile stack (release archives) the mobile part points at mobile/README.md; the
 *  portal's download fills the <!-- kit:... --> blocks with the chosen theme, use case and mobile stack. */
export function readme({ theme, useCase, web, mobile }) {
  const w = STACKS.web[web];
  const m = mobile ? (STACKS.mobile[mobile] ?? STACKS.desktop[mobile]) : null;
  const t = theme ? (catalog.themes.find((x) => x.key === theme) ?? { name: 'My brand' }) : null;
  const u = useCase ? catalog.useCases[useCase] : null;
  const port = w.port;
  const title = t && u ? `${t.name} · ${u.name}` : `Meet Hour starter kit · ${w.label}`;
  const intro = u
    ? `Theme: **${t.name}** (the same look as the Meet Hour dashboard theme). Use case: **${u.name}**: ${u.summary}`
    : 'Theme and use case: `kit.config.json` (any of the 22 themes, or My brand; any use case).';
  const limits = [...(w.limits ?? []), ...((m?.limits) ?? [])];
  const appDir = m?.kind === 'desktop' ? 'desktop' : 'mobile';
  const appWord = m?.kind === 'desktop' ? 'desktop app' : 'mobile app';
  return `<!-- kit:title -->
# ${title}
<!-- /kit:title -->

A complete video app built on [Meet Hour](https://meethour.io): a **${w.label}** web app and a <!-- kit:mobile -->**${m ? m.label : 'mobile'}**<!-- /kit:mobile --> ${appWord}
sharing one backend. <!-- kit:intro -->${intro}<!-- /kit:intro -->

It runs right away in **demo mode** (sample data and a 10-minute test meeting, no keys needed). Add your Meet Hour
keys to use your own account.

## Run it

\`\`\`bash
cp .env.example .env
docker compose up
\`\`\`

Open http://localhost:${port}. The host dashboard is at http://localhost:${port}/host (code \`demo\` in demo mode).

Without Docker:
${code(w.run)}

${m?.kind === 'desktop' ? '### Desktop app' : '### Mobile app'}
Start the web app first (the ${appWord} uses its API), then:
${m ? (m.runBlock ?? `${code(m.run)}\n${m.runNote ?? ''}`) : 'see `mobile/README.md` (install, run on a simulator or a phone, tests).'}

${m?.kind === 'desktop'
    ? `The desktop app finds the backend at \`http://localhost:${port}\` (\`apiPort\` in \`desktop/kit.config.json\`); for a deployed backend, set \`apiUrl\` there. The app name comes from \`desktop/kit.config.json\`; the screens follow the server's theme.`
    : `The mobile app finds the backend at ${m?.os === 'android' ? `\`http://10.0.2.2:${port}\` on the Android emulator` : m?.os === 'ios' ? `\`http://localhost:${port}\` on the iOS Simulator` : `\`http://localhost:${port}\` (iOS Simulator) or \`http://10.0.2.2:${port}\` (Android emulator)`}
(\`apiPort\` in \`mobile/kit.config.json\`).
On a phone, set \`apiUrl\` in \`mobile/kit.config.json\` to your computer's address (for example \`http://192.168.1.20:${port}\`). The app name and icon colour on the phone come from \`mobile/kit.config.json\` when the app is built; the screens follow the server's theme.${m?.os === 'ios' ? '' : '\nAndroid release builds are signed with a debug key so they install for testing; sign with your own upload key before you publish on Google Play.'}`}

## What's inside
| Folder | What |
|---|---|
| \`web/\` | ${w.label}: pages (home, ${u ? u.pages.filter((p) => p !== 'home').join(', ') : 'booking, waiting room, video visit, host dashboard'}) and the kit API (\`/api/kit/*\`, \`/api/webhooks/meethour\`, \`/api/webhooks/stripe\`) |
| \`${appDir}/\` | ${m ? m.label : 'The mobile app'}: the same screens, ${m?.kind === 'desktop' ? 'with the meeting in the app window (Meet Hour External API)' : 'with the Meet Hour mobile SDK'} |
| \`kit.config.json\` | Theme and use case (also in \`web/\` and \`${appDir}/\`) |
| \`web/${w.kitDir}/catalog.json\` | The 22 themes and the use cases with their texts |

Change the theme any time: set \`"theme"\` in the three \`kit.config.json\` files (or \`KIT_THEME\` in \`.env\`) to one of
${catalog.themes.map((x) => `\`${x.key}\``).join(', ')}.

## Use your Meet Hour account
1. Sign up at https://meethour.io (Developer plan or a trial${u?.plan === 'webinar' ? '; this use case needs the **Webinar plan**' : ''}) and open **Developers** in the dashboard.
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
in the backend's Meet Hour client (\`${w.client ?? 'web/'}\`) if you need it.
See https://portal.meethour.io/docs/api (Meetings › Generate JWT).
${featureNotes(u)}
## How it works
- \`/api/kit/*\` is the kit API (see \`contract/kit-api.md\` in the starter kits repository): bookings, waiting room, join tokens, payments, host dashboard.
- Joining: the backend creates the Meet Hour meeting and a join token; the web page embeds the meeting with
  ${w.embed ?? w.sdk ?? "the Meet Hour External API script"}, the mobile app with the Meet Hour mobile SDK.
- Webhooks are checked with HMAC-SHA256 (\`X-Signature\`) before anything is stored.
- Data is kept in ${w.store ?? 'a small local store'}; swap it for your database.

## Tests
${code([...w.test, ...(m ? m.test : ['# mobile: see mobile/README.md'])])}
${limits.length ? `\n## Known limits\n${limits.map((l) => `- ${l}`).join('\n')}\n` : ''}
Photos: Unsplash (free licence), credits in \`web/${w.photos ?? 'public/themes'}/CREDITS.md\`.
`;
}

function featureNotes(u) {
  const parts = [];
  const all = !u;
  if (all || u.payment) parts.push(`### Payments${all ? ' (paid sessions, marketplace, live shopping, fundraising)' : ''}
${all || u.payment?.mode === 'booking' ? 'A booking is paid before the person can join. ' : ''}${all || u.payment?.mode === 'products' ? 'People buy products (or give) from the home and visit pages. ' : ''}Payments use **Stripe Checkout** on your own Stripe account:
put \`STRIPE_SECRET_KEY\` and \`STRIPE_WEBHOOK_SECRET\` in \`.env\` (test keys work) and add a Stripe webhook for
\`checkout.session.completed\` pointing at \`https://<your public URL>/api/webhooks/stripe\`. Without a key the kit uses
**test payments**: the Pay button marks it paid and nothing is charged (the pages say so). Prices are in
\`kit.config.json\` / \`KIT_PRICE\` (cents) and \`KIT_CURRENCY\`. Razorpay and PayPal are not built in: swap the Stripe
calls in the backend for your provider. Meet Hour's own paid webinar registration (Webinar plan) is another way to charge for webinars.
`);
  if (all || u.observer) parts.push(`### Silent observer${all ? ' (quality review)' : ''}
On the host dashboard, **Observe silently** lets a supervisor watch a call without being shown (Meet Hour Ghost mode):
the meeting is scheduled with \`ghost_owner\` and the observer's token is issued for your account's own e-mail.
Ghost mode needs a Meet Hour plan with Ghost mode and one visible moderator (the host joins first). In demo mode the
observer is visible to others (the page says so).
`);
  if (all || u.whiteLabel) parts.push(`### White-label${all ? ' (white-label use case)' : ''}
The meeting shows no Meet Hour branding (watermark, "Powered by Meet Hour" and the app-download logo are turned off in
the token's Conference UI Settings) and uses your brand's name and logo. Run it on your own conference domain with
\`MEETHOUR_CONFERENCE_DOMAIN\` once Meet Hour has set it up for your account. Removing the branding needs a Meet Hour
plan that allows it.
`);
  if (all || u.plan === 'webinar') parts.push(`### Webinar plan${all ? ' (webinar, town hall, live shopping, fundraising)' : ''}
In live mode this use case needs the Meet Hour **Webinar plan**; without it the kit shows "This needs the Meet Hour
Webinar plan". Demo mode works without it.
`);
  return parts.length ? `\n## Use case features\n${parts.join('\n')}` : '';
}

export function configFor({ theme, useCase, web, mobile }) {
  const c = { theme, useCase, stacks: { web, mobile } };
  if (web && STACKS.web[web]?.port) c.apiPort = STACKS.web[web].port;
  return c;
}

/** The web half: web/, README.md, .env.example, docker-compose.yml, kit.config.json, .gitignore. */
export function createWebPart({ theme, useCase, web, mobile, out }) {
  const w = STACKS.web[web];
  const config = configFor({ theme, useCase, web, mobile });
  copyStack(w, join(out, 'web'));
  writeKitFiles(join(out, 'web'), w, config);
  writeFileSync(join(out, 'kit.config.json'), JSON.stringify(config, null, 2) + '\n');
  writeFileSync(join(out, '.env.example'), envExample(w, theme));
  writeFileSync(join(out, 'docker-compose.yml'), compose(w));
  writeFileSync(join(out, 'README.md'), readme({ theme: mobile ? theme : null, useCase: mobile ? useCase : null, web, mobile }));
  writeFileSync(join(out, '.gitignore'), '.env\nnode_modules/\n');
}

/** The app half: mobile/ for a mobile stack, desktop/ for a desktop stack (Electron, Tauri). */
export function createMobilePart({ theme, useCase, web, mobile, out }) {
  const m = STACKS.mobile[mobile] ?? STACKS.desktop[mobile];
  copyStack(m, join(out, m.kind));
  writeKitFiles(join(out, m.kind), m, configFor({ theme, useCase, web, mobile }));
}

export function create({ theme, useCase, web, mobile, out }) {
  if (!STACKS.web[web] || !(STACKS.mobile[mobile] ?? STACKS.desktop[mobile])) throw new Error(`Unknown stack: web=${web} mobile/desktop=${mobile}`);
  if (!catalog.useCases[useCase]) throw new Error(`Unknown use case ${useCase}`);
  if (theme !== 'my-brand' && !catalog.themes.some((t) => t.key === theme)) throw new Error(`Unknown theme ${theme}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  createWebPart({ theme, useCase, web, mobile, out });
  createMobilePart({ theme, useCase, web, mobile, out });
  console.log(`Kit ${theme}-${useCase} (${web} + ${mobile}) → ${relative(process.cwd(), out) || out}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []));
  if (args['in-place']) {
    const theme = args.theme ?? 'clinic';
    const useCase = args['use-case'] ?? 'telehealth';
    for (const kind of ['web', 'mobile', 'desktop']) {
      for (const stack of Object.values(STACKS[kind])) {
        if (args.stack && args.stack !== stack.id) continue;
        writeKitFiles(join(root, stack.dir), stack, { theme, useCase, stacks: {}, ...(stack.port ? { apiPort: stack.port } : {}) });
      }
    }
    console.log('Catalog, photos and kit.config.json written into stacks/*');
  } else if (args.part) {
    const out = args.out;
    if (!out) throw new Error('--out is required with --part');
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const theme = args.theme ?? 'clinic';
    const useCase = args['use-case'] ?? 'telehealth';
    if (args.part === 'web') createWebPart({ theme, useCase, web: args.web, mobile: null, out });
    else createMobilePart({ theme, useCase, web: null, mobile: args.mobile, out });
    console.log(`Part ${args.part} ${args.web ?? args.mobile} → ${out}`);
  } else {
    if (!args.theme || !args['use-case'] || !args.web || !args.mobile) {
      console.error(`Usage: node scripts/create-kit.mjs --theme <key> --use-case <key> --web <${Object.keys(STACKS.web).join('|')}> --mobile <${Object.keys(STACKS.mobile).join('|')}> [--out <dir>]`);
      process.exit(1);
    }
    create({ theme: args.theme, useCase: args['use-case'], web: args.web, mobile: args.mobile, out: args.out ?? join(root, 'out', `${args.theme}-${args['use-case']}`) });
  }
}
