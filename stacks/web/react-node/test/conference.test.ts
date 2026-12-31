import { describe, expect, it } from 'vitest';
import * as look from '../server/lib/conference';
import { theme, useCase } from '../server/lib/kit';
import { liveMode, setupKit, useKitConfig } from './helpers';

setupKit();

describe('conference settings (Conference UI Settings + Config Settings)', () => {
  it('starts from the use case preset with the theme colours and the app name', () => {
    process.env.KIT_USE_CASE = 'classroom';
    const s = look.settings();
    expect(s.toolbar).toContain('whiteboard');
    expect(s.toolbar).toContain('breakout-rooms');
    expect(s.meetingOptions).toContain('ENABLE_BREAKOUT_ROOMS');
    const ui = look.uiConfig(s);
    expect(ui).toMatchObject({ ACCENT1_COLOR: theme().colors.primary, SECONDARY_COLOR: theme().colors.dark, ACCENT2_COLOR: theme().colors.accent,
      BRAND_WATERMARK_BACKGROUND: theme().colors.primary, APP_NAME: 'Clinic', THEME_STYLE: 'solid' });
    expect(ui.TOOLBAR_BUTTONS).toEqual(s.toolbar);
    expect(ui.applyMeetingSettings).toBe('true'); // the meeting (and the native apps) apply the token's settings
    expect(look.featureFlags(s)['recording.enabled']).toBe(true);
    expect(look.featureFlags(s)['invite.enabled']).toBe(false);
    expect(look.featureFlags(s)['welcomepage.enabled']).toBe(false);
    // Only flags the mobile SDKs act on.
    for (const ignored of ['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled']) expect(look.featureFlags(s)).not.toHaveProperty(ignored);
  });

  it('layers preset → theme colours → kit.config account → kit.config ui/config → the host', () => {
    useKitConfig({
      conference: {
        account: { ui: { ACCENT1_COLOR: '#111111', SECONDARY_COLOR: '#222222', TOOLBAR_BUTTONS: ['microphone', 'hangup'] }, config: { startAudioMuted: 5, disableEmail: false } },
        ui: { ACCENT1_COLOR: '#333333' },
        config: { startAudioMuted: 8 },
      },
    });
    let s = look.settings();
    expect(s.ui.ACCENT1_COLOR).toBe('#333333'); // kit.config ui over the account over the theme
    expect(s.ui.SECONDARY_COLOR).toBe('#222222'); // the account over the theme
    expect(s.ui.ACCENT2_COLOR).toBe(theme().colors.accent); // the theme where nothing else sets it
    expect(s.toolbar).toEqual(['microphone', 'hangup']); // the account's toolbar over the preset
    expect(s.config).toMatchObject({ startAudioMuted: 8, disableEmail: false, prejoinPageEnabled: true });
    s = look.saveHostChoice({ toolbar: ['camera', 'chat', 'hangup'], config: { startAudioMuted: 2 } });
    expect(s.toolbar).toEqual(['camera', 'chat', 'hangup']); // the host last
    expect(s.config.startAudioMuted).toBe(2);
    expect(s.ui.TOOLBAR_BUTTONS).toBeUndefined(); // the toolbar travels as its own field
  });

  it('lets the host change toolbar, colours and config, and keeps only known values', () => {
    const s = look.saveHostChoice({ toolbar: ['microphone', 'chat', 'not-a-button', 'hangup'], themeColors: false, config: { prejoinPageEnabled: false, customResolution: '9999', startAudioMuted: 500, bogus: 1 } as any });
    expect(s.toolbar).toEqual(['microphone', 'chat', 'hangup']);
    expect(look.uiConfig(s).ACCENT1_COLOR).toBeUndefined();
    expect(s.themeColors).toBe(false);
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(s.config.startAudioMuted).toBe(100);
    expect(s.config.customResolution).toBe('720'); // the preset's: 9999 is not an option
    expect((s.config as any).bogus).toBeUndefined();
    expect(look.featureFlags(s)['prejoinpage.enabled']).toBe(false);
    expect(look.resetHostChoice().toolbar).toEqual(useCase().conference.toolbar);
  });

  it('sends config only when the kit uses its own Config Settings (live mode); demo always does', () => {
    expect(look.settings().configSource).toBe('kit');
    liveMode();
    expect(look.settings().configSource).toBe('account');
    expect(look.configFor()).toBeUndefined();
    look.saveHostChoice({ configSource: 'kit' });
    expect(look.configFor()).toMatchObject({ prejoinPageEnabled: true });
  });

  it('white-label: no Meet Hour branding in the meeting, straight in, embeddable', () => {
    process.env.KIT_USE_CASE = 'white-label';
    const s = look.settings();
    expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true', disablePrejoinFooter: 'true', APP_NAME: 'Clinic' });
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
  });
});
