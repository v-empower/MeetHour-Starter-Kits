// The guest's meeting: asks the kit API for a join token (the booking token decides who joins, as a participant) and
// embeds the Meet Hour meeting, or shows the payment step while a paid booking is unpaid (402 payment_required). Use
// cases that sell show the shop under the meeting.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import type { Route } from './+types/visit';
import * as pages from '../.server/pages';
import { api, bookingToken, type ApiError } from '../lib/client';
import { formatTime } from '../lib/fill';
import { pageMeta } from '../lib/meta';
import type { Join, PublicBooking, PublicSession } from '../lib/types';
import JoinProblem from '../components/JoinProblem';
import Meeting from '../components/Meeting';
import PayStep from '../components/PayStep';
import Shop from '../components/Shop';

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, 'Video call');

export function loader({ params }: Route.LoaderArgs) {
  return pages.visit(params.id);
}

type View =
  | { kind: 'loading' }
  | { kind: 'meeting'; join: Join }
  | { kind: 'pay'; booking: PublicBooking; session: PublicSession }
  | { kind: 'ended' }
  | { kind: 'problem'; code?: string; message: string };

export default function Visit() {
  const page = useLoaderData<typeof loader>();
  const { id, copy } = page;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const token = useRef('');
  const checks = useRef(0);

  const problem = (e: ApiError) => setView({ kind: 'problem', code: e.code, message: e.message });

  const join = useCallback(() => {
    api<{ join: Join }>(`/api/kit/bookings/${id}/join`, { method: 'POST', headers: { 'X-Booking-Token': token.current } })
      .then((r) => setView({ kind: 'meeting', join: r.join }))
      .catch((e: ApiError) => {
        if (e.code === 'not_admitted') navigate(`/visit/${id}/waiting?t=${encodeURIComponent(token.current)}`, { replace: true });
        else if (e.code === 'payment_required') payment();
        else problem(e);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, navigate]);

  // Unpaid: the payment step. Back from Stripe Checkout (?checkout=1) the booking is asked for again every few seconds
  // (the Stripe webhook, or the kit asking Stripe, marks it paid), then the meeting opens.
  const payment = useCallback(() => {
    api<{ booking: PublicBooking; session: PublicSession }>(`/api/kit/bookings/${id}`, { headers: { 'X-Booking-Token': token.current } })
      .then(({ booking, session }) => {
        if (booking.paymentStatus !== 'unpaid' || !page.pay) { join(); return; }
        setView({ kind: 'pay', booking, session });
        if (searchParams.has('checkout') && checks.current++ < 20) setTimeout(payment, 4000);
      })
      .catch(problem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, join]);

  useEffect(() => {
    token.current = bookingToken(id, searchParams.get('t'));
    join();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  let content: ReactNode;
  if (view.kind === 'loading') content = <p className="muted">{`Getting your ${page.noun} ready…`}</p>;
  else if (view.kind === 'problem') content = <JoinProblem code={view.code} message={view.message} />;
  else if (view.kind === 'ended') {
    content = <div className="card" style={{ maxWidth: 560 }}><h1 style={{ fontSize: 28 }}>{copy.ended}</h1><a className="btn" href="/">Back to home</a></div>;
  } else if (view.kind === 'pay' && page.pay) {
    content = (
      <div className="card pay-card">
        <h1 style={{ fontSize: 26 }}>{copy.title}</h1>
        <p className="muted">{`${view.session.title} · ${formatTime(view.session.startsAt, page.timezone)}`}</p>
        <PayStep id={id} token={token.current} booking={view.booking} data={page.pay} back={searchParams.has('checkout')}
          returnPath={`/visit/${id}?t=${encodeURIComponent(token.current)}&checkout=1`} onPaid={() => join()} />
      </div>
    );
  } else if (view.kind === 'meeting') {
    const j = view.join;
    const ends = j.demo && j.expiresAt ? new Date(j.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    content = (
      <>
        <div className="meeting-bar">
          <h1 style={{ fontSize: 24, margin: 0 }}>{copy.title}</h1>
          <span>
            {j.demo ? <span className="badge wait">{`Demo meeting · ends ${ends}`}</span> : null}{' '}
            <button className="btn ghost small" type="button" onClick={() => setView({ kind: 'ended' })}>{copy.leave}</button>
          </span>
        </div>
        <Meeting join={j} onLeave={() => setView({ kind: 'ended' })} />
      </>
    );
  }
  return (
    <div className="page"><div className="wrap">
      <div id="visit">{content}</div>
      {page.shop ? <Shop shop={page.shop} compact /> : null}
    </div></div>
  );
}
