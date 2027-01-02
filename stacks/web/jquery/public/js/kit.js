// Meet Hour starter kit: what every page shares. jQuery does the DOM, the events and the calls to the kit API ($.ajax,
// same origin). The page texts and the theme come from GET /api/kit/config: Kit.page(fn) waits for it, fills in the
// header and footer, and runs the page's own script with it. Also here: texts, times and amounts, icons, the light /
// dark switch, the payment step of paid bookings and the embedded Meet Hour meeting. No build step: plain JavaScript.
(function ($) {
  'use strict';

  // ---- Kit API -------------------------------------------------------------------------------------------------

  /**
   * Call the kit API: api('/api/kit/bookings', { method: 'POST', body: {...}, headers: {...} }). Resolves with the JSON
   * answer; a failed answer rejects with an Error that has code (the API's "error"), status and body.
   */
  function api(path, options) {
    const o = options || {};
    return new Promise((resolve, reject) => {
      $.ajax({
        url: path,
        method: o.method || 'GET',
        headers: $.extend({ Accept: 'application/json' }, o.headers),
        contentType: 'application/json',
        data: o.body === undefined ? undefined : JSON.stringify(o.body),
        dataType: 'json',
      }).done((json) => resolve(json)).fail((xhr) => {
        const body = xhr.responseJSON || {};
        const message = body.message || (xhr.status ? `Request failed (${xhr.status})` : 'The kit server could not be reached.');
        reject(Object.assign(new Error(message), { code: body.error, status: xhr.status, body }));
      });
    });
  }

  let configPromise = null;

  /** GET /api/kit/config, once per page: mode, appName, theme, useCase, payments, timezone ... */
  function config() {
    if (!configPromise) configPromise = api('/api/kit/config');
    return configPromise;
  }

  /** What the page scripts use: the config, plus the words texts are filled with and a few answers worked out. */
  function context(c) {
    const u = c.useCase;
    const vars = { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
    const payments = c.payments || null;
    return {
      config: c, mode: c.mode, appName: c.appName, theme: c.theme, useCase: u, copy: u.copy, timezone: c.timezone || 'UTC', payments, vars,
      /** Fill {noun}, {host}, {guest} ... (and extra words) in a text. */
      f: (text, extra) => fill(text, $.extend({}, vars, extra)),
      bookLink: u.pages.indexOf('book') !== -1 || u.flow === 'queue',
      paidBookings: Boolean(payments && payments.mode === 'booking'),
      sells: Boolean(payments && payments.mode === 'products'),
    };
  }

  // ---- Texts, times, amounts -------------------------------------------------------------------------------------

  /** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter. */
  function fill(text, vars) {
    const out = String(text == null ? '' : text).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars || {}, k) ? String(vars[k]) : m));
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  function formatTime(isoTime, timeZone, locale) {
    return new Intl.DateTimeFormat(locale || 'en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
  }

  /** An amount in minor units (cents) as the browser writes money: 2500 USD → "$25.00", 500 JPY → "¥500". */
  function money(amount, currency) {
    try {
      const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
      return format.format(Number(amount) / 10 ** format.resolvedOptions().maximumFractionDigits);
    } catch (e) {
      return `${(Number(amount) / 100).toFixed(2)} ${currency || ''}`.trim();
    }
  }

  function param(name) {
    return new URLSearchParams(location.search).get(name);
  }

  /** A text node: strings from the kit API (names, titles) always go into the page as text, never as HTML. */
  const text = (s) => document.createTextNode(String(s));

  /**
   * el('button', { class: 'btn', type: 'button', click: fn, css: {...} }, 'Text', child, [more]): a jQuery element.
   * Attributes go through jQuery ($('<tag>', attributes)); children are elements, jQuery objects or text (never HTML);
   * null, false and nested arrays are fine.
   */
  function el(tag, attributes, ...children) {
    const attrs = {};
    $.each(attributes || {}, (key, value) => {
      if (key.indexOf('aria-') === 0) { if (value != null) attrs[key] = String(value); return; }
      if (value != null && value !== false) attrs[key] = value;
    });
    const $el = $(`<${tag}>`, attrs);
    const add = (list) => list.forEach((c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) add(c);
      else $el.append(typeof c === 'string' || typeof c === 'number' ? text(c) : c);
    });
    add(children);
    return $el;
  }

  /** A feather icon (public/js/feather.js) in an inline-flex wrapper, decorative unless it has a label. */
  function icon(name, size, label) {
    const icons = window.KitFeather || {};
    const key = Object.prototype.hasOwnProperty.call(icons, name) ? name : 'circle';
    const px = size || 22;
    const $svg = $(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
      + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[key] || ''}</svg>`).attr('class', `feather feather-${key}`);
    if (label != null) $svg.attr({ 'aria-hidden': 'false', focusable: 'false', role: 'img', 'aria-label': label });
    else $svg.attr({ 'aria-hidden': 'true', focusable: 'false' });
    return el('span', { css: { display: 'inline-flex', lineHeight: 0 } }, $svg);
  }

  // ---- Booking token, navigation -------------------------------------------------------------------------------------

  function rememberBooking(id, token) {
    try { localStorage.setItem(`kit-booking-${id}`, token); } catch (e) { /* private mode */ }
  }

  /** The guest's private booking token: from the link (?t=), else the one this device kept. */
  function bookingToken(id, fromUrl) {
    if (fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
    try { return localStorage.getItem(`kit-booking-${id}`) || ''; } catch (e) { return ''; }
  }

  /** The id in the page's address: /visit/<id>, /visit/<id>/waiting, /host/session/<id>[/observe]. */
  function pathId() {
    const m = location.pathname.match(/^\/(?:visit|host\/session)\/([A-Za-z0-9_-]+)/);
    return m ? m[1] : '';
  }

  // ---- The page frame ----------------------------------------------------------------------------------------------

  /** Brand, links and footer from the config (the same frame as the other kit stacks). */
  function frame(kit) {
    const t = kit.theme;
    const u = kit.useCase;
    $('.header .brand').attr('aria-label', `${kit.appName}, home`);
    $('.header .brand-mark').empty().append(t.logo ? el('img', { src: t.logo, alt: '' }) : icon(t.icon || 'video', 20));
    $('.header .brand-name').text(kit.appName);
    const $book = $('[data-book-link]');
    if (kit.bookLink) $book.text(kit.f(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)).prop('hidden', false);
    else $book.remove();
    $('[data-host-link]').text(u.hostLabel);
    $('[data-copyright]').text(`© ${new Date().getFullYear()} ${kit.appName}${kit.mode === 'demo' ? ' · Demo mode' : ''}`);
    // White-label kits name no video provider on their own pages.
    $('[data-credit]').empty().append(u.whiteLabel ? text('Photo: Unsplash')
      : [text('Video meetings by '), el('a', { href: 'https://meethour.io', rel: 'noopener' }, 'Meet Hour'), text(' · Photo: Unsplash')]);
  }

  const pages = [];

  /** Run a page's script once the config is here: Kit.page(function (kit) { ... }). */
  function page(fn) {
    pages.push(fn);
  }

  function start() {
    initThemeToggle();
    config().then((c) => {
      const kit = context(c);
      frame(kit);
      pages.forEach((fn) => fn(kit));
    }).catch((e) => {
      $('#main').empty().append(el('div', { class: 'page' }, el('div', { class: 'wrap' },
        el('div', { class: 'alert error', role: 'alert' }, `The kit could not load its settings: ${e.message}`))));
    });
  }

  // ---- Problems, payments ----------------------------------------------------------------------------------------

  /** Why the meeting could not open, and what to do about it. */
  function joinProblem(code, message) {
    const demo = code === 'demo_unavailable';
    const title = demo ? 'Demo meetings are not available right now'
      : code === 'too_early' ? 'It is a little early'
        : code === 'plan_required' ? 'A Meet Hour plan is needed' : 'The meeting could not open';
    return el('div', { class: 'card', role: 'alert', css: { maxWidth: '680px' } },
      el('h1', { css: { fontSize: '26px' } }, title),
      el('p', { class: 'muted' }, message),
      code === 'plan_required' ? el('p', { class: 'muted' }, 'The account in ', el('code', null, '.env'), ' needs that plan for this kind of meeting (Meet Hour dashboard › Plans). Demo mode works without it.') : null,
      demo ? el('p', { class: 'muted' }, 'Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in ', el('code', null, '.env'),
        ' (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.') : null,
      el('a', { class: 'btn ghost', href: '/' }, 'Back to home'));
  }

  /**
   * The payment step of an unpaid booking: what it costs, "Pay {amount}", the test-payment notice (no Stripe key:
   * nothing is charged and the booking is paid at once), and errors. With Stripe the page moves to Stripe Checkout;
   * Stripe sends the guest back to returnPath (?checkout=1), where the page asks for the booking again.
   * opts: { id, token, booking, copy (copy.pay), payments, returnPath, onPaid(booking) }
   */
  function payStep(opts) {
    const { id, token, booking, copy, payments } = opts;
    const amount = money(booking.amount, booking.currency);
    const $message = el('div', { 'aria-live': 'polite' });
    const $button = el('button', { class: 'btn', type: 'button', 'data-pay': '' }, fill(copy.button, { amount }));
    $button.on('click', () => {
      $button.prop('disabled', true);
      $message.empty();
      api(`/api/kit/bookings/${id}/pay`, { method: 'POST', headers: { 'X-Booking-Token': token }, body: { returnUrl: location.origin + opts.returnPath } }).then((r) => {
        if (r.checkoutUrl) {
          $message.append(el('p', { class: 'muted', css: { margin: '0' } }, copy.redirect));
          Kit.go(r.checkoutUrl);
          return;
        }
        opts.onPaid(r.booking);
      }).catch((e) => {
        $button.prop('disabled', false);
        $message.empty().append(el('div', { class: 'alert error', role: 'alert', css: { margin: '0' } }, e.message));
      });
    });
    return el('section', { class: 'pay-step', 'aria-label': copy.title, 'data-pay-step': '' },
      el('div', { class: 'pay-head' },
        el('span', { class: 'pay-tile', 'aria-hidden': 'true' }, icon('credit-card', 22)),
        el('div', { class: 'pay-what' }, el('strong', null, copy.title), el('span', { class: 'muted' }, [payments && payments.label, amount].filter(Boolean).join(' · '))),
        el('span', { class: 'badge wait' }, copy.unpaid)),
      el('p', { class: 'muted', css: { margin: '0' } }, copy.required),
      el('div', null, $button),
      payments && payments.provider === 'test' ? el('p', { class: 'pay-note' }, copy.test) : null,
      param('checkout') ? el('p', { class: 'muted', css: { margin: '0', fontSize: '14px' } }, copy.back) : null,
      $message);
  }

  /** "Paid · $25.00" for a paid booking (waiting room, meeting page). */
  function paidLine(booking, copy) {
    return el('span', { class: 'badge live' }, `${copy.paid} · ${money(booking.amount, booking.currency)}`);
  }

  // ---- The embedded meeting (Meet Hour External API script) --------------------------------------------------------

  let scriptPromise = null;

  /** Load {scriptUrl}?apiKey=... once; resolves with window.MeetHourExternalAPI. */
  function loadExternalApi(join) {
    if (window.MeetHourExternalAPI) return Promise.resolve(window.MeetHourExternalAPI);
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.async = true;
        script.src = `${join.scriptUrl}${join.scriptUrl.indexOf('?') !== -1 ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
        script.onload = () => (window.MeetHourExternalAPI ? resolve(window.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
        script.onerror = () => { scriptPromise = null; reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`)); };
        document.head.appendChild(script);
      });
    }
    return scriptPromise;
  }

  /**
   * The meeting element. The join token already carries the kit's Conference UI / Config Settings; the same values
   * here cover the embed: the toolbar goes in configOverwrite.toolbarButtons (the conference drops
   * interfaceConfigOverwrite.TOOLBAR_BUTTONS from an iframe; sending it too is harmless). readyToClose (the meeting
   * ended or the person left) calls onLeave.
   */
  function meeting(join, onLeave, onProblem) {
    const parentNode = document.createElement('div');
    const $node = el('div', { class: 'meeting', 'data-testid': 'meeting' }, parentNode);
    loadExternalApi(join).then((MeetHourExternalAPI) => {
      const conference = join.conference || {};
      const meetHour = new MeetHourExternalAPI(join.domain, {
        roomName: join.meetingId,
        jwt: join.jwt,
        pcode: join.passcode,
        apiKey: join.apiKey,
        parentNode,
        userInfo: { displayName: join.displayName },
        configOverwrite: $.extend({ disableInviteFunctions: true }, conference.config || {}, { toolbarButtons: conference.toolbar }),
        interfaceConfigOverwrite: { DISABLE_TOURS: true, TOOLBAR_BUTTONS: conference.toolbar },
      });
      $node.data('meetHour', meetHour);
      $(parentNode).css({ height: '100%', width: '100%' });
      // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
      $(parentNode).find('iframe').css('display', 'block');
      meetHour.on('readyToClose', () => onLeave());
    }).catch((e) => { if (onProblem) onProblem(e); });
    return $node;
  }

  /** Close the meeting in a container (when the page moves on). */
  function closeMeeting($root) {
    const meetHour = $root && $root.find('.meeting').data('meetHour');
    try { if (meetHour && meetHour.dispose) meetHour.dispose(); } catch (e) { /* already closed */ }
  }

  // ---- Light / dark switch: the choice is kept on this device; with none, the system setting decides. ---------

  function initThemeToggle() {
    $('[data-theme-toggle]').each(function () {
      const $button = $(this);
      let scheme = null;
      try { scheme = localStorage.getItem('kit-scheme'); } catch (e) { /* private mode */ }
      if (scheme !== 'light' && scheme !== 'dark') scheme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      const paint = () => {
        const label = scheme === 'dark' ? 'Use light mode' : 'Use dark mode';
        $button.attr({ 'aria-label': label, title: label });
        $button.children().first().text(scheme === 'dark' ? '☀' : '☾');
      };
      paint();
      $button.on('click', () => {
        scheme = scheme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('kit-scheme', scheme); } catch (e) { /* private mode */ }
        document.documentElement.dataset.scheme = scheme;
        paint();
      });
    });
  }

  const Kit = {
    api, config, page, fill, formatTime, money, param, text, el, icon, rememberBooking, bookingToken, pathId,
    joinProblem, payStep, paidLine, meeting, closeMeeting,
    /** Move to another page (Kit.go) or replace this one in the history (Kit.replace). */
    go: (url) => { window.location.assign(url); },
    replace: (url) => { window.location.replace(url); },
  };
  window.Kit = Kit;
  $(start);
})(jQuery);
