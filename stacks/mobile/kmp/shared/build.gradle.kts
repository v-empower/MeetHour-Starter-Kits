// The app's shared code: kit API client (Ktor), models (kotlinx.serialization), theme tokens, screen logic and the
// Compose Multiplatform screens, for Android and iOS. On iOS the Meet Hour iOS SDK (MeetHourSDK, CocoaPods) is used
// from Kotlin through the Kotlin CocoaPods plugin; the Android SDK is added by androidApp.
plugins {
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.kotlin.cocoapods)
    alias(libs.plugins.android.kmp.library)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.compose.multiplatform)
    alias(libs.plugins.kotlin.serialization)
}

kotlin {
    android {
        namespace = "io.meethour.starterkit.shared"
        // Compose 1.13 compiles against Android 37.1 (SDK Platform 37.1 in the SDK Manager).
        compileSdk {
            version = release(37) { minorApiLevel = 1 }
        }
        // The Meet Hour SDK needs Android 7.0 (API 24) or newer.
        minSdk = 24
        withHostTest { }
    }
    iosArm64()
    iosSimulatorArm64()

    cocoapods {
        summary = "Meet Hour starter kit: the shared Kotlin code and Compose screens of the app"
        homepage = "https://meethour.io"
        version = "1.0"
        ios.deploymentTarget = "15.1"
        podfile = project.file("../iosApp/Podfile")
        framework {
            baseName = "shared"
            isStatic = true
        }
        // The Meet Hour iOS SDK (MeetHourView, MeetHourConferenceOptions), used from Kotlin in iosMain.
        pod("MeetHourSDK") {
            version = "5.0.31"
            extraOpts += listOf("-compiler-option", "-fmodules")
        }
    }

    sourceSets {
        commonMain.dependencies {
            implementation(libs.compose.runtime)
            implementation(libs.compose.foundation)
            implementation(libs.compose.ui)
            implementation(libs.compose.material3)
            implementation(libs.lifecycle.runtime.compose)
            implementation(libs.kotlinx.coroutines.core)
            implementation(libs.kotlinx.serialization.json)
            implementation(libs.kotlinx.datetime)
            implementation(libs.ktor.client.core)
        }
        androidMain.dependencies {
            implementation(libs.ktor.client.okhttp)
            implementation(libs.androidx.activity.compose)
        }
        iosMain.dependencies {
            implementation(libs.ktor.client.darwin)
        }
        commonTest.dependencies {
            implementation(kotlin("test"))
            implementation(libs.kotlinx.coroutines.test)
            implementation(libs.ktor.client.mock)
        }
    }

    compilerOptions {
        optIn.add("kotlin.time.ExperimentalTime")
    }
}

// The tests read the kit's catalog (kit/catalog.json, written by scripts/create-kit.mjs) like the app does.
tasks.withType<Test>().configureEach {
    systemProperty("kit.root", rootProject.projectDir.absolutePath)
    maxHeapSize = "2g"
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
