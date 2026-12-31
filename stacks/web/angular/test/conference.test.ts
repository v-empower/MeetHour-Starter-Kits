import { describe, expect, it } from 'vitest';
import { liveMode, withKitConfig } from './helpers';
import * as look from '../src/server/conference';
import { appName, theme, useCase } from '../src/server/kit';

describe('conference settings (Conference UI Settings + Config Settings)', () => {
  it('starts from the use case preset with the theme colours', () => {
    process.env['KIT_USE_CASE'] = 'classroom';
    const s = look.settings();
    expect(s.toolbar).toContain('whiteboard');
    expect(s.toolbar).toContain('breakout-rooms');
    expect(s.meetingOptions).toContain('ENABLE_BREAKOUT_ROOMS');
    const ui = look.uiConfig(s);
    expect(ui).toMatchObject({ ACCENT1_COLOR: theme().colors.primary, SECONDARY_COLOR: theme().colors.dark, ACCENT2_COLOR: theme().colors.accent, THEME_STYLE: 'solid', APP_NAME: appName() });
    expect(ui['TOOLBAR_BUTTONS']).toEqual(s.toolbar);
    expect(ui['applyMeetingSettings']).toBe('true'); // the meeting (and the mobile apps) apply the token's settings
    const flags = look.featureFlags(s);
    expect(flags).toMatchObject({ 'invite.enabled': false, 'tile-view.enabled': true, 'toolbox.enabled': true, 'welcomepage.enabled': false });
    for (const ignored of ['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled']) expect(flags).not.toHaveProperty(ignored);
    expect(s.configSource).toBe('kit'); // demo mode always sends the kit's Config Settings
    expect(look.forJoin(s)).toEqual({ toolbar: s.toolbar, config: s.config, featureFlags: flags });
  });

  it('lets the host change toolbar, colours and config, and keeps only known values', () => {
    const s = look.saveHostChoice({ toolbar: ['microphone', 'chat', 'not-a-button', 'hangup'], themeColors: false,
      config: { prejoinPageEnabled: false, customResolution: '9999', startAudioMuted: 500, unknownOption: true } as any });
    expect(s.toolbar).toEqual(['microphone', 'chat', 'hangup']);
    expect(look.uiConfig(s)['ACCENT1_COLOR']).toBeUndefined();
    expect(s.config['prejoinPageEnabled']).toBe(false);
    expect(s.config['startAudioMuted']).toBe(100);
    expect(s.config['customResolution']).toBe('720');
    expect(s.config['unknownOption']).toBeUndefined();
    expect(look.featureFlags(s)['prejoinpage.enabled']).toBe(false);
    expect(look.resetHostChoice().toolbar).toEqual(useCase().conference.toolbar);
  });

  it('sends config only when the kit uses its own Config Settings (live mode)', () => {
    liveMode();
    expect(look.settings().configSource).toBe('account');
    expect(look.configFor()).toBeUndefined();
    look.saveHostChoice({ configSource: 'kit' });
    expect(look.configFor()).toMatchObject({ prejoinPageEnabled: true });
  });

  it('layers kit.config.json account settings, then Studio choices, then the host', () => {
    liveMode();
    withKitConfig({ theme: 'clinic', useCase: 'telehealth', conference: {
      account: { ui: { ACCENT1_COLOR: '#111111', APP_NAME: 'Account name', TOOLBAR_BUTTONS: ['microphone', 'camera'] }, config: { startAudioMuted: 5, disableEmail: false } },
      ui: { ACCENT1_COLOR: '#222222' },
      config: { startAudioMuted: 7 },
    } });
    let s = look.settings();
    expect(s.ui['ACCENT1_COLOR']).toBe('#222222');
    expect(s.ui['APP_NAME']).toBe('Account name');
    expect(s.toolbar).toEqual(['microphone', 'camera']);
    expect(s.ui['TOOLBAR_BUTTONS']).toBeUndefined();
    expect(s.config['startAudioMuted']).toBe(7);
    expect(s.config['disableEmail']).toBe(false);
    expect(s.configSource).toBe('kit');
    look.saveHostChoice({ toolbar: ['chat'], config: { startAudioMuted: 9 }, configSource: 'account' });
    s = look.settings();
    expect(s.toolbar).toEqual(['chat']);
    expect(s.config['startAudioMuted']).toBe(9);
    expect(look.configFor(s)).toBeUndefined();
  });

  it('turns theme colours off from kit.config.json and uses https logos only', () => {
    withKitConfig({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Acme', logo: 'https://example.com/a.png' }, conference: { themeColors: false } });
    const s = look.settings();
    expect(s.themeColors).toBe(false);
    expect(s.ui['ACCENT1_COLOR']).toBeUndefined();
    expect(s.ui['DEFAULT_LOGO_URL']).toBe('https://example.com/a.png');
  });

  it('white-label kits send no Meet Hour branding and go straight in', () => {
    process.env['KIT_USE_CASE'] = 'white-label';
    const s = look.settings();
    expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true', disablePrejoinFooter: 'true', APP_NAME: appName() });
    expect(s.config['prejoinPageEnabled']).toBe(false);
    expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
  });
});
