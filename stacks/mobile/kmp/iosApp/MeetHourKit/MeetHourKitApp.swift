// The iOS app: one window showing the shared Compose app (Kotlin, shared/: MainViewController). The screens, the kit
// API client and the Meet Hour meeting (MeetHourSDK) are all in the shared Kotlin framework.
import SwiftUI
import shared

@main
struct MeetHourKitApp: App {
    var body: some Scene {
        WindowGroup {
            ComposeView()
                // The Compose screens place themselves around the status bar, the home indicator and the keyboard.
                .ignoresSafeArea(.all)
        }
    }
}

struct ComposeView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> UIViewController {
        MainViewControllerKt.MainViewController()
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {}
}
