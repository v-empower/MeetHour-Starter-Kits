import groovy.json.JsonSlurper

// The Android app: one activity showing the shared Compose screens, and the meeting screen of the Meet Hour Android SDK.
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// The kit's own files, written into the app's folder (mobile/) by the kit tool (scripts/create-kit.mjs):
// kit.config.json (theme, use case, apiUrl / apiPort) and kit/catalog.json (the 22 themes and the use cases). The build
// packs both into the app as assets, so mobile/kit.config.json stays the one file to edit.
val kitConfigFile: File = rootProject.file("kit.config.json")
val kitCatalogFile: File = rootProject.file("kit/catalog.json")

@Suppress("UNCHECKED_CAST")
fun readJson(file: File): Map<String, Any?> =
    if (file.isFile) (JsonSlurper().parse(file) as? Map<String, Any?>) ?: emptyMap() else emptyMap()

val kitConfig = readJson(kitConfigFile)
val kitTheme: Map<String, Any?> = run {
    val key = (kitConfig["theme"] as? String)?.takeIf { it.isNotBlank() } ?: "clinic"
    @Suppress("UNCHECKED_CAST")
    val themes = (readJson(kitCatalogFile)["themes"] as? List<Map<String, Any?>>) ?: emptyList()
    @Suppress("UNCHECKED_CAST")
    val brand = kitConfig["brand"] as? Map<String, Any?>
    val base = themes.firstOrNull { it["key"] == key } ?: themes.firstOrNull { it["key"] == "clinic" } ?: emptyMap()
    if (key == "my-brand" && brand != null) base + brand else base
}

// The name on the phone: kit.config.json appName, else the "My brand" name, else the theme's name ("Clinic").
val kitAppName: String = run {
    val name = (kitConfig["appName"] as? String)?.takeIf { it.isNotBlank() }
        ?: (kitTheme["name"] as? String)?.takeIf { it.isNotBlank() }
        ?: "Meet Hour Kit"
    name.take(30)
}

// The launcher icon's background: the theme's primary colour.
val kitIconColor: String = run {
    @Suppress("UNCHECKED_CAST")
    val colors = kitTheme["colors"] as? Map<String, Any?>
    (colors?.get("primary") as? String)?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) } ?: "#0f766e"
}

// Release builds allow plain http:// only to the computer running the emulator (10.0.2.2), this device and the
// kit.config.json apiUrl host when it is an http:// address. Debug builds allow any http:// server, so the Settings
// screen can point the app at another computer while you develop.
val cleartextHosts: List<String> = run {
    val apiUrl = (kitConfig["apiUrl"] as? String)?.trim().orEmpty()
    val host = Regex("^http://([^/:?#\\[\\]]+)", RegexOption.IGNORE_CASE).find(apiUrl)?.groupValues?.get(1)
    listOfNotNull("10.0.2.2", "localhost", "127.0.0.1", host?.lowercase()).distinct()
}

/** Copies kit.config.json and kit/catalog.json into an assets folder of the build. */
abstract class KitAssetsTask : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val configFile: RegularFileProperty

    @get:InputFile
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val catalogFile: RegularFileProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun copy() {
        val out = outputDir.get().asFile
        out.deleteRecursively()
        File(out, "kit").mkdirs()
        configFile.get().asFile.copyTo(File(out, "kit.config.json"), overwrite = true)
        catalogFile.get().asFile.copyTo(File(out, "kit/catalog.json"), overwrite = true)
    }
}

/** Writes res/xml/network_security_config.xml with the hosts that may use plain http (release builds). */
abstract class KitNetworkConfigTask : DefaultTask() {
    @get:Input
    abstract val hosts: ListProperty<String>

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun write() {
        val dir = File(outputDir.get().asFile, "xml").apply { mkdirs() }
        val domains = hosts.get().joinToString("\n") { "        <domain includeSubdomains=\"false\">$it</domain>" }
        File(dir, "network_security_config.xml").writeText(
            """
            |<?xml version="1.0" encoding="utf-8"?>
            |<!-- Written from kit.config.json by androidApp/build.gradle.kts: plain http only for local development. -->
            |<network-security-config>
            |    <base-config cleartextTrafficPermitted="false" />
            |    <domain-config cleartextTrafficPermitted="true">
            |$domains
            |    </domain-config>
            |</network-security-config>
            |""".trimMargin(),
        )
    }
}

if (!kitConfigFile.isFile || !kitCatalogFile.isFile) {
    logger.warn(
        "kit.config.json or kit/catalog.json is missing next to settings.gradle.kts. In the starter kits repository run: " +
            "node scripts/create-kit.mjs --in-place --stack kmp",
    )
}

val kitAssets = tasks.register<KitAssetsTask>("kitAssets") {
    configFile.set(kitConfigFile)
    catalogFile.set(kitCatalogFile)
    outputDir.set(layout.buildDirectory.dir("kit/assets"))
}
val kitNetworkConfig = tasks.register<KitNetworkConfigTask>("kitNetworkConfig") {
    hosts.set(cleartextHosts)
    outputDir.set(layout.buildDirectory.dir("kit/res"))
}

android {
    namespace = "io.meethour.starterkit"
    // Compose 1.13 (Compose Multiplatform 1.13) compiles against Android 37.1 (SDK Platform 37.1 in the SDK Manager).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "io.meethour.starterkit"
        // The Meet Hour SDK needs Android 7.0 (API 24) or newer.
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        resValue("string", "app_name", kitAppName.replace("\\", "\\\\").replace("'", "\\'").replace("\"", "\\\""))
        resValue("color", "ic_launcher_background", kitIconColor)
    }

    buildFeatures {
        compose = true
        // app_name and the icon colour above are resources made at build time (AGP 9 turns resValue off by default).
        resValues = true
    }

    buildTypes {
        debug {
            manifestPlaceholders["networkSecurityConfig"] = "@xml/network_security_debug"
        }
        release {
            // Sign release builds with your own key (Android Studio › Build menu: signed App Bundle or APK).
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            manifestPlaceholders["networkSecurityConfig"] = "@xml/network_security_config"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        jniLibs {
            // React Native (inside the Meet Hour SDK) and its modules ship some native libraries more than once.
            pickFirsts += listOf("**/libc++_shared.so", "**/libfbjni.so", "**/libjsc.so")
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
        // The screen tests (Robolectric) read the app's assets: kit.config.json and kit/catalog.json.
        unitTests.isIncludeAndroidResources = true
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(kitAssets, KitAssetsTask::outputDir)
        variant.sources.res?.addGeneratedSourceDirectory(kitNetworkConfig, KitNetworkConfigTask::outputDir)
    }
}

// meet-hour-sdk 5.0.27 sets WebRTCModuleOptions.cameraEnumerator, which the react-native-webrtc build it depends on
// (124.0.7-meethour-24344445, the only one published) does not have: opening a meeting stops with NoSuchFieldError.
// 5.0.25 is built for the same React Native and WebRTC and does not use that field. The pin moves up with the next SDK
// release.
configurations.configureEach {
    resolutionStrategy.force("go.meethour.io.react:meet-hour-sdk:${libs.versions.meethourSdk.get()}")
}

dependencies {
    implementation(project(":shared"))
    implementation(libs.meethour.sdk)
    implementation(libs.androidx.activity.compose)
    implementation(libs.compose.runtime)
    implementation(libs.compose.foundation)
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.kotlinx.coroutines.core)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.ktor.client.mock)
    testImplementation(libs.ktor.client.core)
    testImplementation(libs.kotlinx.serialization.json)
    testImplementation(libs.kotlinx.datetime)
    testImplementation(libs.kotlinx.coroutines.test)
}

// The unit tests run once, on the debug build (the screen tests need its Compose test activity).
tasks.matching { it.name == "testReleaseUnitTest" }.configureEach { enabled = false }

tasks.withType<Test>().configureEach {
    systemProperty("kit.root", rootProject.projectDir.absolutePath)
    maxHeapSize = "3g"
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
