// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it full screen with the
// Meet Hour SDK. Not admitted yet: back to the waiting room; not paid yet (402): the payment step. Leaving: the ended
// screen. Use cases that sell (live shopping, fundraising) get a shop button in the meeting bar, opening the shop in a
// sheet over the meeting.
import { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, StatusBar, View } from 'react-native';
import { router, useLocalSearchParams } from '../../nav';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKit } from '../../kit-context';
import { isPaymentRequired, KitApiError, type Join } from '../../api';
import { getBookingToken } from '../../storage';
import { useMounted } from '../../hooks';
import { sellsProducts, shopCopy } from '../../features';
import { Meeting } from '../../components/Meeting';
import { JoinProblem } from '../../components/problems';
import { Shop } from '../../components/Shop';
import { Button, H1, Loading, Screen } from '../../components/ui';

export default function Visit() {
  const { id, t: tokenParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const { api, useCase: u, f, payments, t } = useKit();
  const insets = useSafeAreaInsets();
  const mounted = useMounted();
  const [join, setJoin] = useState<Join | null>(null);
  const [problem, setProblem] = useState<KitApiError | null>(null);
  const [token, setToken] = useState<string | null>(tokenParam || null);
  const sells = sellsProducts(payments);
  const [shopOpen, setShopOpen] = useState(false);
  const [buyer, setBuyer] = useState<{ name: string; email: string } | null>(null);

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
      } else if (isPaymentRequired(err)) {
        // Paid bookings: not paid yet, so the payment step.
        router.replace({ pathname: '/pay/[id]', params: { id: String(id), ...(bookingToken ? { t: bookingToken } : {}) } });
      } else {
        setProblem(err);
      }
    }
  }, [api, id, tokenParam, mounted]);

  useEffect(() => {
    load();
  }, [load]);

  // The shop's order form starts with the booking's name and e-mail.
  useEffect(() => {
    if (!sells || !token) return;
    api.booking(String(id), token).then((r) => mounted.current && setBuyer({ name: r.booking.name, email: r.booking.email }), () => undefined);
  }, [sells, api, id, token, mounted]);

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
        action={sells ? { label: f(shopCopy(u).title), onPress: () => setShopOpen(true) } : undefined}
        onEnd={() => router.replace({ pathname: '/ended', params: { who: 'guest', id: String(id), ...(token ? { t: token } : {}) } })}
      />
      {sells ? (
        <Modal
          visible={shopOpen}
          animationType="slide"
          presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined}
          onRequestClose={() => setShopOpen(false)}
        >
          <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === 'ios' ? 0 : insets.top }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16 }}>
              <H1 style={{ fontSize: 22 }}>{f(u.copy.visit.title)}</H1>
              <Button title="Close" small variant="ghost" onPress={() => setShopOpen(false)} />
            </View>
            <Screen>
              <Shop prefill={buyer} />
            </Screen>
          </View>
        </Modal>
      ) : null}
    </>
  );
}
