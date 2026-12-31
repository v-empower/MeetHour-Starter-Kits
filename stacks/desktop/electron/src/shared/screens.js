// What the main screens show for a kit (one theme × one use case), as plain data the window renders: texts filled in,
// which buttons and sections appear, what a click does. Keeping these decisions out of the window code lets the tests
// go through every theme with every use case (test/matrix.test.js), pay, shop and observe included. The same models as
// the React Native kit (src/screens.ts), so the desktop app and the phone apps behave alike.
import { formatTime } from './fill.js';
import { hasBooking, makeFill } from './kit.js';
import {
  bookingPrice, demoBookedNote, formatMoney, hasObserver, isPaid, isTestPayments, isWhiteLabel, needsPayment, observerCopy,
  orderTotal, payCopy, payLabel, planBadge, scheduledLabel, sellsProducts, shopCopy,
} from './features.js';
import { meetingOptions } from './join.js';

const text = (v) => (typeof v === 'string' ? v : '');

// ---- Home -----------------------------------------------------------------------------------------------------------

export function homeModel(kit, payments) {
  const { theme, useCase: u } = kit;
  const f = makeFill(u);
  return {
    kicker: theme.texts.title.toUpperCase(),
    title: theme.texts.text1,
    lead: theme.texts.text2,
    cta: f(u.copy.cta),
    /** @type {'/book' | '/host'} */
    ctaTarget: hasBooking(u) ? '/book' : '/host',
    featuresTitle: theme.texts.features_title,
    featuresText: theme.texts.features_text,
    features: theme.texts.features.map(([title, body], i) => ({ title, text: body, icon: theme.featureIcons?.[i] ?? 'check' })),
    howText: u.summary,
    steps: u.copy.steps.map(([title, body]) => ({ title: f(title), text: f(body) })),
    videoTitle: theme.texts.video_title,
    videoText: theme.texts.video_text,
    videoFeatures: theme.texts.videofeatures.map(([title, body], i) => ({ title, text: body, icon: theme.videoFeatureIcons?.[i] ?? 'video' })),
    summary: theme.summary,
    /** Live shopping, fundraising: the shop section. */
    shop: sellsProducts(payments),
    /** The footer credit line: no Meet Hour credit for white-label kits. */
    credit: isWhiteLabel(u) ? 'Photo: Unsplash' : 'Video meetings by Meet Hour · Photo: Unsplash',
    hostLink: `${u.hostLabel}? Open the ${u.hostLabel.toLowerCase()} dashboard`,
    /** The header links: booking (when the use case has public booking) and the host dashboard. */
    nav: { book: hasBooking(u) ? f(u.flow === 'queue' ? u.copy.cta : u.copy.book?.title || u.copy.cta) : null, host: u.hostLabel },
  };
}

// ---- Booking --------------------------------------------------------------------------------------------------------

export function bookModel(u) {
  const f = makeFill(u);
  const c = u.copy.book ?? {};
  const picker = u.flow === 'one_to_one' ? 'slots' : u.flow === 'group' || u.flow === 'webinar' ? 'sessions' : 'none';
  return {
    /** The header: the use case's booking title, or its call to action for queues. */
    title: f(u.flow === 'queue' ? u.copy.cta : c.title || u.copy.cta),
    intro: f(c.intro),
    /** @type {'slots' | 'sessions' | 'none'} Free times (one-to-one), a timetable with seats (classes, webinars) or nothing to pick (queue). */
    picker,
    pickerTitle: picker === 'slots' ? f(c.slots || 'Choose a time') : f(u.session.nounPlural),
    noSlots: f(c.noSlots || 'No free times on this day. Try another day.'),
    name: f(c.name || 'Your name'),
    /** Queues take the e-mail as optional, and the label says so (once: the catalog's own text may already). */
    email: u.flow === 'queue' && !/optional/i.test(c.email || '') ? `${f(c.email || 'E-mail')} (optional)` : f(c.email || 'E-mail'),
    emailRequired: u.flow !== 'queue',
    notes: c.notes ? f(c.notes) : null,
    submit: f(c.submit || u.copy.cta),
    /** Where a new booking goes next: the payment step for unpaid bookings, else the waiting room. */
    next: (booking) => (needsPayment(booking) ? '/pay/[id]' : '/waiting/[id]'),
  };
}

/** "3 seats left" / "Full" for a session in the timetable. */
export function seatsLabel(u, seatsLeft) {
  const f = makeFill(u);
  return seatsLeft ? f(u.copy.book?.seats ?? '{count} seats left', { count: seatsLeft }) : f(u.copy.book?.full ?? 'Full');
}

// ---- Waiting room ---------------------------------------------------------------------------------------------------

/**
 * pay: the payment step first; checkin: "I'm here"; wait: wait to be let in; open: join (or join again).
 * autoOpen: admitted (and paid), so the meeting opens by itself. demoNote: demo mode books nothing ahead.
 */
export function waitingModel(u, booking, session, payments, mode = null) {
  const f = makeFill(u);
  const fill = (s) => f(text(s), { time: formatTime(session.startsAt), title: session.title });
  const w = u.copy.waiting ?? {};
  const pay = payCopy(u);
  const status = booking.status;
  const price = bookingPrice(booking, payments);
  const rows = [
    ['When', formatTime(session.startsAt)],
    ['Length', `${session.durationMin} min`],
    ['Name', booking.name],
  ];
  if (isPaid(booking) || needsPayment(booking)) {
    rows.push([pay.title, `${price ? `${formatMoney(price.amount, price.currency)} · ` : ''}${needsPayment(booking) ? pay.unpaid : pay.paid}`]);
  }
  const base = {
    pulse: false, live: session.status === 'live', testNotice: null, rows, tips: Array.isArray(w.tips) ? w.tips : [], autoOpen: false, badge: null,
    demoNote: demoBookedNote(u, mode),
  };
  if (needsPayment(booking)) {
    return {
      ...base, title: fill(u.copy.book?.done), text: pay.required, action: 'pay', button: payLabel(pay, price), badge: pay.unpaid,
      live: false, testNotice: isTestPayments(payments) ? pay.test : null,
    };
  }
  if (!u.admit) {
    return { ...base, title: fill(u.copy.book?.done), text: fill(u.copy.book?.doneText), action: 'open', button: fill(w.checkin) };
  }
  if (status === 'admitted' || status === 'joined') {
    return {
      ...base, title: fill(w.title), action: 'open', autoOpen: status === 'admitted',
      text: status === 'joined' ? `You joined this ${u.session.noun} earlier.` : fill(w.admitted),
      button: status === 'joined' ? 'Join again' : fill(w.admitted),
    };
  }
  if (status === 'waiting') {
    return { ...base, title: fill(w.title), text: fill(w.text), action: 'wait', button: null, badge: fill(w.title), pulse: true };
  }
  return { ...base, title: fill(w.title), text: fill(u.copy.book?.doneText), action: 'checkin', button: fill(w.checkin) };
}

// ---- Payment step ---------------------------------------------------------------------------------------------------

export function payModel(u, booking, payments, mode = null) {
  const pay = payCopy(u);
  const price = bookingPrice(booking, payments);
  const paid = isPaid(booking) || booking.paymentStatus === 'none';
  return {
    title: pay.title,
    amount: price ? formatMoney(price.amount, price.currency) : null,
    label: payments?.label ?? null,
    paid,
    status: paid ? pay.paid : pay.unpaid,
    required: pay.required,
    button: payLabel(pay, price),
    testNotice: isTestPayments(payments) ? pay.test : null,
    redirect: pay.redirect,
    back: pay.back,
    demoNote: demoBookedNote(u, mode),
  };
}

// ---- Shop -----------------------------------------------------------------------------------------------------------

export function shopModel(u, payments, products) {
  const f = makeFill(u);
  const shop = shopCopy(u);
  const pay = payCopy(u);
  return {
    title: f(shop.title),
    buy: shop.buy,
    quantity: shop.quantity,
    ordered: shop.ordered,
    ordersTitle: shop.orders,
    testNotice: isTestPayments(payments) ? pay.test : null,
    paid: pay.paid,
    unpaid: pay.unpaid,
    redirect: pay.redirect,
    back: pay.back,
    nameLabel: f(u.copy.book?.name || 'Your name'),
    emailLabel: f(u.copy.book?.email || 'E-mail'),
    items: products.map((p) => ({
      id: p.id, name: p.name, description: p.description ?? '', price: formatMoney(p.price, p.currency), buyLabel: `${shop.buy}: ${p.name}`,
    })),
    /** "Give · $50.00": the order button for a quantity. */
    orderButton: (p, quantity) => `${shop.buy} · ${formatMoney(orderTotal(p.price, quantity), p.currency)}`,
  };
}

/** The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case). */
export function catalogProducts(u) {
  return (u.products ?? []).map((p) => ({ id: p.id, name: p.name, description: p.description ?? '', price: p.price, currency: p.currency, imageUrl: p.image ?? '' }));
}

// ---- Host dashboard -------------------------------------------------------------------------------------------------

export function hostModel(u, payments, mode = null) {
  const f = makeFill(u);
  const pay = payCopy(u);
  const shop = shopCopy(u);
  const obs = observerCopy(u);
  const h = u.copy.host ?? {};
  return {
    title: f(h.title),
    waitingTitle: f(h.waiting),
    upcomingTitle: f(h.upcoming),
    admit: f(h.admit),
    join: f(h.join),
    empty: f(h.empty),
    /** Webinar plan use cases: the plan badge. */
    planBadge: planBadge(u),
    /** Quality review: "Observe silently" on each session. */
    observe: hasObserver(u) ? { button: obs.button, hint: obs.hint } : null,
    /** Use cases that sell: the orders card. */
    orders: sellsProducts(payments) ? { title: shop.orders, empty: shop.empty, paid: pay.paid, unpaid: pay.unpaid } : null,
    /** Classes and webinars: the host adds sessions. */
    canAdd: u.flow === 'group' || u.flow === 'webinar',
    modeLine: mode === 'live' ? 'Live: meetings on your Meet Hour account.' : mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : '',
    showWaiting: (count) => u.admit || count > 0,
    /** "Jordan Reyes (Paid)": a guest with the booking's payment status. */
    guestLine: (b) => (b.paymentStatus === 'paid' ? `${b.name} (${pay.paid})` : b.paymentStatus === 'unpaid' ? `${b.name} (${pay.unpaid})` : b.name),
    /** Live mode: "Scheduled on Meet Hour" for a session whose meeting exists. */
    scheduled: (session) => scheduledLabel(u, mode, session),
  };
}

// ---- Meetings -------------------------------------------------------------------------------------------------------

export function visitModel(u, payments) {
  const f = makeFill(u);
  return {
    title: f(u.copy.visit?.title),
    leave: f(u.copy.visit?.leave || 'Leave'),
    ended: f(u.copy.visit?.ended),
    shopButton: sellsProducts(payments) ? f(shopCopy(u).title) : null,
  };
}

/** The silent observer's meeting: its title, the bar's notice (visible in demo mode) and the External API options. */
export function observeModel(u, join) {
  const obs = observerCopy(u);
  return {
    title: obs.title,
    notice: join.observerVisible ? obs.visible : obs.hint,
    loading: `${obs.title}…`,
    options: meetingOptions(join, { observer: true }),
  };
}

/** After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts). */
export function endedModel(u, who) {
  const f = makeFill(u);
  const host = who === 'host';
  return {
    title: f(u.copy.visit?.ended),
    text: host ? `You left the ${u.session.noun}. ${u.guestLabel}s who are still in it can carry on until it ends.` : `You can close the app, or book another ${u.session.noun}.`,
    back: host ? 'Back to the dashboard' : 'Back to home',
    backTo: host ? '/host' : '/',
    rejoin: !host,
    bookAgain: !host && hasBooking(u) ? f(u.copy.cta) : null,
  };
}
