// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Checks every 4 seconds while it is on screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from '../../nav';
import { useKit } from '../../kit-context';
import { errorMessage, isUnreachable, KitApiError, type Booking, type Session } from '../../api';
import { waitingModel } from '../../screens';
import { forgetBooking, getBookingToken } from '../../storage';
import { usePolling } from '../../hooks';
import { LoadProblem } from '../../components/problems';
import { Alert, Badge, Body, Button, Card, H1, H2, KeyValue, Loading, Muted, Pulse, Screen } from '../../components/ui';

interface Data { booking: Booking; session: Session }

export default function Waiting() {
  const { id, t: tokenParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const { useCase: u, api, payments, mode } = useKit();
  const [token, setToken] = useState<string | null | undefined>(tokenParam || undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const opened = useRef(false);

  useEffect(() => {
    if (!tokenParam) getBookingToken(String(id)).then((saved) => setToken(saved));
  }, [id, tokenParam]);

  const openMeeting = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    router.replace({ pathname: '/visit/[id]', params: { id: String(id), ...(token ? { t: token } : {}) } });
  }, [id, token]);

  const refresh = useCallback(async () => {
    if (token === undefined) return;
    try {
      const d = await api.booking(String(id), token);
      setData(d);
      setError(null);
      // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
      if (waitingModel(u, d.booking, d.session, payments).autoOpen) openMeeting();
    } catch (e) {
      setError(e);
      if (e instanceof KitApiError && e.status === 404) forgetBooking(String(id));
    }
  }, [api, id, token, u, payments, openMeeting]);

  usePolling(refresh, 4000, token !== undefined);

  async function checkin() {
    setActionError('');
    setBusy(true);
    try {
      await api.checkin(String(id), token);
      await refresh();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (token === null) {
    return (
      <Screen>
        <Card>
          <H2>This {u.session.noun} is not on this device</H2>
          <Muted>Book again, or open the {u.session.noun} on the device you booked it with.</Muted>
          <Button title="Back to home" variant="ghost" onPress={() => router.dismissTo('/')} />
        </Card>
      </Screen>
    );
  }
  if (error && !data) {
    if (error instanceof KitApiError && error.status === 404) {
      return (
        <Screen>
          <Card>
            <H2>This booking was not found</H2>
            <Muted>It may have been removed on the kit server. You can book again.</Muted>
            <Button title="Back to home" variant="ghost" onPress={() => router.dismissTo('/')} />
          </Card>
        </Screen>
      );
    }
    return <Screen><LoadProblem error={error} onRetry={refresh} /></Screen>;
  }
  if (!data) return <Screen><Loading text="Loading…" /></Screen>;

  const m = waitingModel(u, data.booking, data.session, payments, mode);
  const payNow = () => router.push({ pathname: '/pay/[id]', params: { id: String(id), ...(token ? { t: token } : {}) } });
  const onPress = m.action === 'pay' ? payNow : m.action === 'checkin' ? checkin : openMeeting;
  return (
    <Screen>
      {error && isUnreachable(error) ? <Alert tone="error">The kit server stopped answering. Still trying…</Alert> : null}
      <Card style={{ gap: 12 }}>
        <View accessibilityLiveRegion="polite" style={{ gap: 12 }}>
          <H1>{m.title}</H1>
          {m.pulse ? <Pulse /> : null}
          <Muted>{m.text}</Muted>
          {m.live ? <Badge tone="live">Live now</Badge> : null}
          {m.badge ? <Badge tone="wait">{m.badge}</Badge> : null}
          {m.button ? (
            <Button title={m.button} icon={m.action === 'pay' ? 'credit-card' : undefined} onPress={onPress} busy={m.action === 'checkin' && busy} />
          ) : null}
          {m.testNotice ? <Muted style={{ fontSize: 14 }}>{m.testNotice}</Muted> : null}
          {m.demoNote ? <Alert>{m.demoNote}</Alert> : null}
          {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        </View>
      </Card>
      <Card>
        <H2>{data.session.title}</H2>
        <KeyValue rows={m.rows} />
        {m.tips.length ? (
          <View style={{ gap: 4, marginTop: 6 }}>
            {m.tips.map((tip) => <Body key={tip} style={{ fontSize: 15 }}>•  {tip}</Body>)}
          </View>
        ) : null}
        <Muted style={{ fontSize: 14 }}>This {u.session.noun} is saved on this device: open it again from the home screen.</Muted>
      </Card>
    </Screen>
  );
}
