// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// theme's two feature sections and "How it works" (the web kit's home page).
import SwiftUI

struct HomeScreen: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t
    @State private var saved: [SavedBooking] = []

    var body: some View {
        let u = kit.useCase
        let theme = kit.theme
        let f = kit.f
        let recent = saved.filter { b in
            guard let start = parseISO(b.startsAt) else { return false }
            return start.addingTimeInterval(Double(b.durationMin) * 60) > Date().addingTimeInterval(-3600)
        }
        ScrollViewReader { scroll in
            ScrollView {
                VStack(spacing: 0) {
                    Hero {
                        if kit.mode == .demo {
                            HStack(spacing: 8) {
                                Circle().fill(t.kicker).frame(width: 8, height: 8)
                                Text(noted: "Demo mode: sample data and a 10-minute test meeting").font(.system(size: 13)).foregroundColor(.white)
                            }
                            .padding(.horizontal, 12).padding(.vertical, 5)
                            .background(Capsule().fill(Color.white.opacity(0.14)))
                            .overlay(Capsule().stroke(Color.white.opacity(0.3), lineWidth: 1))
                        }
                        Text(noted: theme.texts.title.uppercased()).font(.system(size: 13, weight: .bold)).kerning(1.6).foregroundColor(t.kicker)
                        Text(noted: theme.texts.text1).font(.system(size: 34, weight: .heavy)).lineSpacing(2).foregroundColor(.white)
                            .fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                        Text(noted: theme.texts.text2).font(.system(size: 17)).lineSpacing(5).foregroundColor(Color(hex: "#f1f5f9"))
                            .fixedSize(horizontal: false, vertical: true)
                        VStack(spacing: 10) {
                            KitButton(title: f(u.copy.cta), iconRight: "arrow-right") { router.push(cta) }
                            KitButton(title: "How it works", variant: .onDark) { withAnimation { scroll.scrollTo("how", anchor: .top) } }
                        }
                        .padding(.top, 8)
                    }

                    if kit.server == .unreachable || (kit.server == .error && kit.serverError != nil) || !recent.isEmpty {
                        VStack(alignment: .leading, spacing: 14) {
                            if kit.server == .unreachable {
                                ServerUnreachable(error: kit.serverError) { Task { await kit.refreshServer() } }
                            }
                            if kit.server == .error, let e = kit.serverError { AlertBox(e.message, tone: .error) }
                            if !recent.isEmpty {
                                Card {
                                    H2("Your \(u.session.nounPlural)")
                                    ForEach(recent) { b in
                                        Button { router.push(.waiting(id: b.id, token: nil)) } label: {
                                            HStack(spacing: 12) {
                                                VStack(alignment: .leading, spacing: 2) {
                                                    H3(b.title)
                                                    Muted(formatTime(b.startsAt))
                                                }
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                                Icon(name: "chevron-right", color: t.muted)
                                            }
                                            .padding(14)
                                            .background(RoundedRectangle(cornerRadius: 12).fill(t.card))
                                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
                                        }
                                        .buttonStyle(PressedSurface())
                                        .accessibilityLabel("\(b.title), \(formatTime(b.startsAt))")
                                    }
                                }
                            }
                        }
                        .modifier(HomeSection())
                    }

                    if (kit.payments?.mode ?? u.payment?.mode) == "products" {
                        ShopPanel().modifier(HomeSection())
                    }

                    VStack(alignment: .leading, spacing: 14) {
                        H2(theme.texts.features_title)
                        Muted(theme.texts.features_text)
                        ForEach(Array(theme.texts.features.enumerated()), id: \.offset) { i, feature in
                            Card {
                                IconTile(name: theme.featureIcons.indices.contains(i) ? theme.featureIcons[i] : "check")
                                H3(feature.title)
                                Muted(feature.text)
                            }
                        }
                    }
                    .modifier(HomeSection(background: t.surface))

                    VStack(alignment: .leading, spacing: 14) {
                        H2("How it works")
                        Muted(u.summary)
                        ForEach(Array(u.copy.steps.enumerated()), id: \.offset) { i, step in
                            Card {
                                Text(noted: "\(i + 1)").font(.system(size: 16, weight: .bold)).foregroundColor(t.onPrimary)
                                    .frame(width: 34, height: 34).background(Circle().fill(t.primary))
                                H3(f(step.title))
                                Muted(f(step.text))
                            }
                        }
                    }
                    .modifier(HomeSection())
                    .id("how")

                    VStack(alignment: .leading, spacing: 14) {
                        H2(theme.texts.video_title, color: t.bandText)
                        BodyText(theme.texts.video_text, color: t.bandMuted)
                        ForEach(Array(theme.texts.videofeatures.enumerated()), id: \.offset) { i, feature in
                            VStack(alignment: .leading, spacing: 8) {
                                IconTile(name: theme.videoFeatureIcons.indices.contains(i) ? theme.videoFeatureIcons[i] : "video",
                                         background: Color.white.opacity(0.12), color: .white)
                                H3(feature.title, color: t.bandText)
                                BodyText(feature.text, color: t.bandMuted)
                            }
                            .padding(18)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(RoundedRectangle(cornerRadius: 16).fill(Color.white.opacity(0.06)))
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.14), lineWidth: 1))
                        }
                        BodyText(theme.summary, color: t.bandText).padding(.top, 12)
                        KitButton(title: f(u.copy.cta)) { router.push(cta) }
                    }
                    .modifier(HomeSection(background: t.bandBg))

                    VStack(alignment: .leading, spacing: 6) {
                        BodyText("© \(Calendar.current.component(.year, from: Date())) \(kit.appName)\(kit.mode == .demo ? " · Demo mode" : "")", size: 14)
                        // White-label kits carry no Meet Hour branding.
                        Muted(u.whiteLabel == true ? "Photo: Unsplash" : "Video meetings by Meet Hour · Photo: Unsplash", size: 14)
                        Button { router.push(.host) } label: {
                            Text(noted: "\(u.hostLabel)? Open the \(u.hostLabel.lowercased()) dashboard").font(.system(size: 14, weight: .semibold)).foregroundColor(t.link)
                                .multilineTextAlignment(.leading)
                        }
                        .accessibilityAddTraits(.isLink)
                    }
                    .padding(.horizontal, 20).padding(.vertical, 24)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlay(Rectangle().fill(t.border).frame(height: 0.5), alignment: .top)
                }
            }
            .background(t.bg)
        }
        .onAppear { saved = kit.store.listBookings() }
    }

    private var cta: Route { hasBooking(kit.useCase) ? .book : .host }
}

/// A home page section: full width, padded, on its own background.
struct HomeSection: ViewModifier {
    var background: Color = .clear
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 20)
            .padding(.vertical, 28)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(background)
    }
}
