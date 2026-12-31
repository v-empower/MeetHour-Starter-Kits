// Meeting look and behaviour: the layers (use case preset → theme colours → kit.config.json account → ui / config →
// the host's Meeting settings), white-label, and what a join carries (toolbar, config, mobile feature flags).
import { book, createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

const settings = async () => (await (await kit.host()).get('/api/kit/host/conference').expect(200)).body.settings;

it('starts from the use case preset with the theme colours and the app name', async () => {
  const s = await settings();
  const config = (await kit.api().get('/api/kit/config')).body;
  expect(s.toolbar).toEqual(config.useCase.conference.toolbar);
  expect(s.ui).toMatchObject({ THEME_STYLE: 'solid', ACCENT1_COLOR: config.theme.colors.primary, BRAND_WATERMARK_BACKGROUND: config.theme.colors.primary,
    SECONDARY_COLOR: config.theme.colors.dark, ACCENT2_COLOR: config.theme.colors.accent, APP_NAME: config.appName });
  expect(s.ui.TOOLBAR_BUTTONS).toBeUndefined();
  expect(s.config).toEqual(config.useCase.conference.config);
  expect(s.meetingOptions).toEqual(config.useCase.conference.meeting_options);
});

it('kit.config.json: account settings, then the Studio ui/config, then the host choice win', async () => {
  kit.kitConfig({
    conference: {
      account: { ui: { ACCENT1_COLOR: '#111111', DISABLE_TOURS: 'false' }, config: { startAudioMuted: 3 } },
      ui: { ACCENT1_COLOR: '#222222', TOOLBAR_BUTTONS: ['microphone', 'camera', 'hangup'] },
      config: { requireDisplayName: false },
    },
  });
  let s = await settings();
  expect(s.ui.ACCENT1_COLOR).toBe('#222222');
  expect(s.ui.DISABLE_TOURS).toBe('false');
  expect(s.toolbar).toEqual(['microphone', 'camera', 'hangup']);
  expect(s.config).toMatchObject({ startAudioMuted: 3, requireDisplayName: false });
  const host = await kit.host();
  await host.post('/api/kit/host/conference').send({ toolbar: ['chat', 'hangup'], config: { requireDisplayName: true } }).expect(200);
  s = await settings();
  expect(s.toolbar).toEqual(['chat', 'hangup']);
  expect(s.config.requireDisplayName).toBe(true);
  kit.kitConfig({ conference: { themeColors: false } });
  await host.post('/api/kit/host/conference/reset');
  expect((await settings()).ui.ACCENT1_COLOR).toBeUndefined();
});

it('white-label: no Meet Hour branding in the meeting, straight in, the embed meeting option', async () => {
  process.env.KIT_USE_CASE = 'white-label';
  const s = await settings();
  expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true' });
  expect(s.config.prejoinPageEnabled).toBe(false);
  expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
  const home = await kit.api().get('/').expect(200);
  expect(home.text).not.toContain('Video meetings by');
});

it('my-brand logo goes into DEFAULT_LOGO_URL (https only)', async () => {
  Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme', KIT_BRAND_LOGO_URL: 'https://example.com/logo.png' });
  expect((await settings()).ui).toMatchObject({ DEFAULT_LOGO_URL: 'https://example.com/logo.png', APP_NAME: 'Acme' });
  process.env.KIT_BRAND_LOGO_URL = 'http://example.com/logo.png';
  expect((await settings()).ui.DEFAULT_LOGO_URL).toBeUndefined();
});

it('a join carries the toolbar (for configOverwrite.toolbarButtons), the config and the mobile feature flags', async () => {
  process.env.KIT_USE_CASE = 'classroom';
  const { booking, guestToken } = await book(kit);
  const j = (await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200)).body.join;
  const s = await settings();
  expect(j.conference.toolbar).toEqual(s.toolbar);
  expect(j.conference.config).toEqual(s.config);
  expect(Object.keys(j.conference.featureFlags).sort()).toEqual(['invite.enabled', 'live-streaming.enabled', 'prejoinpage.enabled', 'recording.enabled', 'tile-view.enabled', 'toolbox.enabled', 'video-share.enabled', 'welcomepage.enabled']);
  expect(j.conference.featureFlags['tile-view.enabled']).toBe(s.toolbar.includes('tileview'));
  expect(j.conference.featureFlags['welcomepage.enabled']).toBe(false);
  // The demo token request: ui_config with applyMeetingSettings, the kit's Config Settings, the use case options.
  const asked = kit.http.to('/starter-kits/demo/token').at(-1)!.body;
  expect(asked).toMatchObject({ role: 'guest', lobby: false, ui_config: { applyMeetingSettings: 'true', TOOLBAR_BUTTONS: s.toolbar }, config: s.config });
  expect(asked.options).toEqual(s.meetingOptions.filter((o: string) => ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS', 'ENABLE_EMBEED_MEETING'].includes(o)));
});
