// Screen helpers.
import SwiftUI

private struct Polling: ViewModifier {
    let seconds: Double
    let enabled: Bool
    let task: () async -> Void
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        // .task stops when the screen leaves the front (another screen pushed over it) and starts again when it is back.
        content.task(id: "\(phase == .active)-\(enabled)") {
            guard enabled, phase == .active else { return }
            while !Task.isCancelled {
                await task()
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            }
        }
    }
}

extension View {
    /// Run `task` now and then every `seconds` while the screen is in front and the app is active (no polling in the
    /// background or from screens further down the stack). A slow answer never overlaps the next round.
    func polling(every seconds: Double, enabled: Bool = true, _ task: @escaping () async -> Void) -> some View {
        modifier(Polling(seconds: seconds, enabled: enabled, task: task))
    }
}
