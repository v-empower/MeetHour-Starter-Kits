// Meet Hour starter kit: the mobile app in Kotlin Multiplatform with Compose Multiplatform.
//   shared/      the app itself: kit API client, models, theme, screens (Compose), for Android and iOS
//   androidApp/  the Android app (one activity) and its meeting screen (Meet Hour Android SDK)
//   iosApp/      the iOS app (Xcode project; the Meet Hour iOS SDK comes with CocoaPods)
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // The Meet Hour Android SDK (go.meethour.io.react:meet-hour-sdk) and the React Native modules it is built with.
        maven("https://repo.meethour.io/maven/releases/")
    }
}

rootProject.name = "MeetHourKit"
include(":shared", ":androidApp")
