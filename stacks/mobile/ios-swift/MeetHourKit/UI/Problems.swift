// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, it is too early to join, the plan does not include it, the meeting could not open.
import SwiftUI

private struct Panel<Body: View, Actions: View>: View {
    let icon: String
    let title: String
    @ViewBuilder let content: () -> Body
    @ViewBuilder let actions: () -> Actions
    var body: some View {
        Card(spacing: 12) {
            VStack(alignment: .leading, spacing: 12) {
                IconTile(name: icon)
                H2(title)
                content()
            }
            .accessibilityElement(children: .contain)
            VStack(spacing: 10) { actions() }.padding(.top, 4)
        }
    }
}

enum BackTo { case home, host }

private struct BackButton: View {
    let to: BackTo
    @EnvironmentObject private var router: Router
    var body: some View {
        KitButton(title: to == .host ? "Back to the dashboard" : "Back to home", variant: .ghost) {
            to == .host ? router.dismissToHost() : router.home()
        }
    }
}

/// The kit server did not answer: shows the URL the app tried and how to point it elsewhere.
struct ServerUnreachable: View {
    var error: KitApiError?
    var onRetry: (() -> Void)?
    @EnvironmentObject private var kit: KitState
    var body: some View {
        Panel(icon: "wifi-off", title: "Can't reach the kit server") {
            Muted("The app tried:")
            Mono(error?.url.isEmpty == false ? error!.url : kit.apiBase)
            Muted("Start the kit's web app (it serves the kit API), then try again. On a phone, set \"apiUrl\" in mobile/kit.config.json to your computer's address and the web app's port, for example http://192.168.1.20:3000.")
            if kit.source == .bundled {
                Muted("Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable.")
            }
        } actions: {
            if let onRetry { KitButton(title: "Try again", icon: "refresh-cw", action: onRetry) }
        }
    }
}

/// 503 demo_unavailable: the kit runs in demo mode and Meet Hour's demo meetings are switched off.
struct DemoUnavailable: View {
    var message: String?
    var backTo: BackTo = .home
    var body: some View {
        Panel(icon: "video-off", title: "Demo meetings are not available right now") {
            if let message, !message.isEmpty { Muted(message) }
            BodyText("Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet Hour dashboard › Developers) and restart it. Everything else in this kit works the same.")
        } actions: {
            BackButton(to: backTo)
        }
    }
}

/// Any error from joining a meeting, with the right panel for it.
struct JoinProblem: View {
    let error: KitApiError
    var onRetry: (() -> Void)?
    var backTo: BackTo = .home
    @EnvironmentObject private var kit: KitState

    var body: some View {
        if error.isUnreachable {
            ServerUnreachable(error: error, onRetry: onRetry)
        } else if error.isDemoUnavailable {
            DemoUnavailable(message: error.message, backTo: backTo)
        } else {
            let early = error.code == "too_early"
            let startsAt = error.body["startsAt"]?.stringValue.flatMap(parseISO)
            Panel(icon: early ? "clock" : error.isPlanRequired ? "award" : error.isPaymentRequired ? "credit-card" : "alert-triangle",
                  title: early ? "It is a little early" : error.code == "ended" ? "This has ended"
                    : error.isPlanRequired ? "Your Meet Hour plan does not include this"
                    : error.isPaymentRequired ? kit.f(kit.useCase.copy.pay["required"] ?? "Please pay to join.")
                    : "The meeting could not open") {
                Muted(error.message)
                if early, let startsAt {
                    BodyText("Come back a few minutes before \(clock(startsAt)).")
                }
            } actions: {
                if let onRetry { KitButton(title: "Try again", icon: "refresh-cw", action: onRetry) }
                BackButton(to: backTo)
            }
        }
    }
}

/// A load error on a regular screen: the unreachable panel for network failures, the message otherwise.
struct LoadProblem: View {
    let error: Error
    var onRetry: (() -> Void)?
    var body: some View {
        if let e = error as? KitApiError, e.isUnreachable {
            ServerUnreachable(error: e, onRetry: onRetry)
        } else {
            Panel(icon: "alert-triangle", title: "Something went wrong") {
                Muted(error.localizedDescription)
            } actions: {
                if let onRetry { KitButton(title: "Try again", icon: "refresh-cw", action: onRetry) }
            }
        }
    }
}
