'use client';
// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), and see webhooks, contacts and recordings from Meet Hour.
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { fillWith, formatMoney, formatTime, type Vars } from '@/lib/fill';
import { api } from '@/lib/client';
import MeetingSettings from './MeetingSettings';

interface Booking { id: string; name: string; email: string; status: string; notes: string; paymentStatus?: string }
interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; buyerName: string; buyerEmail: string; status: string; createdAt: string }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; capacity: number; status: string; hasMeeting?: boolean }
interface Overview { waiting: { booking: Booking; session: Session }[]; upcoming: { session: Session; bookings: Booking[] }[]; events: { id: string; type: string; meetingId: string; receivedAt: string }[]; orders?: Order[]; mode: string }

type Tab = 'today' | 'orders' | 'settings' | 'webhooks' | 'contacts' | 'recordings';
const TAB_NAMES: Record<Tab, string> = { today: '', orders: 'Orders', settings: 'Meeting settings', webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };

export default function HostDashboard(p: { title: string; flow: string; admit: boolean; copy: Record<string, string>; vars: Vars; timezone: string; hint: string | null;
  hostLabel: string; guestLabel: string; session: { durationMin: number; capacity: number }; live: boolean; colors: { primary: string; dark: string; accent: string };
  sells?: boolean; observer?: boolean; planBadge?: string | null; scheduledLabel?: string; shopCopy?: Record<string, string>; payCopy?: Record<string, string>; observerCopy?: Record<string, string> }) {
  const router = useRouter();
  const f = (s: string | undefined, extra: Vars = {}) => fillWith(s, { ...p.vars, ...extra });
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [data, setData] = useState<Overview | null>(null);
  const initial = useSearchParams().get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && initial in TAB_NAMES ? initial : 'today');
  const [list, setList] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>('/api/kit/host/overview'));
      setSignedIn(true);
    } catch (e: any) {
      if (e.status === 401) setSignedIn(false); else setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!signedIn) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [signedIn, load]);
  useEffect(() => {
    setList(null);
    if (signedIn && (tab === 'contacts' || tab === 'recordings')) {
      api<any>(`/api/kit/host/${tab}`).then((r) => setList(r[tab])).catch((e) => setError(e.message));
    }
  }, [tab, signedIn]);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: new FormData(e.currentTarget).get('code') }) });
      load();
    } catch (err) { setError((err as Error).message); }
  }

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try { await fn(); load(); } catch (e) { setError((e as Error).message); }
  }

  async function addSession(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const local = String(form.get('startsAt') ?? '');
    await act(() => api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
      title: form.get('title'), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(form.get('durationMin')), capacity: Number(form.get('capacity')),
    }) }));
    (e.target as HTMLFormElement).reset();
  }

  if (signedIn === null) return <p className="muted">Loading…</p>;
  if (!signedIn) {
    return (
      <form className="card" onSubmit={login} style={{ maxWidth: 440 }}>
        <h1 style={{ fontSize: 28 }}>{p.title}</h1>
        <p className="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).{p.hint ? <> In demo mode it is <code>{p.hint}</code>.</> : null}</p>
        {error ? <div className="alert error" role="alert">{error}</div> : null}
        <div className="field"><label htmlFor="code">Host code</label><input className="input" id="code" name="code" type="password" autoComplete="current-password" defaultValue={p.hint ?? ''} required /></div>
        <button className="btn" type="submit">Sign in</button>
      </form>
    );
  }
  if (!data) return <p className="muted">Loading…</p>;
  const canAdd = p.flow === 'group' || p.flow === 'webinar';
  return (
    <>
      <div className="page-head">
        <div><h1>{p.title}</h1>{p.planBadge ? <span className="badge plan">{p.planBadge}</span> : null}<p className="muted" style={{ margin: '6px 0 0' }}>{data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</p></div>
        <button className="btn ghost small" onClick={() => act(async () => { await api('/api/kit/host/logout', { method: 'POST' }); setSignedIn(false); })}>Sign out</button>
      </div>
      {error ? <div className="alert error" role="alert">{error}</div> : null}
      {note ? <div className="alert" role="status">{note}</div> : null}
      <div className="tabs" role="tablist">
        {(['today', ...(p.sells ? ['orders'] : []), 'settings', 'webhooks', 'contacts', 'recordings'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'today' ? f(p.copy.upcoming) : t === 'orders' ? f(p.shopCopy?.orders ?? TAB_NAMES.orders) : TAB_NAMES[t]}</button>
        ))}
      </div>

      {tab === 'today' ? (
        <div className="layout-2">
          <div className="list">
            {p.admit || data.waiting.length ? (
              <section className="card" aria-labelledby="waiting-title">
                <h2 id="waiting-title" style={{ fontSize: 20 }}>{f(p.copy.waiting)} <span className="badge wait">{data.waiting.length}</span></h2>
                {data.waiting.length === 0 ? <p className="muted">Nobody is waiting.</p> : (
                  <div className="list">{data.waiting.map(({ booking, session }) => (
                    <div className="row" key={booking.id}>
                      <span className="who"><strong>{booking.name}</strong><span className="muted">{session.title} · {formatTime(session.startsAt, p.timezone)}</span></span>
                      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button className="btn small" onClick={() => act(() => api(`/api/kit/host/bookings/${booking.id}/admit`, { method: 'POST' }))}>{f(p.copy.admit)}</button>
                        <button className="btn ghost small" onClick={() => router.push(`/host/session/${session.id}`)}>{f(p.copy.join)}</button>
                      </span>
                    </div>
                  ))}</div>
                )}
              </section>
            ) : null}
            <section className="card" aria-labelledby="upcoming-title">
              <h2 id="upcoming-title" style={{ fontSize: 20 }}>{f(p.copy.upcoming)}</h2>
              {data.upcoming.length === 0 ? <p className="muted">{f(p.copy.empty)}</p> : (
                <div className="list">{data.upcoming.map(({ session, bookings }) => (
                  <div className="row" key={session.id}>
                    <span className="who"><strong>{session.title}</strong>
                      <span className="muted">{formatTime(session.startsAt, p.timezone)} · {session.durationMin} min · {bookings.length ? bookings.map((b) => b.name + (b.paymentStatus === 'unpaid' ? ` (${f(p.payCopy?.unpaid ?? 'not paid')})` : '')).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet`}</span></span>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      {session.status === 'live' ? <span className="badge live">Live</span> : null}
                      {data.mode === 'live' && session.hasMeeting ? <span className="badge">{f(p.scheduledLabel ?? 'Scheduled on Meet Hour')}</span> : null}
                      <button className="btn small" onClick={() => router.push(`/host/session/${session.id}`)}>{f(p.copy.join)}</button>
                      {p.observer ? <button className="btn ghost small" onClick={() => router.push(`/host/session/${session.id}?observe=1`)}>{f(p.observerCopy?.button ?? 'Observe silently')}</button> : null}
                    </span>
                  </div>
                ))}</div>
              )}
            </section>
          </div>
          {canAdd ? (
            <form className="card" onSubmit={addSession} aria-labelledby="add-title">
              <h2 id="add-title" style={{ fontSize: 20 }}>New {String(p.vars.noun)}</h2>
              <div className="field"><label htmlFor="title">Title</label><input className="input" id="title" name="title" required maxLength={120} /></div>
              <div className="field"><label htmlFor="startsAt">Starts</label><input className="input" id="startsAt" name="startsAt" type="datetime-local" required /></div>
              <div className="field"><label htmlFor="durationMin">Length (minutes)</label><input className="input" id="durationMin" name="durationMin" type="number" min={5} max={480} defaultValue={p.session.durationMin} /></div>
              <div className="field"><label htmlFor="capacity">Seats</label><input className="input" id="capacity" name="capacity" type="number" min={1} defaultValue={p.session.capacity} /></div>
              <button className="btn" type="submit">Add {String(p.vars.noun)}</button>
            </form>
          ) : (
            <aside className="card"><h2 style={{ fontSize: 20 }}>Share your booking page</h2><p className="muted">{p.guestLabel}s book on <a href="/book">/book</a>. You see them here as soon as they book{p.admit ? ' or check in' : ''}.</p></aside>
          )}
        </div>
      ) : null}

      {tab === 'orders' ? (
        <section className="card">
          <h2 style={{ fontSize: 20 }}>{f(p.shopCopy?.orders ?? 'Orders')}</h2>
          {!data.orders?.length ? <p className="muted">{f(p.shopCopy?.empty ?? 'No orders yet.')}</p> : (
            <div className="list">{data.orders.map((o) => (
              <div className="row" key={o.id}>
                <span className="who"><strong>{o.productName}{o.quantity > 1 ? ` × ${o.quantity}` : ''} · {formatMoney(o.amount, o.currency)}</strong><span className="muted">{o.buyerName} · {o.buyerEmail} · {formatTime(o.createdAt, p.timezone)}</span></span>
                <span className={o.status === 'paid' ? 'badge live' : 'badge wait'}>{o.status === 'paid' ? f(p.payCopy?.paid ?? 'Paid') : f(p.payCopy?.unpaid ?? 'Not paid yet')}</span>
              </div>
            ))}</div>
          )}
        </section>
      ) : null}

      {tab === 'settings' ? <MeetingSettings colors={p.colors} /> : null}

      {tab === 'webhooks' ? (
        <section className="card">
          <div className="cta-row"><h2 style={{ fontSize: 20, margin: 0 }}>Webhook events</h2>
            <button className="btn small" onClick={() => act(async () => { await api('/api/kit/host/webhook-test', { method: 'POST' }); setNote('Test webhook received and its signature checked.'); })}>Send a test webhook</button></div>
          <p className="muted" style={{ marginTop: 10 }}>Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
          {data.events.length === 0 ? <p className="muted">No events yet.</p> : (
            <div className="list">{data.events.map((ev) => (
              <div className="row" key={ev.id}><span className="who"><strong className="mono">{ev.type}</strong><span className="muted">{ev.meetingId || '—'}</span></span><span className="muted">{formatTime(ev.receivedAt, p.timezone)}</span></div>
            ))}</div>
          )}
        </section>
      ) : null}

      {tab === 'contacts' || tab === 'recordings' ? (
        <section className="card">
          <h2 style={{ fontSize: 20 }}>{tab === 'contacts' ? 'Contacts' : 'Recordings'}</h2>
          {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
            <p className="muted">{tab === 'recordings' ? (p.live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).') : 'No contacts yet.'}</p>
          ) : (
            <div className="list">{list.map((item, i) => (
              <div className="row" key={item.id ?? i}><span className="who"><strong>{item.name}</strong><span className="muted">{item.email ?? item.date ?? ''}</span></span>{item.duration ? <span className="muted">{item.duration}</span> : null}</div>
            ))}</div>
          )}
        </section>
      ) : null}
    </>
  );
}
