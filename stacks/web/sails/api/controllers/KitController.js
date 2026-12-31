/**
 * KitController: the public kit API (contract/kit-api.md 1.1) the web pages and the mobile app call. Routes in
 * config/routes.js; the logic is in api/lib/service.js. JSON in and out, never cached, errors as { error, message }.
 */
const { appName, catalog, env, mode, theme, useCase } = require('../lib/kit');
const kit = require('../lib/service');
const { answer, body, origin, KitError } = require('../lib/respond');

/** A header, else a query value (?token= / ?order_token=) for links; null when neither is a string. */
function secret(/** @type {import('express').Request} */ req, /** @type {string} */ header, /** @type {string} */ query) {
  const q = req.query?.[query];
  return req.get(header) ?? (typeof q === 'string' ? q : null);
}

const bookingToken = (/** @type {import('express').Request} */ req) => secret(req, 'x-booking-token', 'token');

module.exports = {
  health: answer(() => ({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version })),

  config: answer((req) => {
    const t = theme();
    const photoUrl = /^https?:\/\//.test(t.photo) ? t.photo : `${origin(req)}/${t.photo.replace(/^\/+/, '')}`;
    return {
      mode: mode(), appName: appName(), theme: { ...t, photoUrl }, useCase: useCase(),
      // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
      brand: t.key === 'my-brand' ? { name: t.name, logo: t.logo ?? null, colors: t.colors } : null,
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
      payments: kit.payments(),
    };
  }),

  slots: answer((req) => kit.slots(typeof req.query.date === 'string' ? req.query.date : '')),
  sessions: answer(() => kit.sessions()),
  createBooking: answer((req) => kit.createBooking(body(req)), 201),
  booking: answer((req) => kit.getBooking(req.params.id, bookingToken(req))),
  checkin: answer((req) => kit.checkin(req.params.id, bookingToken(req))),
  join: answer((req) => kit.join(req.params.id, bookingToken(req))),
  pay: answer((req) => kit.pay(req.params.id, bookingToken(req), body(req), origin(req))),

  products: answer((req) => kit.products(origin(req))),
  createOrder: answer((req) => kit.createOrder(body(req), origin(req)), 201),
  order: answer((req) => kit.getOrder(req.params.id, secret(req, 'x-order-token', 'order_token'))),

  notFound: answer(() => { throw new KitError('not_found', 'No such kit API route.', 404); }),
};
