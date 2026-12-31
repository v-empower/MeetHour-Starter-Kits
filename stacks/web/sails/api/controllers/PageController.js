/**
 * PageController: the kit's pages. home (theme photo and texts, the shop of use cases that sell), booking, waiting room
 * (with the payment step of paid bookings), the embedded meeting, the host dashboard and the host's meeting view (or
 * Observe silently for quality review). Each page gets its texts here; assets/js/*.js does the rest with the kit API.
 * res.page() (api/responses/page.js) renders a view inside views/layouts/layout.ejs.
 */
const { env, fill, mode, useCase, vars } = require('../lib/kit');
const { icon } = require('../lib/icon');
const { hostPage, payPage, shop } = require('../lib/pages');

/** Ids in page links: letters, digits, _ and - (anything else is a 404). */
const ID = /^[A-Za-z0-9_-]+$/;

module.exports = {
  home(req, res) {
    const u = useCase();
    const panel = shop();
    return res.page('pages/home', {
      cta: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host',
      shop: panel, pageScripts: panel ? ['js/shop.js'] : [],
    });
  },

  book(req, res) {
    const u = useCase();
    return res.page('pages/book', {
      title: 'Book', pageScripts: ['js/book.js'],
      flow: u.flow, copy: u.copy.book, heading: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
      page: { flow: u.flow, copy: u.copy.book, vars: vars(), timezone: env.timezone },
    });
  },

  waiting(req, res) {
    if (!ID.test(req.params.id)) return res.notFound();
    const u = useCase();
    const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    const demoNote = mode() === 'demo' ? u.copy.demo?.booked ?? null : null;
    return res.page('pages/waiting', {
      title: 'Waiting room', pageScripts: ['js/waiting.js'],
      page: { id: req.params.id, admit: Boolean(u.admit), flow: u.flow, copy, vars: vars(), timezone: env.timezone, demoNote, ...payPage() },
    });
  },

  visit(req, res) {
    if (!ID.test(req.params.id)) return res.notFound();
    const panel = shop();
    return res.page('pages/visit', {
      title: 'Video call', pageScripts: [...(panel ? ['js/shop.js'] : []), 'js/visit.js'], shop: panel,
      page: { id: req.params.id, role: 'guest', copy: useCase().copy.visit, vars: vars(), timezone: env.timezone, ...payPage() },
    });
  },

  host(req, res) {
    return res.page('pages/host', { title: 'Host dashboard', pageScripts: ['js/host.js'], page: hostPage() });
  },

  hostSession(req, res) {
    if (!ID.test(req.params.id)) return res.notFound();
    return res.page('pages/host-session', {
      title: 'Host', pageScripts: ['js/visit.js'],
      page: { id: req.params.id, role: 'host', hostLabel: useCase().hostLabel, vars: vars(), copy: {} },
    });
  },

  /** The host's silent observer view of a session (use cases with observer: true). */
  hostObserve(req, res) {
    const u = useCase();
    if (!ID.test(req.params.id) || !u.observer) return res.notFound();
    const observer = u.copy.observer ?? {};
    return res.page('pages/host-session', {
      title: observer.title ?? 'Observing', pageScripts: ['js/visit.js'],
      page: { id: req.params.id, role: 'observer', hostLabel: u.hostLabel, vars: vars(), copy: {}, observer, icons: { observer: icon('eye-off', 20) } },
    });
  },
};
