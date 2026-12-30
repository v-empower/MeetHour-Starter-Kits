// Host dashboard › Webhooks: the latest events Meet Hour sent to the kit server (signature-checked there), and a
// button that sends a signed test event through the same path.
import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { useKit } from '../../kit-context';
import { isHostAuth, type WebhookEvent } from '../../api';
import { formatTime } from '../../fill';
import { usePolling } from '../../hooks';
import { LoadProblem } from '../../components/problems';
import { Alert, Badge, Button, Card, H2, ListRow, Loading, Mono, Muted, Screen } from '../../components/ui';

export default function Webhooks() {
  const { api, hostCode, signOut } = useKit();
  const [events, setEvents] = useState<WebhookEvent[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const auth = useCallback(async (e: unknown) => {
    if (!isHostAuth(e)) return false;
    await signOut();
    router.dismissTo('/host');
    return true;
  }, [signOut]);

  const load = useCallback(async () => {
    if (!hostCode) return;
    try {
      const overview = await api.host.overview(hostCode);
      setEvents(overview.events);
      setLoadError(null);
    } catch (e) {
      if (!(await auth(e))) setLoadError(e);
    }
  }, [api, hostCode, auth]);

  usePolling(load, 5000, Boolean(hostCode));

  async function test() {
    if (!hostCode) return;
    setNote('');
    setError('');
    setBusy(true);
    try {
      await api.host.webhookTest(hostCode);
      setNote('Test webhook received and its signature checked.');
      await load();
    } catch (e) {
      if (!(await auth(e))) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (hostCode === null) router.dismissTo('/host');
  }, [hostCode]);

  if (loadError && !events) return <Screen><LoadProblem error={loadError} onRetry={load} /></Screen>;

  return (
    <Screen>
      <Card>
        <H2>Webhook events</H2>
        <Muted>Point Meet Hour (Developers › Webhooks) at this address on your public URL. Each event's signature is checked with MEETHOUR_WEBHOOK_SECRET.</Muted>
        <Mono>/api/webhooks/meethour</Mono>
        <Button title="Send a test webhook" icon="send" onPress={test} busy={busy} />
        {note ? <Alert>{note}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
      </Card>
      {events === null ? <Loading text="Loading…" /> : events.length === 0 ? <Muted>No events yet.</Muted> : events.map((ev) => (
        <ListRow
          key={ev.id}
          mono
          title={ev.type}
          subtitle={`${ev.meetingId || '—'} · ${formatTime(ev.receivedAt)}`}
          right={ev.verified === false ? <Badge tone="wait">Not verified</Badge> : <Badge tone="live">Verified</Badge>}
        />
      ))}
    </Screen>
  );
}
