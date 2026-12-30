// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it full screen with the
// Meet Hour SDK. Not admitted yet: back to the waiting room. Leaving: the ended screen.
import { useCallback, useEffect, useState } from 'react';
import { StatusBar, View } from 'react-native';
import { router, useLocalSearchParams } from '../../nav';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKit } from '../../kit-context';
import { KitApiError, type Join } from '../../api';
import { getBookingToken } from '../../storage';
import { useMounted } from '../../hooks';
import { Meeting } from '../../components/Meeting';
import { JoinProblem } from '../../components/problems';
import { Loading, Screen } from '../../components/ui';

export default function Visit() {
  const { id, t: tokenParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const { api, useCase: u, f } = useKit();
  const insets = useSafeAreaInsets();
  const mounted = useMounted();
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<KitApiError | null>(null);
  const [token, setToken] = useState<string | null>(tokenParam || null);

  const load = useCallback(async () => {
    setProblem(null);
    const bookingToken = tokenParam || (await getBookingToken(String(id)));
    setToken(bookingToken);
    try {
      const r = await api.join(String(id), bookingToken);
      if (mounted.current) setJoin(r.join);
    } catch (e) {
      if (!mounted.current) return;
      const err = e instanceof KitApiError ? e : new KitApiError(String(e), 'unknown', 0, '');
      if (err.code === 'not_admitted') {
        router.replace({ pathname: '/waiting/[id]', params: { id: String(id), ...(bookingToken ? { t: bookingToken } : {}) } });
      } else {
        setProblem(err);
      }
    }
  }, [api, id, tokenParam, mounted]);

  useEffect(() => {
    load();
  }, [load]);

  if (problem) {
    return (
      <Screen contentContainerStyle={{ paddingTop: insets.top + 24 }}>
        <JoinProblem error={problem} onRetry={load} />
      </Screen>
    );
  }
  if (!join) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <Loading text={`Getting your ${u.session.noun} ready…`} />
      </View>
    );
  }
  return (
    <>
      <StatusBar barStyle="light-content" />
      <Meeting
        join={join}
        title={f(u.copy.visit.title)}
        leaveLabel={f(u.copy.visit.leave)}
        onEnd={() => router.replace({ pathname: '/ended', params: { who: 'guest', id: String(id), ...(token ? { t: token } : {}) } })}
      />
    </>
  );
}
