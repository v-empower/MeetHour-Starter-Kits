/**
 * HostController: the host dashboard's kit API. Every action but login and logout needs the host code (the is-host
 * policy, config/policies.js): the kit_host cookie on the web, X-Host-Code from the mobile apps.
 */
const { catalog, env, mode } = require('../lib/kit');
const kit = require('../lib/service');
const look = require('../lib/conference');
const { answer, body, KitError } = require('../lib/respond');

module.exports = {
  login: answer((req, res) => {
    const { code } = body(req);
    if (!kit.hostAllowed(typeof code === 'string' || typeof code === 'number' ? String(code) : '', null)) {
      throw new KitError('host_auth', 'That host code is not right.', 401);
    }
    // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    // (also behind a proxy when KIT_PUBLIC_URL is https).
    res.cookie('kit_host', kit.hostCookieValue(), {
      httpOnly: true, sameSite: 'lax', path: '/', secure: req.secure || env.publicUrl.startsWith('https://'), maxAge: 12 * 60 * 60 * 1000,
    });
    return { ok: true };
  }),

  logout: answer((req, res) => {
    res.clearCookie('kit_host', { path: '/' });
    return { ok: true };
  }),

  overview: answer(() => kit.overview()),
  createSession: answer((req) => kit.createSession(body(req)), 201),
  admit: answer((req) => kit.admit(req.params.id)),
  join: answer((req) => kit.hostJoin(req.params.id, body(req).name)),
  observe: answer((req) => kit.hostObserve(req.params.id, body(req).name)),
  contacts: answer(() => kit.hostContacts()),
  recordings: answer(() => kit.hostRecordings()),
  // The signed sample goes to this server's own listening port, never to the request's Host header.
  webhookTest: answer((req) => kit.webhookTest(req.socket.localPort ?? Number(process.env.PORT || 1337))),

  conference: answer(() => ({ settings: look.settings(), ...catalog().conference, mode: mode() })),
  saveConference: answer((req) => ({ settings: look.saveHostChoice(body(req)) })),
  resetConference: answer(() => ({ settings: look.resetHostChoice() })),

  notFound: answer(() => { throw new KitError('not_found', 'No such kit API route.', 404); }),
};
