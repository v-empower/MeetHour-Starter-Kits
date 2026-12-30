// Autolinking overrides for the Meet Hour React Native SDK's native peers.
//  - iOS: the SDK's pod (MeetHourSDK/ReactNative) has the meeting code only, so every peer is linked from node_modules.
//  - Android: the SDK's AAR (go.meethour.io.react:meet-hour-sdk) already brings its own builds of these modules, so they
//    are not linked a second time (that would give duplicate classes). react-native-screens and
//    react-native-safe-area-context stay linked: the app itself uses them (expo-router), and plugins/with-meethour.js
//    leaves the SDK's copies out instead.
const IOS_ONLY = [
  '@react-native-async-storage/async-storage',
  '@react-native-clipboard/clipboard',
  '@react-native-community/netinfo',
  '@react-native-google-signin/google-signin',
  'react-native-add-calendar-event',
  'react-native-device-info',
  'react-native-gesture-handler',
  'react-native-image-picker',
  'react-native-pager-view',
  'react-native-reanimated',
  'react-native-svg',
  'react-native-video',
  'react-native-webview',
  'react-native-worklets',
];

const dependencies = Object.fromEntries(IOS_ONLY.map((name) => [name, { platforms: { android: null } }]));

// KIT_MEETHOUR_SDK=off npx expo prebuild --clean: a build without the meeting SDK, to work on the other screens when
// the SDK's native binary does not match the React Native version (the meeting screen then says the SDK is missing).
if (/^(off|false|0|no)$/i.test(process.env.KIT_MEETHOUR_SDK ?? '')) {
  dependencies['react-native-meet-hour-sdk'] = { platforms: { ios: null, android: null } };
}

module.exports = { dependencies };
