// Use case features of kit API 1.1 (src/shared/features.js): payments, the shop, the silent observer, white-label,
// plans and the demo / live scheduling texts. Kit resolution (src/shared/kit.js) and text filling (src/shared/fill.js).
import { describe, expect, it } from 'vitest';
import { catalog } from './catalog.js';
import {
  bookingPrice, buyerPrefill, buyerProblem, clampQuantity, DEFAULT_COPY, demoBookedNote, demoCopy, formatMoney, hasObserver, isPaid, isTestPayments,
  isWhiteLabel, minorDigits, needsPayment, observerCopy, orderOutcome, ordersToRefresh, orderTotal, payCopy, payLabel, payOutcome, planBadge, planCopy,
  resolvePayments, scheduledLabel, sellsBookings, sellsProducts, shopCopy,
} from '../src/shared/features.js';
import { hasBooking, kitFromServer, makeFill, photoUrl, resolveKit } from '../src/shared/kit.js';
import { fillWith, formatClock, formatTime, nextDays, nextWeekdays, ymd } from '../src/shared/fill.js';
import { appNameFrom, defaultApiBase } from '../src/main/config.js';

const uc = (key) => catalog.useCases[key];
const booking = (over = {}) => ({ id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '', status: 'booked', paymentStatus: 'unpaid', amount: 2500, currency: 'USD', createdAt: '', updatedAt: '', ...over });
const order = (over = {}) => ({ id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 1, amount: 3200, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'unpaid', createdAt: '2026-12-31T10:00:00Z', paidAt: null, ...over });

describe('use case features from the catalog', () => {
  it('knows which use cases sell bookings, sell products, observe and are white-label', () => {
    const sells = (k) => resolvePayments(uc(k), undefined);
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
    const server = { provider: 'test', mode: 'booking', price: 1500, currency: 'EUR', label: 'Seat' };
    expect(resolvePayments(uc('telehealth'), server)).toEqual(server);
    expect(resolvePayments(uc('paid-sessions'), null)).toBeNull();
    expect(isTestPayments(resolvePayments(uc('paid-sessions'), server))).toBe(true);
    expect(isTestPayments(resolvePayments(uc('paid-sessions'), { ...server, provider: 'stripe' }))).toBe(false);
    const guessed = resolvePayments(uc('paid-sessions'), undefined);
    expect(guessed).toEqual({ provider: null, mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    expect(isTestPayments(guessed)).toBe(false);
    expect(resolvePayments(uc('telehealth'), { ...server, mode: null })).toBeNull();
  });

  it('shows the plan badge for Webinar plan use cases only', () => {
    expect(planBadge(uc('webinar'))).toBe(uc('webinar').copy.plan?.webinar);
    expect(planBadge(uc('live-shopping'))).toBeTruthy();
    expect(planBadge(uc('telehealth'))).toBeNull();
    expect(planBadge({ plan: 'webinar', copy: {} })).toBe(DEFAULT_COPY.plan.webinar);
  });
});

describe('copy fallbacks', () => {
  it('uses the catalog texts of every use case (fundraising says Give)', () => {
    for (const u of Object.values(catalog.useCases)) {
      expect(payCopy(u).button).toContain('{amount}');
      expect(shopCopy(u).title).toBeTruthy();
      expect(observerCopy(u).visible).toBeTruthy();
      expect(planCopy(u).webinar).toBeTruthy();
      expect(demoCopy(u).booked).toMatch(/nothing is scheduled ahead/);
    }
    expect(shopCopy(uc('fundraising')).buy).toBe('Give');
    expect(shopCopy(uc('live-shopping')).buy).toBe('Buy');
  });

  it('fills texts a 1.0 catalog lacks, and empty ones, from the defaults', () => {
    const old = { copy: { cta: 'Book', steps: [], book: {}, waiting: {}, visit: {}, host: {} } };
    expect(payCopy(old)).toEqual(DEFAULT_COPY.pay);
    expect(shopCopy(old)).toEqual(DEFAULT_COPY.shop);
    expect(observerCopy(old)).toEqual(DEFAULT_COPY.observer);
    expect(demoCopy(old)).toEqual(DEFAULT_COPY.demo);
    const partial = { copy: { ...old.copy, pay: { title: 'Checkout', test: '  ' }, shop: { buy: 'Give', title: 7 } } };
    expect(payCopy(partial).title).toBe('Checkout');
    expect(payCopy(partial).test).toBe(DEFAULT_COPY.pay.test);
    expect(shopCopy(partial).title).toBe(DEFAULT_COPY.shop.title);
  });

  it('demo bookings say nothing is scheduled ahead; live hosts see Scheduled on Meet Hour', () => {
    expect(demoBookedNote(uc('telehealth'), 'demo')).toBe(uc('telehealth').copy.demo?.booked);
    expect(demoBookedNote(uc('telehealth'), 'live')).toBeNull();
    expect(scheduledLabel(uc('classroom'), 'live', { hasMeeting: true })).toBe('Scheduled on Meet Hour');
    expect(scheduledLabel(uc('classroom'), 'live', { hasMeeting: false })).toBeNull();
    expect(scheduledLabel(uc('classroom'), 'demo', { hasMeeting: true })).toBeNull();
  });
});

describe('money, the payment step, the shop', () => {
  it('formats minor units in the currency', () => {
    expect(formatMoney(2500, 'USD', 'en-US')).toBe('$25.00');
    expect(formatMoney(1500, 'JPY', 'en-US')).toBe('¥1,500');
    expect(formatMoney(12345, 'KWD', 'en-US')).toContain('12.345');
    expect(formatMoney(2500, 'NOTACURRENCY', 'en-US')).toBe('25.00 NOTACURRENCY');
    expect(minorDigits('jpy')).toBe(0);
    expect(minorDigits('BHD')).toBe(3);
  });

  it('pays unpaid bookings only, with the right amount on the button', () => {
    expect(needsPayment(booking())).toBe(true);
    expect(needsPayment(booking({ paymentStatus: 'none' }))).toBe(false);
    expect(needsPayment(null)).toBe(false);
    expect(isPaid(booking({ paymentStatus: 'paid' }))).toBe(true);
    const p = resolvePayments(uc('paid-sessions'), undefined);
    expect(bookingPrice(booking({ amount: 1999, currency: 'EUR' }), p)).toEqual({ amount: 1999, currency: 'EUR' });
    expect(bookingPrice(booking({ amount: undefined, currency: undefined }), p)).toEqual({ amount: 2500, currency: 'USD' });
    expect(bookingPrice(booking({ amount: 0 }), null)).toBeNull();
    expect(payLabel(payCopy(uc('paid-sessions')), { amount: 2500, currency: 'USD' }, 'en-US')).toBe('Pay $25.00');
  });

  it('tells paid at once, Stripe Checkout and still unpaid apart (bookings and orders)', () => {
    expect(payOutcome({ booking: booking({ paymentStatus: 'paid' }), checkoutUrl: 'https://checkout.stripe.com/x' }).kind).toBe('paid');
    expect(payOutcome({ booking: booking(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' })).toMatchObject({ kind: 'checkout', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(payOutcome({ booking: booking(), checkoutUrl: 'javascript:alert(1)' }).kind).toBe('pending');
    expect(orderOutcome({ order: order({ status: 'paid' }) }).kind).toBe('paid');
    expect(orderOutcome({ order: order(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_2' }).kind).toBe('checkout');
    expect(orderOutcome({ order: order() }).kind).toBe('pending');
  });

  it('keeps the quantity between 1 and 10, checks the buyer, refreshes unpaid orders only', () => {
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(99)).toBe(10);
    expect(orderTotal(3200, 3)).toBe(9600);
    expect(buyerProblem({ name: 'Jordan', email: 'jordan@example.com' })).toBe('');
    expect(buyerProblem({ name: ' ', email: 'jordan@example.com' })).toMatch(/name/);
    expect(buyerProblem({ name: 'x'.repeat(61), email: 'jordan@example.com' })).toMatch(/shorter/);
    expect(buyerProblem({ name: 'Jordan', email: 'jordan@' })).toMatch(/e-mail/);
    expect(buyerPrefill({ name: ' Jordan ', email: 'j@example.com' })).toEqual({ name: 'Jordan', email: 'j@example.com' });
    expect(ordersToRefresh([order({ id: 'a', status: 'paid' }), order({ id: 'b' })]).map((o) => o.id)).toEqual(['b']);
  });
});

describe('the kit: theme, use case, name', () => {
  it('resolves the packaged kit, my-brand over the corporate palette', () => {
    const kit = resolveKit(catalog, { theme: 'my-brand', useCase: 'webinar', brand: { name: 'Acme Health', colors: { primary: '#1f6feb', accent: '', dark: null } } });
    expect(kit.theme.key).toBe('my-brand');
    expect(kit.appName).toBe('Acme Health');
    expect(kit.theme.colors.primary).toBe('#1f6feb');
    expect(kit.theme.colors.accent).toBe(catalog.themes.find((t) => t.key === 'corporate').colors.accent);
    expect(resolveKit(catalog, {}).theme.key).toBe('clinic');
    expect(resolveKit(catalog, { theme: 'yoga' }).useCase.key).toBe('paid-sessions');
    expect(resolveKit(catalog, { theme: 'nope', useCase: 'nope' }).useCase.key).toBe('telehealth');
    expect(appNameFrom({ appName: 'My clinic' }, catalog)).toBe('My clinic');
    expect(appNameFrom({ theme: 'dental' }, catalog)).toBe('Dental care');
    expect(appNameFrom({}, null)).toBe('Meet Hour Starter Kit');
    expect(defaultApiBase({ apiPort: 3730 })).toBe('http://localhost:3730');
    expect(defaultApiBase({ apiUrl: 'https://kit.example.com/', apiPort: 3730 })).toBe('https://kit.example.com');
  });

  it("takes the kit server's answer when it is a usable kit", () => {
    const theme = catalog.themes[0];
    const useCase = uc('support');
    expect(kitFromServer({ theme, useCase, appName: 'X' })).toEqual({ theme, useCase, appName: 'X' });
    expect(kitFromServer({ theme: { key: 'x' }, useCase })).toBeNull();
    expect(kitFromServer(null)).toBeNull();
    expect(hasBooking(uc('support'))).toBe(true);
    expect(photoUrl({ photo: 'themes/clinic.jpg' }, 'http://localhost:3730/')).toBe('http://localhost:3730/themes/clinic.jpg');
    expect(photoUrl({ photo: 'themes/clinic.jpg', photoUrl: 'http://localhost:3730/themes/clinic.jpg' }, 'x')).toBe('http://localhost:3730/themes/clinic.jpg');
    expect(photoUrl({ photo: '' }, 'x')).toBeNull();
  });

  it('fills texts and formats times', () => {
    const f = makeFill(uc('telehealth'));
    expect(f('book a {noun} with the {host}')).toMatch(/^Book a visit with the /);
    expect(fillWith('{missing} stays', {})).toBe('{missing} stays');
    expect(formatTime('2026-12-30T10:00:00Z', 'UTC')).toBe('Wed 30 Dec, 10:00');
    expect(formatTime('nope')).toBe('');
    expect(formatTime('2026-12-30T10:00:00Z', 'Not/AZone')).not.toBe('');
    expect(formatClock('2026-12-30T10:05:00Z', 'UTC', 'en-GB')).toBe('10:05');
    const days = nextWeekdays(5, new Date(2027, 0, 1));
    expect(days.map(ymd)).toEqual(['2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']);
    expect(nextDays(2, new Date(2027, 0, 31)).map(ymd)).toEqual(['2027-01-31', '2027-02-01']);
  });
});
