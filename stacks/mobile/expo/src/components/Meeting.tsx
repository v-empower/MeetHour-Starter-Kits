// The Meet Hour meeting, full screen, with the official React Native SDK (react-native-meet-hour-sdk › MeetHourView).
// The options come from the kit API's join answer (src/join.ts); leaving the meeting calls onEnd.
import { useEffect, useMemo, useRef } from 'react';
import { BackHandler, NativeModules, Platform, StyleSheet, UIManager, View } from 'react-native';
import { router } from 'expo-router';
import MeetHour, { MeetHourView } from 'react-native-meet-hour-sdk';
import type { Join } from '../api';
import { meetHourOptions } from '../join';
import { Body, Button, Card, H2, Mono, Muted } from './ui';

/** True when the SDK's native code is part of this build (it is not in Expo Go, nor in a build made without it). */
export function meetHourSdkLinked(): boolean {
  if (NativeModules.MeetHour) return true;
  try {
    return Boolean(UIManager.hasViewManagerConfig?.('MeetHourView'));
  } catch {
    return false;
  }
}

export function Meeting({ join, onEnd, onJoined }: { join: Join; onEnd: (reason: 'left' | 'error', detail?: string) => void; onJoined?: () => void }) {
  // MeetHourView joins again whenever `options` changes identity, so it is built once per join answer.
  const options = useMemo(() => meetHourOptions(join), [join]);
  const ended = useRef(false);
  const end = (reason: 'left' | 'error', detail?: string) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(reason, detail);
  };

  // Android back button: leave the meeting the same way as its own hang-up button.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      try {
        MeetHour?.hangUp?.();
      } catch {
        /* the view is unmounted below anyway */
      }
      end('left');
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!meetHourSdkLinked()) return <SdkMissing />;

  return (
    <View style={styles.stage} testID="meeting">
      <MeetHourView
        style={StyleSheet.absoluteFill}
        options={options}
        onConferenceJoined={() => onJoined?.()}
        onConferenceTerminated={(e) => end(e?.nativeEvent?.error ? 'error' : 'left', e?.nativeEvent?.error)}
      />
    </View>
  );
}

function SdkMissing() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
      <Card>
        <H2>The meeting SDK is not in this build</H2>
        <Muted>
          Meetings open with the Meet Hour React Native SDK, which is native code. Build the app with it:
        </Muted>
        <Mono>npx expo prebuild --clean{'\n'}npx expo run:ios   (or run:android)</Mono>
        <Body>Expo Go cannot open Meet Hour meetings.</Body>
        <Button title="Go back" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/'))} />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#0b1220' },
});
