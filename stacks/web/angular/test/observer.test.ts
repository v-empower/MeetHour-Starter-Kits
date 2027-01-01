import { describe, expect, it } from 'vitest';
import { calls, demoAnswer, fakeFetch, liveMode, nextWeekday } from './helpers';
import * as kit from '../src/server/service';

describe('silent observer (quality review)', () => {
  it('is only there for use cases with observer: true', async () => {
    const session = kit.overview().upcoming[0].session;
    await expect(kit.observe(session.id)).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('demo mode: joins as a visible guest named "<name> (observer)" with the ghost toolbar', async () => {
    process.env['KIT_USE_CASE'] = 'quality-review';
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const session = kit.overview().upcoming[0].session;
    await expect(kit.observe('s_nope')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    const { join } = await kit.observe(session.id);
    expect(join).toMatchObject({ role: 'observer', observerVisible: true, displayName: 'Quality reviewer', demo: true });
    expect(join.conference.toolbar).toEqual(kit.GHOST_TOOLBAR);
    expect(join.conference.toolbar).not.toContain('microphone');
    expect(join.conference.featureFlags).toMatchObject({ 'recording.enabled': false, 'invite.enabled': false, 'live-streaming.enabled': false });
    expect(join.conference.featureFlags).not.toHaveProperty('chat.enabled');
    const body = calls.at(-1)!.body;
    expect(body).toMatchObject({ role: 'guest', name: 'Quality reviewer (observer)' });
    expect(body.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(body.ui_config.applyMeetingSettings).toBe('true');
  });

  it('live mode: schedules with ghost_owner and asks for a moderator token for the owner\'s own e-mail', async () => {
    liveMode();
    process.env['KIT_USE_CASE'] = 'quality-review';
    fakeFetch({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHRQ', passcode: 'pw' } }, getjwt: { success: true, jwt: 'ghost-jwt' } });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking } = await kit.createBooking({ name: 'Priya', email: 'priya@example.com', startsAt: slot.startsAt });
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.body).toMatchObject({ ghost_owner: 1 });
    const { join } = await kit.observe(booking.sessionId, 'Supervisor');
    expect(join).toMatchObject({ role: 'observer', observerVisible: false, jwt: 'ghost-jwt', displayName: 'Supervisor' });
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ meeting_id: 'MHRQ', app_user_id: 'observer', app_user_name: 'Supervisor', app_user_email: 'owner@example.com', role: 'moderator', is_host: 1 });
    expect(body.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(body.contact_id).toBeUndefined();
  });
});
