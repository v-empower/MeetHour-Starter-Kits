// Host dashboard › Contacts / Recordings / Webhooks: lists from the kit server (your Meet Hour account in live mode),
// and a signed test event for the kit's own webhook receiver.
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { errorMessage, isHostAuth, type Contact, type Recording, type WebhookEvent } from '../lib/api';
import { formatTime } from '../lib/fill';
import { Screen } from '../components/Screen';
import { LoadProblem } from '../components/problems';
import { Alert, Badge, Button, ListRow, Loading, Muted } from '../components/ui';

type Kind = 'contacts' | 'recordings' | 'webhooks';
type Item = Contact | Recording | WebhookEvent;
const TITLES: Record<Kind, string> = { contacts: 'Contacts', recordings: 'Recordings', webhooks: 'Webhooks' };

export default function HostList() {
  const { kind: raw } = useParams<{ kind: string }>();
  const kind: Kind = raw === 'recordings' || raw === 'webhooks' ? raw : 'contacts';
  const { api, hostCode, signOut, mode, apiBase } = useKit();
  const nav = useNav();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!hostCode) return;
    setError(null);
    try {
      if (kind === 'contacts') setItems((await api.host.contacts(hostCode)).contacts);
      else if (kind === 'recordings') setItems((await api.host.recordings(hostCode)).recordings);
      else setItems((await api.host.overview(hostCode)).events);
    } catch (e) {
      if (isHostAuth(e)) {
        await signOut();
        nav.backTo('/host');
      } else {
        setError(e);
      }
    }
  }, [api, hostCode, kind, signOut, nav]);

  useEffect(() => {
    if (hostCode === null) nav.backTo('/host');
    else if (hostCode) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostCode, kind]);

  async function sendTest() {
    if (!hostCode) return;
    setBusy(true);
    setNote('');
    try {
      const r = await api.host.webhookTest(hostCode);
      setNote(`Test event sent${r.event?.verified ? ' and verified' : ''}.`);
      await load();
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const empty = kind === 'recordings'
    ? mode === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).'
    : kind === 'webhooks' ? 'No events yet. Point a Meet Hour webhook at <kit address>/api/webhooks/meethour, or send a test event.' : 'No contacts yet.';

  return (
    <Screen title={TITLES[kind]} back="/host">
      <div className="kit-stack">
        {kind === 'webhooks' ? <Button title="Send a test event" iconName="zap" onClick={sendTest} busy={busy} /> : null}
        {note ? <Alert>{note}</Alert> : null}
        {error ? <LoadProblem error={error} apiBase={apiBase} onRetry={load} /> : items === null ? <Loading /> : items.length === 0 ? <Muted>{empty}</Muted> : items.map((item, i) => (
          'type' in item ? (
            <ListRow key={item.id ?? i} title={item.type} subtitle={`${formatTime(item.receivedAt)}${item.meetingId ? ` · ${item.meetingId}` : ''}`}>
              {item.verified === false ? <Badge tone="wait">Not verified</Badge> : <Badge tone="live">Verified</Badge>}
            </ListRow>
          ) : 'email' in item ? (
            <ListRow key={item.id ?? i} title={item.name} subtitle={item.email} />
          ) : (
            <ListRow key={`${item.meetingId}-${i}`} title={item.name} subtitle={[item.date, item.duration].filter(Boolean).join(' · ')} />
          )
        ))}
      </div>
    </Screen>
  );
}
