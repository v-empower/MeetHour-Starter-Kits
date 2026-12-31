// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour. Use case
// features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review) and the plan
// badge (use cases that need the Meet Hour Webinar plan in live mode). ?tab=settings|orders|webhooks|contacts|recordings
// opens a tab directly. The loader reads the overview (every 5 seconds while open); the action signs in and out, admits,
// adds sessions and sends the test webhook.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { data, Form, redirect, useActionData, useFetcher, useLoaderData, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import type { Route } from './+types/host';
import * as pages from '../.server/pages';
import * as kit from '../.server/service';
import { problem } from '../.server/api';
import { isHost, signInCookie, signOutCookie } from '../.server/host';
import { api } from '../lib/client';
import { fillWith, formatMoney, formatTime } from '../lib/fill';
import { pageMeta } from '../lib/meta';
import type { PublicBooking } from '../lib/types';
import MeetingSettings from '../components/MeetingSettings';

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, 'Host dashboard');

export function loader({ request }: Route.LoaderArgs) {
  return pages.host(request);
}

type ActionResult = { ok?: boolean; error?: string; note?: string; intent?: string };

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = String(form.get('intent') ?? '');
  const value = (k: string) => String(form.get(k) ?? '');
  const back = new URL(request.url);
  if (intent === 'login') {
    if (!kit.hostAllowed(value('code'), null)) return data<ActionResult>({ error: 'That host code is not right.', intent }, { status: 401 });
    return redirect(`/host${back.search}`, { headers: { 'Set-Cookie': signInCookie(request) } });
  }
  if (intent === 'logout') return redirect('/host', { headers: { 'Set-Cookie': signOutCookie(request) } });
  if (!isHost(request)) return data<ActionResult>({ error: 'Sign in with the host code.', intent }, { status: 401 });
  try {
    if (intent === 'admit') kit.admit(value('bookingId'));
    else if (intent === 'add-session') {
      await kit.createSession({ title: value('title'), startsAt: value('startsAt'), durationMin: Number(value('durationMin')), capacity: Number(value('capacity')) });
    } else if (intent === 'webhook-test') {
      await kit.webhookTest();
      return data<ActionResult>({ ok: true, intent, note: 'Test webhook received and its signature checked.' });
    } else return data<ActionResult>({ error: 'Unknown action.', intent }, { status: 400 });
    return data<ActionResult>({ ok: true, intent });
  } catch (e) {
    const p = problem(e);
    return data<ActionResult>({ error: p.body.message, intent }, { status: p.status });
  }
}

type Page = ReturnType<typeof useLoaderData<typeof loader>>;
type Overview = NonNullable<Page['overview']>;
type Tab = 'today' | 'settings' | 'orders' | 'webhooks' | 'contacts' | 'recordings';

export default function Host() {
  const p = useLoaderData<typeof loader>();
  const login = useActionData<typeof action>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const f = (s: string | undefined, extra: Record<string, string | number> = {}) => fillWith(s, { ...p.vars, ...extra });

  const names: Partial<Record<Tab, string>> = { today: '', settings: 'Meeting settings', ...(p.shop ? { orders: f(p.shop.orders || 'Orders') } : {}), webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };
  const asked = searchParams.get('tab') as Tab | null;
  const tab: Tab = asked && asked in names ? asked : 'today';

  // Fresh data every 5 seconds while signed in (the loader runs again).
  const poll = useRef(revalidator);
  poll.current = revalidator;
  useEffect(() => {
    if (!p.signedIn) return;
    const timer = setInterval(() => {
      if (poll.current.state === 'idle' && document.visibilityState === 'visible') poll.current.revalidate();
    }, 5000);
    return () => clearInterval(timer);
  }, [p.signedIn]);

  if (!p.signedIn || !p.overview) {
    return (
      <div className="page"><div className="wrap"><div id="host">
        <Form method="post" className="card" style={{ maxWidth: 440 }}>
          <h1 style={{ fontSize: 28 }}>{p.title}</h1>
          <p className="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).{p.hint ? <> In demo mode it is <code>{p.hint}</code>.</> : null}</p>
          {login?.error ? <div className="alert error" role="alert">{login.error}</div> : null}
          <input type="hidden" name="intent" value="login" />
          <div className="field"><label htmlFor="code">Host code</label><input className="input" id="code" name="code" type="password" autoComplete="current-password" defaultValue={p.hint ?? ''} required /></div>
          <button className="btn" type="submit">Sign in</button>
        </Form>
      </div></div></div>
    );
  }

  const overview = p.overview;
  const busy = fetcher.state !== 'idle';
  const result = fetcher.state === 'idle' ? fetcher.data : undefined;
  const act = (fields: Record<string, string>) => fetcher.submit(fields, { method: 'post' });
  const selectTab = (t: Tab) => setSearchParams(t === 'today' ? {} : { tab: t }, { replace: true, preventScrollReset: true });

  return (
    <div className="page"><div className="wrap"><div id="host">
      <div className="page-head">
        <div>
          <h1>{p.title}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>{overview.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</p>
          {p.planBadge ? <p style={{ margin: '8px 0 0' }}><span className="badge plan" data-plan={p.plan}>{p.planBadge}</span></p> : null}
        </div>
        <button className="btn ghost small" type="button" onClick={() => act({ intent: 'logout' })}>Sign out</button>
      </div>
      <div data-alerts="">
        {result?.error ? <div className="alert error" role="alert">{result.error}</div> : null}
        {result?.note ? <div className="alert" role="status">{result.note}</div> : null}
      </div>
      <div className="tabs" role="tablist">
        {(Object.keys(names) as Tab[]).map((t) => (
          <button type="button" role="tab" key={t} aria-selected={tab === t} data-tab={t} onClick={() => selectTab(t)}>{t === 'today' ? f(p.copy.upcoming) : names[t]}</button>
        ))}
      </div>
      <div data-panel="">
        {tab === 'today' ? <Today p={p} overview={overview} f={f} act={act} busy={busy} added={result?.intent === 'add-session' && Boolean(result.ok)} go={(path) => navigate(path)} /> : null}
        {tab === 'settings' ? <MeetingSettings colors={p.colors} /> : null}
        {tab === 'orders' && p.shop ? <Orders p={p} overview={overview} f={f} /> : null}
        {tab === 'webhooks' ? <Webhooks p={p} overview={overview} onTest={() => act({ intent: 'webhook-test' })} /> : null}
        {tab === 'contacts' || tab === 'recordings' ? <ListPanel which={tab} live={p.live} key={tab} /> : null}
      </div>
    </div></div></div>
  );
}

type Fill = (s: string | undefined, extra?: Record<string, string | number>) => string;

/** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
function PaymentBadges({ p, bookings }: { p: Page; bookings: PublicBooking[] }) {
  if (!p.paidBookings || !p.pay || !bookings.length) return null;
  const paid = bookings.filter((b) => b.paymentStatus === 'paid').length;
  const unpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
  const n = (count: number) => (bookings.length > 1 ? ` ${count}` : '');
  return (
    <>
      {paid ? <span className="badge live">{`${p.pay.paid}${n(paid)}`}</span> : null}
      {unpaid ? <span className="badge wait">{`${p.pay.unpaid}${n(unpaid)}`}</span> : null}
    </>
  );
}

function Today({ p, overview: data, f, act, busy, added, go }: {
  p: Page; overview: Overview; f: Fill; act: (fields: Record<string, string>) => void; busy: boolean; added: boolean; go: (path: string) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (added) form.current?.reset(); }, [added]);
  const canAdd = p.flow === 'group' || p.flow === 'webinar';
  const observe = (id: string) => go(`/host/session/${id}/observe`);

  function addSession(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const local = String(values.get('startsAt') ?? '');
    act({
      intent: 'add-session', title: String(values.get('title') ?? ''), startsAt: local ? new Date(local).toISOString() : '',
      durationMin: String(values.get('durationMin') ?? ''), capacity: String(values.get('capacity') ?? ''),
    });
  }

  return (
    <div className="layout-2">
      <div className="list">
        {p.admit || data.waiting.length ? (
          <section className="card" aria-labelledby="waiting-title">
            <h2 id="waiting-title" style={{ fontSize: 20 }}>{f(p.copy.waiting)} <span className="badge wait">{String(data.waiting.length)}</span></h2>
            {data.waiting.length === 0 ? <p className="muted">Nobody is waiting.</p> : (
              <div className="list">
                {data.waiting.map(({ booking, session }) => (
                  <div className="row" key={booking.id}>
                    <span className="who"><strong>{booking.name}</strong><span className="muted">{`${session.title} · ${formatTime(session.startsAt, p.timezone)}`}</span></span>
                    <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <PaymentBadges p={p} bookings={[booking]} />
                      <button className="btn small" type="button" disabled={busy} onClick={() => act({ intent: 'admit', bookingId: booking.id })}>{f(p.copy.admit)}</button>
                      <button className="btn ghost small" type="button" onClick={() => go(`/host/session/${session.id}`)}>{f(p.copy.join)}</button>
                      {p.observer ? <button className="btn ghost small" type="button" data-observe={session.id} onClick={() => observe(session.id)}>{p.observer.button}</button> : null}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
        <section className="card" aria-labelledby="upcoming-title">
          <h2 id="upcoming-title" style={{ fontSize: 20 }}>{f(p.copy.upcoming)}</h2>
          {p.observer ? <p className="muted" style={{ marginTop: -4, fontSize: 14 }}>{`${p.observer.button}: ${p.observer.hint}`}</p> : null}
          {data.upcoming.length === 0 ? <p className="muted">{f(p.copy.empty)}</p> : (
            <div className="list">
              {data.upcoming.map(({ session, bookings }) => (
                <div className="row" key={session.id}>
                  <span className="who"><strong>{session.title}</strong>
                    <span className="muted">{`${formatTime(session.startsAt, p.timezone)} · ${session.durationMin} min · ${bookings.length ? bookings.map((b) => b.name).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet`}`}</span></span>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {session.status === 'live' ? <span className="badge live">Live</span> : null}
                    {data.mode === 'live' && session.hasMeeting ? <span className="badge">{f(p.scheduledLabel)}</span> : null}
                    <PaymentBadges p={p} bookings={bookings} />
                    <button className="btn small" type="button" onClick={() => go(`/host/session/${session.id}`)}>{f(p.copy.join)}</button>
                    {p.observer ? <button className="btn ghost small" type="button" data-observe={session.id} onClick={() => observe(session.id)}>{p.observer.button}</button> : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {canAdd ? (
        <form className="card" aria-labelledby="add-title" ref={form} onSubmit={addSession}>
          <h2 id="add-title" style={{ fontSize: 20 }}>{`New ${p.vars.noun}`}</h2>
          <div className="field"><label htmlFor="title">Title</label><input className="input" id="title" name="title" required maxLength={120} /></div>
          <div className="field"><label htmlFor="startsAt">Starts</label><input className="input" id="startsAt" name="startsAt" type="datetime-local" required /></div>
          <div className="field"><label htmlFor="durationMin">Length (minutes)</label><input className="input" id="durationMin" name="durationMin" type="number" min={5} max={480} defaultValue={p.session.durationMin} /></div>
          <div className="field"><label htmlFor="capacity">Seats</label><input className="input" id="capacity" name="capacity" type="number" min={1} defaultValue={p.session.capacity} /></div>
          <button className="btn" type="submit" disabled={busy}>{`Add ${p.vars.noun}`}</button>
        </form>
      ) : (
        <aside className="card">
          <h2 style={{ fontSize: 20 }}>Share your booking page</h2>
          <p className="muted">{`${p.guestLabel}s book on `}<a href="/book">/book</a>{`. You see them here as soon as they book${p.admit ? ' or check in' : ''}.`}</p>
        </aside>
      )}
    </div>
  );
}

function Orders({ p, overview, f }: { p: Page; overview: Overview; f: Fill }) {
  const orders = overview.orders ?? [];
  return (
    <section className="card">
      <h2 style={{ fontSize: 20 }}>{f(p.shop?.orders || 'Orders')}</h2>
      <p className="muted">The latest 20. Buyers pay on the home and meeting pages
        {p.payProvider === 'stripe' ? ' with Stripe Checkout.' : <>: test payments, nothing is charged (set <code>STRIPE_SECRET_KEY</code> for real ones).</>}</p>
      {orders.length === 0 ? <p className="muted">{f(p.shop?.empty || 'No orders yet.')}</p> : (
        <div className="list">
          {orders.map((o) => (
            <div className="row" key={o.id}>
              <span className="who"><strong>{o.buyerName}</strong><span className="muted">{`${o.productName} × ${o.quantity} · ${o.buyerEmail}`}</span></span>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong>{formatMoney(o.amount, o.currency)}</strong>
                <span className={o.status === 'paid' ? 'badge live' : 'badge wait'}>{o.status === 'paid' ? (p.pay ? p.pay.paid : 'Paid') : (p.pay ? p.pay.unpaid : 'Not paid yet')}</span>
                <span className="muted" style={{ fontSize: 14 }}>{formatTime(o.createdAt, p.timezone)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Webhooks({ p, overview, onTest }: { p: Page; overview: Overview; onTest: () => void }) {
  return (
    <section className="card">
      <div className="cta-row"><h2 style={{ fontSize: 20, margin: 0 }}>Webhook events</h2>
        <button className="btn small" type="button" onClick={onTest}>Send a test webhook</button></div>
      <p className="muted" style={{ marginTop: 10 }}>Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event&apos;s signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
      {overview.events.length === 0 ? <p className="muted">No events yet.</p> : (
        <div className="list">
          {overview.events.map((ev) => (
            <div className="row" key={ev.id}>
              <span className="who"><strong className="mono">{ev.type}</strong><span className="muted">{ev.meetingId || '—'}</span></span>
              <span className="muted">{formatTime(ev.receivedAt, p.timezone)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Contacts and recordings (from Meet Hour in live mode; demo: sample contacts, no recordings). */
function ListPanel({ which, live }: { which: 'contacts' | 'recordings'; live: boolean }) {
  const [list, setList] = useState<{ id?: string; name: string; email?: string; date?: string; duration?: string }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Record<string, typeof list>>(`/api/kit/host/${which}`).then((r) => setList(r[which] ?? [])).catch((e) => setError(e.message));
  }, [which]);
  return (
    <section className="card">
      <h2 style={{ fontSize: 20 }}>{which === 'contacts' ? 'Contacts' : 'Recordings'}</h2>
      {error ? <div className="alert error" role="alert">{error}</div> : list === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
        <p className="muted">{which === 'recordings'
          ? (live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
          : 'No contacts yet.'}</p>
      ) : (
        <div className="list">
          {list.map((item, i) => (
            <div className="row" key={item.id ?? i}>
              <span className="who"><strong>{item.name}</strong><span className="muted">{item.email ?? item.date ?? ''}</span></span>
              {item.duration ? <span className="muted">{item.duration}</span> : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
