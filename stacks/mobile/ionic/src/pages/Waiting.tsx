// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Checks every 4 seconds while it is in front.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { errorMessage, isUnreachable, KitApiError, type Booking, type Session } from '../lib/api';
import { waitingModel, type WaitingModel } from '../lib/screens';
import { forgetBooking, getBookingToken } from '../lib/storage';
import { usePolling } from '../hooks';
import { Screen } from '../components/Screen';
import { LoadProblem } from '../components/problems';
import { Alert, Badge, Body, Button, Card, H1, H2, KeyValue, Loading, Muted } from '../components/ui';

export interface WaitingViewProps {
  m: WaitingModel; session: Session; noun: string; busy?: boolean; actionError?: string; unreachable?: boolean; onAction?: () => void;
}

export function WaitingView({ m, session, noun, busy, actionError, unreachable, onAction }: WaitingViewProps) {
  return (
    <div className="kit-stack" data-testid="waiting">
      {unreachable ? <Alert tone="error">The kit server stopped answering. Still trying…</Alert> : null}
      <Card>
        <div className="kit-stack" aria-live="polite">
          <H1>{m.title}</H1>
          {m.pulse ? <span className="kit-pulse" aria-hidden="true" /> : null}
          <Muted>{m.text}</Muted>
          <div className="kit-badges">
            {m.live ? <Badge tone="live">Live now</Badge> : null}
            {m.badge ? <Badge tone="wait">{m.badge}</Badge> : null}
          </div>
          {m.button ? (
            <Button title={m.button} iconName={m.action === 'pay' ? 'credit-card' : m.action === 'open' ? 'video' : undefined} onClick={onAction}
              busy={m.action === 'checkin' && busy} testId={`waiting-${m.action}`} />
          ) : null}
          {m.testNotice ? <Muted small>{m.testNotice}</Muted> : null}
          {m.demoNote ? <Alert>{m.demoNote}</Alert> : null}
          {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        </div>
      </Card>
      <Card>
        <H2>{session.title}</H2>
        <KeyValue rows={m.rows} />
        {m.tips.length ? <ul className="kit-tips">{m.tips.map((tip) => <li key={tip}><Body>{tip}</Body></li>)}</ul> : null}
        <Muted small>This {noun} is saved on this device: open it again from the home screen.</Muted>
      </Card>
    </div>
  );
}

interface Data { booking: Booking; session: Session }

export default function Waiting() {
  const { id } = useParams<{ id: string }>();
  const { useCase: u, api, payments, mode, apiBase, f } = useKit();
  const nav = useNav();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const opened = useRef(false);

  useEffect(() => {
    getBookingToken(id).then((saved) => setToken(saved));
  }, [id]);

  const openMeeting = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    nav.replace(`/visit/${encodeURIComponent(id)}`);
  }, [id, nav]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const d = await api.booking(id, token);
      setData(d);
      setError(null);
      // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
      if (waitingModel(u, d.booking, d.session, payments).autoOpen) openMeeting();
    } catch (e) {
      setError(e);
      if (e instanceof KitApiError && e.status === 404) forgetBooking(id);
    }
  }, [api, id, token, u, payments, openMeeting]);

  usePolling(refresh, 4000, Boolean(token));

  async function checkin() {
    setActionError('');
    setBusy(true);
    try {
      await api.checkin(id, token);
      await refresh();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const title = f('Your {noun}');
  if (token === null) {
    return (
      <Screen title={title} back="/">
        <Card>
          <H2>This {u.session.noun} is not on this device</H2>
          <Muted>Book again, or open the {u.session.noun} on the device you booked it with.</Muted>
          <Button title="Back to home" variant="ghost" onClick={() => nav.backTo('/')} />
        </Card>
      </Screen>
    );
  }
  if (error && !data) {
    return (
      <Screen title={title} back="/">
        {error instanceof KitApiError && error.status === 404 ? (
          <Card>
            <H2>This booking was not found</H2>
            <Muted>It may have been removed on the kit server. You can book again.</Muted>
            <Button title="Back to home" variant="ghost" onClick={() => nav.backTo('/')} />
          </Card>
        ) : <LoadProblem error={error} apiBase={apiBase} onRetry={refresh} />}
      </Screen>
    );
  }
  if (!data) return <Screen title={title} back="/"><Loading /></Screen>;

  const m = waitingModel(u, data.booking, data.session, payments, mode);
  const onAction = m.action === 'pay' ? () => nav.push(`/pay/${encodeURIComponent(id)}`) : m.action === 'checkin' ? checkin : () => {
    opened.current = false;
    openMeeting();
  };
  return (
    <Screen title={title} back="/">
      <WaitingView m={m} session={data.session} noun={u.session.noun} busy={busy} actionError={actionError}
        unreachable={Boolean(error && isUnreachable(error))} onAction={onAction} />
    </Screen>
  );
}
