// The embedded Meet Hour meeting, with the official React web SDK (meet-hour-react-web-sdk). The join answer's token
// already carries the kit's Conference UI / Config Settings; the same toolbar and config go into configOverwrite here
// (toolbarButtons: the conference drops interfaceConfigOverwrite.TOOLBAR_BUTTONS from an iframe; sending it too is
// harmless). Loaded in the browser only, when someone joins.
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import type { Join } from '../lib/types';

const MeetHourMeeting = lazy(() => import('meet-hour-react-web-sdk/lib/components').then((m) => ({ default: m.MeetHourMeeting })));

type ExternalApi = { dispose?: () => void };

export default function Meeting({ join, onLeave }: { join: Join; onLeave: () => void }) {
  const api = useRef<ExternalApi | null>(null);
  const apiHost = join.apiBase.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const release = join.scriptUrl.match(/\/libs\/([^/]+)\//)?.[1];
  const configOverwrite = useMemo(() => ({ disableInviteFunctions: true, ...join.conference.config, toolbarButtons: join.conference.toolbar }), [join]);
  const interfaceConfigOverwrite = useMemo(() => ({ DISABLE_TOURS: true, TOOLBAR_BUTTONS: join.conference.toolbar }), [join]);
  const userInfo = useMemo(() => ({ displayName: join.displayName, email: '' }), [join]);
  // Close the meeting when the page moves on.
  useEffect(() => () => { try { api.current?.dispose?.(); } catch { /* already closed */ } }, []);
  return (
    <div className="meeting" data-testid="meeting">
      <Suspense fallback={null}>
        <MeetHourMeeting
          domain={join.domain}
          apiBaseURL={apiHost}
          apiKey={join.apiKey}
          release={release}
          roomName={join.meetingId}
          jwt={join.jwt}
          pcode={join.passcode}
          userInfo={userInfo}
          configOverwrite={configOverwrite}
          interfaceConfigOverwrite={interfaceConfigOverwrite}
          onApiReady={(ready) => { api.current = ready as ExternalApi; }}
          getIFrameRef={(node) => {
            node.style.height = '100%';
            node.style.width = '100%';
            // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
            const frame = node.querySelector('iframe');
            if (frame) frame.style.display = 'block';
          }}
          onReadyToClose={onLeave}
        />
      </Suspense>
    </div>
  );
}
