// The Meet Hour meeting with the official React Native SDK (react-native-meet-hour-sdk › MeetHourView), under a slim
// bar with the title and a Leave button (the web kit's meeting bar). The options come from the kit API's join answer
// (src/join.ts); leaving, from the bar or from the meeting's own hang-up button, calls onEnd. The bar can carry a notice
// (the silent observer's "visible to others" in demo mode) and one more button (the shop in live shopping).
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, NativeModules, Platform, Pressable, StyleSheet, Text, UIManager, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from '../nav';
import MeetHour, { MeetHourView } from 'react-native-meet-hour-sdk';
import type { Join } from '../api';
import { demoEndsAt, meetHourOptions } from '../join';
import { Body, Button, Card, H2, Mono, Muted } from './ui';

/** True when the SDK's native code is part of this build. */
export function meetHourSdkLinked(): boolean {
  if (NativeModules.MeetHour) return true;
  try {
    return Boolean(UIManager.hasViewManagerConfig?.('MeetHourView'));
  } catch {
    return false;
  }
}

export function Meeting({ join, title, leaveLabel = 'Leave', onEnd, onJoined, notice, action, observer }: {
  join: Join; title: string; leaveLabel?: string; onEnd: (reason: 'left' | 'error', detail?: string) => void; onJoined?: () => void;
  /** One line under the title (shown the whole time). */
  notice?: string;
  /** One more button in the bar, before Leave. */
  action?: { label: string; onPress: () => void };
  /** The silent observer: chat, raise hand and invite off, microphone and camera off. */
  observer?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [joined, setJoined] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 20000);
    return () => clearTimeout(timer);
  }, []);
  const endsAt = demoEndsAt(join);
  // MeetHourView joins again whenever `options` changes identity, so it is built once per join answer.
  const options = useMemo(() => meetHourOptions(join, observer ? { observer: true } : {}), [join, observer]);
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

  const leave = () => {
    try {
      MeetHour?.hangUp?.();
    } catch {
      /* unmounting the view leaves the meeting too */
    }
    end('left');
  };

  // The bar sits above the meeting, not over it: the SDK takes all touches inside its own view.
  return (
    <View style={styles.stage} testID="meeting">
      <View style={[styles.bar, { paddingTop: insets.top + 6 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
          {endsAt ? (
            <Text style={styles.sub}>Demo meeting · ends {endsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
          ) : !joined ? (
            <Text style={styles.sub}>{slow ? 'This is taking longer than usual…' : 'Connecting…'}</Text>
          ) : null}
          {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
        </View>
        {action ? (
          <Pressable
            onPress={action.onPress}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            hitSlop={8}
            style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.leaveText}>{action.label}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={leave}
          accessibilityRole="button"
          accessibilityLabel={leaveLabel}
          hitSlop={8}
          style={({ pressed }) => [styles.leave, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.leaveText}>{leaveLabel}</Text>
        </Pressable>
      </View>
      <MeetHourView
        style={styles.meeting}
        options={options}
        onConferenceJoined={() => {
          setJoined(true);
          onJoined?.();
        }}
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
          Meetings open with the Meet Hour React Native SDK, which is native code. Rebuild the app with it:
        </Muted>
        <Mono>cd ios && pod install && cd ..{'\n'}npx react-native run-ios   (or run-android)</Mono>
        <Body>A JavaScript reload alone does not add native code.</Body>
        <Button title="Go back" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/'))} />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#0b1220' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: '#0b1220' },
  title: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  sub: { color: '#cbd5e1', fontSize: 13 },
  notice: { color: '#fde68a', fontSize: 13, fontWeight: '600' },
  action: { borderColor: '#ffffff', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
  leave: { backgroundColor: '#dc2626', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  leaveText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  meeting: { flex: 1 },
});
