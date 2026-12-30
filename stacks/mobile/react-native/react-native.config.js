// Autolinking overrides for the Meet Hour React Native SDK's native peers.
//  - iOS: the SDK's pod (MeetHourSDK/ReactNative) has the meeting code only, so every peer is linked from node_modules.
//  - Android: the SDK's AAR (go.meethour.io.react:meet-hour-sdk) already brings its own builds of these modules, so they
//    are not linked a second time (that would give duplicate classes). Modules the app itself uses on Android
//    (react-native-screens, react-native-safe-area-context, react-native-linear-gradient) stay linked, and
//    android/app/build.gradle leaves the SDK's copies of those out.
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

module.exports = {
  dependencies: Object.fromEntries(IOS_ONLY.map((name) => [name, { platforms: { android: null } }])),
};
