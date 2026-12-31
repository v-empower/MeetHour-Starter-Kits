// @vitest-environment happy-dom
// The interactive parts in a browser-like DOM (Testing Library): the payment step (test payments and Stripe Checkout),
// the shop (validation, an order paid at once, this device's orders) and why a meeting could not open.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PayStep from '../app/components/PayStep';
import Shop from '../app/components/Shop';
import JoinProblem from '../app/components/JoinProblem';
import type { PayData, PublicBooking, ShopData } from '../app/lib/types';

const pay = { title: 'Payment', button: 'Pay {amount}', test: 'Test payment: no money is taken.', paid: 'Paid', unpaid: 'Not paid yet', required: 'Please pay to join.', redirect: 'Opening the secure payment page…', back: 'Back from payment? Refresh to see it.' };
const booking: PublicBooking = { id: 'b_1', sessionId: 's_1', name: 'Ada', email: 'ada@example.com', notes: '', status: 'booked', paymentStatus: 'unpaid', amount: 2500, currency: 'USD', createdAt: '', updatedAt: '' };
const payData = (provider: 'test' | 'stripe'): PayData => ({ pay, payments: { provider, mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' }, icon: '<span></span>' });

/** The kit API answers, by path. */
function fakeApi(answers: Record<string, (init: RequestInit) => unknown>) {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    seen.push({ path, init });
    const key = Object.keys(answers).find((k) => path.startsWith(k));
    return new Response(JSON.stringify(key ? answers[key](init) : { error: 'not_found', message: 'No such kit API route.' }), { status: key ? 200 : 404 });
  }));
  return seen;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('payment step', () => {
  it('test payments: says nothing is charged, pays with the booking token, then reports paid', async () => {
    const seen = fakeApi({ '/api/kit/bookings/b_1/pay': () => ({ booking: { ...booking, paymentStatus: 'paid' } }) });
    const onPaid = vi.fn();
    render(<PayStep id="b_1" token="tok" booking={booking} data={payData('test')} returnPath="/visit/b_1/waiting?checkout=1" onPaid={onPaid} />);
    expect(screen.getByText('Seat · $25.00')).toBeTruthy();
    expect(screen.getByText('Test payment: no money is taken.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pay $25.00' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentStatus: 'paid' })));
    expect(new Headers(seen[0].init.headers).get('X-Booking-Token')).toBe('tok');
    expect(JSON.parse(String(seen[0].init.body)).returnUrl).toMatch(/\/visit\/b_1\/waiting\?checkout=1$/);
  });

  it('Stripe: no test notice; the page moves to Stripe Checkout', async () => {
    fakeApi({ '/api/kit/bookings/b_1/pay': () => ({ booking, checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_1' }) });
    const assign = vi.fn();
    vi.spyOn(window.location, 'assign').mockImplementation(assign);
    render(<PayStep id="b_1" token="tok" booking={booking} data={payData('stripe')} returnPath="/x" onPaid={vi.fn()} />);
    expect(screen.queryByText('Test payment: no money is taken.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pay $25.00' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_1'));
    expect(screen.getByText('Opening the secure payment page…')).toBeTruthy();
  });
});

describe('shop', () => {
  const shop: ShopData = {
    products: [{ id: 'p_1', name: 'Linen apron', description: 'Stonewashed linen.', price: 3200, currency: 'USD', imageUrl: '' }],
    copy: { title: 'Shop', buy: 'Buy', quantity: 'Quantity', ordered: 'Thank you! Your order is paid.', orders: 'Orders' }, pay, provider: 'test', vars: {},
    icons: { gift: '<span></span>', info: '<span></span>' },
  };

  it('asks for a name, then orders the chosen quantity and shows it paid; the order is kept on this device', async () => {
    const order = { id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Ada', buyerEmail: 'ada@example.com', status: 'paid', createdAt: '', paidAt: '' };
    const seen = fakeApi({ '/api/kit/orders': () => ({ order, orderToken: 'otok' }) });
    render(<Shop shop={shop} />);
    expect(screen.getByText('$32.00')).toBeTruthy();
    expect(screen.getByText('Test payment: no money is taken.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    expect(await screen.findByText('Please enter your name.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText('Quantity: Linen apron'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    expect(await screen.findByText('Thank you! Your order is paid.')).toBeTruthy();
    expect(screen.getByText('Linen apron × 2')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
    const sent = JSON.parse(String(seen.find((s) => s.path === '/api/kit/orders')!.init.body));
    expect(sent).toMatchObject({ productId: 'p_1', quantity: 2, name: 'Ada', email: 'ada@example.com' });
    expect(JSON.parse(localStorage.getItem('kit-orders')!)).toEqual([{ id: 'o_1', token: 'otok' }]);
  });
});

describe('join problems', () => {
  it('explains demo meetings that are not available and a missing plan', () => {
    render(<JoinProblem code="demo_unavailable" message="Demo meetings are not available right now." />);
    expect(screen.getByRole('alert').textContent).toContain('Use your own Meet Hour account');
    cleanup();
    render(<JoinProblem code="plan_required" message="This needs the Meet Hour Webinar plan." />);
    expect(screen.getByText('A Meet Hour plan is needed')).toBeTruthy();
  });
});
