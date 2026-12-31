// Theme tokens (the same as every other stack), My brand, and Meeting look and behaviour (contract › Conference UI
// Settings + Config Settings): the layers, the host's Meeting settings, white-label, and the mobile feature flags.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as look from '../src/lib/server/conference';
import { appName, catalog, theme } from '../src/lib/server/kit';
import { contrast, themeCss, tokens } from '../src/lib/server/theme';
import { api, asHost, book, reset, useKit } from './helpers';

useKit();

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'theme-tokens.json'), 'utf8'));

/** A kit folder with its own kit.config.json (the catalog copied in). */
function kitRoot(config: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'kit-root-'));
  mkdirSync(join(root, 'kit'));
  writeFileSync(join(root, 'kit', 'catalog.json'), readFileSync(join(process.cwd(), 'kit', 'catalog.json')));
  writeFileSync(join(root, 'kit.config.json'), JSON.stringify(config));
  return root;
}

describe('themes', () => {
  it('gives every dashboard theme the same light and dark tokens as the other stacks', () => {
    expect(catalog().themes).toHaveLength(22);
    for (const t of catalog().themes) expect([t.key, tokens(t)]).toEqual([t.key, fixture[t.key]]);
  });
  it('keeps text and buttons readable in every theme, light and dark', () => {
    for (const t of catalog().themes) {
      const { light, dark } = tokens(t);
      expect(contrast(light['--primary'], light['--on-primary']), t.key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--text'], light['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(dark['--text'], dark['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(light['--band-text'], light['--band-bg']), t.key).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('writes CSS that follows the system scheme and the switch', () => {
    const css = themeCss(theme());
    expect(css).toContain(':root{--primary:');
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
    expect(css).toContain(':root[data-scheme="dark"]{');
  });
  it('KIT_THEME picks the theme; an unknown key falls back to clinic', async () => {
    reset({ KIT_THEME: 'yoga' });
    expect((await api('GET', '/api/kit/health')).json).toMatchObject({ ok: true, mode: 'demo', theme: 'yoga', useCase: 'telehealth', version: catalog().version });
    reset({ KIT_THEME: 'nope' });
    expect(theme().key).toBe('clinic');
  });
  it('My brand: KIT_BRAND_* over kit.config.json brand over the corporate theme', async () => {
    const root = kitRoot({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Config Brand', colors: { accent: '#123456' } } });
    reset({ KIT_ROOT: root, KIT_THEME: '', KIT_USE_CASE: '' });
    expect(theme()).toMatchObject({ key: 'my-brand', name: 'Config Brand' });
    expect(theme().colors.accent).toBe('#123456');
    reset({ KIT_ROOT: root, KIT_THEME: '', KIT_USE_CASE: '', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0EA5E9', KIT_BRAND_LOGO_URL: 'https://example.com/logo.png' });
    const t = theme();
    expect(t.colors).toMatchObject({ primary: '#0ea5e9', primary_hover: '#0ea5e9', dark: '#064a69' });
    expect(t.texts.text1).toBe(catalog().themes.find((x) => x.key === 'corporate')!.texts.text1);
    expect(appName()).toBe('Bright Dental');
    const c = (await api('GET', '/api/kit/config')).json;
    expect(c.appName).toBe('Bright Dental');
    expect(c.brand).toEqual({ name: 'Bright Dental', colors: t.colors, logo: 'https://example.com/logo.png' });
    expect(c.theme.photoUrl).toBe(`http://localhost:4321/${t.photo}`);
    expect(look.settings().ui).toMatchObject({ APP_NAME: 'Bright Dental', DEFAULT_LOGO_URL: 'https://example.com/logo.png', ACCENT1_COLOR: '#0ea5e9' });
    rmSync(root, { recursive: true, force: true });
  });
  it('other themes have no brand in the config answer, and the demo host code hint', async () => {
    const c = (await api('GET', '/api/kit/config')).json;
    expect(c).toMatchObject({ mode: 'demo', appName: 'Clinic', brand: null, hostCodeHint: 'demo', conference: { domain: 'meethour.io' } });
    expect(c.theme.photoUrl).toBe('http://localhost:4321/themes/clinic.jpg');
  });
});

describe('Meeting look and behaviour', () => {
  it('starts from the use case preset with the theme colours', () => {
    reset({ KIT_USE_CASE: 'classroom' });
    const s = look.settings();
    expect(s.toolbar).toEqual(catalog().useCases.classroom.conference.toolbar);
    expect(s.meetingOptions).toEqual(catalog().useCases.classroom.conference.meeting_options);
    expect(s.ui).toMatchObject({ APP_NAME: 'Clinic', THEME_STYLE: 'solid', ACCENT1_COLOR: theme().colors.primary, SECONDARY_COLOR: theme().colors.dark });
    expect(s.configSource).toBe('kit');
    expect(look.uiConfig(s)).toMatchObject({ applyMeetingSettings: 'true', TOOLBAR_BUTTONS: s.toolbar });
  });
  it('layers kit.config.json (account snapshot, then ui / config) and the host\'s choices on top', async () => {
    const root = kitRoot({
      theme: 'clinic', useCase: 'booking',
      conference: { account: { ui: { SHOW_JITSI_WATERMARK: 'x', TOOLBAR_BUTTONS: ['camera'] }, config: { startAudioMuted: 5 } }, ui: { ACCENT1_COLOR: '#111111', TOOLBAR_BUTTONS: ['microphone', 'camera', 'hangup'] }, config: { requireDisplayName: true } },
    });
    reset({ KIT_ROOT: root, KIT_THEME: '', KIT_USE_CASE: '' });
    let s = look.settings();
    expect(s.toolbar).toEqual(['microphone', 'camera', 'hangup']);
    expect(s.ui.ACCENT1_COLOR).toBe('#111111');
    expect(s.ui.TOOLBAR_BUTTONS).toBeUndefined();
    expect(s.config).toMatchObject({ startAudioMuted: 5, requireDisplayName: true });
    await api('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'nope', 'chat'], themeColors: false, config: { startAudioMuted: 999, nope: 1 } }, asHost());
    s = look.settings();
    expect(s.toolbar).toEqual(['microphone', 'chat']);
    expect(s.themeColors).toBe(false);
    expect(s.config.nope).toBeUndefined();
    expect(s.config.startAudioMuted).toBeLessThanOrEqual(100);
    expect((await api('POST', '/api/kit/host/conference/reset', {}, asHost())).json.settings.toolbar).toEqual(['microphone', 'camera', 'hangup']);
    rmSync(root, { recursive: true, force: true });
  });
  it('GET /host/conference answers the settings, the button list and the options', async () => {
    const r = (await api('GET', '/api/kit/host/conference', undefined, asHost())).json;
    expect(Object.keys(r.settings).sort()).toEqual(['config', 'configSource', 'meetingOptions', 'themeColors', 'toolbar', 'ui']);
    expect(r.toolbar.length).toBeGreaterThan(40);
    expect(r.configOptions.length).toBeGreaterThan(0);
    expect(r.mode).toBe('demo');
  });
  it('white-label: no Meet Hour branding in the meeting', () => {
    reset({ KIT_USE_CASE: 'white-label' });
    const s = look.settings();
    expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true' });
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
    expect(look.featureFlags(s)['prejoinpage.enabled']).toBe(false);
  });
  it('every join carries conference { toolbar, config, featureFlags } with only the flags the SDKs act on', async () => {
    reset({ KIT_USE_CASE: 'booking' });
    const { booking, guestToken } = await book();
    const { conference } = (await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken })).json.join;
    expect(conference.toolbar).toEqual(look.settings().toolbar);
    expect(Object.keys(conference.featureFlags).sort()).toEqual(['invite.enabled', 'live-streaming.enabled', 'prejoinpage.enabled', 'recording.enabled', 'tile-view.enabled', 'toolbox.enabled', 'video-share.enabled', 'welcomepage.enabled']);
  });
});
