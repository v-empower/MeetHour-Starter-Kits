// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from '../nav';
import { useKit } from '../kit-context';
import { errorMessage, isUnreachable, type Session, type Slot } from '../api';
import { needsPayment } from '../features';
import { formatClock, formatTime, nextWeekdays, ymd } from '../fill';
import { saveBooking } from '../storage';
import { LoadProblem } from '../components/problems';
import { Alert, Badge, Button, Card, Chip, Field, H2, Loading, Muted, Screen } from '../components/ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Book() {
  const { useCase: u, f, api, t } = useKit();
  const copy = u.copy.book;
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
      // Paid bookings: the payment step first (the seat is held meanwhile).
      router.replace({ pathname: needsPayment(r.booking) ? '/pay/[id]' : '/waiting/[id]', params: { id: r.booking.id, t: r.guestToken } });
    } catch (e) {
      setBusy(false);
      if (isUnreachable(e)) setLoadError(e);
      else setError(errorMessage(e));
      // A taken slot or a full session: show the fresh picture.
      if ((e as { code?: string }).code === 'taken' || (e as { code?: string }).code === 'full') load();
    }
  }

  const picker = flow === 'one_to_one' ? (
    <Card>
      <H2>{f(copy.slots)}</H2>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingBottom: 2 }} accessibilityLabel="Day">
        {days.map((d) => (
          <Chip
            key={ymd(d)}
            sub={d.toLocaleDateString(undefined, { weekday: 'short' })}
            label={d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            selected={day === ymd(d)}
            onPress={() => { setDay(ymd(d)); setPick(''); }}
            style={{ minWidth: 76 }}
          />
        ))}
      </ScrollView>
      {slots === null ? (loadError ? null : <Loading text="Loading…" />) : slots.length === 0 ? <Muted>{f(copy.noSlots)}</Muted> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityLabel="Time">
          {slots.map((s) => (
            <Chip
              key={s.startsAt}
              label={formatClock(s.startsAt)}
              selected={pick === s.startsAt}
              disabled={!s.available}
              strike={!s.available}
              onPress={() => setPick(s.startsAt)}
              style={{ minWidth: 84 }}
              accessibilityLabel={`${formatClock(s.startsAt)}${s.available ? '' : ', taken'}`}
            />
          ))}
        </View>
      )}
      <Muted style={{ fontSize: 14 }}>
        Times in your time zone{deviceZone ? ` (${deviceZone})` : ''}.{timezone && deviceZone && timezone !== deviceZone ? ` The ${u.hostLabel.toLowerCase()} works in ${timezone}.` : ''}
      </Muted>
    </Card>
  ) : flow === 'group' || flow === 'webinar' ? (
    <Card>
      <H2>{f(u.session.nounPlural)}</H2>
      {sessions === null ? (loadError ? null : <Loading text="Loading…" />) : sessions.length === 0 ? <Muted>Nothing scheduled yet.</Muted> : (
        <View style={{ gap: 10 }} accessibilityRole="radiogroup">
          {sessions.map((s) => {
            const selected = pick === s.id;
            const seats = s.seatsLeft ? f(copy.seats ?? '{count} seats left', { count: s.seatsLeft }) : f(copy.full ?? 'Full');
            return (
              <Pressable
                key={s.id}
                onPress={() => setPick(s.id)}
                disabled={!s.seatsLeft}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !s.seatsLeft }}
                accessibilityLabel={`${s.title}, ${formatTime(s.startsAt)}, ${s.durationMin} minutes, ${seats}`}
                style={({ pressed }) => ({
                  flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 14, borderRadius: 12,
                  borderWidth: selected ? 2 : 1, borderColor: selected ? t.primary : t.border,
                  backgroundColor: selected ? t.primarySoft : pressed ? t.surface : t.card, opacity: s.seatsLeft ? 1 : 0.55,
                })}
              >
                <View style={{ flex: 1, minWidth: 160 }}>
                  <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{s.title}</Text>
                  <Text style={{ color: t.muted, fontSize: 14 }}>{formatTime(s.startsAt)} · {s.durationMin} min</Text>
                </View>
                <Badge tone={s.status === 'live' ? 'live' : s.seatsLeft ? 'neutral' : 'wait'}>{s.status === 'live' ? `Live · ${seats}` : seats}</Badge>
              </Pressable>
            );
          })}
        </View>
      )}
    </Card>
  ) : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'android' ? 'height' : undefined}>
      <Screen>
        {/* The screen title is in the header (the use case's booking title). */}
        <Muted>{f(copy.intro)}</Muted>
        {loadError ? <LoadProblem error={loadError} onRetry={load} /> : null}
        {picker}
        <Card>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label={f(copy.name)} value={name} onChangeText={setName} autoComplete="name" textContentType="name" maxLength={60} returnKeyType="next" />
          <Field label={f(copy.email)} value={email} onChangeText={setEmail} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          {copy.notes ? <Field label={f(copy.notes)} value={notes} onChangeText={setNotes} multiline maxLength={500} /> : null}
          <Button title={busy ? 'Please wait…' : f(copy.submit)} onPress={submit} busy={busy} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
