allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
subprojects {
    project.evaluationDependsOn(":app")
}

// meet-hour-sdk 5.0.27 (what meet_hour 5.0.43 asks for) sets WebRTCModuleOptions.cameraEnumerator /
// screenCaptureListener, which the react-native-webrtc build it depends on (124.0.7-meethour-24344445, the only one
// published) does not have: opening a meeting stops with NoSuchFieldError. 5.0.25 is built for the same React Native
// (0.84.1) and WebRTC and does not use those fields. Remove this once a meet-hour-sdk release ships with a matching
// WebRTC build.
subprojects {
    configurations.configureEach {
        resolutionStrategy.force("go.meethour.io.react:meet-hour-sdk:5.0.25")
    }
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
