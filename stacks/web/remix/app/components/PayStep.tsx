// The payment step of an unpaid booking (paid sessions, marketplace): what it costs, "Pay {amount}", the test-payment
// notice (no Stripe key: nothing is charged and the booking is paid at once), and errors. With Stripe the page moves to
// Stripe Checkout, which sends the guest back to returnPath (?checkout=1), where the page asks for the booking again.
import { useState } from 'react';
import { api } from '../lib/client';
import { fillWith, formatMoney } from '../lib/fill';
import type { PayData, PublicBooking } from '../lib/types';
import Icon from './Icon';

export default function PayStep({ id, token, booking, data, returnPath, back, onPaid }: {
  id: string; token: string; booking: PublicBooking; data: PayData; returnPath: string; back?: boolean; onPaid: (booking: PublicBooking) => void;
}) {
  const { pay: copy, payments } = data;
  const amount = formatMoney(booking.amount ?? payments.price ?? 0, booking.currency ?? payments.currency);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'redirect' | 'error'; text: string } | null>(null);

  async function pay() {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api<{ booking: PublicBooking; checkoutUrl?: string }>(`/api/kit/bookings/${id}/pay`, {
        method: 'POST', headers: { 'X-Booking-Token': token }, body: JSON.stringify({ returnUrl: window.location.origin + returnPath }),
      });
      if (r.checkoutUrl) {
        setMessage({ kind: 'redirect', text: copy.redirect ?? '' });
        window.location.assign(r.checkoutUrl);
        return;
      }
      onPaid(r.booking);
    } catch (e) {
      setBusy(false);
      setMessage({ kind: 'error', text: (e as Error).message });
    }
  }

  return (
    <section className="pay-step" aria-label={copy.title} data-pay-step="">
      <div className="pay-head">
        <Icon svg={data.icon} className="pay-tile" hidden />
        <div className="pay-what"><strong>{copy.title}</strong><span className="muted">{[payments.label, amount].filter(Boolean).join(' · ')}</span></div>
        <span className="badge wait">{copy.unpaid}</span>
      </div>
      <p className="muted" style={{ margin: 0 }}>{copy.required}</p>
      <div><button className="btn" type="button" data-pay="" disabled={busy} onClick={pay}>{fillWith(copy.button, { amount })}</button></div>
      {payments.provider === 'test' ? <p className="pay-note">{copy.test}</p> : null}
      {back ? <p className="muted" style={{ margin: 0, fontSize: 14 }}>{copy.back}</p> : null}
      <div aria-live="polite">
        {message?.kind === 'redirect' ? <p className="muted" style={{ margin: 0 }}>{message.text}</p> : null}
        {message?.kind === 'error' ? <div className="alert error" role="alert" style={{ margin: 0 }}>{message.text}</div> : null}
      </div>
    </section>
  );
}

/** "Paid · $25.00" for a paid booking (waiting room). */
export function PaidLine({ booking, copy }: { booking: PublicBooking; copy: Record<string, string> }) {
  return <span className="badge live">{`${copy.paid} · ${formatMoney(booking.amount ?? 0, booking.currency ?? 'USD')}`}</span>;
}
