// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when it comes back to the front. Once paid, on to
// the waiting room, where the person joins.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { errorMessage, KitApiError, type Booking, type Session } from '../lib/api';
import { formatTime } from '../lib/fill';
import { isPaid, payOutcome } from '../lib/features';
import { payModel, type PayModel } from '../lib/screens';
import { getBookingToken } from '../lib/storage';
import { onAppState, openSystemBrowser } from '../lib/native';
import { useMounted } from '../hooks';
import { Screen } from '../components/Screen';
import { LoadProblem } from '../components/problems';
import { Alert, Badge, Button, Card, H2, KeyValue, Loading, Muted } from '../components/ui';

export interface PayViewProps {
  m: PayModel; booking: Booking; session: Session; noun: string; busy?: boolean; checking?: boolean; awaiting?: boolean;
  note?: string; actionError?: string; onPay?: () => void; onContinue?: () => void; onRefresh?: () => void;
}

export function PayView({ m, booking, session, noun, busy, checking, awaiting, note, actionError, onPay, onContinue, onRefresh }: PayViewProps) {
  return (
    <div className="kit-stack" data-testid="pay">
      <Card>
        <div className="kit-stack" aria-live="polite">
          <H2>{session.title}</H2>
          <Muted>{formatTime(session.startsAt)} · {session.durationMin} min</Muted>
          <div className="kit-amount-row">
            {m.amount ? <span className="kit-amount" aria-label={`${m.label ? `${m.label}: ` : ''}${m.amount}`}>{m.amount}</span> : null}
            {m.label ? <Muted>{m.label}</Muted> : null}
            <Badge tone={m.paid ? 'live' : 'wait'}>{m.status}</Badge>
          </div>
          {m.paid ? (
            <Button title="Continue" iconEnd="arrow-right" onClick={onContinue} testId="pay-continue" />
          ) : (
            <>
              <Muted>{m.required}</Muted>
              <Button testId="pay" title={m.button} iconName="credit-card" onClick={onPay} busy={busy} />
            </>
          )}
          {m.testNotice ? <Alert>{m.testNotice}</Alert> : null}
          {note ? <Alert>{note}</Alert> : null}
          {!m.paid && awaiting ? <Button title="Refresh" variant="ghost" iconName="refresh-cw" onClick={onRefresh} busy={checking} /> : null}
          {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        </div>
      </Card>
      <Card>
        <KeyValue rows={[['Name', booking.name], ...(booking.email ? [['E-mail', booking.email] as [string, string]] : [])]} />
        <Muted small>Your place is held while you pay. This {noun} is saved on this device.</Muted>
        {m.demoNote ? <Muted small>{m.demoNote}</Muted> : null}
      </Card>
    </div>
  );
}

interface Data { booking: Booking; session: Session }

export default function Pay() {
  const { id } = useParams<{ id: string }>();
  const { api, useCase: u, payments, mode, apiBase } = useKit();
  const nav = useNav();
  const mounted = useMounted();
  const [token, setToken] = useState<string | null | undefined>(undefined);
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
    getBookingToken(id).then((saved) => setToken(saved));
  }, [id]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const d = await api.booking(id, token);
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

  useEffect(() => onAppState(() => {
    if (away.current) refresh();
  }), [refresh]);

  async function pay() {
    setActionError('');
    setNote('');
    setBusy(true);
    try {
      const r = await api.pay(id, token);
      const out = payOutcome(r);
      if (mounted.current) setData((d) => (d ? { ...d, booking: out.value } : d));
      if (out.kind === 'checkout') {
        const copy = payModel(u, out.value, payments);
        setNote(copy.redirect);
        away.current = true;
        setAwaiting(true);
        await openSystemBrowser(out.url);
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

  const title = payModel(u, { paymentStatus: 'unpaid' } as Booking, payments).title;
  if (token === null) {
    return (
      <Screen title={title} back="/">
        <Card>
          <H2>This {u.session.noun} is not on this device</H2>
          <Muted>Open it on the device you booked it with, or book again.</Muted>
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

  return (
    <Screen title={title} back="/">
      <PayView
        m={payModel(u, data.booking, payments, mode)}
        booking={data.booking}
        session={data.session}
        noun={u.session.noun}
        busy={busy}
        checking={checking}
        awaiting={awaiting}
        note={note}
        actionError={actionError}
        onPay={pay}
        onContinue={() => nav.replace(`/waiting/${encodeURIComponent(id)}`)}
        onRefresh={async () => {
          setChecking(true);
          await refresh();
          if (mounted.current) setChecking(false);
        }}
      />
    </Screen>
  );
}
