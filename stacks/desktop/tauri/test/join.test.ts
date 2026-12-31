// The meeting in the app window: what the Meet Hour External API gets from a kit join answer (src/lib/join.ts).
import { describe, expect, it } from 'vitest';
import type { Join } from '../src/lib/api';
import { catalog } from '../src/lib/kit';
import {
  demoEndsAt, featureFlags, IGNORED_FLAGS, KNOWN_FLAGS, meetingHost, meetingOptions, OBSERVER_OFF, prejoinEnabled, scriptSrc, serverUrl,
} from '../src/lib/join';

const join = (over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR261230981', jwt: 'eyJhbGciOi.test.sig', passcode: 'k3Q9xT2mPa', apiKey: 'a1b2',
  displayName: 'Jordan Reyes', role: 'guest', demo: true, expiresAt: '2026-12-30T10:10:00Z',
  scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
  conference: {
    toolbar: ['microphone', 'camera', 'chat', 'closedcaptions', 'hangup'],
    config: { prejoinPageEnabled: true, disableEmail: 'true', startAudioMuted: 1, customResolution: '720' },
    featureFlags: {
      'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false, 'tile-view.enabled': true,
      'video-share.enabled': false, 'toolbox.enabled': true, 'prejoinpage.enabled': true, 'welcomepage.enabled': false,
    },
  },
  ...over,
});

describe('External API options from a kit join', () => {
  it('passes room, jwt, passcode, API key, display name and the toolbar', () => {
    const { domain, options } = meetingOptions(join());
    expect(domain).toBe('meethour.io');
    expect(options.roomName).toBe('MHR261230981');
    expect(options.jwt).toBe('eyJhbGciOi.test.sig');
    expect(options.pcode).toBe('k3Q9xT2mPa');
    expect(options.apiKey).toBe('a1b2');
    expect(options.userInfo).toEqual({ displayName: 'Jordan Reyes' });
    // The conference reads an embedded meeting's toolbar from configOverwrite.toolbarButtons.
    expect(options.configOverwrite.toolbarButtons).toEqual(['microphone', 'camera', 'chat', 'closedcaptions', 'hangup']);
    expect(options.interfaceConfigOverwrite.TOOLBAR_BUTTONS).toEqual(options.configOverwrite.toolbarButtons);
  });

  it('carries the Config Settings, with "true" / "false" as booleans', () => {
    const { options } = meetingOptions(join());
    expect(options.configOverwrite.prejoinPageEnabled).toBe(true);
    expect(options.configOverwrite.disableEmail).toBe(true);
    expect(options.configOverwrite.startAudioMuted).toBe(1);
    expect(options.configOverwrite.customResolution).toBe('720');
    expect(options.configOverwrite.disableDeepLinking).toBe(true);
    expect(options.configOverwrite.disableInviteFunctions).toBe(true);
  });

  it('never sets chat, raise-hand or captions flags, nor setInterfaceConfigOverride', () => {
    const j = join({ conference: { toolbar: ['chat', 'raisehand', 'closedcaptions', 'hangup'], featureFlags: { 'chat.enabled': true, 'raise-hand.enabled': true, 'close-captions.enabled': true, 'tile-view.enabled': false } } });
    const o = meetingOptions(j);
    for (const flag of IGNORED_FLAGS) {
      expect(flag in o.flags).toBe(false);
      expect(KNOWN_FLAGS as readonly string[]).not.toContain(flag);
    }
    const text = JSON.stringify(o);
    expect(text).not.toMatch(/chat\.enabled|raise-hand\.enabled|close-captions\.enabled|setInterfaceConfigOverride/);
    expect(o.flags['tile-view.enabled']).toBe(false);
  });

  it('turns invite links on only when the host put invite in the toolbar', () => {
    expect(meetingOptions(join()).options.configOverwrite.disableInviteFunctions).toBe(true);
    const withInvite = join({ conference: { toolbar: ['invite', 'hangup'], config: {}, featureFlags: {} } });
    expect(meetingOptions(withInvite).options.configOverwrite.disableInviteFunctions).toBe(false);
  });

  it('fills the flags in from the toolbar for an older kit server', () => {
    const f = featureFlags({ conference: { toolbar: ['recording', 'tileview'] } });
    expect(f['recording.enabled']).toBe(true);
    expect(f['tile-view.enabled']).toBe(true);
    expect(f['invite.enabled']).toBe(false);
    expect(f['toolbox.enabled']).toBe(true);
    expect(f['welcomepage.enabled']).toBe(false);
    expect(featureFlags({ conference: { toolbar: [] } })['toolbox.enabled']).toBe(false);
  });

  it('follows the pre-join choice of the Config Settings', () => {
    expect(prejoinEnabled(join())).toBe(true);
    expect(prejoinEnabled(join({ conference: { config: { prejoinPageEnabled: false } } }))).toBe(false);
    expect(prejoinEnabled(join({ conference: { config: { prejoinPageEnabled: 'false' } } }))).toBe(false);
    expect(prejoinEnabled(join({ conference: {} }))).toBe(true);
    const off = meetingOptions(join({ conference: { toolbar: ['hangup'], config: { prejoinPageEnabled: false }, featureFlags: { 'prejoinpage.enabled': true } } }));
    expect(off.options.configOverwrite.prejoinPageEnabled).toBe(false);
    expect(off.flags['prejoinpage.enabled']).toBe(false);
  });

  it('opens the silent observer read-only, muted, without invite, recording or streaming', () => {
    const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
    const o = meetingOptions(join({ role: 'observer', conference: { toolbar: ghost, config: {}, featureFlags: { 'invite.enabled': true, 'recording.enabled': true } } }));
    expect(o.observer).toBe(true);
    for (const flag of OBSERVER_OFF) expect(o.flags[flag]).toBe(false);
    expect(o.options.configOverwrite.startWithAudioMuted).toBe(true);
    expect(o.options.configOverwrite.startWithVideoMuted).toBe(true);
    expect(o.options.configOverwrite.disableInviteFunctions).toBe(true);
    expect(o.options.configOverwrite.toolbarButtons).toEqual(ghost);
  });

  it('uses the meeting domain of the join answer (the demo service names it), as a bare host', () => {
    expect(meetingHost('https://meethour.io/')).toBe('meethour.io');
    expect(meetingHost('Video.Example.com')).toBe('video.example.com');
    expect(meetingHost('')).toBe('meethour.io');
    expect(meetingHost('javascript:alert(1)')).toBe('meethour.io');
    expect(serverUrl('meethour.io')).toBe('https://meethour.io');
    expect(meetingOptions(join({ domain: 'https://video.example.com' })).domain).toBe('video.example.com');
  });

  it('loads the External API script from Meet Hour only, with the API key', () => {
    expect(scriptSrc(join())).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js?apiKey=a1b2');
    expect(scriptSrc(join({ scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js?v=1', apiKey: '' }))).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js?v=1&apiKey=');
    expect(scriptSrc(join({ scriptUrl: 'https://evil.test/external_api.min.js' }))).toBeNull();
    expect(scriptSrc(join({ scriptUrl: 'http://api.meethour.io/libs/x.js' }))).toBeNull();
    expect(scriptSrc(join({ scriptUrl: undefined }))).toBeNull();
  });

  it('knows when a demo meeting ends', () => {
    expect(demoEndsAt(join())?.toISOString()).toBe('2026-12-30T10:10:00.000Z');
    expect(demoEndsAt(join({ demo: false }))).toBeNull();
    expect(demoEndsAt(join({ expiresAt: 'soon' }))).toBeNull();
  });

  it('works for every use case preset of the catalog', () => {
    for (const u of Object.values(catalog.useCases)) {
      const o = meetingOptions(join({ conference: { toolbar: u.conference?.toolbar ?? [], config: u.conference?.config ?? {}, featureFlags: {} } }));
      expect(o.options.configOverwrite.toolbarButtons).toEqual(u.conference?.toolbar ?? []);
      for (const flag of IGNORED_FLAGS) expect(flag in o.flags).toBe(false);
    }
  });
});
