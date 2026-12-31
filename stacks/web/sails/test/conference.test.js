const { afterEach, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { appName, catalog, theme, useCase } = require('../api/lib/kit');
const look = require('../api/lib/conference');
const { cleanup, liveMode, setup, writeKitConfig } = require('./helpers');

beforeEach(setup);
afterEach(cleanup);

describe('conference settings (Conference UI Settings + Config Settings)', () => {
  it('starts from the use case preset with the theme colours', () => {
    process.env.KIT_USE_CASE = 'classroom';
    const s = look.settings();
    assert.ok(s.toolbar.includes('whiteboard'));
    assert.ok(s.toolbar.includes('breakout-rooms'));
    assert.ok(s.meetingOptions.includes('ENABLE_BREAKOUT_ROOMS'));
    const ui = look.uiConfig(s);
    assert.equal(ui.ACCENT1_COLOR, theme().colors.primary);
    assert.equal(ui.SECONDARY_COLOR, theme().colors.dark);
    assert.equal(ui.ACCENT2_COLOR, theme().colors.accent);
    assert.equal(ui.THEME_STYLE, 'solid');
    assert.equal(ui.APP_NAME, appName());
    assert.deepEqual(ui.TOOLBAR_BUTTONS, s.toolbar);
    assert.equal(ui.applyMeetingSettings, 'true'); // the meeting applies the token's settings (native apps: their toolbar)
    const flags = look.featureFlags(s);
    assert.equal(flags['recording.enabled'], true);
    assert.equal(flags['invite.enabled'], false);
    assert.equal(flags['welcomepage.enabled'], false);
    // Only flags the mobile SDKs act on.
    assert.deepEqual(Object.keys(flags), ['invite.enabled', 'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'video-share.enabled', 'toolbox.enabled', 'prejoinpage.enabled', 'welcomepage.enabled']);
    assert.equal(s.configSource, 'kit'); // demo mode always sends the kit's Config Settings
    assert.deepEqual(Object.keys(look.forJoin(s)), ['toolbar', 'config', 'featureFlags']);
  });

  it('lets the host change toolbar, colours and config, and keeps only known values', () => {
    const s = look.saveHostChoice({
      toolbar: ['microphone', 'chat', 'not-a-button', 'hangup'], themeColors: false,
      config: { prejoinPageEnabled: false, customResolution: '9999', startAudioMuted: 500, unknownOption: true },
    });
    assert.deepEqual(s.toolbar, ['microphone', 'chat', 'hangup']);
    assert.equal(look.uiConfig(s).ACCENT1_COLOR, undefined);
    assert.equal(s.config.prejoinPageEnabled, false);
    assert.equal(s.config.startAudioMuted, 100);
    assert.equal(s.config.customResolution, '720');
    assert.equal(s.config.unknownOption, undefined);
    assert.equal(look.featureFlags(s)['prejoinpage.enabled'], false);
    assert.deepEqual(look.resetHostChoice().toolbar, useCase().conference.toolbar);
    assert.equal(look.settings().themeColors, true);
  });

  it('sends config only when the kit uses its own Config Settings (live mode)', () => {
    liveMode();
    assert.equal(look.settings().configSource, 'account');
    assert.equal(look.configFor(), undefined);
    look.saveHostChoice({ configSource: 'kit' });
    assert.equal(look.configFor()?.prejoinPageEnabled, true);
  });

  it('layers the account snapshot, then the Studio choices, then the host', () => {
    liveMode();
    writeKitConfig({ theme: 'clinic', useCase: 'telehealth', conference: {
      account: { ui: { ACCENT1_COLOR: '#111111', APP_NAME: 'Account name', TOOLBAR_BUTTONS: ['microphone', 'camera'] }, config: { startAudioMuted: 5, disableEmail: false } },
      ui: { ACCENT1_COLOR: '#222222' },
      config: { startAudioMuted: 7 },
    } });
    let s = look.settings();
    assert.equal(s.ui.ACCENT1_COLOR, '#222222'); // Studio choice over the account snapshot over the theme
    assert.equal(s.ui.APP_NAME, 'Account name');
    assert.deepEqual(s.toolbar, ['microphone', 'camera']); // the account's toolbar over the preset
    assert.equal(s.ui.TOOLBAR_BUTTONS, undefined);
    assert.equal(s.config.startAudioMuted, 7);
    assert.equal(s.config.disableEmail, false);
    assert.equal(s.configSource, 'kit'); // kit.config.json sets Config Settings
    look.saveHostChoice({ toolbar: ['chat'], config: { startAudioMuted: 9 }, configSource: 'account' });
    s = look.settings();
    assert.deepEqual(s.toolbar, ['chat']);
    assert.equal(s.config.startAudioMuted, 9);
    assert.equal(look.configFor(s), undefined);
  });

  it('can turn the theme colours off in kit.config.json and uses https logos only', () => {
    writeKitConfig({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Acme', logo: 'https://example.com/l.png' }, conference: { themeColors: false } });
    const s = look.settings();
    assert.equal(s.themeColors, false);
    assert.equal(s.ui.ACCENT1_COLOR, undefined);
    assert.equal(s.ui.DEFAULT_LOGO_URL, 'https://example.com/l.png');
    assert.equal(s.ui.APP_NAME, 'Acme');
    writeKitConfig({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Acme', logo: 'http://example.com/l.png' } });
    assert.equal(look.settings().ui.DEFAULT_LOGO_URL, undefined);
  });

  it('removes the Meet Hour branding for white-label kits', () => {
    process.env.KIT_USE_CASE = 'white-label';
    writeKitConfig({ theme: 'my-brand', brand: { name: 'Acme Video', logo: 'https://example.com/acme.svg' } });
    const s = look.settings();
    assert.equal(s.ui.SHOW_MEET_HOUR_WATERMARK, 'false');
    assert.equal(s.ui.SHOW_POWERED_BY, 'true');
    assert.equal(s.ui.HIDE_DEEP_LINKING_LOGO, 'true');
    assert.equal(s.ui.disablePrejoinFooter, 'true');
    assert.equal(s.ui.APP_NAME, 'Acme Video');
    assert.equal(s.ui.DEFAULT_LOGO_URL, 'https://example.com/acme.svg');
    assert.equal(s.config.prejoinPageEnabled, false);
    assert.ok(s.meetingOptions.includes('ENABLE_EMBEED_MEETING'));
  });

  it('knows every toolbar button the presets use', () => {
    const known = new Set(catalog().conference.toolbar.map((t) => t.value));
    for (const u of Object.values(catalog().useCases)) {
      process.env.KIT_USE_CASE = u.key;
      assert.deepEqual(look.settings().toolbar, u.conference.toolbar.filter((v) => known.has(v)), u.key);
    }
  });
});
