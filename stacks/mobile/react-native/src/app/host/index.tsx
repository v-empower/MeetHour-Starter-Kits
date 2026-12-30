// Host dashboard: sign in with the host code (kept in the keychain), see who is waiting and admit them, start a
// session as host (moderator), watch one silently (quality review), add sessions (classes, webinars), see orders (use
// cases that sell) and who has paid (paid bookings), and open the meeting settings, webhooks, contacts and recordings.
// Refreshes every 5 seconds while it is on screen.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, Stack } from '../../nav';
import { useKit } from '../../kit-context';
import { errorMessage, isHostAuth, isUnreachable, type Booking, type Order, type Overview } from '../../api';
import { formatTime, nextDays, ymd } from '../../fill';
import { formatMoney, hasObserver, observerCopy, payCopy, planBadge, sellsProducts, shopCopy, type PayCopy } from '../../features';
import { usePolling } from '../../hooks';
import { LoadProblem } from '../../components/problems';
import { Stepper } from '../../components/Stepper';
import { Alert, Badge, Button, Card, Chip, Field, H1, H2, Icon, ListRow, Loading, Muted, Screen } from '../../components/ui';

export default function HostDashboard() {
  const { hostCode } = useKit();
  if (hostCode === undefined) return <Screen><Loading text="Loading…" /></Screen>;
  if (!hostCode) return <SignIn />;
  return <Dashboard code={hostCode} />;
}

const NO_HEADER_RIGHT = { headerRight: undefined };

function SignIn({ notice }: { notice?: string }) {
  const { f, useCase: u, hostCodeHint, signIn, server, serverError, refreshServer } = useKit();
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
      setError(isHostAuth(e) ? 'That host code is not right.' : (e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Screen>
      {/* No "Sign out" in the header while signed out. */}
      <Stack.Screen options={NO_HEADER_RIGHT} />
      {server === 'unreachable' ? <LoadProblem error={serverError} onRetry={refreshServer} /> : null}
      <Card>
        <H1>{f(u.copy.host.title)}</H1>
        <Muted>
          Enter the host code (HOST_ACCESS_CODE in the kit server's .env).{hostCodeHint ? ` In demo mode it is "${hostCodeHint}".` : ''}
        </Muted>
        {notice ? <Alert>{notice}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field
          label="Host code"
          value={code}
          onChangeText={setCode}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button title="Sign in" onPress={submit} busy={busy} disabled={!code.trim()} />
      </Card>
    </Screen>
  );
}

function Dashboard({ code }: { code: string }) {
  const { api, f, useCase: u, signOut, t, payments } = useKit();
  const pay = payCopy(u);
  const observer = hasObserver(u);
  const observe = observerCopy(u);
  const plan = planBadge(u);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState('');
  const [note, setNote] = useState('');
  const [signedOut, setSignedOut] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.host.overview(code));
      setError(null);
    } catch (e) {
      if (isHostAuth(e)) {
        setSignedOut(true);
        await signOut();
      } else {
        setError(e);
      }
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

  if (signedOut) return <SignIn notice="The host code changed on the kit server. Please sign in again." />;
  if (error && !data) return <Screen><LoadProblem error={error} onRetry={load} /></Screen>;
  if (!data) return <Screen><Loading text="Loading…" /></Screen>;

  const canAdd = u.flow === 'group' || u.flow === 'webinar';
  const start = (sessionId: string) => router.push({ pathname: '/host/session/[id]', params: { id: sessionId } });
  const watch = (sessionId: string) => router.push({ pathname: '/host/session/[id]', params: { id: sessionId, observe: '1' } });
  const observeButton = (sessionId: string) => observer ? (
    <Button small variant="secondary" icon="eye" title={observe.button} accessibilityLabel={`${observe.button}: ${observe.hint}`} onPress={() => watch(sessionId)} />
  ) : null;
  const showOrders = sellsProducts(payments) || Boolean(data.orders?.length);
  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <Button title="Sign out" small variant="ghost" onPress={() => signOut()} /> }} />
      {plan ? <Badge tone="wait">{plan}</Badge> : null}
      <Muted>{data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</Muted>
      {observer ? <Muted style={{ fontSize: 14 }}>{observe.button}: {observe.hint}</Muted> : null}
      {error && isUnreachable(error) ? <Alert tone="error">The kit server stopped answering. Still trying…</Alert> : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}
      {note ? <Alert>{note}</Alert> : null}

      {u.admit || data.waiting.length ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <H2>{f(u.copy.host.waiting)}</H2>
            <Badge tone="wait">{data.waiting.length}</Badge>
          </View>
          {data.waiting.length === 0 ? <Muted>Nobody is waiting.</Muted> : data.waiting.map(({ booking, session }) => (
            <ListRow
              key={booking.id}
              title={booking.name}
              subtitle={`${session.title} · ${formatTime(session.startsAt)}${booking.notes ? `\n${booking.notes}` : ''}`}
              right={
                <>
                  <Button small title={f(u.copy.host.admit)} onPress={() => act(() => api.host.admit(code, booking.id), `${booking.name} can join now.`)} />
                  <Button small variant="ghost" title={f(u.copy.host.join)} onPress={() => start(session.id)} />
                  {observeButton(session.id)}
                </>
              }
            />
          ))}
        </Card>
      ) : null}

      <Card>
        <H2>{f(u.copy.host.upcoming)}</H2>
        {data.upcoming.length === 0 ? <Muted>{f(u.copy.host.empty)}</Muted> : data.upcoming.map(({ session, bookings }) => (
          <ListRow
            key={session.id}
            title={session.title}
            subtitle={`${formatTime(session.startsAt)} · ${session.durationMin} min · ${bookings.length ? bookings.map((b) => guestLine(b, pay)).join(', ') : `No ${u.guestLabel.toLowerCase()}s yet`}`}
            right={
              <>
                {session.status === 'live' ? <Badge tone="live">Live</Badge> : null}
                <Button small title={f(u.copy.host.join)} onPress={() => start(session.id)} />
                {observeButton(session.id)}
              </>
            }
          />
        ))}
      </Card>

      {showOrders ? <Orders orders={data.orders ?? []} /> : null}

      {canAdd ? <NewSession code={code} onAdded={(title) => act(async () => undefined, `${title} added.`)} /> : (
        <Card tone="surface">
          <H2>Share your booking page</H2>
          <Muted>{u.guestLabel}s book in this app or on the web page (/book). You see them here as soon as they book{u.admit ? ' or check in' : ''}.</Muted>
        </Card>
      )}

      <Card>
        <H2>More</H2>
        <NavRow icon="sliders" title="Meeting settings" subtitle="Toolbar, colours, joining and video" onPress={() => router.push('/host/settings')} />
        <NavRow icon="zap" title="Webhooks" subtitle={data.events.length ? `${data.events.length} recent events` : 'No events yet'} onPress={() => router.push('/host/webhooks')} />
        <NavRow icon="users" title="Contacts" subtitle="Your Meet Hour contacts" onPress={() => router.push('/host/contacts')} />
        {u.pages.includes('recordings') ? <NavRow icon="film" title="Recordings" subtitle="Recorded meetings" onPress={() => router.push('/host/recordings')} /> : null}
      </Card>
      <Muted style={{ fontSize: 13 }}>Signed in on this device. Kit server: <Text style={{ color: t.muted }}>{api.baseUrl}</Text></Muted>
    </Screen>
  );
}

/** "Jordan Reyes (Paid)": a guest with the booking's payment status, for paid bookings. */
function guestLine(b: Booking, pay: PayCopy): string {
  return b.paymentStatus === 'paid' ? `${b.name} (${pay.paid})` : b.paymentStatus === 'unpaid' ? `${b.name} (${pay.unpaid})` : b.name;
}

/** The latest orders (live shopping) or gifts (fundraising). */
function Orders({ orders }: { orders: Order[] }) {
  const { useCase: u } = useKit();
  const copy = shopCopy(u);
  const pay = payCopy(u);
  const paidTotal = orders.filter((o) => o.status === 'paid');
  const currency = paidTotal[0]?.currency;
  const sum = paidTotal.filter((o) => o.currency === currency).reduce((n, o) => n + o.amount, 0);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <H2>{copy.orders}</H2>
        <Badge>{orders.length}</Badge>
        {currency && sum ? <Badge tone="live">{`${pay.paid} ${formatMoney(sum, currency)}`}</Badge> : null}
      </View>
      {orders.length === 0 ? <Muted>{copy.empty}</Muted> : orders.map((o) => (
        <ListRow
          key={o.id}
          title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`}
          subtitle={`${o.buyerName} · ${o.buyerEmail}\n${formatTime(o.createdAt)}`}
          right={
            <>
              <Muted style={{ fontSize: 15, fontWeight: '700' }}>{formatMoney(o.amount, o.currency)}</Muted>
              <Badge tone={o.status === 'paid' ? 'live' : 'wait'}>{o.status === 'paid' ? pay.paid : pay.unpaid}</Badge>
            </>
          }
        />
      ))}
    </Card>
  );
}

function NavRow({ icon, title, subtitle, onPress }: { icon: string; title: string; subtitle: string; onPress: () => void }) {
  const { t } = useKit();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: pressed ? t.surface : t.card })}
    >
      <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: t.primarySoft }}>
        <Icon name={icon} size={18} color={t.link} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 14 }}>{subtitle}</Text>
      </View>
      <Icon name="chevron-right" color={t.muted} />
    </Pressable>
  );
}

/** Add a class or webinar: title, day, time, length and seats. */
function NewSession({ code, onAdded }: { code: string; onAdded: (title: string) => void }) {
  const { api, useCase: u, t } = useKit();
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
    const [y, m, d] = day.split('-').map(Number);
    const startsAt = new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
    if (!title.trim()) return setError('Enter a title.');
    if (startsAt.getTime() < Date.now()) return setError('Pick a start time in the future.');
    setBusy(true);
    try {
      await api.host.createSession(code, { title: title.trim(), startsAt: startsAt.toISOString(), durationMin: duration, capacity: Math.max(1, Number(seats) || 1) });
      onAdded(title.trim());
      setTitle('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>New {u.session.noun}</H2>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} />
      <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>Day</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {days.map((d) => (
          <Chip
            key={ymd(d)}
            sub={d.toLocaleDateString(undefined, { weekday: 'short' })}
            label={d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            selected={day === ymd(d)}
            onPress={() => setDay(ymd(d))}
            style={{ minWidth: 70 }}
          />
        ))}
      </View>
      <Stepper label="Starts at" value={minutes} display={clock} step={15} min={0} max={23 * 60 + 45} onChange={setMinutes} />
      <Stepper label="Length (minutes)" value={duration} step={15} min={15} max={480} onChange={setDuration} />
      <Field label="Seats" value={seats} onChangeText={(v) => setSeats(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={5} />
      <Muted style={{ fontSize: 14 }}>Times on this device's clock.</Muted>
      <Button title={`Add ${u.session.noun}`} onPress={add} busy={busy} />
    </Card>
  );
}

