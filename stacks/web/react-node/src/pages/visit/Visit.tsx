import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Join } from '../../components/Meeting';
import JoinProblem from '../../components/JoinProblem';
import { fillWith, type Vars } from '../../lib/fill';
import Shop from '../../components/Shop';
import { api, bookingToken } from '../../lib/client';

// The meeting (and the Meet Hour SDK) loads only in the browser, when there is a meeting to show.
const Meeting = lazy(() => import('../../components/Meeting'));

export default function Visit({ id, copy, vars, shop }: { id: string; copy: Record<string, string>; vars: Vars;
  shop?: { copy: Record<string, string>; pay: Record<string, string>; provider: 'stripe' | 'test'; icon: string } | null }) {
  const navigate = useNavigate();
  const token = bookingToken(id, useSearchParams()[0].get('t'));
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<{ code?: string; message: string } | null>(null);
  const [ended, setEnded] = useState(false);
  const f = (s: string | undefined) => fillWith(s, vars);

  useEffect(() => {
    api<{ join: Join }>(`/api/kit/bookings/${id}/join`, { method: 'POST', headers: { 'X-Booking-Token': token } })
      .then((r) => setJoin(r.join))
      .catch((e) => {
        if (e.code === 'not_admitted' || e.code === 'payment_required') navigate(`/visit/${id}/waiting?t=${encodeURIComponent(token)}`, { replace: true });
        else setProblem({ code: e.code, message: e.message });
      });
  }, [id, token, navigate]);

  if (ended) return <div className="card" style={{ maxWidth: 560 }}><h1 style={{ fontSize: 28 }}>{f(copy.ended)}</h1><a className="btn" href="/">Back to home</a></div>;
  if (problem) return <JoinProblem code={problem.code} message={problem.message} />;
  if (!join) return <p className="muted">Getting your {String(vars.noun)} ready…</p>;
  return (
    <>
      <div className="meeting-bar">
        <h1 style={{ fontSize: 24, margin: 0 }}>{f(copy.title)}</h1>
        <span>{join.demo ? <span className="badge wait">Demo meeting · ends {new Date(join.expiresAt ?? '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> : null}{' '}
          <button className="btn ghost small" onClick={() => setEnded(true)}>{f(copy.leave)}</button></span>
      </div>
      <Suspense fallback={<div className="meeting" />}><Meeting join={join} onLeave={() => setEnded(true)} /></Suspense>
      {shop ? <div style={{ marginTop: 24 }}><Shop copy={shop.copy} pay={shop.pay} provider={shop.provider} icon={shop.icon} compact prefill={{ name: join.displayName }} /></div> : null}
    </>
  );
}
