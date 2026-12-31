# Expo variant of the mobile kit

This is the kit's mobile app on Expo SDK 56 (React Native 0.85.3, expo-router). The screens, kit API client, theme and
tests are the same as in `stacks/mobile/react-native/`, the bare React Native app.

Meetings open with the Meet Hour React Native SDK, `react-native-meet-hour-sdk` 3.1.0 (iOS pod
`MeetHourSDK/ReactNative` 5.0.32, Android `go.meethour.io.react:meet-hour-sdk-react-native` 5.0.32). Those run on the
app's own React Native, 0.84 or 0.85. Up to 3.0.47 (native SDKs 5.0.27 to 5.0.31) they were built for 0.84.1 only and
stopped at launch on Expo SDK 56.

## Run it

```bash
npm install
npx expo prebuild --clean
npx expo run:ios       # or: npx expo run:android
```

The native settings the SDK needs live in `plugins/with-meethour.js` (Expo config plugin): camera, microphone and
calendar usage strings, background modes, the minimum iOS version, Meet Hour's Maven repository and minSdk 24. The
SDK's peer modules (react-native-svg, -screens, -safe-area-context, -webview, ...) are autolinked like any other
module, on iOS and Android, so their native code is built for this app's React Native. `KIT_MEETHOUR_SDK=off npx expo
prebuild --clean` builds the app without the SDK (the meeting screen then says the SDK is missing).

## Not yet: Expo SDK 57 (React Native 0.86)

The SDK's pinned `react-native-reanimated` 4.3 and `react-native-worklets` 0.8 support React Native up to 0.85. Expo
SDK 57 needs a Meet Hour SDK release built with newer versions of both.
