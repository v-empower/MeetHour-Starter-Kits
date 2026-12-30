// Host dashboard › Contacts / Recordings: a list from the kit server (your Meet Hour account in live mode).
import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { useKit } from '../kit-context';
import { isHostAuth, type Contact, type Recording } from '../api';
import { LoadProblem } from './problems';
import { ListRow, Loading, Muted, Screen } from './ui';

export function HostList({ kind }: { kind: 'contacts' | 'recordings' }) {
  const { api, hostCode, signOut, mode } = useKit();
  const [items, setItems] = useState<(Contact | Recording)[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!hostCode) return;
    setError(null);
    try {
      setItems(kind === 'contacts' ? (await api.host.contacts(hostCode)).contacts : (await api.host.recordings(hostCode)).recordings);
    } catch (e) {
      if (isHostAuth(e)) {
        await signOut();
        router.dismissTo('/host');
      } else {
        setError(e);
      }
    }
  }, [api, hostCode, kind, signOut]);

  useEffect(() => {
    if (hostCode === null) router.dismissTo('/host');
    else load();
  }, [hostCode, load]);

  if (error) return <Screen><LoadProblem error={error} onRetry={load} /></Screen>;
  if (items === null) return <Screen><Loading text="Loading…" /></Screen>;
  if (items.length === 0) {
    return (
      <Screen>
        <Muted>
          {kind === 'recordings'
            ? mode === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).'
            : 'No contacts yet.'}
        </Muted>
      </Screen>
    );
  }
  return (
    <Screen>
      {items.map((item, i) => 'email' in item ? (
        <ListRow key={item.id ?? i} title={item.name} subtitle={item.email} />
      ) : (
        <ListRow key={`${item.meetingId}-${i}`} title={item.name} subtitle={[item.date, item.duration].filter(Boolean).join(' · ')} />
      ))}
    </Screen>
  );
}
