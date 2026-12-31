// What the main screens show for a kit (one theme × one use case), as plain data the screens render: texts filled in,
// which buttons and sections appear, what a tap does. Keeping these decisions out of the components lets the tests go
// through every theme with every use case (tests/matrix.test.tsx), pay, shop and observe included.
import type { Booking, Join, Mode, Product, Session } from './api';
import { formatTime } from './fill';
import { hasBooking, makeFill, type Kit, type UseCase } from './kit';
import {
  bookingPrice, demoBookedNote, formatMoney, hasObserver, isPaid, isTestPayments, isWhiteLabel, needsPayment, observerCopy,
  orderTotal, payCopy, payLabel, planBadge, scheduledLabel, sellsProducts, shopCopy, type KitPayments,
} from './features';
import { demoEndsAt, meetingHost, meetingLink } from './join';

type Fill = ReturnType<typeof makeFill>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

// ---- Home -----------------------------------------------------------------------------------------------------------

export interface HomeModel {
  kicker: string; title: string; lead: string;
  cta: string; ctaTarget: '/book' | '/host';
  featuresTitle: string; featuresText: string; features: { title: string; text: string; icon: string }[];
  howText: string; steps: { title: string; text: string }[];
  videoTitle: string; videoText: string; videoFeatures: { title: string; text: string; icon: string }[]; summary: string;
  /** Live shopping, fundraising: the shop section. */
  shop: boolean;
  /** The footer credit line: no Meet Hour credit for white-label kits. */
  credit: string;
  hostLink: string;
}

export function homeModel(kit: Kit, payments: KitPayments | null): HomeModel {
  const { theme, useCase: u } = kit;
  const f = makeFill(u);
  return {
    kicker: theme.texts.title.toUpperCase(),
    title: theme.texts.text1,
    lead: theme.texts.text2,
    cta: f(u.copy.cta),
    ctaTarget: hasBooking(u) ? '/book' : '/host',
    featuresTitle: theme.texts.features_title,
    featuresText: theme.texts.features_text,
    features: theme.texts.features.map(([title, body], i) => ({ title, text: body, icon: theme.featureIcons[i] ?? 'check' })),
    howText: u.summary,
    steps: u.copy.steps.map(([title, body]) => ({ title: f(title), text: f(body) })),
    videoTitle: theme.texts.video_title,
    videoText: theme.texts.video_text,
    videoFeatures: theme.texts.videofeatures.map(([title, body], i) => ({ title, text: body, icon: theme.videoFeatureIcons[i] ?? 'video' })),
    summary: theme.summary,
    shop: sellsProducts(payments),
    credit: isWhiteLabel(u) ? 'Photo: Unsplash' : 'Video meetings by Meet Hour · Photo: Unsplash',
    hostLink: `${u.hostLabel}? Open the ${u.hostLabel.toLowerCase()} dashboard`,
  };
}

// ---- Booking --------------------------------------------------------------------------------------------------------

export interface BookModel {
  /** The header: the use case's booking title, or its call to action for queues. */
  title: string; intro: string;
  /** Free times (one-to-one), a timetable with seats (classes, webinars) or nothing to pick (queue). */
  picker: 'slots' | 'sessions' | 'none'; pickerTitle: string; noSlots: string;
  name: string; email: string; notes: string | null; submit: string;
  /** Where a new booking goes next. */
  next: (booking: Pick<Booking, 'paymentStatus'>) => '/pay/[id]' | '/waiting/[id]';
}

export function bookModel(u: UseCase): BookModel {
  const f = makeFill(u);
  const c = u.copy.book ?? {};
  const picker = u.flow === 'one_to_one' ? 'slots' : u.flow === 'group' || u.flow === 'webinar' ? 'sessions' : 'none';
  return {
    title: f(u.flow === 'queue' ? u.copy.cta : c.title || u.copy.cta),
    intro: f(c.intro),
    picker,
    pickerTitle: picker === 'slots' ? f(c.slots || 'Choose a time') : f(u.session.nounPlural),
    noSlots: f(c.noSlots || 'No free times on this day. Try another day.'),
    name: f(c.name || 'Your name'),
    email: f(c.email || 'E-mail'),
    notes: c.notes ? f(c.notes) : null,
    submit: f(c.submit || u.copy.cta),
    next: (booking) => (needsPayment(booking) ? '/pay/[id]' : '/waiting/[id]'),
  };
}

/** "3 seats left" / "Full" for a session in the timetable. */
export function seatsLabel(u: UseCase, seatsLeft: number): string {
  const f = makeFill(u);
  return seatsLeft ? f(u.copy.book?.seats ?? '{count} seats left', { count: seatsLeft }) : f(u.copy.book?.full ?? 'Full');
}

// ---- Waiting room ---------------------------------------------------------------------------------------------------

/** pay: the payment step first; checkin: "I'm here"; wait: wait to be let in; open: join (or join again). */
export type WaitingAction = 'pay' | 'checkin' | 'wait' | 'open';

export interface WaitingModel {
  title: string; text: string; action: WaitingAction; button: string | null; badge: string | null;
  /** Pulse while waiting to be let in. */
  pulse: boolean; live: boolean; testNotice: string | null;
  rows: [string, string][]; tips: string[];
  /** Admitted and paid: open the meeting by itself. */
  autoOpen: boolean;
  /** Demo mode: nothing is scheduled ahead, the room is made at the first join. */
  demoNote: string | null;
}

export function waitingModel(u: UseCase, booking: Booking, session: Session, payments: KitPayments | null, mode: Mode | null = null): WaitingModel {
  const f = makeFill(u);
  const fill = (s: unknown) => f(text(s), { time: formatTime(session.startsAt), title: session.title });
  const w = u.copy.waiting ?? {};
  const pay = payCopy(u);
  const status = booking.status;
  const price = bookingPrice(booking, payments);
  const rows: [string, string][] = [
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

export interface PayModel {
  title: string; amount: string | null; label: string | null; paid: boolean; status: string; required: string;
  button: string; testNotice: string | null; redirect: string; back: string;
  /** Demo mode: nothing is scheduled ahead, the room is made at the first join. */
  demoNote: string | null;
}

export function payModel(u: UseCase, booking: Booking, payments: KitPayments | null, mode: Mode | null = null): PayModel {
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

export interface ShopModel {
  title: string; buy: string; quantity: string; ordered: string; ordersTitle: string; testNotice: string | null;
  paid: string; unpaid: string; redirect: string; back: string; nameLabel: string; emailLabel: string;
  items: { id: string; name: string; description: string; price: string; buyLabel: string }[];
  /** "Give · $50.00": the order button for a quantity. */
  orderButton: (product: Pick<Product, 'price' | 'currency'>, quantity: number) => string;
}

export function shopModel(u: UseCase, payments: KitPayments | null, products: Product[]): ShopModel {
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
    orderButton: (p, quantity) => `${shop.buy} · ${formatMoney(orderTotal(p.price, quantity), p.currency)}`,
  };
}

/** The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case). */
export function catalogProducts(u: UseCase): Product[] {
  return (u.products ?? []).map((p) => ({ id: p.id, name: p.name, description: p.description ?? '', price: p.price, currency: p.currency, imageUrl: p.image ?? '' }));
}

// ---- Host dashboard -------------------------------------------------------------------------------------------------

export interface HostModel {
  title: string; waitingTitle: string; upcomingTitle: string; admit: string; join: string; empty: string;
  /** Webinar plan use cases: the plan badge. */
  planBadge: string | null;
  /** Quality review: "Observe silently" on each session. */
  observe: { button: string; hint: string } | null;
  /** Use cases that sell: the orders card. */
  orders: { title: string; empty: string; paid: string; unpaid: string } | null;
  /** Classes and webinars: the host adds sessions. */
  canAdd: boolean;
  showWaiting: (waitingCount: number) => boolean;
  /** "Jordan Reyes (Paid)": a guest with the booking's payment status. */
  guestLine: (b: Pick<Booking, 'name' | 'paymentStatus'>) => string;
  /** Live mode: "Scheduled on Meet Hour" for a session whose meeting exists. */
  scheduled: (session: Pick<Session, 'hasMeeting'>) => string | null;
}

export function hostModel(u: UseCase, payments: KitPayments | null, mode: Mode | null = null): HostModel {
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
    planBadge: planBadge(u),
    observe: hasObserver(u) ? { button: obs.button, hint: obs.hint } : null,
    orders: sellsProducts(payments) ? { title: shop.orders, empty: shop.empty, paid: pay.paid, unpaid: pay.unpaid } : null,
    canAdd: u.flow === 'group' || u.flow === 'webinar',
    showWaiting: (count) => u.admit || count > 0,
    guestLine: (b) => (b.paymentStatus === 'paid' ? `${b.name} (${pay.paid})` : b.paymentStatus === 'unpaid' ? `${b.name} (${pay.unpaid})` : b.name),
    scheduled: (session) => scheduledLabel(u, mode, session),
  };
}

// ---- Meetings -------------------------------------------------------------------------------------------------------

export interface VisitModel {
  title: string; leave: string; ended: string; shopButton: string | null;
  /** The buttons and lines of the meeting screen: the meeting itself runs in the in-app browser. */
  open: string; reopen: string; opening: string; opened: string; closed: string;
}

export function visitModel(u: UseCase, payments: KitPayments | null): VisitModel {
  const f: Fill = makeFill(u);
  return {
    title: f(u.copy.visit?.title),
    leave: f(u.copy.visit?.leave || 'Leave'),
    ended: f(u.copy.visit?.ended),
    shopButton: sellsProducts(payments) ? f(shopCopy(u).title) : null,
    open: 'Open the meeting',
    reopen: 'Rejoin',
    opening: f('Getting your {noun} ready…'),
    opened: f('The {noun} is open in the in-app browser. Close it to come back here.'),
    closed: f('You are back in the app. Rejoin while the {noun} is still on, or leave.'),
  };
}

export interface MeetingModel {
  /** The person's own meeting link (join.joinUrl), opened in the in-app browser. */
  link: string;
  /** meethour.io: where the link goes. */
  host: string;
  /** Demo meetings: "Demo meeting · ends 10:10". */
  endsAt: string | null;
}

export function meetingModel(join: Join, extra: { observer?: boolean } = {}): MeetingModel {
  const link = meetingLink(join, extra);
  const ends = demoEndsAt(join);
  return {
    link,
    host: meetingHost(link),
    endsAt: ends ? `Demo meeting · ends ${ends.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : null,
  };
}

export interface ObserveModel { title: string; notice: string; loading: string; open: string; meeting: MeetingModel }

/** The silent observer's meeting: its title, the notice (visible in demo mode) and the link (microphone and camera off). */
export function observeModel(u: UseCase, join: Join): ObserveModel {
  const obs = observerCopy(u);
  return {
    title: obs.title,
    notice: join.observerVisible ? obs.visible : obs.hint,
    loading: `${obs.title}…`,
    open: obs.button,
    meeting: meetingModel(join, { observer: true }),
  };
}
