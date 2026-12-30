// Navigation for the screens, on React Navigation (native stack). Screens use a small router API with web-like paths
// ('/', '/book', '/waiting/[id]', '/host/settings' ...), the same paths as the web kit's pages, so a screen reads the
// same whichever navigator runs it.
import { useLayoutEffect } from 'react';
import {
  createNavigationContainerRef,
  StackActions,
  useFocusEffect,
  useNavigation,
  useRoute,
  type LinkingOptions,
} from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

export type RootStackParamList = {
  Home: undefined;
  Book: undefined;
  Waiting: { id: string; t?: string };
  Pay: { id: string; t?: string };
  Visit: { id: string; t?: string };
  Ended: { who?: string; id?: string; t?: string } | undefined;
  Host: undefined;
  HostSettings: undefined;
  HostWebhooks: undefined;
  HostContacts: undefined;
  HostRecordings: undefined;
  HostSession: { id: string; observe?: string };
};
type RouteName = keyof RootStackParamList;

/** Web-like path → screen. */
export const PATHS: Record<string, RouteName> = {
  '/': 'Home',
  '/book': 'Book',
  '/waiting/[id]': 'Waiting',
  '/pay/[id]': 'Pay',
  '/visit/[id]': 'Visit',
  '/ended': 'Ended',
  '/host': 'Host',
  '/host/settings': 'HostSettings',
  '/host/webhooks': 'HostWebhooks',
  '/host/contacts': 'HostContacts',
  '/host/recordings': 'HostRecordings',
  '/host/session/[id]': 'HostSession',
};

/** Deep links: meethourkit://book, meethourkit://waiting/<id>?t=<token>, meethourkit://pay/<id>?t=<token> ... */
export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['meethourkit://'],
  config: {
    screens: Object.fromEntries(
      Object.entries(PATHS).map(([path, name]) => [name, path.slice(1).replace(/\[(\w+)\]/g, ':$1')]),
    ) as Record<RouteName, string>,
  },
};

export type Href = string | { pathname: string; params?: Record<string, string | undefined> };

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function resolve(href: Href): { name: RouteName; params?: Record<string, string> } {
  const pathname = typeof href === 'string' ? href : href.pathname;
  const name = PATHS[pathname];
  if (!name) throw new Error(`No screen for ${pathname}`);
  const raw = typeof href === 'string' ? undefined : href.params;
  const params = raw ? Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined)) as Record<string, string> : undefined;
  return { name, params };
}

function dispatch(action: Parameters<typeof navigationRef.dispatch>[0]) {
  if (navigationRef.isReady()) navigationRef.dispatch(action);
}

export const router = {
  push(href: Href) {
    const { name, params } = resolve(href);
    dispatch(StackActions.push(name, params));
  },
  replace(href: Href) {
    const { name, params } = resolve(href);
    dispatch(StackActions.replace(name, params));
  },
  /** Back to a screen already in the stack (dropping the ones above it), or to it as a new screen. */
  dismissTo(href: Href) {
    const { name, params } = resolve(href);
    const routes = navigationRef.isReady() ? navigationRef.getRootState()?.routes ?? [] : [];
    if (routes.some((r) => r.name === name)) dispatch(StackActions.popTo(name, params));
    else dispatch(StackActions.replace(name, params));
  },
  back() {
    if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
  },
  canGoBack() {
    return navigationRef.isReady() && navigationRef.canGoBack();
  },
};

/** The screen's params (route params and deep-link query values). */
export function useLocalSearchParams<T extends Record<string, string | undefined>>(): T {
  return (useRoute().params ?? {}) as T;
}

export { useFocusEffect };

/** Header options set from inside a screen: <Stack.Screen options={{ headerRight: ... }} />. */
function ScreenOptions({ options }: { options: NativeStackNavigationOptions }) {
  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions(options);
  }, [navigation, options]);
  return null;
}

export const Stack = { Screen: ScreenOptions };
