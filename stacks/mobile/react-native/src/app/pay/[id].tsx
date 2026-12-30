// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when it comes back to the front. Once paid, on to
// the waiting room, where the person joins.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';
import { router, useLocalSearchParams } from '../../nav';
import { useKit } from '../../kit-context';
import { errorMessage, KitApiError, type Booking, type Session } from '../../api';
import { formatTime } from '../../fill';
import { bookingPrice, formatMoney, isPaid, isTestPayments, payCopy, payLabel, payOutcome } from '../../features';
import { getBookingToken } from '../../storage';
import { useMounted } from '../../hooks';
import { LoadProblem } from '../../components/problems';
import { Alert, Badge, Button, Card, H2, KeyValue, Loading, Muted, Screen } from '../../components/ui';

interface Data { booking: Booking; session: Session }

export default function Pay() {
  const { id, t: tokenParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const { api, useCase: u, payments, t } = useKit();
  const copy = payCopy(u);
  const mounted = useMounted();
  const [token, setToken] = useState<string | null | undefined>(tokenParam || undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  // Stripe Checkout is open in the browser: ask for the booking again when the app is back in front.
  const away = useRef(false);
  const [awaiting, setAwaiting] = useState(false);

  useEffect(() => {
    if (!tokenParam) getBookingToken(String(id)).then((saved) => setToken(saved));
  }, [id, tokenParam]);

  const refresh = useCallback(async () => {
    if (token === undefined) return;
    try {
      const d = await api.booking(String(id), token);
      if (!mounted.current) return;
      setData(d);
      setError(null);
      if (isPaid(d.booking)) {
        away.current = false;
        setAwaiting(false);
        setNote('');
      }
    } catch (e) {
      if (mounted.current) setError(e);
    }
  }, [api, id, token, mounted]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && away.current) refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const goOn = () => router.replace({ pathname: '/waiting/[id]', params: { id: String(id), ...(token ? { t: token } : {}) } });

  async function pay() {
    setActionError('');
    setNote('');
    setBusy(true);
    try {
      const r = await api.pay(String(id), token);
      const out = payOutcome(r);
      if (mounted.current) setData((d) => (d ? { ...d, booking: out.value } : d));
      if (out.kind === 'checkout') {
        setNote(copy.redirect);
        away.current = true;
        setAwaiting(true);
        await Linking.openURL(out.url);
        if (mounted.current) setNote(copy.back);
      }
    } catch (e) {
      if (!mounted.current) return;
      setActionError(errorMessage(e));
      // Nothing to pay after all (paid elsewhere, or the kit stopped taking payments): show the fresh booking.
      if (e instanceof KitApiError && e.code === 'no_payment') refresh();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function check() {
    setChecking(true);
    await refresh();
    if (mounted.current) setChecking(false);
  }

  if (token === null) {
    return (
      <Screen>
        <Card>
          <H2>This {u.session.noun} is not on this device</H2>
          <Muted>Open it on the device you booked it with, or book again.</Muted>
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

  const { booking, session } = data;
  const price = bookingPrice(booking, payments);
  const paid = isPaid(booking) || booking.paymentStatus === 'none';
  const test = isTestPayments(payments);
  return (
    <Screen>
      <Card style={{ gap: 12 }}>
        <View accessibilityLiveRegion="polite" style={{ gap: 12 }}>
          <H2>{session.title}</H2>
          <Muted>{formatTime(session.startsAt)} · {session.durationMin} min</Muted>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            {price ? (
              <Text accessibilityLabel={`${payments?.label ? `${payments.label}: ` : ''}${formatMoney(price.amount, price.currency)}`} style={{ color: t.text, fontSize: 30, fontWeight: '800' }}>
                {formatMoney(price.amount, price.currency)}
              </Text>
            ) : null}
            {payments?.label ? <Muted>{payments.label}</Muted> : null}
            <Badge tone={paid ? 'live' : 'wait'}>{paid ? copy.paid : copy.unpaid}</Badge>
          </View>
          {paid ? (
            <Button title="Continue" iconRight="arrow-right" onPress={goOn} />
          ) : (
            <>
              <Muted>{copy.required}</Muted>
              <Button testID="pay" title={payLabel(copy, price)} icon="credit-card" onPress={pay} busy={busy} />
            </>
          )}
          {test ? <Alert>{copy.test}</Alert> : null}
          {note ? <Alert>{note}</Alert> : null}
          {!paid && awaiting ? <Button title="Refresh" variant="ghost" icon="refresh-cw" onPress={check} busy={checking} /> : null}
          {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        </View>
      </Card>
      <Card>
        <KeyValue rows={[
          ['Name', booking.name],
          ...(booking.email ? [['E-mail', booking.email] as [string, string]] : []),
        ]} />
        <Muted style={{ fontSize: 14 }}>Your place is held while you pay. This {u.session.noun} is saved on this device.</Muted>
      </Card>
    </Screen>
  );
}
