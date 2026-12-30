# Expo variant of the mobile kit (not offered in kits yet)

This is the kit's mobile app on Expo SDK 56 (React Native 0.85.3, expo-router). The screens, kit API client, theme and
tests are the same as in `stacks/mobile/react-native/`, the bare React Native app that kits ship today.

**It waits for a Meet Hour React Native SDK built for React Native 0.85 or newer.** The SDK's native binaries
(`react-native-meet-hour-sdk` → iOS pod `MeetHourSDK/ReactNative` 5.0.27 to 5.0.31, Android
`go.meethour.io.react:meet-hour-sdk` 5.0.27) are built against React Native 0.84.1 and link to the app's own React
Native, so they only load on 0.84.x.

## What happens on React Native 0.85 (Expo SDK 56)

iOS builds, then stops at launch:

```
dyld: Symbol not found: __ZN8facebook5react12EventEmitterC2ENSt3__110shared_ptrIKNS0_11EventTargetEEENS2_8weak_ptrIKNS0_15EventDispatcherEEE
  Referenced from: Clinic.app/Frameworks/MeetHourSDK.framework/MeetHourSDK
  Expected in:     Clinic.app/Frameworks/React.framework/React
```

`MeetHourSDK.framework` imports 101 symbols from `React.framework`. Missing from React Native's prebuilt
`React.framework`:

| React Native | Expo SDK | Missing | |
|---|---|---|---|
| 0.85.3 | 56 | 5 | `EventEmitter(shared_ptr<EventTarget const>, …)`, `ShadowNodeFamily(…, shared_ptr<EventEmitter const>, …)`, `YogaLayoutableShadowNode(…, shared_ptr<ShadowNodeFamily const> const&, …)`, `EventEmitter::setShadowNodeFamily(…) const`, `ReactNativeFeatureFlags::useRawPropsJsiValue()` (0.85 dropped the `const` in these Fabric signatures and removed the flag) |
| 0.84.1 | none | 0 | |
| 0.83.4 | 55 | 1 | `_OBJC_CLASS_$_RCTBundleConfiguration` |

The binary is the same in pod versions 5.0.27 and 5.0.31 and on the SDK's master branch.

Android builds (`./gradlew assembleDebug`), but the SDK's own native libraries (`libmeethoursdkmodules.so`,
`libreact_codegen_rnsvg.so`) need 10 and 6 C++ symbols that React Native 0.85.3 no longer exports (the same Fabric
changes, plus `RNSTabsHostProps` from react-native-screens 4.24).

## When the SDK supports React Native 0.85+

Bump `react-native-meet-hour-sdk`, then `npx expo prebuild --clean` and `npx expo run:ios` / `run:android`. Until
then, `KIT_MEETHOUR_SDK=off npx expo prebuild --clean` builds the app without the SDK (the meeting screen then says the
SDK is missing), which is enough to work on the other screens.

The native settings the SDK needs live in `plugins/with-meethour.js` (Expo config plugin); `react-native.config.js`
keeps the SDK's peers from being linked twice on Android.
