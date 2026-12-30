'use client';
// The embedded Meet Hour meeting, with the official React web SDK (meet-hour-react-web-sdk).
import { MeetHourMeeting } from 'meet-hour-react-web-sdk';

export interface Join {
  domain: string; meetingId: string; jwt: string; passcode: string; apiKey: string; displayName: string;
  role: 'host' | 'guest' | 'observer'; demo: boolean; observerVisible?: boolean; expiresAt?: string; apiBase: string; scriptUrl?: string;
  conference?: { toolbar: string[]; config: Record<string, unknown>; featureFlags: Record<string, boolean> };
}

export default function Meeting({ join, onLeave }: { join: Join; onLeave: () => void }) {
  const apiHost = join.apiBase.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return (
    <div className="meeting" data-testid="meeting">
      <MeetHourMeeting
        domain={join.domain}
        apiBaseURL={apiHost}
        apiKey={join.apiKey}
        release={join.scriptUrl?.match(/\/libs\/([^/]+)\//)?.[1]}
        roomName={join.meetingId}
        jwt={join.jwt}
        pcode={join.passcode}
        userInfo={{ displayName: join.displayName, email: '' }}
        // The token already carries the kit's Conference UI / Config Settings; the same values here cover the embed.
        configOverwrite={{ disableInviteFunctions: true, ...(join.conference?.config ?? {}), toolbarButtons: join.conference?.toolbar }}
        interfaceConfigOverwrite={{ DISABLE_TOURS: true, TOOLBAR_BUTTONS: join.conference?.toolbar }}
        getIFrameRef={(node: HTMLDivElement) => { node.style.height = '100%'; node.style.width = '100%'; }}
        onReadyToClose={onLeave}
      />
    </div>
  );
}
