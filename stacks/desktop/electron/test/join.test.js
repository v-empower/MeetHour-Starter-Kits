// From the join answer to the Meet Hour External API (src/shared/join.js): room, jwt, passcode, API key, display name,
// configOverwrite.toolbarButtons = join.conference.toolbar, only the flags the web meeting acts on, the observer muted.
import { describe, expect, it } from 'vitest';
import { demoEndsAt, featureFlags, IGNORED_FLAGS, meetingHost, meetingOptions, OBSERVER_OFF, prejoinEnabled, scriptSrc } from '../src/shared/join.js';

const join = (over = {}) => ({
  domain: 'meethour.io', meetingId: 'MHR261231001', jwt: 'eyJ.test.sig', passcode: 'k3Q9xT2mPa', apiKey: 'key123', displayName: 'Jordan Reyes',
  role: 'guest', demo: true, expiresAt: '2026-12-31T10:10:00Z', scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
  conference: { toolbar: ['microphone', 'camera', 'chat', 'tileview', 'hangup'], config: { prejoinPageEnabled: true, disableEmail: 'true', startAudioMuted: 5 }, featureFlags: { 'chat.enabled': true, 'raise-hand.enabled': false, 'recording.enabled': false, 'tile-view.enabled': true } },
  ...over,
});

describe('meetingOptions', () => {
  it('hands the join answer to the External API', () => {
    const { domain, options } = meetingOptions(join());
    expect(domain).toBe('meethour.io');
    expect(options).toMatchObject({ roomName: 'MHR261231001', jwt: 'eyJ.test.sig', pcode: 'k3Q9xT2mPa', apiKey: 'key123', userInfo: { displayName: 'Jordan Reyes' } });
    expect(options.configOverwrite.toolbarButtons).toEqual(['microphone', 'camera', 'chat', 'tileview', 'hangup']);
    expect(options.interfaceConfigOverwrite).toEqual({ DISABLE_TOURS: true, TOOLBAR_BUTTONS: ['microphone', 'camera', 'chat', 'tileview', 'hangup'] });
    // Config Settings as the meeting expects them ("true" → true), the pre-join page and invite from the flags.
    expect(options.configOverwrite).toMatchObject({ prejoinPageEnabled: true, disableEmail: true, startAudioMuted: 5, disableInviteFunctions: true, disableDeepLinking: true });
    expect(options.configOverwrite).not.toHaveProperty('startWithAudioMuted');
  });

  it('never sends chat, raise hand or captions flags', () => {
    const { options, flags } = meetingOptions(join());
    for (const flag of IGNORED_FLAGS) expect(flag in flags).toBe(false);
    expect(JSON.stringify(options)).not.toMatch(/chat\.enabled|raise-hand\.enabled|close-captions\.enabled/);
  });

  it('turns invite on only when the host put it in the toolbar', () => {
    expect(meetingOptions(join({ conference: { toolbar: ['invite', 'hangup'], config: {}, featureFlags: {} } })).options.configOverwrite.disableInviteFunctions).toBe(false);
    expect(meetingOptions(join({ conference: { toolbar: ['hangup'], config: {}, featureFlags: { 'invite.enabled': 'true' } } })).options.configOverwrite.disableInviteFunctions).toBe(false);
  });

  it('follows the pre-join setting (white-label kits go straight in)', () => {
    const straight = join({ conference: { toolbar: [], config: { prejoinPageEnabled: 'false' }, featureFlags: {} } });
    expect(prejoinEnabled(straight)).toBe(false);
    expect(meetingOptions(straight).options.configOverwrite.prejoinPageEnabled).toBe(false);
    expect(prejoinEnabled(join({ conference: {} }))).toBe(true);
  });

  it('the silent observer: muted, invite / recording / streaming off, the ghost toolbar', () => {
    const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
    const r = meetingOptions(join({ role: 'observer', conference: { toolbar: ghost, config: {}, featureFlags: { 'invite.enabled': true, 'recording.enabled': true } } }));
    expect(r.observer).toBe(true);
    for (const flag of OBSERVER_OFF) expect(r.flags[flag]).toBe(false);
    expect(r.options.configOverwrite).toMatchObject({ startWithAudioMuted: true, startWithVideoMuted: true, disableInviteFunctions: true, toolbarButtons: ghost });
    // Demo mode: the observer joins as a guest; the screen says it observes.
    expect(meetingOptions(join({ role: 'guest' }), { observer: true }).options.configOverwrite.startWithVideoMuted).toBe(true);
  });

  it('copes with answers without a conference block, passcode or API key (the demo stand-in)', () => {
    const { options } = meetingOptions(join({ conference: undefined, passcode: '', apiKey: null }));
    expect(options.pcode).toBe('');
    expect(options.apiKey).toBe('');
    expect(options.configOverwrite).not.toHaveProperty('toolbarButtons');
    expect(options.interfaceConfigOverwrite).toEqual({ DISABLE_TOURS: true });
  });

  it('drops config keys that are not plain names', () => {
    const { options } = meetingOptions(join({ conference: { toolbar: [], config: { 'a b': 1, '__proto__': 2, ok_key: 3 }, featureFlags: {} } }));
    expect(options.configOverwrite.ok_key).toBe(3);
    expect(Object.keys(options.configOverwrite)).not.toContain('a b');
  });
});

describe('feature flags', () => {
  it('keeps the server flags the SDKs act on, fills gaps from the toolbar', () => {
    const flags = featureFlags(join({ conference: { toolbar: ['recording', 'sharedvideo'], config: {}, featureFlags: { 'tile-view.enabled': 'false', 'bad flag!': true } } }));
    expect(flags).toMatchObject({ 'recording.enabled': true, 'video-share.enabled': true, 'tile-view.enabled': false, 'invite.enabled': false, 'live-streaming.enabled': false, 'toolbox.enabled': true, 'prejoinpage.enabled': true, 'welcomepage.enabled': false });
    expect('bad flag!' in flags).toBe(false);
    expect(featureFlags(join({ conference: { toolbar: [], config: {}, featureFlags: {} } }))['toolbox.enabled']).toBe(false);
  });
});

describe('the External API script and the meeting address', () => {
  it('loads the https script with the API key, never an http one', () => {
    expect(scriptSrc(join())).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js?apiKey=key123');
    expect(scriptSrc(join({ scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js?x=1', apiKey: 'a b' }))).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js?x=1&apiKey=a%20b');
    expect(scriptSrc(join({ scriptUrl: 'http://example.com/x.js' }))).toBeNull();
    expect(scriptSrc(join({ scriptUrl: undefined }))).toBeNull();
    expect(meetingHost('https://meethour.io/room')).toBe('meethour.io');
  });

  it('knows when a demo meeting ends', () => {
    expect(demoEndsAt(join())?.toISOString()).toBe('2026-12-31T10:10:00.000Z');
    expect(demoEndsAt(join({ demo: false }))).toBeNull();
    expect(demoEndsAt(join({ expiresAt: 'soon' }))).toBeNull();
  });
});
