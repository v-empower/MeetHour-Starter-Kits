// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour. Use case
// features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review) and the
// plan badge (use cases that need the Meet Hour Webinar plan in live mode). The host code is checked by the server,
// which keeps the sign-in in an httpOnly cookie: the page never holds it.
// ?tab=settings|orders|webhooks|contacts|recordings opens a tab directly.
(function ($) {
  'use strict';
  const { api, el, formatTime, money, param } = window.Kit;

  Kit.page((kit) => {
    const u = kit.useCase;
    const f = kit.f;
    const c = kit.theme.colors;
    const p = {
      title: f(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, timezone: kit.timezone,
      hint: kit.config.hostCodeHint, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: kit.mode === 'live',
      colors: { primary: c.primary, dark: c.dark, accent: c.accent },
      plan: u.plan || 'developer', planBadge: u.plan === 'webinar' && u.copy.plan ? u.copy.plan.webinar || null : null,
      paidBookings: kit.paidBookings, pay: u.copy.pay || null, payProvider: kit.payments ? kit.payments.provider : null,
      shop: kit.sells ? u.copy.shop || {} : null,
      observer: u.observer ? u.copy.observer || {} : null,
      // Live mode: sessions whose Meet Hour meeting is scheduled say so.
      scheduledLabel: (u.copy.demo && u.copy.demo.scheduled) || 'Scheduled on Meet Hour',
    };
    const $root = $('#host');

    const TAB_NAMES = $.extend({ today: '', settings: 'Meeting settings' }, p.shop ? { orders: f(p.shop.orders || 'Orders') } : {},
      { webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' });
    const initial = param('tab');
    let tab = initial && Object.prototype.hasOwnProperty.call(TAB_NAMES, initial) ? initial : 'today';
    let signedIn = null;
    let data = null;
    let error = '';
    let note = '';
    let timer = null;
    let dash = null; // { $alerts, $tabs, $panelHost, panel }

    // ---- Data ----------------------------------------------------------------------------------------------------

    function load() {
      return api('/api/kit/host/overview').then((overview) => {
        data = overview;
        const fresh = signedIn !== true || !dash;
        signedIn = true;
        if (fresh) renderDashboard(); else if (dash.panel && dash.panel.update) dash.panel.update();
        if (!timer) timer = setInterval(load, 5000);
      }).catch((e) => {
        if (e.status === 401) {
          signedIn = false;
          dash = null;
          if (timer) { clearInterval(timer); timer = null; }
          renderLogin();
        } else {
          error = e.message;
          if (dash) renderAlerts(); else $root.empty().append(el('div', { class: 'alert error', role: 'alert' }, error));
        }
      });
    }

    /** Run an action (admit, add a session, sign out ...), then load the dashboard again; errors show at the top. */
    function act(fn) {
      error = '';
      renderAlerts();
      return Promise.resolve().then(fn).then(load).catch((e) => {
        error = e.message;
        renderAlerts();
      });
    }

    // ---- Sign in -------------------------------------------------------------------------------------------------

    function renderLogin() {
      const $error = el('div', { hidden: true, 'data-login-error': '' });
      const $form = el('form', { class: 'card', css: { maxWidth: '440px' } },
        el('h1', { css: { fontSize: '28px' } }, p.title),
        el('p', { class: 'muted' }, 'Enter the host code (', el('code', null, 'HOST_ACCESS_CODE'), ' in ', el('code', null, '.env'), ').',
          p.hint ? [' In demo mode it is ', el('code', null, p.hint), '.'] : null),
        $error,
        el('div', { class: 'field' }, el('label', { for: 'code' }, 'Host code'),
          el('input', { class: 'input', id: 'code', name: 'code', type: 'password', autocomplete: 'current-password', value: p.hint || '', required: true })),
        el('button', { class: 'btn', type: 'submit' }, 'Sign in'));
      const showError = (message) => {
        $form.find('[data-login-error]').replaceWith(message
          ? el('div', { class: 'alert error', role: 'alert', 'data-login-error': '' }, message)
          : el('div', { hidden: true, 'data-login-error': '' }));
      };
      $form.on('submit', (e) => {
        e.preventDefault();
        showError('');
        api('/api/kit/host/login', { method: 'POST', body: { code: $form.find('#code').val() } }).then(() => {
          error = '';
          note = '';
          load();
        }).catch((err) => showError(err.message));
      });
      $root.empty().append($form);
    }

    // ---- Dashboard frame -----------------------------------------------------------------------------------------

    function renderDashboard() {
      const $head = el('div', { class: 'page-head' },
        el('div', null, el('h1', null, p.title),
          el('p', { class: 'muted', css: { margin: '6px 0 0' } }, data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'),
          p.planBadge ? el('p', { css: { margin: '8px 0 0' } }, el('span', { class: 'badge plan', 'data-plan': p.plan }, p.planBadge)) : null),
        el('button', { class: 'btn ghost small', type: 'button', 'data-sign-out': '',
          on: { click: () => act(() => api('/api/kit/host/logout', { method: 'POST' }).then(() => { signedIn = false; })) } }, 'Sign out'));
      const $alerts = el('div', { 'data-alerts': '' });
      const $tabs = el('div', { class: 'tabs', role: 'tablist' }, Object.keys(TAB_NAMES).map((t) => el('button', {
        type: 'button', role: 'tab', 'aria-selected': tab === t, 'data-tab': t, on: { click: () => selectTab(t) },
      }, t === 'today' ? f(p.copy.upcoming) : TAB_NAMES[t])));
      const $panelHost = el('div', { 'data-panel': '' });
      dash = { $alerts, $tabs, $panelHost, panel: null };
      $root.empty().append($head, $alerts, $tabs, $panelHost);
      renderAlerts();
      renderPanel();
    }

    function renderAlerts() {
      if (!dash) return;
      dash.$alerts.empty().append(
        error ? el('div', { class: 'alert error', role: 'alert' }, error) : null,
        note ? el('div', { class: 'alert', role: 'status' }, note) : null);
    }

    function selectTab(t) {
      tab = t;
      dash.$tabs.find('[data-tab]').each(function () { $(this).attr('aria-selected', String($(this).attr('data-tab') === tab)); });
      try {
        const url = new URL(location.href);
        if (tab === 'today') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
        history.replaceState(null, '', url);
      } catch (e) { /* old browser */ }
      renderPanel();
    }

    function renderPanel() {
      const make = { today: todayPanel, settings: settingsPanel, orders: ordersPanel, webhooks: webhooksPanel, contacts: () => listPanel('contacts'), recordings: () => listPanel('recordings') }[tab];
      dash.panel = make();
      dash.$panelHost.empty().append(dash.panel.$el);
    }

    // ---- Today: waiting, upcoming, new session ---------------------------------------------------------------------

    const goToSession = (id) => Kit.go(`/host/session/${id}`);
    const observeSession = (id) => Kit.go(`/host/session/${id}/observe`);

    /** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
    function paymentBadges(bookings) {
      if (!p.paidBookings || !p.pay || !bookings.length) return null;
      const paid = bookings.filter((b) => b.paymentStatus === 'paid').length;
      const unpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
      const n = (count) => (bookings.length > 1 ? ` ${count}` : '');
      return [paid ? el('span', { class: 'badge live' }, `${p.pay.paid}${n(paid)}`) : null, unpaid ? el('span', { class: 'badge wait' }, `${p.pay.unpaid}${n(unpaid)}`) : null];
    }

    function todayPanel() {
      const $left = el('div', { class: 'list' });
      const canAdd = p.flow === 'group' || p.flow === 'webinar';
      const $right = canAdd ? addSessionForm() : el('aside', { class: 'card' },
        el('h2', { css: { fontSize: '20px' } }, 'Share your booking page'),
        el('p', { class: 'muted' }, `${p.guestLabel}s book on `, el('a', { href: '/book' }, '/book'), `. You see them here as soon as they book${p.admit ? ' or check in' : ''}.`));
      let shown = '';
      const update = () => {
        const key = JSON.stringify([data.waiting, data.upcoming]);
        if (key === shown) return; // unchanged: keep the buttons (and the keyboard focus)
        shown = key;
        $left.empty().append(...todayLists());
      };
      update();
      return { $el: el('div', { class: 'layout-2' }, $left, $right), update };
    }

    function todayLists() {
      const out = [];
      if (p.admit || data.waiting.length) {
        out.push(el('section', { class: 'card', 'aria-labelledby': 'waiting-title' },
          el('h2', { id: 'waiting-title', css: { fontSize: '20px' } }, f(p.copy.waiting), ' ', el('span', { class: 'badge wait' }, String(data.waiting.length))),
          data.waiting.length === 0 ? el('p', { class: 'muted' }, 'Nobody is waiting.') : el('div', { class: 'list' }, data.waiting.map(({ booking, session }) => el('div', { class: 'row' },
            el('span', { class: 'who' }, el('strong', null, booking.name), el('span', { class: 'muted' }, `${session.title} · ${formatTime(session.startsAt, p.timezone)}`)),
            el('span', { css: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
              paymentBadges([booking]),
              el('button', { class: 'btn small', type: 'button', 'data-admit': booking.id, on: { click: () => act(() => api(`/api/kit/host/bookings/${booking.id}/admit`, { method: 'POST' })) } }, f(p.copy.admit)),
              el('button', { class: 'btn ghost small', type: 'button', on: { click: () => goToSession(session.id) } }, f(p.copy.join)),
              p.observer ? el('button', { class: 'btn ghost small', type: 'button', 'data-observe': session.id, on: { click: () => observeSession(session.id) } }, p.observer.button) : null))))));
      }
      out.push(el('section', { class: 'card', 'aria-labelledby': 'upcoming-title' },
        el('h2', { id: 'upcoming-title', css: { fontSize: '20px' } }, f(p.copy.upcoming)),
        p.observer ? el('p', { class: 'muted', css: { marginTop: '-4px', fontSize: '14px' } }, `${p.observer.button}: ${p.observer.hint}`) : null,
        data.upcoming.length === 0 ? el('p', { class: 'muted' }, f(p.copy.empty)) : el('div', { class: 'list' }, data.upcoming.map(({ session, bookings }) => el('div', { class: 'row' },
          el('span', { class: 'who' }, el('strong', null, session.title),
            el('span', { class: 'muted' }, `${formatTime(session.startsAt, p.timezone)} · ${session.durationMin} min · ${bookings.length ? bookings.map((b) => b.name).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet`}`)),
          el('span', { css: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
            session.status === 'live' ? el('span', { class: 'badge live' }, 'Live') : null,
            data.mode === 'live' && session.hasMeeting ? el('span', { class: 'badge', 'data-scheduled': '' }, f(p.scheduledLabel)) : null,
            paymentBadges(bookings),
            el('button', { class: 'btn small', type: 'button', 'data-start': session.id, on: { click: () => goToSession(session.id) } }, f(p.copy.join)),
            p.observer ? el('button', { class: 'btn ghost small', type: 'button', 'data-observe': session.id, on: { click: () => observeSession(session.id) } }, p.observer.button) : null))))));
      return out;
    }

    function addSessionForm() {
      const field = (id, label, $input) => el('div', { class: 'field' }, el('label', { for: id }, label), $input);
      const $form = el('form', { class: 'card', 'aria-labelledby': 'add-title' },
        el('h2', { id: 'add-title', css: { fontSize: '20px' } }, `New ${kit.vars.noun}`),
        field('title', 'Title', el('input', { class: 'input', id: 'title', name: 'title', required: true, maxlength: '120' })),
        field('startsAt', 'Starts', el('input', { class: 'input', id: 'startsAt', name: 'startsAt', type: 'datetime-local', required: true })),
        field('durationMin', 'Length (minutes)', el('input', { class: 'input', id: 'durationMin', name: 'durationMin', type: 'number', min: '5', max: '480', value: String(p.session.durationMin) })),
        field('capacity', 'Seats', el('input', { class: 'input', id: 'capacity', name: 'capacity', type: 'number', min: '1', value: String(p.session.capacity) })),
        el('button', { class: 'btn', type: 'submit' }, `Add ${kit.vars.noun}`));
      $form.on('submit', (e) => {
        e.preventDefault();
        const local = String($form.find('#startsAt').val() || '');
        act(() => api('/api/kit/host/sessions', { method: 'POST', body: {
          title: $form.find('#title').val(), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number($form.find('#durationMin').val()), capacity: Number($form.find('#capacity').val()),
        } })).then(() => $form.trigger('reset'));
      });
      return $form;
    }

    // ---- Orders (use cases that sell or take gifts) ----------------------------------------------------------------

    function ordersPanel() {
      let $list = ordersList();
      const $section = el('section', { class: 'card' },
        el('h2', { css: { fontSize: '20px' } }, f(p.shop.orders || 'Orders')),
        el('p', { class: 'muted' }, 'The latest 20. Buyers pay on the home and meeting pages',
          p.payProvider === 'stripe' ? ' with Stripe Checkout.' : [': test payments, nothing is charged (set ', el('code', null, 'STRIPE_SECRET_KEY'), ' for real ones).']),
        $list);
      let shown = JSON.stringify(data.orders);
      const update = () => {
        const key = JSON.stringify(data.orders);
        if (key === shown) return;
        shown = key;
        const $next = ordersList();
        $list.replaceWith($next);
        $list = $next;
      };
      return { $el: $section, update };
    }

    function ordersList() {
      const orders = data.orders || [];
      if (orders.length === 0) return el('p', { class: 'muted' }, f(p.shop.empty || 'No orders yet.'));
      return el('div', { class: 'list' }, orders.map((o) => el('div', { class: 'row', 'data-order': o.id },
        el('span', { class: 'who' }, el('strong', null, o.buyerName), el('span', { class: 'muted' }, `${o.productName} × ${o.quantity} · ${o.buyerEmail}`)),
        el('span', { css: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          el('strong', null, money(o.amount, o.currency)),
          el('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? (p.pay ? p.pay.paid : 'Paid') : (p.pay ? p.pay.unpaid : 'Not paid yet')),
          el('span', { class: 'muted', css: { fontSize: '14px' } }, formatTime(o.createdAt, p.timezone))))));
    }

    // ---- Webhooks --------------------------------------------------------------------------------------------------

    function webhooksPanel() {
      let $list = eventsList();
      const $section = el('section', { class: 'card' },
        el('div', { class: 'cta-row' }, el('h2', { css: { fontSize: '20px', margin: '0' } }, 'Webhook events'),
          el('button', { class: 'btn small', type: 'button', 'data-webhook-test': '', on: { click: () => act(() => api('/api/kit/host/webhook-test', { method: 'POST' }).then(() => { note = 'Test webhook received and its signature checked.'; renderAlerts(); })) } }, 'Send a test webhook')),
        el('p', { class: 'muted', css: { marginTop: '10px' } }, 'Point Meet Hour (Developers › Webhooks) at ', el('code', null, '/api/webhooks/meethour'),
          ' on your public URL. Each event\'s signature is checked with ', el('code', null, 'MEETHOUR_WEBHOOK_SECRET'), '.'),
        $list);
      let shown = JSON.stringify(data.events);
      const update = () => {
        const key = JSON.stringify(data.events);
        if (key === shown) return;
        shown = key;
        const $next = eventsList();
        $list.replaceWith($next);
        $list = $next;
      };
      return { $el: $section, update };
    }

    function eventsList() {
      if (data.events.length === 0) return el('p', { class: 'muted' }, 'No events yet.');
      return el('div', { class: 'list' }, data.events.map((ev) => el('div', { class: 'row', 'data-event': ev.type },
        el('span', { class: 'who' }, el('strong', { class: 'mono' }, ev.type), el('span', { class: 'muted' }, ev.meetingId || '—')),
        el('span', { class: 'muted' }, formatTime(ev.receivedAt, p.timezone)))));
    }

    // ---- Contacts and recordings (from Meet Hour in live mode) -------------------------------------------------------

    function listPanel(which) {
      let $body = el('p', { class: 'muted' }, 'Loading…');
      const $section = el('section', { class: 'card' }, el('h2', { css: { fontSize: '20px' } }, which === 'contacts' ? 'Contacts' : 'Recordings'), $body);
      api(`/api/kit/host/${which}`).then((r) => {
        const list = r[which] || [];
        const $next = list.length === 0
          ? el('p', { class: 'muted' }, which === 'recordings'
            ? (p.live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
            : 'No contacts yet.')
          : el('div', { class: 'list' }, list.map((item) => el('div', { class: 'row' },
            el('span', { class: 'who' }, el('strong', null, item.name), el('span', { class: 'muted' }, item.email != null ? item.email : (item.date != null ? item.date : ''))),
            item.duration ? el('span', { class: 'muted' }, item.duration) : null)));
        $body.replaceWith($next);
        $body = $next;
      }).catch((e) => { error = e.message; renderAlerts(); });
      return { $el: $section };
    }

    // ---- Meeting settings --------------------------------------------------------------------------------------------
    // This kit's meeting look and behaviour, in Meet Hour's own terms:
    //  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
    //  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is
    //    on; otherwise your account's saved Config Settings apply).
    // Saved in the kit's store; used from the next join on (web and mobile).

    // Groups as on the Conference UI Settings page.
    const GROUPS = [
      ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
      ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
      ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
      ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
      ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
      ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
    ];

    function settingsPanel() {
      const $el = el('div', null, el('p', { class: 'muted' }, 'Loading…'));
      let conf = null;
      let draft = null;
      let status = '';
      let problem = '';
      let refs = {};

      api('/api/kit/host/conference').then((d) => { conf = d; draft = clone(d.settings); render(); })
        .catch((e) => { $el.empty().append(el('div', { class: 'alert error', role: 'alert' }, e.message)); });

      function clone(s) { return JSON.parse(JSON.stringify(s)); }

      function render(focus) {
        const labels = {};
        conf.toolbar.forEach((t) => { labels[t.value] = t.label; });
        const known = conf.toolbar.map((t) => t.value);
        const placed = [].concat(...GROUPS.map(([, v]) => v));
        const rest = known.filter((v) => placed.indexOf(v) === -1);
        const grouped = GROUPS.map(([name, values]) => [name, values.filter((v) => known.indexOf(v) !== -1)]).concat([['Other', rest]]).filter(([, v]) => v.length);
        const live = conf.mode === 'live';
        refs = { labels };

        const $toolbarCard = el('section', { class: 'card', 'aria-labelledby': 'tb-title' },
          el('h2', { id: 'tb-title', css: { fontSize: '20px' } }, 'Toolbar buttons'),
          el('p', { class: 'muted' }, 'The same buttons as Dashboard › Conference UI Settings. Sent as ', el('code', null, 'ui_config.TOOLBAR_BUTTONS'), ' with every join, on top of your account\'s saved settings.'),
          grouped.map(([name, values]) => el('fieldset', { class: 'chips-group' },
            el('legend', null, name),
            el('div', { class: 'chips' }, values.map((v) => el('label', { class: 'chip' },
              el('input', { type: 'checkbox', value: v, checked: draft.toolbar.indexOf(v) !== -1, on: { change: () => toggle(v) } }),
              el('span', null, labels[v] || v)))))));

        const $configFields = el('fieldset', { css: { border: '0', padding: '0', margin: '0' } }, conf.configOptions.map((o) => configField(o)));
        const $hdNote = el('p', { class: 'muted', css: { fontSize: '14px' } }, 'Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.');
        const radio = (value, label, disabled) => el('label', { class: 'radio' },
          el('input', { type: 'radio', name: 'src', value, checked: draft.configSource === value, disabled, on: { change: () => { draft.configSource = value; sync(); } } }), label);
        const $configCard = el('section', { class: 'card', 'aria-labelledby': 'cfg-title' },
          el('h2', { id: 'cfg-title', css: { fontSize: '20px' } }, 'Joining and video'),
          el('p', { class: 'muted' }, 'Dashboard › Config Settings.'),
          el('div', { class: 'field', role: 'radiogroup', 'aria-label': 'Which Config Settings meetings use' },
            radio('kit', ' This kit\'s settings (below)', false),
            radio('account', ` My account's Config Settings${!live ? ' (with your own keys)' : ''}`, !live)),
          $configFields,
          $hdNote);

        const $swatches = el('div', { class: 'swatches', 'aria-hidden': 'true' }, [p.colors.primary, p.colors.dark, p.colors.accent].map((color) => el('span', { css: { background: color } })));
        const $coloursCard = el('section', { class: 'card', 'aria-labelledby': 'look-title' },
          el('h2', { id: 'look-title', css: { fontSize: '20px' } }, 'Colours'),
          el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: draft.themeColors, on: { change: (e) => { draft.themeColors = e.target.checked; sync(); } } }), ' ',
            el('span', null, 'Use this kit\'s theme colours in the meeting')),
          $swatches,
          el('p', { class: 'muted', css: { fontSize: '14px' } }, 'Sets ', el('code', null, 'ACCENT1_COLOR'), ', ', el('code', null, 'SECONDARY_COLOR'), ', ', el('code', null, 'ACCENT2_COLOR'),
            ' and ', el('code', null, 'BRAND_WATERMARK_BACKGROUND'), '. Off: your account\'s Conference UI colours.'));

        const $bar = el('div', { class: 'mm-bar' });
        const $mini = el('div', { class: 'mini-meeting' }, el('div', { class: 'mm-stage' }, el('span'), el('span')), $bar);
        const $counts = el('p', { class: 'muted', css: { fontSize: '14px', marginTop: '10px' } });
        const $previewCard = el('section', { class: 'card', 'aria-labelledby': 'pv-title' },
          el('h2', { id: 'pv-title', css: { fontSize: '20px' } }, 'Preview'), $mini, $counts);

        const $messages = el('div', { 'data-messages': '' });
        const $buttons = el('div', { css: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
          el('button', { class: 'btn', type: 'button', 'data-action': 'save', on: { click: save } }, 'Save meeting settings'),
          el('button', { class: 'btn ghost', type: 'button', 'data-action': 'reset', on: { click: reset } }, 'Use the use case\'s settings'));

        $.extend(refs, { $configFields, $hdNote, $bar, $mini, $counts, $messages });
        $el.empty().append(el('div', { class: 'layout-2' },
          el('div', { class: 'list' }, $toolbarCard, $configCard),
          el('aside', { class: 'list' }, $coloursCard, $previewCard, $messages, $buttons)));
        sync();
        if (focus) $el.find(`[data-action="${focus}"]`).trigger('focus');
      }

      function configField(o) {
        const id = `c-${o.key}`;
        const value = draft.config[o.key];
        if (o.kind === 'bool') {
          return el('div', { class: 'field setting' }, el('label', { class: 'switch' },
            el('input', { type: 'checkbox', 'data-config': o.key, checked: value === true, on: { change: (e) => setConfig(o.key, e.target.checked) } }), ' ', el('span', null, o.label)));
        }
        if (o.kind === 'enum') {
          const $select = el('select', { id, class: 'input', 'data-config': o.key, on: { change: (e) => setConfig(o.key, e.target.value) } },
            el('option', { value: '' }, 'Not set'),
            (o.values || []).map((v) => el('option', { value: v }, v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`)));
          $select.val(String(value == null ? '' : value));
          return el('div', { class: 'field setting' }, el('label', { for: id }, o.label), $select);
        }
        const $input = el('input', { id, class: 'input', type: 'number', 'data-config': o.key, min: o.min != null ? String(o.min) : null, max: o.max != null ? String(o.max) : null,
          on: { input: (e) => setConfig(o.key, Number(e.target.value)) } });
        $input.val(String(Number(value == null ? 0 : value)));
        return el('div', { class: 'field setting' }, el('label', { for: id }, o.label), $input);
      }

      function toggle(v) {
        draft.toolbar = draft.toolbar.indexOf(v) !== -1 ? draft.toolbar.filter((x) => x !== v) : draft.toolbar.concat([v]);
        sync();
      }

      function setConfig(key, value) {
        draft.config = $.extend({}, draft.config, { [key]: value });
        sync();
      }

      /** Update what depends on the draft (preview, the Config Settings switch, the Full HD note) in place. */
      function sync() {
        const { labels, $configFields, $hdNote, $bar, $mini, $counts, $messages } = refs;
        $configFields.prop('disabled', draft.configSource !== 'kit');
        $hdNote.prop('hidden', ['1080', '2160'].indexOf(String(draft.config.customResolution == null ? '' : draft.config.customResolution)) === -1);
        $mini[0].style.setProperty('--mm', draft.themeColors ? p.colors.dark : '#111827');
        $mini[0].style.setProperty('--mm-accent', draft.themeColors ? p.colors.primary : '#4b6790');
        $bar.empty().append(draft.toolbar.slice(0, 14).map((v) => el('span', { title: labels[v] || v, class: v === 'hangup' ? 'end' : null }, (labels[v] || v).slice(0, 1))),
          draft.toolbar.length > 14 ? el('span', null, `+${draft.toolbar.length - 14}`) : null);
        $counts.text(`${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.join(', ') || 'none'}`);
        $messages.empty().append(
          problem ? el('div', { class: 'alert error', role: 'alert' }, problem) : null,
          status ? el('div', { class: 'alert', role: 'status' }, status) : null);
      }

      function save() {
        problem = '';
        api('/api/kit/host/conference', { method: 'POST', body: { toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource } }).then((r) => {
          draft = clone(r.settings);
          status = 'Saved. Meetings joined from now on use these settings.';
          render('save');
        }).catch((e) => {
          problem = e.message;
          sync();
        });
      }

      function reset() {
        problem = '';
        api('/api/kit/host/conference/reset', { method: 'POST' }).then((r) => {
          draft = clone(r.settings);
          status = 'Back to the use case\'s settings.';
          render('reset');
        }).catch((e) => {
          problem = e.message;
          sync();
        });
      }

      return { $el };
    }

    load();
  });
})(jQuery);
