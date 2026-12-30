// App frame: the kit (theme, texts, API) for every screen, light or dark with the system, and the screen stack.
import { useEffect } from 'react';
import { ActivityIndicator, LogBox, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KitProvider, useKit } from '../kit-context';
import { Brand, HostButton } from '../components/Brand';

// React Native warns when a native-driven animation (the waiting room's pulse) outlives its screen; it is harmless.
LogBox.ignoreLogs(['Sending `onAnimatedValueUpdate` with no listeners registered']);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <KitProvider>
        <Screens />
      </KitProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { t, scheme, f, useCase, booted } = useKit();
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.bg).catch(() => undefined);
  }, [t.bg]);
  const bookTitle = f(useCase.flow === 'queue' ? useCase.copy.cta : useCase.copy.book.title);
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.bg },
          headerTintColor: t.text,
          headerTitleStyle: { color: t.text, fontWeight: '700' },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Home', headerTitle: () => <Brand />, headerRight: () => <HostButton /> }} />
        <Stack.Screen name="book" options={{ title: bookTitle }} />
        <Stack.Screen name="waiting/[id]" options={{ title: f(`Your {noun}`) }} />
        <Stack.Screen name="visit/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="ended" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="host/index" options={{ title: f(useCase.copy.host.title) }} />
        <Stack.Screen name="host/settings" options={{ title: 'Meeting settings' }} />
        <Stack.Screen name="host/webhooks" options={{ title: 'Webhooks' }} />
        <Stack.Screen name="host/contacts" options={{ title: 'Contacts' }} />
        <Stack.Screen name="host/recordings" options={{ title: 'Recordings' }} />
        <Stack.Screen name="host/session/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
      </Stack>
      {booted ? null : (
        // A plain cover for the moment it takes the kit server to say which theme this kit has (no flash of the
        // bundled theme when the server's .env picks another one).
        <View style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: scheme === 'dark' ? '#0b0f14' : '#ffffff' }]}>
          <ActivityIndicator color={scheme === 'dark' ? '#e5e7eb' : '#475569'} accessibilityLabel="Loading" />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center' },
});
