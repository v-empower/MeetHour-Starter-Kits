import { describe, expect, it } from '@jest/globals';
import type { Join } from '../src/api';
import { groupToolbar, GROUPS } from '../src/conference';
import { catalog } from '../src/kit';
import { demoEndsAt, featureFlags, IGNORED_FLAGS, KNOWN_FLAGS, meetHourOptions, OBSERVER_OFF, prejoinEnabled, serverUrl } from '../src/join';

const join = (over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR261230981', jwt: 'eyJhbGciOi.test.sig', passcode: 'k3Q9xT2mPa', apiKey: 'a1b2',
  displayName: 'Jordan Reyes', role: 'guest', demo: true, expiresAt: '2026-12-30T10:10:00Z',
  conference: {
    toolbar: ['microphone', 'camera', 'chat', 'closedcaptions', 'hangup'],
    config: { prejoinPageEnabled: true, disableEmail: true },
    featureFlags: {
      'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false, 'tile-view.enabled': true,
      'video-share.enabled': false, 'toolbox.enabled': true, 'prejoinpage.enabled': true, 'welcomepage.enabled': false,
    },
  },
  ...over,
});

describe('Meet Hour SDK options from a kit join', () => {
  it('maps the join answer onto MeetHourView options', () => {
    const o = meetHourOptions(join());
    expect(o.room).toBe('MHR261230981');
    expect(o.serverUrl).toBe('https://meethour.io');
    expect(o.token).toBe('eyJhbGciOi.test.sig');
    expect(o.pcode).toBe('k3Q9xT2mPa');
    expect(o.userInfo).toEqual({ displayName: 'Jordan Reyes' });
    expect(o.prejoinPageEnabled).toBe(true);
    expect(o.disableInviteFunctions).toBe(true);
    expect(o.featureFlags['tile-view.enabled']).toBe(true);
    expect(o.featureFlags['recording.enabled']).toBe(false);
    expect(o.featureFlags['toolbox.enabled']).toBe(true);
  });

  it('never passes the flags the mobile meeting ignores (its toolbar comes from the token)', () => {
    const o = meetHourOptions(join({ conference: { toolbar: ['chat', 'raisehand', 'closedcaptions', 'hangup'], featureFlags: { 'chat.enabled': true, 'raise-hand.enabled': true, 'close-captions.enabled': true, 'tile-view.enabled': false } } }));
    for (const flag of IGNORED_FLAGS) expect(flag in o.featureFlags).toBe(false);
    expect(o.featureFlags['tile-view.enabled']).toBe(false);
    for (const flag of IGNORED_FLAGS) expect(KNOWN_FLAGS as readonly string[]).not.toContain(flag);
  });

  it('passes the server feature flags through (booleans only) and keeps welcome page off', () => {
    const flags = featureFlags(join({ conference: { featureFlags: { 'tile-view.enabled': 'true', 'pip.enabled': true, 'welcomepage.enabled': true, 'bad key!': true, 'odd.enabled': 'maybe' } } }));
    expect(flags['tile-view.enabled']).toBe(true);
    expect(flags['pip.enabled']).toBe(true);
    expect(flags['welcomepage.enabled']).toBe(false);
    expect(flags['bad key!']).toBeUndefined();
    expect(flags['odd.enabled']).toBeUndefined();
  });

  it('works out the flags from the toolbar when an older server sends none', () => {
    const flags = featureFlags(join({ conference: { toolbar: ['chat', 'raisehand', 'tileview', 'recording', 'invite'], config: {} } }));
    expect(flags).toEqual({
      'tile-view.enabled': true, 'recording.enabled': true, 'invite.enabled': true, 'live-streaming.enabled': false,
      'video-share.enabled': false, 'toolbox.enabled': true, 'prejoinpage.enabled': true, 'welcomepage.enabled': false,
    });
    for (const k of KNOWN_FLAGS) expect(typeof flags[k]).toBe('boolean');
    expect(featureFlags(join({ conference: { toolbar: [] } }))['toolbox.enabled']).toBe(false);
  });

  it('turns the pre-join page off only when the Config Settings say so', () => {
    expect(prejoinEnabled(join({ conference: { config: { prejoinPageEnabled: false } } }))).toBe(false);
    expect(prejoinEnabled(join({ conference: { config: { prejoinPageEnabled: 'false' } } }))).toBe(false);
    expect(prejoinEnabled(join({ conference: { config: {} } }))).toBe(true);
    expect(prejoinEnabled(join({ conference: undefined }))).toBe(true);
    const o = meetHourOptions(join({ conference: { config: { prejoinPageEnabled: false }, featureFlags: { 'prejoinpage.enabled': true } } }));
    expect(o.prejoinPageEnabled).toBe(false);
    expect(o.featureFlags['prejoinpage.enabled']).toBe(false);
  });

  it('allows invite links only when the host turned the invite button on', () => {
    expect(meetHourOptions(join({ conference: { featureFlags: { 'invite.enabled': true } } })).disableInviteFunctions).toBe(false);
    expect(meetHourOptions(join({ conference: {} })).disableInviteFunctions).toBe(true);
  });

  it('builds the server URL from any form of domain', () => {
    expect(serverUrl('meethour.io')).toBe('https://meethour.io');
    expect(serverUrl('https://meet.example.com/')).toBe('https://meet.example.com');
    expect(serverUrl('')).toBe('https://meethour.io');
  });

  it('adds e-mail and subject only when given, and handles a missing passcode', () => {
    const o = meetHourOptions(join({ passcode: undefined as unknown as string }), { email: 'jordan@example.com', subject: 'Video visit' });
    expect(o.pcode).toBe('');
    expect(o.userInfo.email).toBe('jordan@example.com');
    expect(o.subject).toBe('Video visit');
    expect('subject' in meetHourOptions(join())).toBe(false);
  });

  it('knows when a demo meeting ends', () => {
    expect(demoEndsAt(join())?.toISOString()).toBe('2026-12-30T10:10:00.000Z');
    expect(demoEndsAt(join({ demo: false }))).toBeNull();
    expect(demoEndsAt(join({ expiresAt: 'soon' }))).toBeNull();
  });
});

describe('the silent observer in the Meet Hour SDK', () => {
  const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

  it('takes the feature flags from join.conference with invite, recording and live streaming off', () => {
    // Even when a server (wrongly) sends them on, the observer never gets them.
    const o = meetHourOptions(join({
      role: 'observer', observerVisible: true,
      conference: { toolbar: ghost, config: { prejoinPageEnabled: true }, featureFlags: { 'invite.enabled': true, 'recording.enabled': true, 'live-streaming.enabled': true, 'tile-view.enabled': true, 'chat.enabled': true } },
    }));
    for (const flag of OBSERVER_OFF) expect(o.featureFlags[flag]).toBe(false);
    expect(o.featureFlags['tile-view.enabled']).toBe(true);
    expect('chat.enabled' in o.featureFlags).toBe(false);
    expect(o.disableInviteFunctions).toBe(true);
    expect(o.audioMuted).toBe(true);
    expect(o.videoMuted).toBe(true);
    expect(o.prejoinPageEnabled).toBe(true);
  });

  it('works out the observer flags from the ghost toolbar of an older server', () => {
    const o = meetHourOptions(join({ role: 'observer', conference: { toolbar: ghost } }));
    expect(o.featureFlags).toMatchObject({ 'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false, 'tile-view.enabled': true, 'toolbox.enabled': true });
  });

  it('applies to any join the screen opens as observer, and never to hosts or guests', () => {
    const forced = meetHourOptions(join({ role: 'host', conference: { featureFlags: { 'recording.enabled': true } } }), { observer: true });
    expect(forced.featureFlags['recording.enabled']).toBe(false);
    expect(forced.audioMuted).toBe(true);
    const host = meetHourOptions(join({ role: 'host', conference: { featureFlags: { 'recording.enabled': true, 'invite.enabled': true } } }));
    expect(host.featureFlags['recording.enabled']).toBe(true);
    expect(host.disableInviteFunctions).toBe(false);
    expect('audioMuted' in host).toBe(false);
    expect('videoMuted' in meetHourOptions(join())).toBe(false);
  });
});

describe('meeting settings toolbar groups', () => {
  it('places every catalog toolbar button in a group, like the web dashboard', () => {
    const known = catalog.conference.toolbar.map((b) => b.value);
    const grouped = groupToolbar(known);
    expect(grouped.flatMap(([, v]) => v).sort()).toEqual([...known].sort());
    expect(grouped.map(([name]) => name).slice(0, GROUPS.length)).toEqual(GROUPS.map(([name]) => name).filter((n) => grouped.some(([g]) => g === n)));
  });
  it('puts unknown buttons under Other and drops empty groups', () => {
    expect(groupToolbar(['chat', 'brand-new-button'])).toEqual([['Taking part', ['chat']], ['Other', ['brand-new-button']]]);
  });
});
