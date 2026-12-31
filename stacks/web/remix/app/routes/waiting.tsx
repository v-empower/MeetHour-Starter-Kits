// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings show the payment step first. Checks again every 4 seconds
// (which also picks up a Stripe payment when the guest comes back from Stripe Checkout).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import type { Route } from './+types/waiting';
import * as pages from '../.server/pages';
import { api, bookingToken } from '../lib/client';
import { fillWith, formatTime } from '../lib/fill';
import { pageMeta } from '../lib/meta';
import type { PublicBooking, PublicSession } from '../lib/types';
import PayStep, { PaidLine } from '../components/PayStep';

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, 'Waiting room');

export function loader({ params }: Route.LoaderArgs) {
  return pages.waiting(params.id);
}

interface Data { booking: PublicBooking; session: PublicSession }

export default function Waiting() {
  const page = useLoaderData<typeof loader>();
  const { id, admit, copy, vars, timezone } = page;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const leaving = useRef(false);

  const f = (s?: string) => fillWith(s, { ...vars, time: data ? formatTime(data.session.startsAt, timezone) : '', title: data?.session.title ?? '' });
  const go = useCallback((t: string) => { leaving.current = true; navigate(`/visit/${id}?t=${encodeURIComponent(t)}`); }, [id, navigate]);

  const refresh = useCallback(async (t: string) => {
    if (leaving.current) return;
    try {
      const d = await api<Data>(`/api/kit/bookings/${id}`, { headers: { 'X-Booking-Token': t } });
      setData(d);
      if (admit && ['admitted', 'joined'].includes(d.booking.status) && d.booking.paymentStatus !== 'unpaid') go(t);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, admit, go]);

  useEffect(() => {
    const t = bookingToken(id, searchParams.get('t'));
    setToken(t);
    refresh(t);
    const timer = setInterval(() => refresh(t), 4000);
    return () => clearInterval(timer);
    // The token is read once: from the link, else the one this device kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, refresh]);

  async function checkin() {
    await api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers: { 'X-Booking-Token': token } }).catch((e) => setError(e.message));
    refresh(token);
  }

  let content;
  if (error && !data) content = <div className="alert error" role="alert">{error}</div>;
  else if (!data) content = <p className="muted">Loading…</p>;
  else {
    const waiting = data.booking.status === 'waiting';
    const unpaid = data.booking.paymentStatus === 'unpaid' && page.pay !== null;
    // Paid bookings: the payment step until it is paid (the seat is held meanwhile); joining needs it paid.
    const pay = unpaid && page.pay ? (
      <PayStep id={id} token={token} booking={data.booking} data={page.pay} back={searchParams.has('checkout')}
        returnPath={`/visit/${id}/waiting?t=${encodeURIComponent(token)}&checkout=1`} onPaid={(booking) => setData({ ...data, booking })} />
    ) : null;
    content = (
      <div className="layout-2">
        <section className="card" aria-live="polite">
          {admit ? (
            <>
              <h1 style={{ fontSize: 30 }}>{f(copy.title)}</h1>
              {waiting && !unpaid ? <div className="pulse" aria-hidden="true" /> : null}
              <p className="muted">{waiting ? f(copy.text) : f(copy.doneText)}</p>
              {pay}
              {!waiting ? <button className={unpaid ? 'btn ghost' : 'btn'} type="button" onClick={checkin}>{f(copy.checkin)}</button>
                : <span className="badge wait">{f(copy.title)}</span>}
            </>
          ) : (
            <>
              <h1 style={{ fontSize: 30 }}>{f(copy.done)}</h1>
              <p className="muted">{f(copy.doneText)}</p>
              {pay}
              {unpaid ? null : <button className="btn" type="button" onClick={() => go(token)}>{f(copy.checkin)}</button>}
            </>
          )}
          {page.demoNote ? <p className="pay-note" style={{ marginTop: 16 }}>{page.demoNote}</p> : null}
          {error ? <div className="alert error" role="alert" style={{ marginTop: 14 }}>{error}</div> : null}
        </section>
        <aside className="card">
          <h2 style={{ fontSize: 20 }}>{data.session.title}</h2>
          <div className="kv">
            <span className="muted">When</span><span>{formatTime(data.session.startsAt, timezone)}</span>
            <span className="muted">Length</span><span>{`${data.session.durationMin} min`}</span>
            <span className="muted">Name</span><span>{data.booking.name}</span>
            {page.pay && data.booking.paymentStatus === 'paid' ? (
              <><span className="muted">{page.pay.pay.title}</span><span><PaidLine booking={data.booking} copy={page.pay.pay} /></span></>
            ) : null}
          </div>
          {copy.tips?.length ? <ul className="tips" style={{ marginTop: 16 }}>{copy.tips.map((t) => <li key={t}>{t}</li>)}</ul> : null}
          <p className="muted" style={{ fontSize: 14 }}>{`Keep this link to come back: it is your private ${vars.noun} link.`}</p>
        </aside>
      </div>
    );
  }
  return <div className="page"><div className="wrap"><div id="waiting">{content}</div></div></div>;
}
