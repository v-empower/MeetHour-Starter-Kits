// Meet Hour starter kit: the Android app (Kotlin, Jetpack Compose). Open this folder in Android Studio, or run
// ./gradlew installDebug with an emulator running.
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
include(":app")
