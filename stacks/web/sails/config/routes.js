/**
 * Routes: the pages, every kit API route of contract/kit-api.md (1.1) and the two webhook receivers. Nothing else is
 * routed (no blueprints); files in assets/ are served as they are, and anything unknown gets res.notFound().
 */
module.exports.routes = {
  // Pages (views/pages/*.ejs).
  'GET /': 'PageController.home',
  'GET /book': 'PageController.book',
  'GET /visit/:id/waiting': 'PageController.waiting',
  'GET /visit/:id': 'PageController.visit',
  'GET /host': 'PageController.host',
  'GET /host/session/:id': 'PageController.hostSession',
  'GET /host/session/:id/observe': 'PageController.hostObserve',

  // Kit API: public.
  'GET /api/kit/health': 'KitController.health',
  'GET /api/kit/config': 'KitController.config',
  'GET /api/kit/slots': 'KitController.slots',
  'GET /api/kit/sessions': 'KitController.sessions',
  'POST /api/kit/bookings': 'KitController.createBooking',
  'GET /api/kit/bookings/:id': 'KitController.booking',
  'POST /api/kit/bookings/:id/checkin': 'KitController.checkin',
  'POST /api/kit/bookings/:id/join': 'KitController.join',
  'POST /api/kit/bookings/:id/pay': 'KitController.pay',
  'GET /api/kit/products': 'KitController.products',
  'POST /api/kit/orders': 'KitController.createOrder',
  'GET /api/kit/orders/:id': 'KitController.order',

  // Kit API: host (the is-host policy, except login and logout).
  'POST /api/kit/host/login': 'HostController.login',
  'POST /api/kit/host/logout': 'HostController.logout',
  'GET /api/kit/host/overview': 'HostController.overview',
  'POST /api/kit/host/sessions': 'HostController.createSession',
  'POST /api/kit/host/bookings/:id/admit': 'HostController.admit',
  'POST /api/kit/host/sessions/:id/join': 'HostController.join',
  'POST /api/kit/host/sessions/:id/observe': 'HostController.observe',
  'GET /api/kit/host/contacts': 'HostController.contacts',
  'GET /api/kit/host/recordings': 'HostController.recordings',
  'POST /api/kit/host/webhook-test': 'HostController.webhookTest',
  'GET /api/kit/host/conference': 'HostController.conference',
  'POST /api/kit/host/conference': 'HostController.saveConference',
  'POST /api/kit/host/conference/reset': 'HostController.resetConference',
  '/api/kit/host/*': { controller: 'HostController', action: 'notFound', skipAssets: false },
  '/api/kit/*': { controller: 'KitController', action: 'notFound', skipAssets: false },

  // Webhooks.
  'POST /api/webhooks/meethour': 'WebhookController.meethour',
  'POST /api/webhooks/stripe': 'WebhookController.stripe',
};
