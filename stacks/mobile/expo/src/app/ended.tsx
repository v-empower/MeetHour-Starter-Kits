// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKit } from '../kit-context';
import { hasBooking } from '../kit';
import { Button, Card, H1, Icon, Muted, Screen } from '../components/ui';

export default function Ended() {
  const { who, id, t: token } = useLocalSearchParams<{ who?: string; id?: string; t?: string }>();
  const { useCase: u, f, t } = useKit();
  const insets = useSafeAreaInsets();
  const host = who === 'host';
  return (
    <Screen contentContainerStyle={{ paddingTop: insets.top + 48 }}>
      <Card style={{ gap: 14 }}>
        <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: t.primarySoft }}>
          <Icon name="check" color={t.link} size={26} />
        </View>
        <H1>{f(u.copy.visit.ended)}</H1>
        <Muted>{host ? `You left the ${u.session.noun}. ${u.guestLabel}s who are still in it can carry on until it ends.` : `You can close the app, or book another ${u.session.noun}.`}</Muted>
        {host ? (
          <Button title="Back to the dashboard" onPress={() => router.dismissTo('/host')} />
        ) : (
          <>
            <Button title="Back to home" onPress={() => router.dismissTo('/')} />
            {id ? (
              <Button
                title="Rejoin"
                variant="ghost"
                icon="video"
                onPress={() => router.replace({ pathname: '/visit/[id]', params: { id, ...(token ? { t: token } : {}) } })}
              />
            ) : null}
            {hasBooking(u) ? <Button title={f(u.copy.cta)} variant="ghost" onPress={() => router.replace('/book')} /> : null}
          </>
        )}
      </Card>
    </Screen>
  );
}
