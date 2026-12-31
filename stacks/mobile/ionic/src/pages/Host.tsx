// Host dashboard: sign in with the host code (sent as X-Host-Code, kept on the device), see who is waiting and admit
// them, start a session as host (moderator), watch one silently (quality review), add sessions (classes, webinars), see
// orders (use cases that sell) and who has paid (paid bookings), and open contacts, recordings and webhooks. Live mode
// marks the sessions whose Meet Hour meeting is scheduled. Refreshes every 5 seconds while it is in front.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { errorMessage, isHostAuth, isUnreachable, type Order, type Overview } from '../lib/api';
import { formatTime, nextDays, ymd } from '../lib/fill';
import { formatMoney } from '../lib/features';
import type { UseCase } from '../lib/kit';
import { hostModel, type HostModel } from '../lib/screens';
import { usePolling } from '../hooks';
import { Screen } from '../components/Screen';
import { LoadProblem, ServerUnreachable } from '../components/problems';
import { Alert, Badge, Button, Card, Chip, Field, H1, H2, ListRow, Loading, Muted, Stepper } from '../components/ui';

export interface HostViewProps {
  m: HostModel; data: Overview; u: UseCase; apiBase: string; note?: string; actionError?: string; unreachable?: boolean;
  newSession?: ReactNode;
  onAdmit?: (bookingId: string, name: string) => void; onStart?: (sessionId: string) => void; onObserve?: (sessionId: string) => void;
  onMore?: (kind: 'contacts' | 'recordings' | 'webhooks') => void;
}

export function HostView({ m, data, u, apiBase, note, actionError, unreachable, newSession, onAdmit, onStart, onObserve, onMore }: HostViewProps) {
  const observeButton = (sessionId: string) => (m.observe ? (
    <Button small variant="secondary" iconName="eye" title={m.observe.button} label={`${m.observe.button}: ${m.observe.hint}`} onClick={() => onObserve?.(sessionId)} testId={`observe-${sessionId}`} />
  ) : null);
  return (
    <div className="kit-stack" data-testid="host">
      {/* The screen title is in the header (the use case's dashboard title). */}
      {m.planBadge ? <div><Badge tone="wait">{m.planBadge}</Badge></div> : null}
      <Muted>{data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</Muted>
      {m.observe ? <Muted small>{m.observe.button}: {m.observe.hint}</Muted> : null}
      {unreachable ? <Alert tone="error">The kit server stopped answering. Still trying…</Alert> : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}
      {note ? <Alert>{note}</Alert> : null}

      {m.showWaiting(data.waiting.length) ? (
        <Card testId="host-waiting">
          <div className="kit-title-row"><H2>{m.waitingTitle}</H2><Badge tone="wait">{data.waiting.length}</Badge></div>
          {data.waiting.length === 0 ? <Muted>Nobody is waiting.</Muted> : data.waiting.map(({ booking, session }) => (
            <ListRow key={booking.id} title={booking.name} subtitle={`${session.title} · ${formatTime(session.startsAt)}${booking.notes ? ` · ${booking.notes}` : ''}`}>
              <Button small title={m.admit} onClick={() => onAdmit?.(booking.id, booking.name)} testId={`admit-${booking.id}`} />
              <Button small variant="ghost" title={m.join} onClick={() => onStart?.(session.id)} />
              {observeButton(session.id)}
            </ListRow>
          ))}
        </Card>
      ) : null}

      <Card testId="host-upcoming">
        <H2>{m.upcomingTitle}</H2>
        {data.upcoming.length === 0 ? <Muted>{m.empty}</Muted> : data.upcoming.map(({ session, bookings }) => (
          <ListRow
            key={session.id}
            title={session.title}
            subtitle={`${formatTime(session.startsAt)} · ${session.durationMin} min · ${bookings.length ? bookings.map(m.guestLine).join(', ') : `No ${u.guestLabel.toLowerCase()}s yet`}`}
          >
            {session.status === 'live' ? <Badge tone="live">Live</Badge> : null}
            {m.scheduled(session) ? <Badge>{m.scheduled(session)}</Badge> : null}
            <Button small title={m.join} onClick={() => onStart?.(session.id)} testId={`start-${session.id}`} />
            {observeButton(session.id)}
          </ListRow>
        ))}
      </Card>

      {m.orders ? <Orders orders={data.orders ?? []} copy={m.orders} /> : null}

      {m.canAdd ? newSession : (
        <Card tone="surface">
          <H2>Share your booking page</H2>
          <Muted>{u.guestLabel}s book in this app or on the web page (/book). You see them here as soon as they book{u.admit ? ' or check in' : ''}.</Muted>
        </Card>
      )}

      <Card>
        <H2>More</H2>
        <ListRow title="Contacts" subtitle="Your Meet Hour contacts" onClick={() => onMore?.('contacts')} />
        {u.pages.includes('recordings') ? <ListRow title="Recordings" subtitle="Recorded meetings" onClick={() => onMore?.('recordings')} /> : null}
        <ListRow title="Webhooks" subtitle={data.events.length ? `${data.events.length} recent events` : 'No events yet'} onClick={() => onMore?.('webhooks')} />
        <Muted small>Meeting settings (toolbar, colours, joining, video) are on the web dashboard: {apiBase}/host</Muted>
      </Card>
      <Muted small>Signed in on this device. Kit server: {apiBase}</Muted>
    </div>
  );
}

/** The latest orders (live shopping) or gifts (fundraising). */
function Orders({ orders, copy }: { orders: Order[]; copy: NonNullable<HostModel['orders']> }) {
  const paid = orders.filter((o) => o.status === 'paid');
  const currency = paid[0]?.currency;
  const sum = paid.filter((o) => o.currency === currency).reduce((n, o) => n + o.amount, 0);
  return (
    <Card testId="host-orders">
      <div className="kit-title-row">
        <H2>{copy.title}</H2>
        <Badge>{orders.length}</Badge>
        {currency && sum ? <Badge tone="live">{`${copy.paid} ${formatMoney(sum, currency)}`}</Badge> : null}
      </div>
      {orders.length === 0 ? <Muted>{copy.empty}</Muted> : orders.map((o) => (
        <ListRow key={o.id} title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`} subtitle={`${o.buyerName} · ${o.buyerEmail} · ${formatTime(o.createdAt)}`}>
          <span className="kit-price">{formatMoney(o.amount, o.currency)}</span>
          <Badge tone={o.status === 'paid' ? 'live' : 'wait'}>{o.status === 'paid' ? copy.paid : copy.unpaid}</Badge>
        </ListRow>
      ))}
    </Card>
  );
}

/** Add a class or webinar: title, day, time, length and seats. */
function NewSession({ code, onAdded }: { code: string; onAdded: (title: string) => void }) {
  const { api, useCase: u } = useKit();
  const days = useMemo(() => nextDays(14), []);
  const nextHour = new Date().getHours() + 1;
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(ymd(days[nextHour >= 21 ? 1 : 0]));
  const [minutes, setMinutes] = useState(Math.min(Math.max(nextHour, 8), 20) * 60);
  const [duration, setDuration] = useState(u.session.durationMin);
  const [seats, setSeats] = useState(String(u.session.capacity));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

  async function add() {
    setError('');
    const [y, mo, d] = day.split('-').map(Number);
    const startsAt = new Date(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
    if (!title.trim()) return setError('Enter a title.');
    if (startsAt.getTime() < Date.now()) return setError('Pick a start time in the future.');
    setBusy(true);
    try {
      await api.host.createSession(code, { title: title.trim(), startsAt: startsAt.toISOString(), durationMin: duration, capacity: Math.max(1, Number(seats) || 1) });
      onAdded(title.trim());
      setTitle('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card testId="new-session">
      <H2>New {u.session.noun}</H2>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Title" value={title} onChange={setTitle} maxLength={120} />
      <span className="kit-label">Day</span>
      <div className="kit-chips kit-chips--scroll">
        {days.map((d) => (
          <Chip key={ymd(d)} sub={d.toLocaleDateString(undefined, { weekday: 'short' })} label={d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            selected={day === ymd(d)} onClick={() => setDay(ymd(d))} />
        ))}
      </div>
      <Stepper label="Starts at" value={minutes} display={clock} step={15} min={0} max={23 * 60 + 45} onChange={setMinutes} />
      <Stepper label="Length (minutes)" value={duration} step={15} min={15} max={480} onChange={setDuration} />
      <Field label="Seats" value={seats} onChange={(v) => setSeats(v.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={5} />
      <Muted small>Times on this device's clock.</Muted>
      <Button title={`Add ${u.session.noun}`} onClick={add} busy={busy} />
    </Card>
  );
}

function SignIn({ notice }: { notice?: string }) {
  const { f, useCase: u, hostCodeHint, signIn, server, serverError, refreshServer, apiBase } = useKit();
  const nav = useNav();
  const [code, setCode] = useState(hostCodeHint ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Demo mode: the kit server tells the code ("demo"); fill it in when its answer comes after this screen opened.
  useEffect(() => {
    if (hostCodeHint) setCode((current) => current || hostCodeHint);
  }, [hostCodeHint]);
  async function submit() {
    setError('');
    setBusy(true);
    try {
      await signIn(code);
    } catch (e) {
      setError(isHostAuth(e) ? 'That host code is not right.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="kit-stack" data-testid="host-signin">
      {server === 'unreachable' ? <ServerUnreachable error={serverError} apiBase={apiBase} onRetry={refreshServer} onSettings={() => nav.push('/settings')} /> : null}
      <Card>
        <H1>{f(u.copy.host.title)}</H1>
        <Muted>Enter the host code (HOST_ACCESS_CODE in the kit server's .env).{hostCodeHint ? ` In demo mode it is "${hostCodeHint}".` : ''}</Muted>
        {notice ? <Alert>{notice}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Host code" value={code} onChange={setCode} type="password" autocomplete="off" onEnter={submit} />
        <Button title="Sign in" onClick={submit} busy={busy} disabled={!code.trim()} testId="host-signin-submit" />
      </Card>
    </div>
  );
}

function Dashboard({ code }: { code: string }) {
  const { api, useCase: u, signOut, payments, apiBase } = useKit();
  const nav = useNav();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api.host.overview(code));
      setError(null);
    } catch (e) {
      if (isHostAuth(e)) await signOut();
      else setError(e);
    }
  }, [api, code, signOut]);

  usePolling(load, 5000);

  async function act(fn: () => Promise<unknown>, done?: string) {
    setActionError('');
    setNote('');
    try {
      await fn();
      if (done) setNote(done);
      await load();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  if (error && !data) return <LoadProblem error={error} apiBase={apiBase} onRetry={load} />;
  if (!data) return <Loading />;
  return (
    <HostView
      m={hostModel(u, payments, data.mode ?? null)}
      data={data}
      u={u}
      apiBase={apiBase}
      note={note}
      actionError={actionError}
      unreachable={Boolean(error && isUnreachable(error))}
      newSession={<NewSession code={code} onAdded={(title) => act(async () => undefined, `${title} added.`)} />}
      onAdmit={(bookingId, name) => act(() => api.host.admit(code, bookingId), `${name} can join now.`)}
      onStart={(sessionId) => nav.push(`/host/session/${encodeURIComponent(sessionId)}`)}
      onObserve={(sessionId) => nav.push(`/host/session/${encodeURIComponent(sessionId)}?observe=1`)}
      onMore={(kind) => nav.push(`/host/${kind}`)}
    />
  );
}

export default function Host() {
  const { hostCode, f, useCase: u, signOut } = useKit();
  return (
    <Screen
      title={f(u.copy.host.title)}
      back="/"
      end={hostCode ? <Button title="Sign out" small variant="ghost" onClick={() => signOut()} /> : undefined}
    >
      {hostCode === undefined ? <Loading /> : hostCode ? <Dashboard code={hostCode} /> : <SignIn />}
    </Screen>
  );
}
