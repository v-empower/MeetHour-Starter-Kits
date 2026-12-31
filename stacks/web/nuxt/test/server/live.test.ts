// Live mode: the Meet Hour calls the kit makes with an account in .env (the HTTP client is faked): one access token for
// many calls, webinars (schedule, registrants, role tokens), contacts and recordings.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useCase } from '../../server/utils/kit';
import * as kit from '../../server/utils/service';
import { calls, cleanup, fakeMeetHour, fresh, live } from './helpers';

beforeEach(() => {
  fresh();
  live();
});
afterEach(cleanup);

describe('live mode Meet Hour calls', () => {
  it('webinar: scheduled when created, people registered, moderator token for the host and visitor for guests', async () => {
    process.env.KIT_USE_CASE = 'webinar';
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'webinar/schedule': { success: true, room: 'WEB1' },
      'webinar/registrants/create': { success: true },
      'webinar/token': (body: any) => ({ success: true, jwt: `webinar-${body.role}` }),
    });
    const startsAt = new Date(Date.now() + 5 * 60_000).toISOString();
    const { session } = await kit.createSession({ title: 'Product launch', startsAt, durationMin: 45, capacity: 500 });
    expect(session.hasMeeting).toBe(true);
    const schedule = calls.find((c) => c.url.includes('webinar/schedule'))!.body;
    expect(schedule).toMatchObject({ title: 'Product launch', timezone: 'UTC' });
    expect(schedule.startAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', sessionId: session.id });
    expect(calls.find((c) => c.url.includes('registrants/create'))!.body).toEqual({ meeting_id: 'WEB1', first_name: 'Priya', last_name: 'Nair', email: 'priya@example.com' });

    const guest = await kit.join(booking.id, guestToken);
    expect(guest.join).toMatchObject({ jwt: 'webinar-visitor', role: 'guest', meetingId: 'WEB1', demo: false });
    const host = await kit.hostJoin(session.id);
    expect(host.join).toMatchObject({ jwt: 'webinar-moderator', role: 'host' });
    expect(calls.filter((c) => c.url.includes('webinar/token')).map((c) => c.body)).toEqual([
      { room: 'WEB1', role: 'visitor', name: 'Priya Nair', email: 'priya@example.com', user_id: `guest-${booking.id}` },
      { room: 'WEB1', role: 'moderator', name: useCase().hostLabel, user_id: 'host' },
    ]);
    // One access token for all of it.
    expect(calls.filter((c) => c.url.includes('oauth/token'))).toHaveLength(1);
    expect(calls.find((c) => c.url.includes('oauth/token'))!.body).toMatchObject({ grant_type: 'password', client_id: 'id', username: 'owner@example.com' });
  });

  it('contacts and recordings come from the account', async () => {
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Lena', last_name: 'Fischer', email: 'lena@example.com' }] },
      'customer/videorecordinglist': { success: true, meeting_recordings: [{ recording_name: 'Weekly sync', recording_date: '2026-12-30', duration: '00:31:00', meeting_id: 'MHR9' }] },
    });
    expect(await kit.hostContacts()).toEqual({ contacts: [{ id: '7', name: 'Lena Fischer', email: 'lena@example.com' }] });
    expect(await kit.hostRecordings()).toEqual({ recordings: [{ name: 'Weekly sync', date: '2026-12-30', duration: '00:31:00', meetingId: 'MHR9' }] });
    expect(calls.find((c) => c.url.includes('customer/contacts'))!.body).toEqual({ limit: 50, page: 1 });
    expect(calls.find((c) => c.url.includes('videorecordinglist'))!.body).toEqual({ limit: 20, page: 1 });
  });

  it('every API call after the token carries it, and the API base is the live Meet Hour address', async () => {
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'customer/contacts': { success: true, contacts: [] } });
    await kit.hostContacts();
    expect(calls.map((c) => c.url)).toEqual(['https://api.meethour.io/oauth/token', 'https://api.meethour.io/api/v1.2/customer/contacts']);
  });
});
