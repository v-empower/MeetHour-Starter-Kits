// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). The loader
// gives the days and the chosen day's free times (?date=) or the sessions; the action books and opens the waiting room.
import { useState, type FormEvent } from 'react';
import { data, Form, redirect, useActionData, useLoaderData, useNavigation, useSearchParams } from 'react-router';
import type { Route } from './+types/book';
import * as pages from '../.server/pages';
import * as kit from '../.server/service';
import { problem } from '../.server/api';
import { fillWith, formatTime } from '../lib/fill';
import { pageMeta } from '../lib/meta';

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, 'Book');

export function loader({ request }: Route.LoaderArgs) {
  return pages.book(new URL(request.url));
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const value = (k: string) => String(form.get(k) ?? '');
  try {
    const { booking, guestToken } = await kit.createBooking({
      name: value('name'), email: value('email'), notes: value('notes'), startsAt: value('startsAt') || undefined, sessionId: value('sessionId') || undefined,
    });
    return redirect(`/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}`);
  } catch (e) {
    const p = problem(e);
    return data({ error: p.body.message }, { status: p.status });
  }
}

export default function Book() {
  const d = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [, setSearchParams] = useSearchParams();
  const { flow, copy } = d;
  const [pick, setPick] = useState(() => (flow === 'group' || flow === 'webinar' ? d.sessions.find((s) => s.seatsLeft > 0)?.id ?? '' : ''));
  const [error, setError] = useState('');
  const picker = flow === 'one_to_one' || flow === 'group' || flow === 'webinar';
  const busy = navigation.state !== 'idle' && navigation.formMethod === 'POST';
  // The day being loaded (a day button was pressed), else the loader's day.
  const loadingDay = navigation.state === 'loading' && navigation.location.pathname === '/book' && !navigation.formMethod
    ? new URLSearchParams(navigation.location.search).get('date') : null;
  const day = loadingDay ?? d.day;

  function check(e: FormEvent<HTMLFormElement>) {
    setError('');
    if (flow !== 'queue' && !pick) {
      e.preventDefault();
      setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.');
    }
  }

  const message = error || (!busy ? result?.error : '');
  return (
    <div className="page"><div className="wrap">
      <div className="page-head"><div><h1>{d.heading}</h1><p className="muted" style={{ margin: '8px 0 0' }}>{copy.intro ?? ''}</p></div></div>
      <Form method="post" id="book-form" className={picker ? 'layout-2' : ''} noValidate onSubmit={check}>
        {flow === 'one_to_one' ? (
          <section className="card" aria-labelledby="slots-title">
            <h2 id="slots-title" style={{ fontSize: 20 }}>{copy.slots ?? ''}</h2>
            <div className="days" role="group" aria-label="Day">
              {d.days.map((x) => (
                <button type="button" className="day" key={x.date} aria-pressed={day === x.date} data-day={x.date}
                  onClick={() => { setPick(''); setSearchParams({ date: x.date }, { replace: true, preventScrollReset: true }); }}>
                  <small>{x.weekday}</small>{x.label}
                </button>
              ))}
            </div>
            <div>
              {loadingDay ? <p className="muted">Loading…</p> : d.slots.length === 0 ? <p className="muted">{copy.noSlots}</p> : (
                <div className="slots" role="group" aria-label="Time">
                  {d.slots.map((s) => (
                    <button type="button" className="slot" key={s.startsAt} disabled={!s.available} aria-pressed={pick === s.startsAt} data-at={s.startsAt}
                      onClick={() => setPick(s.startsAt)}>{s.label}</button>
                  ))}
                </div>
              )}
            </div>
            <p className="muted" style={{ marginTop: 12, fontSize: 14 }}>Times in {d.timezone}.</p>
            <input type="hidden" name="startsAt" value={pick} />
          </section>
        ) : flow === 'group' || flow === 'webinar' ? (
          <section className="card" aria-labelledby="sessions-title">
            <h2 id="sessions-title" style={{ fontSize: 20 }}>{d.sessionsTitle}</h2>
            {d.sessions.length === 0 ? <p className="muted">Nothing scheduled yet.</p> : (
              <div className="list" role="group">
                {d.sessions.map((s) => (
                  <button type="button" className="row session-pick" key={s.id} disabled={!s.seatsLeft} aria-pressed={pick === s.id} data-session={s.id}
                    style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' }} onClick={() => setPick(s.id)}>
                    <span className="who"><strong>{s.title}</strong><span className="muted">{`${formatTime(s.startsAt, d.timezone)} · ${s.durationMin} min`}</span></span>
                    <span className="badge">{s.seatsLeft ? fillWith(copy.seats || '{count} seats left', { count: s.seatsLeft }) : copy.full || 'Full'}</span>
                  </button>
                ))}
              </div>
            )}
            <input type="hidden" name="sessionId" value={pick} />
          </section>
        ) : null}
        <section className="card" aria-label="Your details" data-details="" style={picker ? undefined : { maxWidth: 560 }}>
          {message ? <div className="alert error" role="alert">{message}</div> : null}
          <div className="field"><label htmlFor="name">{copy.name || 'Your name'}</label><input className="input" id="name" name="name" autoComplete="name" required maxLength={60} /></div>
          <div className="field"><label htmlFor="email">{copy.email || 'E-mail'}</label><input className="input" id="email" name="email" type="email" autoComplete="email" required={flow !== 'queue'} /></div>
          {copy.notes ? <div className="field"><label htmlFor="notes">{copy.notes}</label><textarea className="input" id="notes" name="notes" maxLength={500} /></div> : null}
          <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Please wait…' : copy.submit || 'Book'}</button>
        </section>
      </Form>
    </div></div>
  );
}
