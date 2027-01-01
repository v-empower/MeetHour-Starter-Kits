// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest).
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { fillWith, formatTime, type Vars } from '../../lib/fill';
import { api, bookingToken } from '../../lib/client';
import Payment, { type PaymentsInfo } from '../../components/Payment';

interface Data { booking: { id: string; name: string; status: string; paymentStatus?: string; amount?: number; currency?: string }; session: { title: string; startsAt: string; durationMin: number; status: string } }

export default function Waiting({ id, admit, flow, copy, vars, timezone, payments, payCopy, demoNote }: { id: string; admit: boolean; flow: string; copy: Record<string, any>; vars: Vars; timezone: string;
  payments: PaymentsInfo | null; payCopy: Record<string, string>; demoNote?: string | null }) {
  const navigate = useNavigate();
  const token = bookingToken(id, useSearchParams()[0].get('t'));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const headers = { 'X-Booking-Token': token };
  const f = (s: string | undefined) => fillWith(s, { ...vars, time: data ? formatTime(data.session.startsAt, timezone) : '', title: data?.session.title ?? '' });
  const go = useCallback(() => navigate(`/visit/${id}?t=${encodeURIComponent(token)}`), [id, token, navigate]);

  const refresh = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/kit/bookings/${id}`, { headers });
      setData(d);
      if (admit && d.booking.paymentStatus !== 'unpaid' && ['admitted', 'joined'].includes(d.booking.status)) go();
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, admit, go]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function checkin() {
    await api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers }).catch((e) => setError(e.message));
    refresh();
  }

  if (error && !data) return <div className="alert error" role="alert">{error}</div>;
  if (!data) return <p className="muted">Loading…</p>;
  const waiting = data.booking.status === 'waiting';
  const unpaid = data.booking.paymentStatus === 'unpaid';
  return (
    <div className="layout-2">
      <section className="card" aria-live="polite">
        {unpaid && payments ? (
          <>
            <h1 style={{ fontSize: 30 }}>{f(copy.done)}</h1>
            <Payment bookingId={id} token={token} amount={data.booking.amount ?? payments.price ?? 0} currency={data.booking.currency ?? payments.currency}
              provider={payments.provider} copy={payCopy} onPaid={refresh} />
          </>
        ) : admit ? (
          <>
            <h1 style={{ fontSize: 30 }}>{f(copy.title)}</h1>
            {waiting ? <div className="pulse" aria-hidden="true" /> : null}
            <p className="muted">{waiting ? f(copy.text) : f(copy.doneText)}</p>
            {!waiting ? <button className="btn" onClick={checkin}>{f(copy.checkin)}</button> : <span className="badge wait">{f(copy.title)}</span>}
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 30 }}>{f(copy.done)}</h1>
            <p className="muted">{f(copy.doneText)}</p>
            <button className="btn" onClick={go}>{f(copy.checkin)}</button>
          </>
        )}
        {demoNote ? <p className="pay-test" style={{ marginTop: 16 }}>{demoNote}</p> : null}
        {error ? <div className="alert error" role="alert" style={{ marginTop: 14 }}>{error}</div> : null}
      </section>
      <aside className="card">
        <h2 style={{ fontSize: 20 }}>{data.session.title}</h2>
        <div className="kv">
          <span className="muted">When</span><span>{formatTime(data.session.startsAt, timezone)}</span>
          <span className="muted">Length</span><span>{data.session.durationMin} min</span>
          <span className="muted">Name</span><span>{data.booking.name}</span>
          {data.booking.paymentStatus && data.booking.paymentStatus !== 'none' ? (<><span className="muted">{f(payCopy.title)}</span><span><span className={unpaid ? 'badge wait' : 'badge live'}>{unpaid ? f(payCopy.unpaid) : f(payCopy.paid)}</span></span></>) : null}
        </div>
        {copy.tips?.length ? <ul className="tips" style={{ marginTop: 16 }}>{copy.tips.map((t: string) => <li key={t}>{t}</li>)}</ul> : null}
        <p className="muted" style={{ fontSize: 14 }}>Keep this link to come back: it is your private {String(vars.noun)} link.</p>
      </aside>
    </div>
  );
}
