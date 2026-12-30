// The host's side of a session: joins as moderator (admits from the lobby, can end the meeting for everyone), or, with
// ?observe=1 (quality review), as the silent observer: POST /host/sessions/{id}/observe, the read-only toolbar, chat,
// raise hand and invite off, microphone and camera off. In demo mode the observer is visible (join.observerVisible)
// and the meeting bar says so.
import { useCallback, useEffect, useState } from 'react';
import { StatusBar, View } from 'react-native';
import { router, useLocalSearchParams } from '../../../nav';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKit } from '../../../kit-context';
import { isHostAuth, KitApiError, type Join } from '../../../api';
import { useMounted } from '../../../hooks';
import { observeModel } from '../../../screens';
import { observerCopy } from '../../../features';
import { Meeting } from '../../../components/Meeting';
import { JoinProblem } from '../../../components/problems';
import { Loading, Screen } from '../../../components/ui';

export default function HostSession() {
  const { id, observe } = useLocalSearchParams<{ id: string; observe?: string }>();
  const observing = observe === '1' || observe === 'true';
  const { api, hostCode, useCase: u, signOut } = useKit();
  const insets = useSafeAreaInsets();
  const mounted = useMounted();
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<KitApiError | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    if (!hostCode) {
      router.dismissTo('/host');
      return;
    }
    try {
      // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
      const r = observing ? await api.host.observe(hostCode, String(id)) : await api.host.join(hostCode, String(id), u.hostLabel);
      if (mounted.current) setJoin(r.join);
    } catch (e) {
      if (!mounted.current) return;
      if (isHostAuth(e)) {
        await signOut();
        router.dismissTo('/host');
        return;
      }
      setProblem(e instanceof KitApiError ? e : new KitApiError(String(e), 'unknown', 0, ''));
    }
  }, [api, hostCode, id, u.hostLabel, mounted, signOut, observing]);

  useEffect(() => {
    if (hostCode !== undefined) load();
  }, [hostCode, load]);

  if (problem) {
    return (
      <Screen contentContainerStyle={{ paddingTop: insets.top + 24 }}>
        <JoinProblem error={problem} onRetry={load} backTo="/host" />
      </Screen>
    );
  }
  if (!join) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <Loading text={observing ? `${observerCopy(u).title}…` : 'Starting…'} />
      </View>
    );
  }
  return (
    <>
      <StatusBar barStyle="light-content" />
      {observing ? (
        <Meeting
          join={join}
          observer
          title={observeModel(u, join).title}
          notice={observeModel(u, join).notice}
          leaveLabel="Leave"
          onEnd={() => router.replace({ pathname: '/ended', params: { who: 'host' } })}
        />
      ) : (
        <Meeting join={join} title={`${u.hostLabel} view`} leaveLabel="Leave" onEnd={() => router.replace({ pathname: '/ended', params: { who: 'host' } })} />
      )}
    </>
  );
}
