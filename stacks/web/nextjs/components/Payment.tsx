'use client';
// The payment step of a paid booking (paid sessions, marketplace): test payments mark it paid at once; with Stripe the
// guest goes to Stripe Checkout and comes back to the waiting room, which shows it paid.
import { useState } from 'react';
import { api } from '@/lib/client';
import { fillWith, formatMoney } from '@/lib/fill';

export interface PaymentsInfo { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

export default function Payment({ bookingId, token, amount, currency, provider, copy, onPaid }: {
  bookingId: string; token: string; amount: number; currency: string; provider: 'stripe' | 'test'; copy: Record<string, string>; onPaid: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const money = formatMoney(amount, currency);
  async function pay() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ checkoutUrl?: string }>(`/api/kit/bookings/${bookingId}/pay`, {
        method: 'POST', headers: { 'X-Booking-Token': token }, body: JSON.stringify({ returnUrl: window.location.href }),
      });
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else onPaid();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="pay" aria-live="polite">
      <div className="pay-amount"><span className="muted">{fillWith(copy.title, {})}</span><strong>{money}</strong></div>
      <p className="muted" style={{ margin: '0 0 14px' }}>{fillWith(copy.required, {})}</p>
      <button className="btn" onClick={pay} disabled={busy}>{busy && provider === 'stripe' ? fillWith(copy.redirect, {}) : fillWith(copy.button, { amount: money })}</button>
      {provider === 'test' ? <p className="pay-test">{fillWith(copy.test, {})}</p> : null}
      {error ? <div className="alert error" role="alert" style={{ marginTop: 12 }}>{error}</div> : null}
    </div>
  );
}
