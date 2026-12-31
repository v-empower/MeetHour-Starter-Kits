// Header pieces (the brand mark with the app name, the host dashboard button) and the home banner.
import SwiftUI

struct Brand: View {
    @EnvironmentObject private var kit: KitState
    @Environment(\.t) private var t
    var body: some View {
        HStack(spacing: 10) {
            ZStack {
                RoundedRectangle(cornerRadius: 9).fill(t.primary)
                if let logo = kit.theme.logo, let url = URL(string: logo) {
                    AsyncImage(url: url) { image in image.resizable().scaledToFit() } placeholder: { Color.white }
                        .background(Color.white)
                } else {
                    Icon(name: kit.theme.icon, size: 18, color: t.onPrimary)
                }
            }
            .frame(width: 32, height: 32)
            .clipShape(RoundedRectangle(cornerRadius: 9))
            Text(noted: kit.appName).font(.system(size: 17, weight: .bold)).foregroundColor(t.text).lineLimit(1)
        }
        .frame(maxWidth: 240, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(kit.appName)
        .accessibilityAddTraits(.isHeader)
    }
}

struct HostButton: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t
    var body: some View {
        Button { router.push(.host) } label: {
            HStack(spacing: 6) {
                Icon(name: "user", size: 16, color: t.text)
                Text(noted: kit.useCase.hostLabel).font(.system(size: 14, weight: .semibold)).foregroundColor(t.text)
            }
            .padding(.horizontal, 10).padding(.vertical, 6)
            .background(RoundedRectangle(cornerRadius: 10).fill(t.card))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(t.border, lineWidth: 1))
        }
        .buttonStyle(PressedSurface(radius: 10))
        .accessibilityLabel("\(kit.useCase.hostLabel) dashboard")
    }
}

/// The home banner: the theme photo (served by the kit's web app) under a dark wash, with the theme colours as a
/// gradient behind it, so the banner still looks right when the photo cannot load.
struct Hero<Content: View>: View {
    @EnvironmentObject private var kit: KitState
    @ViewBuilder let content: () -> Content

    var body: some View {
        let colors = heroGradient(kit.theme.colors).map { Color(hex: $0) }
        let uri = photoUrl(kit.theme, apiBase: kit.apiBase).flatMap(URL.init(string:))
        ZStack(alignment: .bottomLeading) {
            LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
            if let uri {
                // A photo that failed while the server was down gets another chance once it answers (new identity).
                AsyncImage(url: uri) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { Color.clear }
                }
                .id("\(uri.absoluteString)-\(kit.server == .ok)")
                .accessibilityHidden(true)
            }
            LinearGradient(colors: [Color.black.opacity(0.30), Color.black.opacity(0.55), Color.black.opacity(0.78)],
                           startPoint: .top, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 12) { content() }
                .padding(.horizontal, 22)
                .padding(.top, 72)
                .padding(.bottom, 32)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxWidth: .infinity, minHeight: 420)
        .clipped()
    }
}

/// A − value + control for numbers and times (no native picker needed).
struct StepperControl: View {
    let label: String
    let value: Int
    var display: String?
    var step = 1
    var min = Int.min
    var max = Int.max
    var disabled = false
    let onChange: (Int) -> Void
    @Environment(\.t) private var t

    private func set(_ v: Int) { onChange(Swift.max(min, Swift.min(max, v))) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(noted: label).font(.system(size: 14, weight: .semibold)).foregroundColor(t.text)
            HStack(spacing: 10) {
                button("minus", value - step, value - step >= min)
                Text(noted: display ?? String(value)).font(.system(size: 18, weight: .bold)).foregroundColor(t.text)
                    .frame(minWidth: 72).multilineTextAlignment(.center)
                button("plus", value + step, value + step <= max)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label)
            .accessibilityValue(display ?? String(value))
            .accessibilityAdjustableAction { direction in
                set(value + (direction == .increment ? step : -step))
            }
        }
        .opacity(disabled ? 0.55 : 1)
    }

    private func button(_ icon: String, _ next: Int, _ can: Bool) -> some View {
        Button { set(next) } label: {
            Icon(name: icon, size: 18, color: t.text)
                .frame(width: 44, height: 44)
                .background(RoundedRectangle(cornerRadius: 12).fill(t.card))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
        }
        .buttonStyle(PressedSurface())
        .disabled(disabled || !can)
        .opacity(disabled || !can ? 0.4 : 1)
        .accessibilityLabel("\(icon == "minus" ? "Less" : "More"): \(label)")
    }
}
