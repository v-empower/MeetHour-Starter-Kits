// The host's side of a session (/host/session/:id): joins as moderator (admits from the lobby, ends the meeting for
// everyone). At /host/session/:id/observe (quality review) a supervisor watches silently instead: the read-only ghost
// toolbar, hidden in live mode, visible in demo mode (the page says so). Both need the host sign-in.
import { useEffect, useState, type ReactNode } from 'react';
import { data, redirect, useLoaderData, useNavigate } from 'react-router';
import type { Route } from './+types/host-session';
import * as pages from '../.server/pages';
import { isHost } from '../.server/host';
import { useCase } from '../.server/kit';
import { api, type ApiError } from '../lib/client';
import { pageMeta } from '../lib/meta';
import type { Join } from '../lib/types';
import Icon from '../components/Icon';
import JoinProblem from '../components/JoinProblem';
import Meeting from '../components/Meeting';

export const meta: Route.MetaFunction = ({ matches, loaderData }) =>
  pageMeta(matches, loaderData?.role === 'observer' ? loaderData.observer?.title ?? 'Observing' : 'Host');

export function loader({ request, params }: Route.LoaderArgs) {
  const observe = new URL(request.url).pathname.endsWith('/observe');
  if (observe && !useCase().observer) throw data(null, { status: 404 });
  if (!isHost(request)) throw redirect('/host');
  return pages.hostSession(params.id, observe ? 'observer' : 'host');
}

export default function HostSession() {
  const page = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const observer = page.role === 'observer';
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<{ code?: string; message: string } | null>(null);
  const back = () => navigate('/host');

  useEffect(() => {
    api<{ join: Join }>(`/api/kit/host/sessions/${page.id}/${observer ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify({ name: observer ? undefined : page.hostLabel }) })
      .then((r) => setJoin(r.join))
      .catch((e: ApiError) => (e.status === 401 ? navigate('/host', { replace: true }) : setProblem({ code: e.code, message: e.message })));
  }, [page.id, page.hostLabel, observer, navigate]);

  let content: ReactNode;
  if (problem) content = <JoinProblem code={problem.code} message={problem.message} />;
  else if (!join) content = <p className="muted">Starting…</p>;
  else {
    const o = page.observer ?? {};
    content = (
      <>
        <div className="meeting-bar">
          {observer ? (
            <div className="observer-head">
              <Icon svg={page.icon} className="pay-tile" hidden />
              <div><h1 style={{ fontSize: 24, margin: 0 }}>{o.title}</h1><p className="muted" style={{ margin: 0 }}>{o.hint}</p></div>
            </div>
          ) : <h1 style={{ fontSize: 24, margin: 0 }}>{`${page.hostLabel} view`}</h1>}
          <span>
            {join.demo ? <span className="badge wait">Demo meeting</span> : null}{' '}
            <button className="btn ghost small" type="button" onClick={back}>Back to dashboard</button>
          </span>
        </div>
        {observer && join.observerVisible ? <div className="alert" role="status">{o.visible}</div> : null}
        <Meeting join={join} onLeave={back} />
      </>
    );
  }
  return <div className="page"><div className="wrap"><div id="visit">{content}</div></div></div>;
}
