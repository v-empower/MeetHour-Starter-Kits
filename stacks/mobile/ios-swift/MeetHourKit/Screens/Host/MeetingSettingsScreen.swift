// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms (the same as the
// web dashboard's tab). Saved on the kit server (GET / POST /api/kit/host/conference) and used from the next join on,
// on the web and in this app.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, on top of the account's saved settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on).
import SwiftUI

struct MeetingSettingsScreen: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t
    @State private var data: ConferenceAnswer?
    @State private var draft: ConferenceSettings?
    @State private var loadError: Error?
    @State private var error = ""
    @State private var status = ""
    @State private var busy: String?

    init(preview: ConferenceAnswer? = nil) {
        _data = State(initialValue: preview)
        _draft = State(initialValue: preview?.settings)
    }

    var body: some View {
        Group {
            if let loadError {
                Screen { LoadProblem(error: loadError) { Task { await load() } } }
            } else if let data, let draft {
                content(data, draft)
            } else {
                Screen { Loading("Loading…") }
            }
        }
        .task {
            if kit.hostCode == nil { router.dismissToHost() } else if data == nil { await load() }
        }
    }

    private func handleAuth(_ e: Error) -> Bool {
        guard isHostAuth(e) else { return false }
        kit.signOut()
        router.dismissToHost()
        return true
    }

    private func load() async {
        guard let code = kit.hostCode else { return }
        loadError = nil
        do {
            let d = try await kit.api.conference(code: code)
            data = d
            draft = d.settings
        } catch {
            if !handleAuth(error) { loadError = error }
        }
    }

    private func save() async {
        guard let draft, let code = kit.hostCode else { return }
        error = ""
        status = ""
        busy = "save"
        defer { busy = nil }
        do {
            let r = try await kit.api.saveConference(code: code, ConferenceUpdate(toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource))
            self.draft = r.settings
            status = "Saved. Meetings joined from now on use these settings."
        } catch {
            if !handleAuth(error) { self.error = error.localizedDescription }
        }
    }

    private func reset() async {
        guard let code = kit.hostCode else { return }
        error = ""
        status = ""
        busy = "reset"
        defer { busy = nil }
        do {
            draft = try await kit.api.resetConference(code: code).settings
            status = "Back to the use case's settings."
        } catch {
            if !handleAuth(error) { self.error = error.localizedDescription }
        }
    }

    @ViewBuilder private func content(_ data: ConferenceAnswer, _ draft: ConferenceSettings) -> some View {
        let live = data.mode == .live
        let labels = Dictionary(data.toolbar.map { ($0.value, $0.label) }, uniquingKeysWith: { a, _ in a })
        let grouped = groupToolbar(data.toolbar.map(\.value))
        let kitConfigOn = draft.configSource == "kit"
        let theme = kit.theme
        let stage = Color(hex: draft.themeColors ? theme.colors.dark : "#111827")
        let accent = Color(hex: draft.themeColors ? theme.colors.primary : "#4b6790")
        Screen {
            Card {
                H2("Toolbar buttons")
                Muted("The same buttons as Dashboard › Conference UI Settings. Sent with every join, on top of your account's saved settings.")
                ForEach(grouped, id: \.name) { group in
                    VStack(alignment: .leading, spacing: 8) {
                        H3(group.name)
                        WrapLayout {
                            ForEach(group.values, id: \.self) { v in
                                let on = draft.toolbar.contains(v)
                                Chip(label: labels[v] ?? v, selected: on, icon: on ? "check" : "plus", pill: true,
                                     accessibility: "\(labels[v] ?? v), \(on ? "on" : "off")") {
                                    self.draft?.toolbar = on ? draft.toolbar.filter { $0 != v } : draft.toolbar + [v]
                                }
                            }
                        }
                    }
                    .padding(.top, 4)
                }
            }

            Card {
                H2("Joining and video")
                Muted("Dashboard › Config Settings.")
                VStack(spacing: 8) {
                    Choice(label: "This kit's settings (below)", selected: kitConfigOn) { self.draft?.configSource = "kit" }
                    Choice(label: "My account's Config Settings\(live ? "" : " (with your own keys)")", selected: !kitConfigOn, disabled: !live) {
                        self.draft?.configSource = "account"
                    }
                }
                ForEach(data.configOptions, id: \.key) { o in option(o, draft, kitConfigOn) }
                if ["1080", "2160"].contains(draft.config["customResolution"]?.text ?? "") {
                    Muted("Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.", size: 14)
                }
            }

            Card {
                H2("Colours")
                SwitchRow(label: "Use this kit's theme colours in the meeting", value: Binding(get: { self.draft?.themeColors ?? false }, set: { self.draft?.themeColors = $0 }))
                HStack(spacing: 8) {
                    ForEach([theme.colors.primary, theme.colors.dark, theme.colors.accent], id: \.self) { c in
                        RoundedRectangle(cornerRadius: 8).fill(Color(hex: c)).frame(width: 44, height: 28)
                            .overlay(RoundedRectangle(cornerRadius: 8).stroke(t.border, lineWidth: 1))
                    }
                }
                .accessibilityHidden(true)
                Muted("Sets ACCENT1_COLOR, SECONDARY_COLOR, ACCENT2_COLOR and BRAND_WATERMARK_BACKGROUND. Off: your account's Conference UI colours.", size: 14)
            }

            Card {
                H2("Preview")
                VStack(spacing: 0) {
                    HStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.1))
                        RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.1))
                    }
                    .padding(10)
                    .frame(height: 120)
                    WrapLayout(spacing: 5, lineSpacing: 5) {
                        ForEach(Array(draft.toolbar.prefix(14).enumerated()), id: \.element) { i, v in
                            Text(noted: String((labels[v] ?? v).prefix(1))).font(.system(size: 12, weight: .bold)).foregroundColor(.white)
                                .frame(minWidth: 26, minHeight: 26).padding(.horizontal, 4)
                                .background(RoundedRectangle(cornerRadius: 7).fill(v == "hangup" ? Color(hex: "#dc2626") : i == 0 ? accent : Color.white.opacity(0.14)))
                        }
                        if draft.toolbar.count > 14 {
                            Text(noted: "+\(draft.toolbar.count - 14)").font(.system(size: 12, weight: .bold)).foregroundColor(.white)
                                .frame(minWidth: 26, minHeight: 26).padding(.horizontal, 4)
                                .background(RoundedRectangle(cornerRadius: 7).fill(Color.white.opacity(0.14)))
                        }
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity)
                    .background(Color.black.opacity(0.35))
                }
                .background(stage)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Meeting preview with \(draft.toolbar.count) toolbar buttons")
                Muted("\(draft.toolbar.count) buttons · meeting options: \(draft.meetingOptions.isEmpty ? "none" : draft.meetingOptions.joined(separator: ", "))", size: 14)
                Muted("In this app the meeting gets the same toolbar with its join token; recording, tile view, invite and live streaming also become the Meet Hour SDK's feature flags.", size: 14)
            }

            if !error.isEmpty { AlertBox(error, tone: .error) }
            if !status.isEmpty { AlertBox(status) }
            KitButton(title: "Save meeting settings", disabled: busy != nil, busy: busy == "save", icon: "save") { Task { await save() } }
            KitButton(title: "Use the use case's settings", variant: .ghost, disabled: busy != nil, busy: busy == "reset") { Task { await reset() } }
        }
    }

    @ViewBuilder private func option(_ o: ConfigOption, _ draft: ConferenceSettings, _ on: Bool) -> some View {
        switch o.kind {
        case "bool":
            SwitchRow(label: o.label,
                      value: Binding(get: { asBool(self.draft?.config[o.key]) == true }, set: { self.draft?.config[o.key] = .bool($0) }),
                      disabled: !on)
        case "int":
            StepperControl(label: o.label, value: Int(draft.config[o.key]?.numberValue ?? Double(draft.config[o.key]?.text ?? "") ?? 0),
                           min: o.min ?? 0, max: o.max ?? 100, disabled: !on) { self.draft?.config[o.key] = .number(Double($0)) }
                .padding(.vertical, 8)
        default:
            let current = draft.config[o.key]?.text ?? ""
            VStack(alignment: .leading, spacing: 8) {
                Text(noted: o.label).font(.system(size: 16)).foregroundColor(t.text)
                WrapLayout {
                    Chip(label: "Not set", selected: current.isEmpty, disabled: !on) { self.draft?.config[o.key] = .string("") }
                    ForEach(o.values ?? [], id: \.self) { v in
                        Chip(label: resolutionLabel(v), selected: current == v, disabled: !on) { self.draft?.config[o.key] = .string(v) }
                    }
                }
            }
            .padding(.vertical, 8)
            .opacity(on ? 1 : 0.55)
        }
    }
}

private struct Choice: View {
    let label: String
    let selected: Bool
    var disabled = false
    let action: () -> Void
    @Environment(\.t) private var t
    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Icon(name: selected ? "check-circle" : "circle", size: 20, color: selected ? t.link : t.muted)
                Text(noted: label).font(.system(size: 16)).foregroundColor(t.text).frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
            }
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 12).fill(selected ? t.primarySoft : t.card))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(selected ? t.primary : t.border, lineWidth: selected ? 2 : 1))
            .opacity(disabled ? 0.5 : 1)
        }
        .buttonStyle(PressedSurface())
        .disabled(disabled)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
