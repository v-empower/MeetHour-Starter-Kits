// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { fillWith, formatTime, type Vars } from '../../lib/fill';
import { api, rememberBooking } from '../../lib/client';
import { useHydrated } from '../../kit-data';

interface Slot { startsAt: string; available: boolean }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; status: string }

function nextDays(count: number) {
  const out: Date[] = [];
  const d = new Date();
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function BookForm({ flow, copy, vars, timezone }: { flow: string; copy: Record<string, string>; vars: Vars; timezone: string }) {
  const navigate = useNavigate();
  const f = (s: string | undefined, extra: Vars = {}) => fillWith(s, { ...vars, ...extra });
  // The days are the browser's (its date and language), so they are drawn once the page runs in the browser.
  const hydrated = useHydrated();
  const days = useMemo(() => (hydrated ? nextDays(7) : []), [hydrated]);
  const [day, setDay] = useState('');
  useEffect(() => { if (days.length && !day) setDay(ymd(days[0])); }, [days, day]);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [pick, setPick] = useState<string>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (flow === 'one_to_one') {
      if (!day) return;
      setSlots(null);
      api<{ slots: Slot[] }>(`/api/kit/slots?date=${day}`).then((r) => setSlots(r.slots)).catch((e) => setError(e.message));
    } else if (flow === 'group' || flow === 'webinar') {
      api<{ sessions: Session[] }>('/api/kit/sessions').then((r) => { setSessions(r.sessions); setPick(r.sessions.find((s) => s.seatsLeft > 0)?.id ?? ''); }).catch((e) => setError(e.message));
    }
  }, [flow, day]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.currentTarget);
    const body: Record<string, string> = { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), notes: String(form.get('notes') ?? '') };
    if (flow === 'one_to_one') body.startsAt = pick;
    if (flow === 'group' || flow === 'webinar') body.sessionId = pick;
    if ((flow !== 'queue') && !pick) return setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.');
    setBusy(true);
    try {
      const r = await api<{ booking: { id: string }; guestToken: string }>('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
      rememberBooking(r.booking.id, r.guestToken);
      navigate(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const picker = flow === 'one_to_one' ? (
    <section className="card" aria-labelledby="slots-title">
      <h2 id="slots-title" style={{ fontSize: 20 }}>{f(copy.slots)}</h2>
      <div className="days" role="group" aria-label="Day">
        {days.map((d) => (
          <button type="button" key={ymd(d)} className="day" aria-pressed={day === ymd(d)} onClick={() => { setDay(ymd(d)); setPick(''); }}>
            <small>{d.toLocaleDateString(undefined, { weekday: 'short' })}</small>{d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          </button>
        ))}
      </div>
      {slots === null ? <p className="muted">Loading…</p> : slots.length === 0 ? <p className="muted">{f(copy.noSlots)}</p> : (
        <div className="slots" role="group" aria-label="Time">
          {slots.map((s) => (
            <button type="button" key={s.startsAt} className="slot" disabled={!s.available} aria-pressed={pick === s.startsAt} onClick={() => setPick(s.startsAt)}>
              {new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(s.startsAt))}
            </button>
          ))}
        </div>
      )}
      <p className="muted" style={{ marginTop: 12, fontSize: 14 }}>Times in {timezone}.</p>
    </section>
  ) : flow === 'group' || flow === 'webinar' ? (
    <section className="card" aria-labelledby="sessions-title">
      <h2 id="sessions-title" style={{ fontSize: 20 }}>{f(vars.nounPlural as string)}</h2>
      {sessions === null ? <p className="muted">Loading…</p> : sessions.length === 0 ? <p className="muted">Nothing scheduled yet.</p> : (
        <div className="list" role="group">
          {sessions.map((s) => (
            <button type="button" key={s.id} className="row session-pick" style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' }}
              aria-pressed={pick === s.id} disabled={!s.seatsLeft} onClick={() => setPick(s.id)}>
              <span className="who"><strong>{s.title}</strong><span className="muted">{formatTime(s.startsAt, timezone)} · {s.durationMin} min</span></span>
              <span className="badge">{s.seatsLeft ? f(copy.seats ?? '{count} seats left', { count: s.seatsLeft }) : f(copy.full ?? 'Full')}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  ) : null;

  return (
    <form className={picker ? 'layout-2' : ''} onSubmit={submit} noValidate>
      {picker}
      <section className="card" aria-label="Your details" style={picker ? undefined : { maxWidth: 560 }}>
        {error ? <div className="alert error" role="alert">{error}</div> : null}
        <div className="field"><label htmlFor="name">{f(copy.name)}</label><input className="input" id="name" name="name" autoComplete="name" required maxLength={60} /></div>
        <div className="field"><label htmlFor="email">{f(copy.email)}</label><input className="input" id="email" name="email" type="email" autoComplete="email" required={flow !== 'queue'} /></div>
        {copy.notes ? <div className="field"><label htmlFor="notes">{f(copy.notes)}</label><textarea className="input" id="notes" name="notes" maxLength={500} /></div> : null}
        <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Please wait…' : f(copy.submit)}</button>
      </section>
    </form>
  );
}
