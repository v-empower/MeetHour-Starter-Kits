'use client';
// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). With
// ?observe=1 (quality review) a supervisor watches silently instead: read-only buttons, hidden in live mode.
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Meeting, { type Join } from '@/components/Meeting';
import JoinProblem from '@/components/JoinProblem';
import { api } from '@/lib/client';

export default function HostVisit({ id, hostLabel, observerCopy }: { id: string; hostLabel: string; observerCopy?: Record<string, string> }) {
  const router = useRouter();
  const observe = useSearchParams().get('observe') === '1';
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<{ code?: string; message: string } | null>(null);
  useEffect(() => {
    api<{ join: Join }>(`/api/kit/host/sessions/${id}/${observe ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify(observe ? {} : { name: hostLabel }) })
      .then((r) => setJoin(r.join))
      .catch((e) => (e.status === 401 ? router.replace('/host') : setProblem({ code: e.code, message: e.message })));
  }, [id, hostLabel, router, observe]);
  if (problem) return <JoinProblem code={problem.code} message={problem.message} />;
  if (!join) return <p className="muted">Starting…</p>;
  return (
    <>
      <div className="meeting-bar">
        <h1 style={{ fontSize: 24, margin: 0 }}>{observe ? observerCopy?.title ?? 'Observing' : `${hostLabel} view`}</h1>
        <span>{join.demo ? <span className="badge wait">Demo meeting</span> : null} <button className="btn ghost small" onClick={() => router.push('/host')}>Back to dashboard</button></span>
      </div>
      {observe ? <div className="alert" role="status">{join.observerVisible ? observerCopy?.visible : observerCopy?.hint}</div> : null}
      <Meeting join={join} onLeave={() => router.push('/host')} />
    </>
  );
}
