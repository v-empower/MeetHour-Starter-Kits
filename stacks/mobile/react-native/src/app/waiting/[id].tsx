// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Checks every 4 seconds while it is on screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from '../../nav';
import { useKit } from '../../kit-context';
import { errorMessage, isUnreachable, KitApiError, type Booking, type Session } from '../../api';
import { formatTime } from '../../fill';
import { bookingPrice, formatMoney, isTestPayments, needsPayment, payCopy, payLabel } from '../../features';
import { forgetBooking, getBookingToken } from '../../storage';
import { usePolling } from '../../hooks';
import { LoadProblem } from '../../components/problems';
import { Alert, Badge, Body, Button, Card, H1, H2, KeyValue, Loading, Muted, Pulse, Screen } from '../../components/ui';

interface Data { booking: Booking; session: Session }

export default function Waiting() {
  const { id, t: tokenParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const { useCase: u, f, api, payments } = useKit();
  const copy = u.copy.waiting;
  const pay = payCopy(u);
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
      // Admitted: straight in (once paid). Already joined once (back from the meeting): offer the button instead.
      if (u.admit && d.booking.status === 'admitted' && !needsPayment(d.booking)) openMeeting();
    } catch (e) {
      setError(e);
      if (e instanceof KitApiError && e.status === 404) forgetBooking(String(id));
    }
  }, [api, id, token, u.admit, openMeeting]);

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

  const fill = (s: string | undefined) => f(s, { time: data ? formatTime(data.session.startsAt) : '', title: data?.session.title ?? '' });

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

  const status = data.booking.status;
  const waiting = status === 'waiting';
  const admitted = ['admitted', 'joined'].includes(status);
  const unpaid = needsPayment(data.booking);
  const price = bookingPrice(data.booking, payments);
  const payNow = () => router.push({ pathname: '/pay/[id]', params: { id: String(id), ...(token ? { t: token } : {}) } });
  const paymentRow: [string, string][] = data.booking.paymentStatus === 'paid' || unpaid
    ? [[pay.title, `${price ? `${formatMoney(price.amount, price.currency)} · ` : ''}${unpaid ? pay.unpaid : pay.paid}`]]
    : [];
  return (
    <Screen>
      {error && isUnreachable(error) ? <Alert tone="error">The kit server stopped answering. Still trying…</Alert> : null}
      {unpaid ? (
        // Paid bookings: joining waits for the payment (the kit API answers 402 payment_required until then).
        <Card style={{ gap: 12 }}>
          <View accessibilityLiveRegion="polite" style={{ gap: 12 }}>
            <H1>{fill(u.copy.book.done)}</H1>
            <Muted>{pay.required}</Muted>
            <Badge tone="wait">{pay.unpaid}</Badge>
            <Button title={payLabel(pay, price)} icon="credit-card" onPress={payNow} />
            {isTestPayments(payments) ? <Muted style={{ fontSize: 14 }}>{pay.test}</Muted> : null}
          </View>
        </Card>
      ) : (
        <Card style={{ gap: 12 }}>
          <View accessibilityLiveRegion="polite" style={{ gap: 12 }}>
            {u.admit ? (
              <>
                <H1>{fill(copy.title as string)}</H1>
                {waiting ? <Pulse /> : null}
                <Muted>{admitted ? (status === 'joined' ? `You joined this ${u.session.noun} earlier.` : fill(copy.admitted as string)) : waiting ? fill(copy.text as string) : fill(u.copy.book.doneText)}</Muted>
                {admitted ? (
                  <Button title={status === 'joined' ? 'Join again' : fill(copy.admitted as string)} onPress={openMeeting} />
                ) : waiting ? (
                  <Badge tone="wait">{fill(copy.title as string)}</Badge>
                ) : (
                  <Button title={fill(copy.checkin as string)} onPress={checkin} busy={busy} />
                )}
              </>
            ) : (
              <>
                <H1>{fill(u.copy.book.done)}</H1>
                <Muted>{fill(u.copy.book.doneText)}</Muted>
                {data.session.status === 'live' ? <Badge tone="live">Live now</Badge> : null}
                <Button title={fill(copy.checkin as string)} onPress={openMeeting} />
              </>
            )}
            {actionError ? <Alert tone="error">{actionError}</Alert> : null}
          </View>
        </Card>
      )}
      <Card>
        <H2>{data.session.title}</H2>
        <KeyValue rows={[
          ['When', formatTime(data.session.startsAt)],
          ['Length', `${data.session.durationMin} min`],
          ['Name', data.booking.name],
          ...paymentRow,
        ]} />
        {Array.isArray(copy.tips) && copy.tips.length ? (
          <View style={{ gap: 4, marginTop: 6 }}>
            {copy.tips.map((tip) => <Body key={tip} style={{ fontSize: 15 }}>•  {tip}</Body>)}
          </View>
        ) : null}
        <Muted style={{ fontSize: 14 }}>This {u.session.noun} is saved on this device: open it again from the home screen.</Muted>
      </Card>
    </Screen>
  );
}
