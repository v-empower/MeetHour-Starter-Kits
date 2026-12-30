// Expo config plugin: the native settings the Meet Hour React Native SDK (react-native-meet-hour-sdk) needs, applied
// by `npx expo prebuild` so ios/ and android/ never have to be edited by hand.
//
// iOS
//  - Camera, microphone, calendar and photo library usage strings (the meeting asks for them).
//  - Background modes audio + voip, so a call keeps going when the app is in the background.
//  - Minimum iOS version: at least 15.1 (the SDK's pod needs 13.1, React Native 0.85 15.1); Expo's own default is higher.
//  - App Transport Security: plain http to localhost only, for the kit server on your Mac in the iOS Simulator.
//  - Podfile: every pod target (resource bundles included) builds for at least the app's iOS version; recent Xcode
//    refuses the old deployment targets some of the SDK's peers still declare (9.0, 12.0 ...).
// Android
//  - Meet Hour's maven repository (go.meethour.io.react:meet-hour-sdk), minSdk 24, and a jcenter() stand-in for the
//    SDK module's build script (Gradle 9 removed jcenter()).
//  - The SDK's AAR brings its own copies of react-native-screens and react-native-safe-area-context; the app links
//    those itself (expo-router), so the SDK's copies are left out to avoid duplicate classes.
//  - tools:replace on the <application> label and allowBackup (the SDK's manifest sets them too), and pickFirst for
//    native libraries that both React Native and the SDK ship.
//  - Clear-text http stays debug-only (Expo's debug manifest): the emulator reaches the kit server on 10.0.2.2.
const {
  createRunOncePlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withGradleProperties,
  withInfoPlist,
  withPodfile,
  withPodfileProperties,
  withProjectBuildGradle,
} = require('expo/config-plugins');

const MAVEN_URL = 'https://repo.meethour.io/maven/releases/';
const DEFAULTS = {
  iosDeploymentTarget: '15.1',
  androidMinSdk: 24,
  allowLocalHttp: true,
  // Modules the app links itself; the SDK's bundled copies of them are excluded on Android.
  androidExcludeFromSdk: ['react-native-screens', 'react-native-safe-area-context'],
  pickFirsts: ['**/libc++_shared.so', '**/libfbjni.so', '**/libjsc.so'],
};
const MARK = '// @meethour-kit';
const RUBY_MARK = '# @meethour-kit';
// react-native-meet-hour-sdk's android/build.gradle still lists jcenter(), which Gradle 9 (React Native 0.85) removed;
// for that module only, jcenter() now means Maven Central (where the old JCenter packages live on).
const JCENTER_SHIM = `
${MARK} jcenter: the Meet Hour SDK module's build script calls jcenter(), removed in Gradle 9
subprojects { sub ->
  if (sub.name == 'react-native-meet-hour-sdk') {
    sub.repositories.ext.jcenter = { -> sub.repositories.mavenCentral() }
  }
}
`;
const PODFILE_DEPLOYMENT_TARGETS = `    ${RUBY_MARK} deployment targets: no pod below the app's iOS version (Xcode refuses targets under 15.0)
    app_target = podfile_properties['ios.deploymentTarget'] || '16.4'
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        current = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current.nil? || Gem::Version.new(current) < Gem::Version.new(app_target)
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = app_target
        end
      end
    end
`;

const versionNumber = (v) => String(v ?? '0').split('.').map(Number).reduce((acc, n, i) => acc + (n || 0) / 100 ** i, 0);
const union = (list = [], extra = []) => [...new Set([...(Array.isArray(list) ? list : []), ...extra])];

function withMeetHourIos(config, props) {
  config = withInfoPlist(config, (c) => {
    const plist = c.modResults;
    const app = c.name || 'This app';
    plist.NSCameraUsageDescription ??= `${app} uses the camera so others can see you in video meetings.`;
    plist.NSMicrophoneUsageDescription ??= `${app} uses the microphone so others can hear you in video meetings.`;
    plist.NSCalendarsUsageDescription ??= `${app} can add your meetings to your calendar.`;
    plist.NSCalendarsFullAccessUsageDescription ??= `${app} can add your meetings to your calendar.`;
    plist.NSCalendarsWriteOnlyAccessUsageDescription ??= `${app} can add your meetings to your calendar.`;
    plist.NSPhotoLibraryUsageDescription ??= `${app} lets you pick a photo as your meeting background.`;
    plist.UIBackgroundModes = union(plist.UIBackgroundModes, ['audio', 'voip']);
    if (props.allowLocalHttp) {
      const ats = plist.NSAppTransportSecurity ?? {};
      ats.NSAllowsLocalNetworking = true;
      ats.NSExceptionDomains = {
        ...(ats.NSExceptionDomains ?? {}),
        localhost: { NSExceptionAllowsInsecureHTTPLoads: true, NSIncludesSubdomains: false },
        '127.0.0.1': { NSExceptionAllowsInsecureHTTPLoads: true, NSIncludesSubdomains: false },
      };
      plist.NSAppTransportSecurity = ats;
    }
    return c;
  });
  config = withPodfileProperties(config, (c) => {
    // Only ever raise it: without a value the Podfile uses Expo's own minimum, which is already higher.
    const current = c.modResults['ios.deploymentTarget'];
    if (current && versionNumber(current) < versionNumber(props.iosDeploymentTarget)) {
      c.modResults['ios.deploymentTarget'] = props.iosDeploymentTarget;
    }
    return c;
  });
  config = withPodfile(config, (c) => {
    if (c.modResults.contents.includes(`${RUBY_MARK} deployment targets`)) return c;
    const hook = /post_install do \|installer\|\n/;
    if (!hook.test(c.modResults.contents)) throw new Error('with-meethour: no post_install block in ios/Podfile.');
    c.modResults.contents = c.modResults.contents.replace(hook, (m) => `${m}${PODFILE_DEPLOYMENT_TARGETS}`);
    return c;
  });
  return config;
}

function withMeetHourAndroid(config, props) {
  config = withGradleProperties(config, (c) => {
    const set = (key, value) => {
      const item = c.modResults.find((p) => p.type === 'property' && p.key === key);
      if (item) item.value = value;
      else c.modResults.push({ type: 'property', key, value });
    };
    const get = (key) => c.modResults.find((p) => p.type === 'property' && p.key === key)?.value;
    if (!get('android.minSdkVersion') || Number(get('android.minSdkVersion')) < props.androidMinSdk) {
      set('android.minSdkVersion', String(props.androidMinSdk));
    }
    const picks = union((get('android.packagingOptions.pickFirsts') ?? '').split(',').filter(Boolean), props.pickFirsts);
    set('android.packagingOptions.pickFirsts', picks.join(','));
    return c;
  });

  config = withProjectBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('with-meethour: android/build.gradle must be Groovy.');
    if (!c.modResults.contents.includes(MAVEN_URL)) {
      c.modResults.contents = c.modResults.contents.replace(
        /allprojects\s*\{\s*repositories\s*\{/,
        (m) => `${m}\n    maven { url '${MAVEN_URL}' } ${MARK}: Meet Hour Android SDK`,
      );
      if (!c.modResults.contents.includes(MAVEN_URL)) {
        c.modResults.contents += `\nallprojects {\n  repositories {\n    maven { url '${MAVEN_URL}' } ${MARK}: Meet Hour Android SDK\n  }\n}\n`;
      }
    }
    if (!c.modResults.contents.includes(`${MARK} jcenter`)) c.modResults.contents += JCENTER_SHIM;
    return c;
  });

  config = withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('with-meethour: android/app/build.gradle must be Groovy.');
    if (!c.modResults.contents.includes(`${MARK} exclusions`)) {
      const lines = props.androidExcludeFromSdk.map((m) => `    exclude group: 'com.facebook.react', module: '${m}'`).join('\n');
      c.modResults.contents += `\n${MARK} exclusions: the Meet Hour SDK's own copies of modules this app links itself\nconfigurations.configureEach {\n${lines}\n}\n`;
    }
    return c;
  });

  config = withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    manifest.$ = { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    const app = manifest.application?.[0];
    if (app) {
      const replace = new Set(String(app.$['tools:replace'] ?? '').split(',').map((s) => s.trim()).filter(Boolean));
      replace.add('android:label');
      replace.add('android:allowBackup');
      app.$['tools:replace'] = [...replace].join(',');
      app.$['android:allowBackup'] = 'false';
    }
    const perms = manifest['uses-permission'] ?? [];
    for (const name of ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.BLUETOOTH_CONNECT']) {
      if (!perms.some((p) => p.$['android:name'] === name)) perms.push({ $: { 'android:name': name } });
    }
    manifest['uses-permission'] = perms;
    return c;
  });
  return config;
}

function withMeetHour(config, options = {}) {
  const props = { ...DEFAULTS, ...options };
  config = withMeetHourIos(config, props);
  config = withMeetHourAndroid(config, props);
  return config;
}

module.exports = createRunOncePlugin(withMeetHour, 'with-meethour', '1.0.0');
