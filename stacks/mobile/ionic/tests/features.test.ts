import { describe, expect, it } from 'vitest';
import type { Booking, Order } from '../src/lib/api';
import { catalog, type UseCase } from '../src/lib/kit';
import {
  bookingPrice, buyerPrefill, demoBookedNote, demoCopy, scheduledLabel, buyerProblem, clampQuantity, DEFAULT_COPY, formatMoney, hasObserver, isPaid, isTestPayments,
  isWhiteLabel, minorDigits, needsPayment, observerCopy, orderOutcome, ordersToRefresh, orderTotal, payCopy, payLabel,
  payOutcome, planBadge, planCopy, resolvePayments, sellsBookings, sellsProducts, shopCopy,
} from '../src/lib/features';

const uc = (key: string) => catalog.useCases[key];
const booking = (over: Partial<Booking> = {}): Booking => ({
  id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '', status: 'booked',
  paymentStatus: 'unpaid', amount: 2500, currency: 'USD', createdAt: '', updatedAt: '', ...over,
});
const order = (over: Partial<Order> = {}): Order => ({
  id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 1, amount: 3200, currency: 'USD', buyerName: 'Jordan Reyes',
  buyerEmail: 'jordan@example.com', status: 'unpaid', createdAt: '2026-12-31T10:00:00Z', paidAt: null, ...over,
});

describe('use case features from the catalog', () => {
  it('knows which use cases sell bookings, sell products, observe and are white-label', () => {
    const sells = (k: string) => resolvePayments(uc(k), undefined);
    expect(sellsBookings(sells('paid-sessions'))).toBe(true);
    expect(sellsBookings(sells('marketplace'))).toBe(true);
    expect(sellsProducts(sells('live-shopping'))).toBe(true);
    expect(sellsProducts(sells('fundraising'))).toBe(true);
    for (const k of ['telehealth', 'classroom', 'webinar', 'support', 'quality-review', 'white-label']) expect(sells(k)).toBeNull();
    expect(hasObserver(uc('quality-review'))).toBe(true);
    expect(hasObserver(uc('telehealth'))).toBe(false);
    expect(isWhiteLabel(uc('white-label'))).toBe(true);
    expect(isWhiteLabel(uc('telehealth'))).toBe(false);
  });

  it("follows the kit server's payments over the catalog, null meaning none", () => {
    const server = { provider: 'test' as const, mode: 'booking' as const, price: 1500, currency: 'EUR', label: 'Seat' };
    expect(resolvePayments(uc('telehealth'), server)).toEqual(server);
    expect(resolvePayments(uc('paid-sessions'), null)).toBeNull();
    expect(isTestPayments(resolvePayments(uc('paid-sessions'), server))).toBe(true);
    expect(isTestPayments(resolvePayments(uc('paid-sessions'), { ...server, provider: 'stripe' }))).toBe(false);
    // Before the server answers (or a 1.0 server): from the use case, provider unknown, so no test notice yet.
    const guessed = resolvePayments(uc('paid-sessions'), undefined);
    expect(guessed).toEqual({ provider: null, mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    expect(isTestPayments(guessed)).toBe(false);
    expect(resolvePayments(uc('telehealth'), { ...server, mode: null })).toBeNull();
  });

  it('shows the plan badge for Webinar plan use cases only', () => {
    expect(planBadge(uc('webinar'))).toBe(uc('webinar').copy.plan?.webinar);
    expect(planBadge(uc('live-shopping'))).toBeTruthy();
    expect(planBadge(uc('telehealth'))).toBeNull();
    expect(planBadge({ plan: 'webinar', copy: {} as UseCase['copy'] })).toBe(DEFAULT_COPY.plan.webinar);
  });
});

describe('copy fallbacks', () => {
  it('uses the catalog texts of every use case (fundraising says Give)', () => {
    for (const u of Object.values(catalog.useCases)) {
      expect(payCopy(u).button).toContain('{amount}');
      expect(shopCopy(u).title).toBeTruthy();
      expect(observerCopy(u).visible).toBeTruthy();
      expect(planCopy(u).webinar).toBeTruthy();
    }
    expect(shopCopy(uc('fundraising')).buy).toBe('Give');
    expect(shopCopy(uc('fundraising')).title).toBe('Give');
    expect(shopCopy(uc('live-shopping')).buy).toBe('Buy');
  });

  it('fills texts a 1.0 catalog lacks, and empty ones, from the defaults', () => {
    const old = { copy: { cta: 'Book', steps: [], book: {}, waiting: {}, visit: {}, host: {} } } as unknown as UseCase;
    expect(payCopy(old)).toEqual(DEFAULT_COPY.pay);
    expect(shopCopy(old)).toEqual(DEFAULT_COPY.shop);
    expect(observerCopy(old)).toEqual(DEFAULT_COPY.observer);
    expect(planCopy(old)).toEqual(DEFAULT_COPY.plan);
    expect(demoCopy(old)).toEqual(DEFAULT_COPY.demo);
    const partial = { copy: { ...old.copy, pay: { title: 'Checkout', test: '  ' }, shop: { buy: 'Give', title: 7 } } } as unknown as UseCase;
    expect(payCopy(partial).title).toBe('Checkout');
    expect(payCopy(partial).test).toBe(DEFAULT_COPY.pay.test);
    expect(shopCopy(partial).buy).toBe('Give');
    expect(shopCopy(partial).title).toBe(DEFAULT_COPY.shop.title);
  });
});

describe('demo and live scheduling texts', () => {
  it('tells demo bookings that the room is made at the first join', () => {
    expect(demoBookedNote(uc('telehealth'), 'demo')).toBe(uc('telehealth').copy.demo?.booked);
    expect(demoBookedNote(uc('telehealth'), 'demo')).toMatch(/nothing is scheduled ahead/);
    expect(demoBookedNote(uc('telehealth'), 'live')).toBeNull();
    expect(demoBookedNote(uc('telehealth'), null)).toBeNull();
  });
  it('shows Scheduled on Meet Hour only in live mode, for sessions with a meeting', () => {
    expect(scheduledLabel(uc('classroom'), 'live', { hasMeeting: true })).toBe('Scheduled on Meet Hour');
    expect(scheduledLabel(uc('classroom'), 'live', { hasMeeting: false })).toBeNull();
    expect(scheduledLabel(uc('classroom'), 'demo', { hasMeeting: true })).toBeNull();
  });
});

describe('money', () => {
  it('formats minor units in the currency', () => {
    expect(formatMoney(2500, 'USD', 'en-US')).toBe('$25.00');
    expect(formatMoney(3200, 'usd', 'en-US')).toBe('$32.00');
    expect(formatMoney(4900, 'EUR', 'en-IE')).toBe('€49.00');
    expect(formatMoney(1500, 'JPY', 'en-US')).toBe('¥1,500');
    expect(formatMoney(12345, 'KWD', 'en-US')).toContain('12.345');
    expect(formatMoney(2500, null, 'en-US')).toBe('$25.00');
    expect(minorDigits('jpy')).toBe(0);
    expect(minorDigits('BHD')).toBe(3);
    expect(minorDigits('GBP')).toBe(2);
  });

  it('falls back to plain digits for a currency code Intl does not know', () => {
    expect(formatMoney(2500, 'NOTACURRENCY', 'en-US')).toBe('25.00 NOTACURRENCY');
  });
});

describe('the payment step', () => {
  it('needs payment only for unpaid bookings', () => {
    expect(needsPayment(booking())).toBe(true);
    expect(needsPayment(booking({ paymentStatus: 'paid' }))).toBe(false);
    expect(needsPayment(booking({ paymentStatus: 'none' }))).toBe(false);
    expect(needsPayment(booking({ paymentStatus: undefined }))).toBe(false);
    expect(needsPayment(null)).toBe(false);
    expect(isPaid(booking({ paymentStatus: 'paid' }))).toBe(true);
  });

  it("shows the booking's own amount, else the use case price", () => {
    const p = resolvePayments(uc('paid-sessions'), undefined);
    expect(bookingPrice(booking({ amount: 1999, currency: 'EUR' }), p)).toEqual({ amount: 1999, currency: 'EUR' });
    expect(bookingPrice(booking({ amount: undefined, currency: undefined }), p)).toEqual({ amount: 2500, currency: 'USD' });
    expect(bookingPrice(booking({ amount: 0, currency: undefined }), null)).toBeNull();
  });

  it('labels the Pay button with the amount', () => {
    const copy = payCopy(uc('paid-sessions'));
    expect(payLabel(copy, { amount: 2500, currency: 'USD' }, 'en-US')).toBe('Pay $25.00');
    expect(payLabel(copy, null, 'en-US')).toBe('Pay');
  });

  it('tells paid at once, Stripe Checkout and still unpaid apart', () => {
    expect(payOutcome({ booking: booking({ paymentStatus: 'paid' }) }).kind).toBe('paid');
    // Already paid: no new checkout even if a URL came along.
    expect(payOutcome({ booking: booking({ paymentStatus: 'paid' }), checkoutUrl: 'https://checkout.stripe.com/x' }).kind).toBe('paid');
    expect(payOutcome({ booking: booking(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' })).toMatchObject({ kind: 'checkout', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(payOutcome({ booking: booking(), checkoutUrl: 'javascript:alert(1)' }).kind).toBe('pending');
    expect(payOutcome({ booking: booking(), checkoutUrl: null }).kind).toBe('pending');
  });
});

describe('the shop', () => {
  it('keeps the quantity between 1 and 10 and totals the order', () => {
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(3.7)).toBe(3);
    expect(clampQuantity(99)).toBe(10);
    expect(clampQuantity(Number.NaN)).toBe(1);
    expect(orderTotal(3200, 3)).toBe(9600);
    expect(orderTotal(1000, 50)).toBe(10000);
  });

  it('checks the buyer like the kit API does', () => {
    expect(buyerProblem({ name: 'Jordan', email: 'jordan@example.com' })).toBe('');
    expect(buyerProblem({ name: '  ', email: 'jordan@example.com' })).toMatch(/name/);
    expect(buyerProblem({ name: 'x'.repeat(61), email: 'jordan@example.com' })).toMatch(/shorter/);
    expect(buyerProblem({ name: 'Jordan', email: 'jordan@' })).toMatch(/e-mail/);
  });

  it("starts the order form with the booking's name and e-mail when there is one", () => {
    expect(buyerPrefill({ name: ' Jordan Reyes ', email: 'jordan@example.com' })).toEqual({ name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(buyerPrefill(null)).toEqual({ name: '', email: '' });
    expect(buyerPrefill({ name: 'Sam' })).toEqual({ name: 'Sam', email: '' });
  });

  it('tells a paid order, a Stripe Checkout and an unpaid order apart', () => {
    expect(orderOutcome({ order: order({ status: 'paid' }) }).kind).toBe('paid');
    expect(orderOutcome({ order: order(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_2' })).toMatchObject({ kind: 'checkout' });
    expect(orderOutcome({ order: order() }).kind).toBe('pending');
  });

  it('asks the kit server again only about unpaid orders', () => {
    const list = [order({ id: 'o_1', status: 'paid' }), order({ id: 'o_2' }), order({ id: 'o_3' })];
    expect(ordersToRefresh(list).map((o) => o.id)).toEqual(['o_2', 'o_3']);
  });
});
