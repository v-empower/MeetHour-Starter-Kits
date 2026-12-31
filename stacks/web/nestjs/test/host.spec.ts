// Host sign-in (cookie or X-Host-Code), the overview, contacts and recordings, and the Meeting settings endpoints.
import { createKit, type Kit, LIVE } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

describe('host sign-in', () => {
  it('every host endpoint needs the host code', async () => {
    for (const [method, path] of [['get', '/api/kit/host/overview'], ['post', '/api/kit/host/sessions/s_1/join'], ['post', '/api/kit/host/sessions/s_1/observe'],
      ['get', '/api/kit/host/contacts'], ['get', '/api/kit/host/recordings'], ['post', '/api/kit/host/webhook-test'], ['get', '/api/kit/host/conference'],
      ['post', '/api/kit/host/conference'], ['post', '/api/kit/host/conference/reset'], ['post', '/api/kit/host/bookings/b_1/admit'], ['post', '/api/kit/host/sessions']] as const) {
      const r = await kit.api()[method](path).expect(401);
      expect(r.body).toEqual({ error: 'host_auth', message: expect.any(String) });
    }
  });

  it('a wrong code is refused; the right one sets an httpOnly SameSite=Lax cookie holding a hash, not the code', async () => {
    expect((await kit.api().post('/api/kit/host/login').send({ code: 'nope' }).expect(401)).body.error).toBe('host_auth');
    const r = await kit.api().post('/api/kit/host/login').send({ code: 'demo' }).expect(200);
    expect(r.body).toEqual({ ok: true });
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/^kit_host=[0-9a-f]{64};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toContain('kit_host=demo');
    const value = cookie.split(';')[0];
    await kit.api().get('/api/kit/host/overview').set('Cookie', value).expect(200);
    await kit.api().get('/api/kit/host/overview').set('Cookie', 'kit_host=forged').expect(401);
  });

  it('the mobile apps send X-Host-Code', async () => {
    await kit.api().get('/api/kit/host/overview').set('X-Host-Code', 'demo').expect(200);
    await kit.api().get('/api/kit/host/overview').set('X-Host-Code', 'wrong').expect(401);
  });

  it('HOST_ACCESS_CODE replaces "demo"; live mode without one lets nobody in', async () => {
    process.env.HOST_ACCESS_CODE = 'sesame';
    await kit.api().post('/api/kit/host/login').send({ code: 'demo' }).expect(401);
    await kit.api().post('/api/kit/host/login').send({ code: 'sesame' }).expect(200);
    Object.assign(process.env, LIVE);
    delete process.env.HOST_ACCESS_CODE;
    await kit.api().post('/api/kit/host/login').send({ code: '' }).expect(401);
    await kit.api().get('/api/kit/host/overview').set('X-Host-Code', '').expect(401);
  });

  it('sign out clears the cookie', async () => {
    const host = await kit.host();
    const r = await host.post('/api/kit/host/logout').expect(200);
    expect(String(r.headers['set-cookie'])).toMatch(/kit_host=;/);
    await host.get('/api/kit/host/overview').expect(401);
  });
});

describe('overview, contacts, recordings', () => {
  it('overview: waiting, upcoming, events, orders and the mode (demo sample data)', async () => {
    const host = await kit.host();
    const r = await host.get('/api/kit/host/overview').expect(200);
    expect(r.body.mode).toBe('demo');
    expect(r.body.waiting).toHaveLength(1);
    expect(r.body.upcoming.length).toBe(2);
    expect(r.body.upcoming[0].session).toEqual(expect.objectContaining({ id: expect.any(String), kind: 'slot', seatsLeft: 0, hasMeeting: false }));
    expect(r.body.upcoming[0].bookings[0].tokenHash).toBeUndefined();
    expect(r.body.events).toEqual([]);
    expect(r.body.orders).toEqual([]);
  });

  it('demo contacts are samples and recordings are empty', async () => {
    const host = await kit.host();
    const contacts = (await host.get('/api/kit/host/contacts').expect(200)).body.contacts;
    expect(contacts.length).toBe(6);
    expect(contacts[0]).toEqual({ id: 'demo-1', name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect((await host.get('/api/kit/host/recordings').expect(200)).body).toEqual({ recordings: [] });
  });

  it('join as host: the session goes live and an unknown session is 404', async () => {
    const host = await kit.host();
    const sid = (await host.get('/api/kit/host/overview')).body.upcoming[0].session.id;
    const r = await host.post(`/api/kit/host/sessions/${sid}/join`).send({}).expect(200);
    expect(r.body.join).toMatchObject({ role: 'host', displayName: 'Clinician', demo: true });
    expect((await host.get('/api/kit/host/overview')).body.upcoming[0].session.status).toBe('live');
    expect((await host.post('/api/kit/host/sessions/s_nope/join').send({}).expect(404)).body.error).toBe('not_found');
    expect((await host.post('/api/kit/host/bookings/b_nope/admit').expect(404)).body.error).toBe('not_found');
  });

  it('unknown kit API routes answer JSON 404', async () => {
    expect((await kit.api().get('/api/kit/nope').expect(404)).body).toEqual({ error: 'not_found', message: 'No such kit API route.' });
    expect((await kit.api().post('/api/kit/host/nope').set('X-Host-Code', 'demo').expect(404)).body.error).toBe('not_found');
  });
});

describe('Meeting settings', () => {
  it('reads the settings with the toolbar choices and Config Settings options', async () => {
    const host = await kit.host();
    const r = await host.get('/api/kit/host/conference').expect(200);
    expect(r.body.mode).toBe('demo');
    expect(r.body.toolbar.length).toBeGreaterThan(40);
    expect(r.body.configOptions.map((o: any) => o.key)).toContain('prejoinPageEnabled');
    expect(r.body.settings).toMatchObject({ configSource: 'kit', themeColors: true });
    expect(r.body.settings.toolbar).toContain('hangup');
  });

  it('saves the host choice (unknown values dropped), and reset goes back to the use case', async () => {
    const host = await kit.host();
    const before = (await host.get('/api/kit/host/conference')).body.settings;
    const saved = await host.post('/api/kit/host/conference')
      .send({ toolbar: ['microphone', 'nope', 'hangup'], themeColors: false, config: { prejoinPageEnabled: false, customResolution: '1080', startAudioMuted: 500, bogus: 1 }, configSource: 'weird' })
      .expect(200);
    expect(saved.body.settings.toolbar).toEqual(['microphone', 'hangup']);
    expect(saved.body.settings.themeColors).toBe(false);
    expect(saved.body.settings.ui.ACCENT1_COLOR).toBeUndefined();
    expect(saved.body.settings.config).toMatchObject({ prejoinPageEnabled: false, customResolution: '1080', startAudioMuted: 100 });
    expect(saved.body.settings.config.bogus).toBeUndefined();
    expect(saved.body.settings.configSource).toBe('kit');
    const reset = await host.post('/api/kit/host/conference/reset').expect(200);
    expect(reset.body.settings).toEqual(before);
  });
});
