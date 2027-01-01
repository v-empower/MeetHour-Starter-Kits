// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). With
// ?observe=1 (quality review) a supervisor watches silently instead: read-only buttons, hidden in live mode.
import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Join } from '../../components/Meeting';
import JoinProblem from '../../components/JoinProblem';
import { api } from '../../lib/client';

// The meeting (and the Meet Hour SDK) loads only in the browser, when there is a meeting to show.
const Meeting = lazy(() => import('../../components/Meeting'));

export default function HostVisit({ id, hostLabel, observerCopy }: { id: string; hostLabel: string; observerCopy?: Record<string, string> }) {
  const navigate = useNavigate();
  const observe = useSearchParams()[0].get('observe') === '1';
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<{ code?: string; message: string } | null>(null);
  useEffect(() => {
    api<{ join: Join }>(`/api/kit/host/sessions/${id}/${observe ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify(observe ? {} : { name: hostLabel }) })
      .then((r) => setJoin(r.join))
      .catch((e) => (e.status === 401 ? navigate('/host', { replace: true }) : setProblem({ code: e.code, message: e.message })));
  }, [id, hostLabel, navigate, observe]);
  if (problem) return <JoinProblem code={problem.code} message={problem.message} />;
  if (!join) return <p className="muted">Starting…</p>;
  return (
    <>
      <div className="meeting-bar">
        <h1 style={{ fontSize: 24, margin: 0 }}>{observe ? observerCopy?.title ?? 'Observing' : `${hostLabel} view`}</h1>
        <span>{join.demo ? <span className="badge wait">Demo meeting</span> : null} <button className="btn ghost small" onClick={() => navigate('/host')}>Back to dashboard</button></span>
      </div>
      {observe ? <div className="alert" role="status">{join.observerVisible ? observerCopy?.visible : observerCopy?.hint}</div> : null}
      <Suspense fallback={<div className="meeting" />}><Meeting join={join} onLeave={() => navigate('/host')} /></Suspense>
    </>
  );
}
