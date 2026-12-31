// The Meet Hour React Native SDK's native peers (its peerDependencies: react-native-svg, -screens, -webview, ...) are
// autolinked like any other module, on iOS and Android, so their native code is built for this app's React Native.
const dependencies = {};

// KIT_MEETHOUR_SDK=off npx expo prebuild --clean: a build without the meeting SDK, to work on the other screens
// without the SDK's native code (the meeting screen then says the SDK is missing).
if (/^(off|false|0|no)$/i.test(process.env.KIT_MEETHOUR_SDK ?? '')) {
  dependencies['react-native-meet-hour-sdk'] = { platforms: { ios: null, android: null } };
}

module.exports = { dependencies };
