#!/usr/bin/env node
// Overflow check: opens each page at 390, 768, 1024, 1280, 1440 and 1920 px wide, in light and dark, and counts
// anything that sticks out (page scrolling sideways, text or boxes cut off). Every kit page must give TOTAL 0.
//   node scripts/verify/overflow.mjs http://localhost:3000 / /book /host [/visit/<id>/waiting?token=...]
// Env: WIDTHS=390,768  SCHEMES=light,dark  COOKIE=name=value (e.g. kit_host=<cookie> for host pages)  WAIT=900 ms
//      SHOT=<folder> saves full-page screenshots (keep them out of the repository)  VERBOSE=1  SHOW=6
// Needs Google Chrome installed and playwright-core (npm i --no-save playwright-core in scripts/verify).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, 'package.json'));
const { chromium } = require('playwright-core');
const checker = readFileSync(join(here, 'overflow-check.js'), 'utf8');
const [base, ...pages] = process.argv.slice(2);
if (!base || !pages.length) { console.error('Usage: node scripts/verify/overflow.mjs <base URL> <page> [page ...]'); process.exit(2); }
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome', headless: true });
const widths = (process.env.WIDTHS || '390,768,1024,1280,1440,1920').split(',').map(Number);
const schemes = (process.env.SCHEMES || 'light,dark').split(',');
let total = 0;
for (const p of pages) for (const scheme of schemes) for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, colorScheme: scheme });
  if (process.env.COOKIE) { const [name, ...rest] = process.env.COOKIE.split('='); await ctx.addCookies([{ name, value: rest.join('='), url: base }]); }
  const page = await ctx.newPage();
  await page.goto(base + p, { waitUntil: 'load' });
  await page.waitForTimeout(Number(process.env.WAIT || 900));
  const res = await page.evaluate(checker);
  total += res.count;
  if (res.count || process.env.VERBOSE) console.log(`${p} ${scheme} @${w}: ${res.count}`);
  for (const i of res.issues.slice(0, Number(process.env.SHOW || 6))) console.log(`   - ${i.kind} ${i.by}px ${i.el || ''}`);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${p.replace(/\W+/g, '_')}_${scheme}_${w}.png`, fullPage: true });
  await ctx.close();
}
await browser.close();
console.log('TOTAL', total);
process.exit(total ? 1 : 0);
