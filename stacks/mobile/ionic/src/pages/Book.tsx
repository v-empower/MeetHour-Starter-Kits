// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { errorMessage, isUnreachable, type Session, type Slot } from '../lib/api';
import { bookModel, seatsLabel, type BookModel } from '../lib/screens';
import { formatClock, formatTime, nextWeekdays, ymd } from '../lib/fill';
import type { UseCase } from '../lib/kit';
import { saveBooking } from '../lib/storage';
import { Screen } from '../components/Screen';
import { LoadProblem } from '../components/problems';
import { Alert, Badge, Button, Card, Chip, Field, H2, Loading, Muted } from '../components/ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BookViewProps {
  m: BookModel; u: UseCase; days: Date[]; day: string; slots: Slot[] | null; sessions: Session[] | null; pick: string;
  name: string; email: string; notes: string; error?: string; busy?: boolean; problem?: ReactNode;
  deviceZone?: string; timezone?: string;
  onDay?: (day: string) => void; onPick?: (value: string) => void; onName?: (v: string) => void; onEmail?: (v: string) => void;
  onNotes?: (v: string) => void; onSubmit?: () => void;
}

export function BookView(p: BookViewProps) {
  const { m, u } = p;
  const noop = () => undefined;
  const picker = m.picker === 'slots' ? (
    <Card testId="slots">
      <H2>{m.pickerTitle}</H2>
      <div className="kit-chips kit-chips--scroll" aria-label="Day">
        {p.days.map((d) => (
          <Chip
            key={ymd(d)}
            sub={d.toLocaleDateString(undefined, { weekday: 'short' })}
            label={d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            selected={p.day === ymd(d)}
            onClick={() => p.onDay?.(ymd(d))}
          />
        ))}
      </div>
      {p.slots === null ? (p.problem ? null : <Loading />) : p.slots.length === 0 ? <Muted>{m.noSlots}</Muted> : (
        <div className="kit-chips" aria-label="Time">
          {p.slots.map((s) => (
            <Chip
              key={s.startsAt}
              label={formatClock(s.startsAt)}
              selected={p.pick === s.startsAt}
              disabled={!s.available}
              strike={!s.available}
              onClick={() => p.onPick?.(s.startsAt)}
              ariaLabel={`${formatClock(s.startsAt)}${s.available ? '' : ', taken'}`}
            />
          ))}
        </div>
      )}
      <Muted small>
        Times in your time zone{p.deviceZone ? ` (${p.deviceZone})` : ''}.{p.timezone && p.deviceZone && p.timezone !== p.deviceZone ? ` The ${u.hostLabel.toLowerCase()} works in ${p.timezone}.` : ''}
      </Muted>
    </Card>
  ) : m.picker === 'sessions' ? (
    <Card testId="sessions">
      <H2>{m.pickerTitle}</H2>
      {p.sessions === null ? (p.problem ? null : <Loading />) : p.sessions.length === 0 ? <Muted>Nothing scheduled yet.</Muted> : (
        <div className="kit-stack" role="radiogroup">
          {p.sessions.map((s) => {
            const selected = p.pick === s.id;
            const seats = seatsLabel(u, s.seatsLeft);
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!s.seatsLeft}
                className={`kit-session${selected ? ' kit-session--on' : ''}`}
                onClick={() => p.onPick?.(s.id)}
              >
                <span className="kit-session__text">
                  <span className="kit-session__title">{s.title}</span>
                  <span className="kit-session__sub">{formatTime(s.startsAt)} · {s.durationMin} min</span>
                </span>
                <Badge tone={s.status === 'live' ? 'live' : s.seatsLeft ? 'neutral' : 'wait'}>{s.status === 'live' ? `Live · ${seats}` : seats}</Badge>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  ) : null;

  return (
    <div className="kit-stack" data-testid="book">
      {/* The screen title is in the header (the use case's booking title). */}
      {m.intro ? <Muted>{m.intro}</Muted> : null}
      {p.problem}
      {picker}
      <Card testId="book-form">
        {p.error ? <Alert tone="error">{p.error}</Alert> : null}
        <Field label={m.name} value={p.name} onChange={p.onName ?? noop} maxLength={60} autocomplete="name" />
        <Field label={m.email} value={p.email} onChange={p.onEmail ?? noop} type="email" inputMode="email" autocomplete="email" />
        {m.notes ? <Field label={m.notes} value={p.notes} onChange={p.onNotes ?? noop} multiline maxLength={500} /> : null}
        <Button title={p.busy ? 'Please wait…' : m.submit} onClick={p.onSubmit} busy={p.busy} testId="book-submit" />
      </Card>
    </div>
  );
}

export default function Book() {
  const { useCase: u, api, apiBase } = useKit();
  const nav = useNav();
  const m = bookModel(u);
  const flow = u.flow;
  const days = useMemo(() => nextWeekdays(7), []);
  const deviceZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [day, setDay] = useState(ymd(days[0]));
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [timezone, setTimezone] = useState<string | undefined>(undefined);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      if (flow === 'one_to_one') {
        setSlots(null);
        const r = await api.slots(day);
        setSlots(r.slots);
        setTimezone(r.timezone);
      } else if (flow === 'group' || flow === 'webinar') {
        const r = await api.sessions();
        setSessions(r.sessions);
        setPick((current) => current || (r.sessions.find((s) => s.seatsLeft > 0)?.id ?? ''));
      }
    } catch (e) {
      setLoadError(e);
    }
  }, [api, day, flow]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit() {
    setError('');
    if (flow !== 'queue' && !pick) return setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.');
    if (!name.trim()) return setError('Please enter your name.');
    if ((flow !== 'queue' || email.trim()) && !EMAIL.test(email.trim())) return setError('Please enter a valid e-mail address.');
    setBusy(true);
    try {
      const r = await api.book({
        name: name.trim(), email: email.trim(), notes: notes.trim(),
        ...(flow === 'one_to_one' ? { startsAt: pick } : {}),
        ...(flow === 'group' || flow === 'webinar' ? { sessionId: pick } : {}),
      });
      await saveBooking({
        id: r.booking.id, title: r.session.title, startsAt: r.session.startsAt, durationMin: r.session.durationMin,
        name: r.booking.name, email: r.booking.email,
      }, r.guestToken);
      setBusy(false);
      // Paid bookings: the payment step first (the seat is held meanwhile).
      nav.replace(`${m.next(r.booking) === '/pay/[id]' ? '/pay' : '/waiting'}/${encodeURIComponent(r.booking.id)}`);
    } catch (e) {
      setBusy(false);
      if (isUnreachable(e)) setLoadError(e);
      else setError(errorMessage(e));
      // A taken slot or a full session: show the fresh picture.
      const code = (e as { code?: string }).code;
      if (code === 'taken' || code === 'full') load();
    }
  }

  return (
    <Screen title={m.title} back="/">
      <BookView
        m={m}
        u={u}
        days={days}
        day={day}
        slots={slots}
        sessions={sessions}
        pick={pick}
        name={name}
        email={email}
        notes={notes}
        error={error}
        busy={busy}
        deviceZone={deviceZone}
        timezone={timezone}
        problem={loadError ? <LoadProblem error={loadError} apiBase={apiBase} onRetry={load} /> : null}
        onDay={(d) => {
          setDay(d);
          setPick('');
        }}
        onPick={setPick}
        onName={setName}
        onEmail={setEmail}
        onNotes={setNotes}
        onSubmit={submit}
      />
    </Screen>
  );
}
