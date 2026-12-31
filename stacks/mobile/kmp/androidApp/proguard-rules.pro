# Release builds are not minified (androidApp/build.gradle.kts isMinifyEnabled = false). If you turn minification on, keep the
# Meet Hour SDK and the React Native code inside it:
-keep class go.meethour.io.** { *; }
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class org.webrtc.** { *; }
-dontwarn com.facebook.react.**
-dontwarn org.webrtc.**
