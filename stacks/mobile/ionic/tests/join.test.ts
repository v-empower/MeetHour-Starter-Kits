// From the join answer to the meeting link the in-app browser opens (src/lib/join.ts), and the theme's CSS variables.
import { describe, expect, it } from 'vitest';
import type { Join } from '../src/lib/api';
import { catalog } from '../src/lib/kit';
import { demoEndsAt, LINK_FRAGMENT, meetingHost, meetingLink, OBSERVER_FRAGMENT, serverUrl } from '../src/lib/join';
import { meetingModel, observeModel } from '../src/lib/screens';
import { cssVars, tokens } from '../src/lib/theme';

const join = (over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR261230981', jwt: 'eyJhbGciOi.test.sig', passcode: 'k3Q9xT2mPa', apiKey: 'a1b2',
  displayName: 'Jordan Reyes', role: 'guest', demo: true, expiresAt: '2026-12-30T10:10:00Z',
  conference: { toolbar: ['microphone', 'camera', 'hangup'], config: { prejoinPageEnabled: true }, featureFlags: { 'invite.enabled': false } },
  joinUrl: 'https://meethour.io/MHR261230981?pcode=k3Q9xT2mPa&mt=eyJhbGciOi.test.sig',
  ...over,
});

const URL = 'https://meethour.io/MHR261230981?pcode=k3Q9xT2mPa&mt=eyJhbGciOi.test.sig';

describe('the meeting link', () => {
  it("is the join answer's own joinUrl, straight to the pre-join page (no \"use the app\" page)", () => {
    expect(LINK_FRAGMENT).toBe('config.disableDeepLinking=true');
    expect(meetingLink(join())).toBe(`${URL}#config.disableDeepLinking=true`);
    expect(meetingLink(join({ role: 'host' }))).toBe(`${URL}#${LINK_FRAGMENT}`);
  });

  it('is built from domain, meeting id, passcode and token when an older server sends no joinUrl', () => {
    expect(meetingLink(join({ joinUrl: undefined }))).toBe(`${URL}#${LINK_FRAGMENT}`);
    expect(meetingLink(join({ joinUrl: undefined, domain: 'https://video.example.com/', passcode: '' }))).toBe(`https://video.example.com/MHR261230981?mt=eyJhbGciOi.test.sig#${LINK_FRAGMENT}`);
    expect(meetingLink(join({ joinUrl: 'javascript:alert(1)' }))).toMatch(/^https:\/\/meethour\.io\/MHR261230981\?/);
    expect(meetingLink(join({ joinUrl: 'http://meethour.io/x' }))).toMatch(/^https:\/\//);
    expect(meetingLink(join({ joinUrl: undefined, meetingId: 'a b/c' }))).toContain('/a%20b%2Fc?');
  });

  it('asks the conference to start the silent observer with microphone and camera off', () => {
    expect(meetingLink(join({ role: 'observer' }))).toBe(`${URL}#${LINK_FRAGMENT}&${OBSERVER_FRAGMENT}`);
    expect(meetingLink(join(), { observer: true })).toContain('config.startWithAudioMuted=true&config.startWithVideoMuted=true');
    expect(meetingLink(join({ joinUrl: 'https://meethour.io/M1?mt=x#lang=en' }), { observer: true })).toBe(`https://meethour.io/M1?mt=x#lang=en&${LINK_FRAGMENT}&${OBSERVER_FRAGMENT}`);
    expect(meetingLink(join({ role: 'observer' }), { observer: false })).toBe(`${URL}#${LINK_FRAGMENT}`);
  });

  it('never carries native SDK feature flags (they do not apply to the web conference)', () => {
    const link = meetingLink(join({ conference: { featureFlags: { 'chat.enabled': false, 'raise-hand.enabled': false, 'invite.enabled': true } } }));
    expect(link).not.toMatch(/chat|raise-hand|close-captions|invite|recording|live-streaming/);
  });

  it('names the host and the demo end time', () => {
    expect(serverUrl('meethour.io')).toBe('https://meethour.io');
    expect(serverUrl('')).toBe('https://meethour.io');
    expect(meetingHost(join().joinUrl!)).toBe('meethour.io');
    expect(meetingHost('not a url')).toBe('');
    expect(demoEndsAt(join())?.toISOString()).toBe('2026-12-30T10:10:00.000Z');
    expect(demoEndsAt(join({ demo: false }))).toBeNull();
    expect(demoEndsAt(join({ expiresAt: 'soon' }))).toBeNull();
    const m = meetingModel(join());
    expect(m.link).toBe(`${URL}#${LINK_FRAGMENT}`);
    expect(m.host).toBe('meethour.io');
    expect(m.endsAt).toMatch(/^Demo meeting · ends /);
    expect(meetingModel(join({ demo: false })).endsAt).toBeNull();
  });

  it('the observe screen: notice, open button and the muted link', () => {
    const u = catalog.useCases['quality-review'];
    const visible = observeModel(u, join({ role: 'observer', observerVisible: true }));
    expect(visible.notice).toBe(u.copy.observer!.visible);
    expect(visible.open).toBe(u.copy.observer!.button);
    expect(visible.meeting.link).toContain(OBSERVER_FRAGMENT);
    expect(observeModel(u, join({ role: 'observer', observerVisible: false })).notice).toBe(u.copy.observer!.hint);
  });
});

describe("the theme's CSS variables", () => {
  it("set Ionic's colours and the kit's own from the tokens, per scheme", () => {
    const t = tokens(catalog.themes.find((x) => x.key === 'clinic')!);
    for (const scheme of ['light', 'dark'] as const) {
      const v = cssVars(t[scheme]);
      expect(v['--ion-color-primary']).toBe(t[scheme].primary);
      expect(v['--ion-color-primary-contrast']).toBe('#ffffff');
      expect(v['--ion-color-primary-rgb']).toMatch(/^\d+,\d+,\d+$/);
      expect(v['--ion-background-color']).toBe(t[scheme].bg);
      expect(v['--ion-text-color']).toBe(t[scheme].text);
      expect(v['--kit-primary-soft']).toBe(t[scheme].primarySoft);
      expect(v['--kit-band-bg']).toBe(t[scheme].bandBg);
      expect(v['--kit-on-primary']).toBe(t[scheme].onPrimary);
      expect(Object.keys(v).filter((k) => k.startsWith('--kit-'))).toHaveLength(Object.keys(t[scheme]).length);
    }
    expect(cssVars(t.dark)['--ion-background-color']).not.toBe(cssVars(t.light)['--ion-background-color']);
  });
});
