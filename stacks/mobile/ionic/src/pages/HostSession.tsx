// The host's side of a session: joins as moderator (admits from the lobby, can end the meeting for everyone), or, with
// ?observe=1 (quality review), as the silent observer: POST /host/sessions/{id}/observe, the token's read-only (ghost)
// toolbar, microphone and camera off. In demo mode the observer is visible (join.observerVisible) and the screen says
// so before the meeting opens.
import { useLocation, useParams } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { isHostAuth, type Join } from '../lib/api';
import { meetingModel, observeModel, visitModel } from '../lib/screens';
import { observerCopy } from '../lib/features';
import { MeetingView, useMeeting } from '../components/Meeting';
import { JoinProblem } from '../components/problems';
import { Screen } from '../components/Screen';
import { Loading } from '../components/ui';

export default function HostSession() {
  const { id } = useParams<{ id: string }>();
  const observe = new URLSearchParams(useLocation().search).get('observe');
  const observing = observe === '1' || observe === 'true';
  const { api, hostCode, useCase: u, signOut, t, payments, apiBase } = useKit();
  const nav = useNav();
  const v = visitModel(u, payments);

  const meeting = useMeeting({
    observer: observing,
    // The silent observer reads the notice first; the host goes straight in.
    autoOpen: !observing,
    toolbarColor: t.primary,
    fetchJoin: async (): Promise<Join> => {
      if (!hostCode) throw new Error('Please sign in on the dashboard first.');
      // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
      return (observing ? await api.host.observe(hostCode, id) : await api.host.join(hostCode, id, u.hostLabel)).join;
    },
    handle: (err) => {
      if (isHostAuth(err)) {
        signOut().then(() => nav.backTo('/host'));
        return true;
      }
      return false;
    },
  });

  const leave = async () => {
    await meeting.leave();
    nav.replace('/ended?who=host');
  };

  const obs = observing && meeting.join ? observeModel(u, meeting.join) : null;
  const title = observing ? observerCopy(u).title : `${u.hostLabel} view`;
  return (
    <Screen title={title} back="/host">
      {meeting.problem ? (
        <JoinProblem error={meeting.problem} useCase={u} apiBase={apiBase} onRetry={meeting.retry} onBack={() => nav.backTo('/host')} backLabel="Back to the dashboard" />
      ) : !meeting.join ? (
        <Loading text={observing ? `${observerCopy(u).title}…` : 'Starting…'} />
      ) : (
        <MeetingView
          title={title}
          state={meeting.state}
          meeting={obs ? obs.meeting : meetingModel(meeting.join)}
          notice={obs?.notice}
          labels={{ ...v, open: obs ? obs.open : v.open, leave: 'Leave' }}
          onOpen={meeting.openNow}
          onLeave={leave}
        />
      )}
    </Screen>
  );
}
