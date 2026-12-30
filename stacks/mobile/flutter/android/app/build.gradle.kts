import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// The app's name on the phone: kit.config.json appName, else the "My brand" name, else the theme's name from
// kit/catalog.json (both written by the kit generator), so a Dental kit installs as "Dental".
fun kitAppName(): String {
    val root = rootProject.projectDir.parentFile
    @Suppress("UNCHECKED_CAST")
    fun read(name: String): Map<String, Any?>? =
        root.resolve(name).takeIf { it.isFile }?.let { JsonSlurper().parse(it) as? Map<String, Any?> }
    val kit = read("kit.config.json") ?: emptyMap()
    val themeKey = (kit["theme"] as? String) ?: "clinic"
    @Suppress("UNCHECKED_CAST")
    val brand = kit["brand"] as? Map<String, Any?>
    @Suppress("UNCHECKED_CAST")
    val themes = (read("kit/catalog.json")?.get("themes") as? List<Map<String, Any?>>) ?: emptyList()
    val name = (kit["appName"] as? String)?.takeIf { it.isNotBlank() }
        ?: (brand?.get("name") as? String)?.takeIf { themeKey == "my-brand" && it.isNotBlank() }
        ?: themes.firstOrNull { it["key"] == themeKey }?.get("name") as? String
        ?: "Meet Hour Kit"
    return name.take(30)
}

android {
    namespace = "io.meethour.starterkit"
    compileSdk = flutter.compileSdkVersion
    // Flutter's NDK: the highest any plugin asks for (jni, under path_provider, builds C code with it; the Meet Hour
    // SDK asks for 27.0, and NDKs are backward compatible).
    ndkVersion = flutter.ndkVersion

    buildFeatures {
        // The app name below is a generated string resource (AGP 9 turns resValue off by default).
        resValues = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "io.meethour.starterkit"
        // The Meet Hour SDK needs Android 7.0 (API 24) or newer.
        minSdk = maxOf(24, flutter.minSdkVersion)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        resValue("string", "app_name", kitAppName().replace("'", "\\'"))
    }

    buildTypes {
        release {
            // Add your own signing config for the Play Store; the debug keys let `flutter run --release` work.
            signingConfig = signingConfigs.getByName("debug")
            // The Meet Hour SDK (React Native inside) needs its keep rules, or the meeting screen closes at once.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
