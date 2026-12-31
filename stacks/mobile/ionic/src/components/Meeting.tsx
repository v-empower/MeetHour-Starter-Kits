// The meeting screen. There is no Meet Hour Capacitor plugin, so the meeting itself runs in the in-app browser
// (src/lib/native.ts openMeeting): this screen sits under it with the meeting's title, the demo end time, a notice (the
// silent observer's), the shop for use cases that sell, and Rejoin / Leave for when the person closes the browser.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { KitApiError, type Join } from '../lib/api';
import { meetingModel, type MeetingModel } from '../lib/screens';
import { closeMeeting, onMeetingClosed, openMeeting } from '../lib/native';
import { useMounted } from '../hooks';
import { Alert, Badge, Button, Card, Muted } from './ui';

export type MeetingState = 'ready' | 'open' | 'closed';

export interface MeetingViewProps {
  title: string; state: MeetingState; meeting: MeetingModel; notice?: string | null; shop?: ReactNode;
  labels: { open: string; reopen: string; leave: string; opened: string; closed: string };
  onOpen?: () => void; onLeave?: () => void;
}

export function MeetingView({ title, state, meeting, notice, shop, labels, onOpen, onLeave }: MeetingViewProps) {
  return (
    <div className="kit-stack" data-testid="meeting">
      <Card className="kit-meeting">
        <div className="kit-stack" aria-live="polite" aria-label={title}>
          <div className="kit-badges">
            <Badge tone={state === 'open' ? 'live' : 'neutral'}>{state === 'open' ? 'In the meeting' : state === 'closed' ? 'Meeting closed' : 'Ready'}</Badge>
            {meeting.endsAt ? <Badge tone="wait">{meeting.endsAt}</Badge> : null}
          </div>
          {notice ? <Alert>{notice}</Alert> : null}
          <Muted>{state === 'open' ? labels.opened : state === 'closed' ? labels.closed : `The meeting opens on ${meeting.host} in the in-app browser.`}</Muted>
          <Button
            title={state === 'closed' ? labels.reopen : labels.open}
            iconName="video"
            onClick={onOpen}
            testId="meeting-open"
          />
          <Button title={labels.leave} variant="danger" onClick={onLeave} testId="meeting-leave" />
          <Muted small>The meeting runs on {meeting.host} in the in-app browser, which asks for the camera and microphone.</Muted>
        </div>
      </Card>
      {shop}
    </div>
  );
}

/**
 * Asks the kit server for a join answer and opens it in the in-app browser (at once, or when the person taps Open:
 * the silent observer reads the notice first). Rejoin asks for a fresh answer (a new token) and opens it again.
 * `handle` takes the errors a screen deals with itself (not admitted: the waiting room; not paid: the payment step).
 */
export function useMeeting({ fetchJoin, observer = false, autoOpen, toolbarColor, handle }: {
  fetchJoin: () => Promise<Join>; observer?: boolean; autoOpen: boolean; toolbarColor?: string; handle?: (e: KitApiError) => boolean;
}) {
  const mounted = useMounted();
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<KitApiError | null>(null);
  const [state, setState] = useState<MeetingState>('ready');
  const latest = useRef({ fetchJoin, handle, toolbarColor });
  latest.current = { fetchJoin, handle, toolbarColor };

  const open = useCallback(async (j: Join) => {
    setState('open');
    try {
      await openMeeting(meetingModel(j, { observer }).link, latest.current.toolbarColor);
    } catch (e) {
      if (!mounted.current) return;
      setState('closed');
      setProblem(new KitApiError(`The in-app browser could not open the meeting: ${(e as Error)?.message ?? e}`, 'browser', 0, ''));
    }
  }, [observer, mounted]);

  const load = useCallback(async (thenOpen: boolean) => {
    setProblem(null);
    try {
      const j = await latest.current.fetchJoin();
      if (!mounted.current) return;
      setJoin(j);
      if (thenOpen) await open(j);
    } catch (e) {
      if (!mounted.current) return;
      const err = e instanceof KitApiError ? e : new KitApiError(String(e), 'unknown', 0, '');
      if (!latest.current.handle?.(err)) setProblem(err);
    }
  }, [open, mounted]);

  useEffect(() => onMeetingClosed(() => {
    if (mounted.current) setState((s) => (s === 'open' ? 'closed' : s));
  }), [mounted]);

  useEffect(() => {
    load(autoOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    join, problem, state,
    /** Open (first time) or rejoin with a fresh token. */
    openNow: () => (join && state === 'ready' ? open(join) : load(true)),
    retry: () => load(autoOpen),
    leave: () => closeMeeting(),
  };
}
