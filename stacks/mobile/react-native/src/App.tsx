// App frame: the kit (theme, texts, API) for every screen, light or dark with the system, and the screen stack.
import { ActivityIndicator, LogBox, StatusBar, StyleSheet, View } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme as NavTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KitProvider, useKit } from './kit-context';
import { linking, navigationRef, type RootStackParamList } from './nav';
import { Brand, HostButton } from './components/Brand';
import Home from './app/index';
import Book from './app/book';
import Waiting from './app/waiting/[id]';
import Pay from './app/pay/[id]';
import { payCopy } from './features';
import Visit from './app/visit/[id]';
import Ended from './app/ended';
import HostDashboard from './app/host/index';
import MeetingSettings from './app/host/settings';
import Webhooks from './app/host/webhooks';
import Contacts from './app/host/contacts';
import Recordings from './app/host/recordings';
import HostSession from './app/host/session/[id]';

// React Native warns when a native-driven animation (the waiting room's pulse) outlives its screen; it is harmless.
LogBox.ignoreLogs(['Sending `onAnimatedValueUpdate` with no listeners registered']);

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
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
  const bookTitle = f(useCase.flow === 'queue' ? useCase.copy.cta : useCase.copy.book.title);
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme: NavTheme = {
    ...base,
    colors: { ...base.colors, primary: t.primary, background: t.bg, card: t.bg, text: t.text, border: t.border },
  };
  return (
    <>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={t.bg} />
      <NavigationContainer ref={navigationRef} theme={theme} linking={linking}>
        <Stack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: t.bg },
            headerTintColor: t.text,
            headerTitleStyle: { color: t.text, fontWeight: '700' },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: t.bg },
          }}
        >
          <Stack.Screen name="Home" component={Home} options={{ title: 'Home', headerTitle: () => <Brand />, headerRight: () => <HostButton /> }} />
          <Stack.Screen name="Book" component={Book} options={{ title: bookTitle }} />
          <Stack.Screen name="Waiting" component={Waiting} options={{ title: f('Your {noun}') }} />
          <Stack.Screen name="Pay" component={Pay} options={{ title: payCopy(useCase).title }} />
          <Stack.Screen name="Visit" component={Visit} options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="Ended" component={Ended} options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="Host" component={HostDashboard} options={{ title: f(useCase.copy.host.title) }} />
          <Stack.Screen name="HostSettings" component={MeetingSettings} options={{ title: 'Meeting settings' }} />
          <Stack.Screen name="HostWebhooks" component={Webhooks} options={{ title: 'Webhooks' }} />
          <Stack.Screen name="HostContacts" component={Contacts} options={{ title: 'Contacts' }} />
          <Stack.Screen name="HostRecordings" component={Recordings} options={{ title: 'Recordings' }} />
          <Stack.Screen name="HostSession" component={HostSession} options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        </Stack.Navigator>
      </NavigationContainer>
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
