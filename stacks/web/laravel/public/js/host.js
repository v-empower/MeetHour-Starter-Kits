// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour. Use case
// features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review) and the
// plan badge (use cases that need the Meet Hour Webinar plan in live mode).
// ?tab=settings|orders|webhooks|contacts|recordings opens a tab directly.
(function () {
  'use strict';
  const { api, fill, formatTime, h, money, param } = window.Kit;
  const p = window.Kit.data(); // { title, flow, admit, copy, vars, timezone, hint, hostLabel, guestLabel, session, live, colors, planBadge, paidBookings, pay, shop, observer }
  const f = (s, extra = {}) => fill(s, { ...p.vars, ...extra });
  const root = document.getElementById('host');

  const TAB_NAMES = { today: '', settings: 'Meeting settings', ...(p.shop ? { orders: f(p.shop.orders || 'Orders') } : {}), webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };
  const initial = param('tab');
  let tab = initial && Object.prototype.hasOwnProperty.call(TAB_NAMES, initial) ? initial : 'today';
  let signedIn = null;
  let data = null;
  let error = '';
  let note = '';
  let timer = null;
  let dash = null; // { alerts, tabs, panelHost, panel }

  // ---- Data ------------------------------------------------------------------------------------------------------

  async function load() {
    try {
      data = await api('/api/kit/host/overview');
      const fresh = signedIn !== true || !dash;
      signedIn = true;
      if (fresh) renderDashboard(); else if (dash.panel && dash.panel.update) dash.panel.update();
      if (!timer) timer = setInterval(load, 5000);
    } catch (e) {
      if (e.status === 401) {
        signedIn = false;
        dash = null;
        if (timer) { clearInterval(timer); timer = null; }
        renderLogin();
      } else {
        error = e.message;
        if (dash) renderAlerts(); else root.replaceChildren(h('div', { class: 'alert error', role: 'alert' }, error));
      }
    }
  }

  async function act(fn) {
    error = '';
    renderAlerts();
    try {
      await fn();
      await load();
    } catch (e) {
      error = e.message;
      renderAlerts();
    }
  }

  // ---- Sign in ---------------------------------------------------------------------------------------------------

  function renderLogin() {
    const errorBox = h('div', { hidden: true });
    const form = h('form', { class: 'card', style: { maxWidth: '440px' } },
      h('h1', { style: { fontSize: '28px' } }, p.title),
      h('p', { class: 'muted' }, 'Enter the host code (', h('code', null, 'HOST_ACCESS_CODE'), ' in ', h('code', null, '.env'), ').',
        p.hint ? [' In demo mode it is ', h('code', null, p.hint), '.'] : null),
      errorBox,
      h('div', { class: 'field' }, h('label', { for: 'code' }, 'Host code'),
        h('input', { class: 'input', id: 'code', name: 'code', type: 'password', autocomplete: 'current-password', value: p.hint || '', required: true })),
      h('button', { class: 'btn', type: 'submit' }, 'Sign in'));
    const showError = (message) => {
      const box = message ? h('div', { class: 'alert error', role: 'alert' }, message) : h('div', { hidden: true });
      form.querySelector('[data-login-error]').replaceWith(box);
      box.setAttribute('data-login-error', '');
    };
    errorBox.setAttribute('data-login-error', '');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showError('');
      try {
        await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: new FormData(form).get('code') }) });
        error = '';
        note = '';
        load();
      } catch (err) {
        showError(err.message);
      }
    });
    root.replaceChildren(form);
  }

  // ---- Dashboard frame -------------------------------------------------------------------------------------------

  function renderDashboard() {
    const head = h('div', { class: 'page-head' },
      h('div', null, h('h1', null, p.title),
        h('p', { class: 'muted', style: { margin: '6px 0 0' } }, data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'),
        p.planBadge ? h('p', { style: { margin: '8px 0 0' } }, h('span', { class: 'badge plan', 'data-plan': p.plan }, p.planBadge)) : null),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => act(async () => { await api('/api/kit/host/logout', { method: 'POST' }); signedIn = false; }) }, 'Sign out'));
    const alerts = h('div', { 'data-alerts': '' });
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, Object.keys(TAB_NAMES).map((t) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': tab === t, 'data-tab': t, onclick: () => selectTab(t),
    }, t === 'today' ? f(p.copy.upcoming) : TAB_NAMES[t])));
    const panelHost = h('div', { 'data-panel': '' });
    dash = { alerts, tabs, panelHost, panel: null };
    root.replaceChildren(head, alerts, tabs, panelHost);
    renderAlerts();
    renderPanel();
  }

  function renderAlerts() {
    if (!dash) return;
    dash.alerts.replaceChildren(
      error ? h('div', { class: 'alert error', role: 'alert' }, error) : '',
      note ? h('div', { class: 'alert', role: 'status' }, note) : '');
  }

  function selectTab(t) {
    tab = t;
    for (const b of dash.tabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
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
    dash.panelHost.replaceChildren(dash.panel.el);
  }

  // ---- Today: waiting, upcoming, new session -----------------------------------------------------------------------

  const goToSession = (id) => { location.href = `/host/session/${id}`; };
  const observeSession = (id) => { location.href = `/host/session/${id}/observe`; };

  /** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
  function paymentBadges(bookings) {
    if (!p.paidBookings || !p.pay || !bookings.length) return null;
    const paid = bookings.filter((b) => b.paymentStatus === 'paid').length;
    const unpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
    const n = (count) => (bookings.length > 1 ? ` ${count}` : '');
    return [paid ? h('span', { class: 'badge live' }, `${p.pay.paid}${n(paid)}`) : null, unpaid ? h('span', { class: 'badge wait' }, `${p.pay.unpaid}${n(unpaid)}`) : null];
  }

  function todayPanel() {
    const left = h('div', { class: 'list' });
    const canAdd = p.flow === 'group' || p.flow === 'webinar';
    const right = canAdd ? addSessionForm() : h('aside', { class: 'card' },
      h('h2', { style: { fontSize: '20px' } }, 'Share your booking page'),
      h('p', { class: 'muted' }, `${p.guestLabel}s book on `, h('a', { href: '/book' }, '/book'), `. You see them here as soon as they book${p.admit ? ' or check in' : ''}.`));
    let shown = '';
    const update = () => {
      const key = JSON.stringify([data.waiting, data.upcoming]);
      if (key === shown) return; // unchanged: keep the buttons (and the keyboard focus)
      shown = key;
      left.replaceChildren(...todayLists());
    };
    update();
    return { el: h('div', { class: 'layout-2' }, left, right), update };
  }

  function todayLists() {
    const out = [];
    if (p.admit || data.waiting.length) {
      out.push(h('section', { class: 'card', 'aria-labelledby': 'waiting-title' },
        h('h2', { id: 'waiting-title', style: { fontSize: '20px' } }, f(p.copy.waiting), ' ', h('span', { class: 'badge wait' }, String(data.waiting.length))),
        data.waiting.length === 0 ? h('p', { class: 'muted' }, 'Nobody is waiting.') : h('div', { class: 'list' }, data.waiting.map(({ booking, session }) => h('div', { class: 'row' },
          h('span', { class: 'who' }, h('strong', null, booking.name), h('span', { class: 'muted' }, `${session.title} · ${formatTime(session.startsAt, p.timezone)}`)),
          h('span', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            paymentBadges([booking]),
            h('button', { class: 'btn small', type: 'button', onclick: () => act(() => api(`/api/kit/host/bookings/${booking.id}/admit`, { method: 'POST' })) }, f(p.copy.admit)),
            h('button', { class: 'btn ghost small', type: 'button', onclick: () => goToSession(session.id) }, f(p.copy.join)),
            p.observer ? h('button', { class: 'btn ghost small', type: 'button', 'data-observe': session.id, onclick: () => observeSession(session.id) }, p.observer.button) : null))))));
    }
    out.push(h('section', { class: 'card', 'aria-labelledby': 'upcoming-title' },
      h('h2', { id: 'upcoming-title', style: { fontSize: '20px' } }, f(p.copy.upcoming)),
      p.observer ? h('p', { class: 'muted', style: { marginTop: '-4px', fontSize: '14px' } }, `${p.observer.button}: ${p.observer.hint}`) : null,
      data.upcoming.length === 0 ? h('p', { class: 'muted' }, f(p.copy.empty)) : h('div', { class: 'list' }, data.upcoming.map(({ session, bookings }) => h('div', { class: 'row' },
        h('span', { class: 'who' }, h('strong', null, session.title),
          h('span', { class: 'muted' }, `${formatTime(session.startsAt, p.timezone)} · ${session.durationMin} min · ${bookings.length ? bookings.map((b) => b.name).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet`}`)),
        h('span', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          session.status === 'live' ? h('span', { class: 'badge live' }, 'Live') : null,
          data.mode === 'live' && session.hasMeeting ? h('span', { class: 'badge' }, f(p.scheduledLabel)) : null,
          paymentBadges(bookings),
          h('button', { class: 'btn small', type: 'button', onclick: () => goToSession(session.id) }, f(p.copy.join)),
          p.observer ? h('button', { class: 'btn ghost small', type: 'button', 'data-observe': session.id, onclick: () => observeSession(session.id) }, p.observer.button) : null))))));
    return out;
  }

  // ---- Orders (use cases that sell or take gifts) ----------------------------------------------------------------

  function ordersPanel() {
    let list = ordersList();
    const section = h('section', { class: 'card' },
      h('h2', { style: { fontSize: '20px' } }, f(p.shop.orders || 'Orders')),
      h('p', { class: 'muted' }, 'The latest 20. Buyers pay on the home and meeting pages',
        p.payProvider === 'stripe' ? ' with Stripe Checkout.' : [': test payments, nothing is charged (set ', h('code', null, 'STRIPE_SECRET_KEY'), ' for real ones).']),
      list);
    let shown = JSON.stringify(data.orders);
    const update = () => {
      const key = JSON.stringify(data.orders);
      if (key === shown) return;
      shown = key;
      const next = ordersList();
      list.replaceWith(next);
      list = next;
    };
    return { el: section, update };
  }

  function ordersList() {
    const orders = data.orders || [];
    if (orders.length === 0) return h('p', { class: 'muted' }, f(p.shop.empty || 'No orders yet.'));
    return h('div', { class: 'list' }, orders.map((o) => h('div', { class: 'row' },
      h('span', { class: 'who' }, h('strong', null, o.buyerName), h('span', { class: 'muted' }, `${o.productName} × ${o.quantity} · ${o.buyerEmail}`)),
      h('span', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h('strong', null, money(o.amount, o.currency)),
        h('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? (p.pay ? p.pay.paid : 'Paid') : (p.pay ? p.pay.unpaid : 'Not paid yet')),
        h('span', { class: 'muted', style: { fontSize: '14px' } }, formatTime(o.createdAt, p.timezone))))));
  }

  function addSessionForm() {
    const field = (id, label, input) => h('div', { class: 'field' }, h('label', { for: id }, label), input);
    const form = h('form', { class: 'card', 'aria-labelledby': 'add-title' },
      h('h2', { id: 'add-title', style: { fontSize: '20px' } }, `New ${p.vars.noun}`),
      field('title', 'Title', h('input', { class: 'input', id: 'title', name: 'title', required: true, maxlength: '120' })),
      field('startsAt', 'Starts', h('input', { class: 'input', id: 'startsAt', name: 'startsAt', type: 'datetime-local', required: true })),
      field('durationMin', 'Length (minutes)', h('input', { class: 'input', id: 'durationMin', name: 'durationMin', type: 'number', min: '5', max: '480', value: String(p.session.durationMin) })),
      field('capacity', 'Seats', h('input', { class: 'input', id: 'capacity', name: 'capacity', type: 'number', min: '1', value: String(p.session.capacity) })),
      h('button', { class: 'btn', type: 'submit' }, `Add ${p.vars.noun}`));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const values = new FormData(form);
      const local = String(values.get('startsAt') || '');
      await act(() => api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
        title: values.get('title'), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(values.get('durationMin')), capacity: Number(values.get('capacity')),
      }) }));
      form.reset();
    });
    return form;
  }

  // ---- Webhooks ----------------------------------------------------------------------------------------------------

  function webhooksPanel() {
    let list = eventsList();
    const section = h('section', { class: 'card' },
      h('div', { class: 'cta-row' }, h('h2', { style: { fontSize: '20px', margin: '0' } }, 'Webhook events'),
        h('button', { class: 'btn small', type: 'button', onclick: () => act(async () => { await api('/api/kit/host/webhook-test', { method: 'POST' }); note = 'Test webhook received and its signature checked.'; renderAlerts(); }) }, 'Send a test webhook')),
      h('p', { class: 'muted', style: { marginTop: '10px' } }, 'Point Meet Hour (Developers › Webhooks) at ', h('code', null, '/api/webhooks/meethour'),
        ' on your public URL. Each event\'s signature is checked with ', h('code', null, 'MEETHOUR_WEBHOOK_SECRET'), '.'),
      list);
    let shown = JSON.stringify(data.events);
    const update = () => {
      const key = JSON.stringify(data.events);
      if (key === shown) return;
      shown = key;
      const next = eventsList();
      list.replaceWith(next);
      list = next;
    };
    return { el: section, update };
  }

  function eventsList() {
    if (data.events.length === 0) return h('p', { class: 'muted' }, 'No events yet.');
    return h('div', { class: 'list' }, data.events.map((ev) => h('div', { class: 'row' },
      h('span', { class: 'who' }, h('strong', { class: 'mono' }, ev.type), h('span', { class: 'muted' }, ev.meetingId || '—')),
      h('span', { class: 'muted' }, formatTime(ev.receivedAt, p.timezone)))));
  }

  // ---- Contacts and recordings (from Meet Hour in live mode) ----------------------------------------------------------

  function listPanel(which) {
    let body = h('p', { class: 'muted' }, 'Loading…');
    const section = h('section', { class: 'card' }, h('h2', { style: { fontSize: '20px' } }, which === 'contacts' ? 'Contacts' : 'Recordings'), body);
    api(`/api/kit/host/${which}`).then((r) => {
      const list = r[which] || [];
      const next = list.length === 0
        ? h('p', { class: 'muted' }, which === 'recordings'
          ? (p.live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
          : 'No contacts yet.')
        : h('div', { class: 'list' }, list.map((item) => h('div', { class: 'row' },
          h('span', { class: 'who' }, h('strong', null, item.name), h('span', { class: 'muted' }, item.email != null ? item.email : (item.date != null ? item.date : ''))),
          item.duration ? h('span', { class: 'muted' }, item.duration) : null)));
      body.replaceWith(next);
      body = next;
    }).catch((e) => { error = e.message; renderAlerts(); });
    return { el: section };
  }

  // ---- Meeting settings ------------------------------------------------------------------------------------------
  // This kit's meeting look and behaviour, in Meet Hour's own terms:
  //  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
  //  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is
  //    on; otherwise your account's saved Config Settings apply).
  // Saved in the kit's database; used from the next join on (web and mobile).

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
    const el = h('div', null, h('p', { class: 'muted' }, 'Loading…'));
    let conf = null;
    let draft = null;
    let status = '';
    let problem = '';
    let refs = {};

    api('/api/kit/host/conference').then((d) => { conf = d; draft = clone(d.settings); render(); })
      .catch((e) => { el.replaceChildren(h('div', { class: 'alert error', role: 'alert' }, e.message)); });

    function clone(s) { return JSON.parse(JSON.stringify(s)); }

    function render(focus) {
      const labels = Object.fromEntries(conf.toolbar.map((t) => [t.value, t.label]));
      const known = new Set(conf.toolbar.map((t) => t.value));
      const placed = new Set(GROUPS.flatMap(([, v]) => v));
      const rest = conf.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
      const grouped = [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))]), ['Other', rest]].filter(([, v]) => v.length);
      const live = conf.mode === 'live';
      refs = { labels };

      const toolbarCard = h('section', { class: 'card', 'aria-labelledby': 'tb-title' },
        h('h2', { id: 'tb-title', style: { fontSize: '20px' } }, 'Toolbar buttons'),
        h('p', { class: 'muted' }, 'The same buttons as Dashboard › Conference UI Settings. Sent as ', h('code', null, 'ui_config.TOOLBAR_BUTTONS'), ' with every join, on top of your account\'s saved settings.'),
        grouped.map(([name, values]) => h('fieldset', { class: 'chips-group' },
          h('legend', null, name),
          h('div', { class: 'chips' }, values.map((v) => h('label', { class: 'chip' },
            h('input', { type: 'checkbox', checked: draft.toolbar.includes(v), onchange: () => toggle(v) }),
            h('span', null, labels[v] || v)))))));

      const configFields = h('fieldset', { style: { border: '0', padding: '0', margin: '0' } }, conf.configOptions.map((o) => configField(o)));
      const hdNote = h('p', { class: 'muted', style: { fontSize: '14px' } }, 'Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.');
      const radio = (value, text, disabled) => h('label', { class: 'radio' },
        h('input', { type: 'radio', name: 'src', checked: draft.configSource === value, disabled, onchange: () => { draft.configSource = value; sync(); } }), text);
      const configCard = h('section', { class: 'card', 'aria-labelledby': 'cfg-title' },
        h('h2', { id: 'cfg-title', style: { fontSize: '20px' } }, 'Joining and video'),
        h('p', { class: 'muted' }, 'Dashboard › Config Settings.'),
        h('div', { class: 'field', role: 'radiogroup', 'aria-label': 'Which Config Settings meetings use' },
          radio('kit', ' This kit\'s settings (below)', false),
          radio('account', ` My account's Config Settings${!live ? ' (with your own keys)' : ''}`, !live)),
        configFields,
        hdNote);

      const swatches = h('div', { class: 'swatches', 'aria-hidden': 'true' }, [p.colors.primary, p.colors.dark, p.colors.accent].map((c) => h('span', { style: { background: c } })));
      const coloursCard = h('section', { class: 'card', 'aria-labelledby': 'look-title' },
        h('h2', { id: 'look-title', style: { fontSize: '20px' } }, 'Colours'),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: draft.themeColors, onchange: (e) => { draft.themeColors = e.target.checked; sync(); } }), ' ',
          h('span', null, 'Use this kit\'s theme colours in the meeting')),
        swatches,
        h('p', { class: 'muted', style: { fontSize: '14px' } }, 'Sets ', h('code', null, 'ACCENT1_COLOR'), ', ', h('code', null, 'SECONDARY_COLOR'), ', ', h('code', null, 'ACCENT2_COLOR'),
          ' and ', h('code', null, 'BRAND_WATERMARK_BACKGROUND'), '. Off: your account\'s Conference UI colours.'));

      const bar = h('div', { class: 'mm-bar' });
      const mini = h('div', { class: 'mini-meeting' }, h('div', { class: 'mm-stage' }, h('span'), h('span')), bar);
      const counts = h('p', { class: 'muted', style: { fontSize: '14px', marginTop: '10px' } });
      const previewCard = h('section', { class: 'card', 'aria-labelledby': 'pv-title' },
        h('h2', { id: 'pv-title', style: { fontSize: '20px' } }, 'Preview'), mini, counts);

      const messages = h('div', { 'data-messages': '' });
      const buttons = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
        h('button', { class: 'btn', type: 'button', 'data-action': 'save', onclick: save }, 'Save meeting settings'),
        h('button', { class: 'btn ghost', type: 'button', 'data-action': 'reset', onclick: reset }, 'Use the use case\'s settings'));

      Object.assign(refs, { configFields, hdNote, bar, mini, counts, messages });
      el.replaceChildren(h('div', { class: 'layout-2' },
        h('div', { class: 'list' }, toolbarCard, configCard),
        h('aside', { class: 'list' }, coloursCard, previewCard, messages, buttons)));
      sync();
      if (focus) { const b = el.querySelector(`[data-action="${focus}"]`); if (b) b.focus(); }
    }

    function configField(o) {
      const id = `c-${o.key}`;
      const value = draft.config[o.key];
      if (o.kind === 'bool') {
        return h('div', { class: 'field setting' }, h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: value === true, onchange: (e) => setConfig(o.key, e.target.checked) }), ' ', h('span', null, o.label)));
      }
      if (o.kind === 'enum') {
        const select = h('select', { id, class: 'input', onchange: (e) => setConfig(o.key, e.target.value) },
          h('option', { value: '' }, 'Not set'),
          (o.values || []).map((v) => h('option', { value: v }, v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`)));
        select.value = String(value == null ? '' : value);
        return h('div', { class: 'field setting' }, h('label', { for: id }, o.label), select);
      }
      const input = h('input', { id, class: 'input', type: 'number', min: o.min != null ? String(o.min) : null, max: o.max != null ? String(o.max) : null,
        oninput: (e) => setConfig(o.key, Number(e.target.value)) });
      input.value = String(Number(value == null ? 0 : value));
      return h('div', { class: 'field setting' }, h('label', { for: id }, o.label), input);
    }

    function toggle(v) {
      draft.toolbar = draft.toolbar.includes(v) ? draft.toolbar.filter((x) => x !== v) : [...draft.toolbar, v];
      sync();
    }

    function setConfig(key, value) {
      draft.config = { ...draft.config, [key]: value };
      sync();
    }

    /** Update what depends on the draft (preview, the Config Settings switch, the Full HD note) in place. */
    function sync() {
      const { labels, configFields, hdNote, bar, mini, counts, messages } = refs;
      configFields.disabled = draft.configSource !== 'kit';
      hdNote.hidden = !['1080', '2160'].includes(String(draft.config.customResolution == null ? '' : draft.config.customResolution));
      mini.style.setProperty('--mm', draft.themeColors ? p.colors.dark : '#111827');
      mini.style.setProperty('--mm-accent', draft.themeColors ? p.colors.primary : '#4b6790');
      bar.replaceChildren(...draft.toolbar.slice(0, 14).map((v) => h('span', { title: labels[v] || v, class: v === 'hangup' ? 'end' : null }, (labels[v] || v).slice(0, 1))),
        draft.toolbar.length > 14 ? h('span', null, `+${draft.toolbar.length - 14}`) : '');
      counts.textContent = `${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.join(', ') || 'none'}`;
      messages.replaceChildren(
        problem ? h('div', { class: 'alert error', role: 'alert' }, problem) : '',
        status ? h('div', { class: 'alert', role: 'status' }, status) : '');
    }

    async function save() {
      problem = '';
      try {
        const r = await api('/api/kit/host/conference', { method: 'POST', body: JSON.stringify({ toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource }) });
        draft = clone(r.settings);
        status = 'Saved. Meetings joined from now on use these settings.';
        render('save');
      } catch (e) {
        problem = e.message;
        sync();
      }
    }

    async function reset() {
      problem = '';
      try {
        const r = await api('/api/kit/host/conference/reset', { method: 'POST' });
        draft = clone(r.settings);
        status = 'Back to the use case\'s settings.';
        render('reset');
      } catch (e) {
        problem = e.message;
        sync();
      }
    }

    return { el };
  }

  load();
})();
