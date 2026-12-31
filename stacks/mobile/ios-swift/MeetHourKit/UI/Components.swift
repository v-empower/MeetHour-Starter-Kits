// Building blocks in the theme's colours: the mobile versions of the web kit's .card, .btn, .badge, .alert, .chip ...
// (the same set as the React Native app's src/components/ui.tsx).
import SwiftUI

// MARK: - Text

/// Lets the screen tests see which texts a screen drew (MeetHourKitTests/ScreenMatrixTests.swift). Off (nil) in the
/// app, where it costs nothing.
enum ScreenTexts {
    static var recording: [String]?
    static func note(_ text: String) {
        if recording != nil { recording?.append(text) }
    }
}

extension Text {
    /// The same as Text(verbatim:), and seen by the screen tests.
    init(noted text: String) {
        ScreenTexts.note(text)
        self.init(verbatim: text)
    }
}

enum KitFont {
    static func h1() -> Font { .system(size: 28, weight: .bold) }
    static func h2() -> Font { .system(size: 21, weight: .bold) }
    static func h3() -> Font { .system(size: 17, weight: .semibold) }
    static func body() -> Font { .system(size: 16) }
    static func hint() -> Font { .system(size: 14) }
    static func mono() -> Font { .system(size: 13, design: .monospaced) }
}

struct H1: View {
    let text: String
    init(_ text: String) { self.text = text }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(KitFont.h1()).lineSpacing(4).foregroundColor(t.text).accessibilityAddTraits(.isHeader)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct H2: View {
    let text: String
    var color: Color?
    init(_ text: String, color: Color? = nil) { self.text = text; self.color = color }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(KitFont.h2()).lineSpacing(3).foregroundColor(color ?? t.text).accessibilityAddTraits(.isHeader)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct H3: View {
    let text: String
    var color: Color?
    init(_ text: String, color: Color? = nil) { self.text = text; self.color = color }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(KitFont.h3()).lineSpacing(3).foregroundColor(color ?? t.text).fixedSize(horizontal: false, vertical: true)
    }
}

struct BodyText: View {
    let text: String
    var size: CGFloat = 16
    var color: Color?
    init(_ text: String, size: CGFloat = 16, color: Color? = nil) { self.text = text; self.size = size; self.color = color }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(.system(size: size)).lineSpacing(size >= 16 ? 5 : 3).foregroundColor(color ?? t.text)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct Muted: View {
    let text: String
    var size: CGFloat = 16
    init(_ text: String, size: CGFloat = 16) { self.text = text; self.size = size }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(.system(size: size)).lineSpacing(size >= 16 ? 5 : 3).foregroundColor(t.muted)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct Mono: View {
    let text: String
    init(_ text: String) { self.text = text }
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(KitFont.mono()).foregroundColor(t.text).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: - Layout

/// A scrolling screen on the theme background, padded like the React Native app's <Screen>.
struct Screen<Content: View>: View {
    var padded = true
    @ViewBuilder let content: () -> Content
    @Environment(\.t) private var t
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: padded ? 16 : 0) { content() }
                .padding(padded ? 20 : 0)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(t.bg.ignoresSafeArea())
    }
}

enum CardTone { case card, surface, danger }

struct Card<Content: View>: View {
    var tone: CardTone = .card
    var spacing: CGFloat = 10
    @ViewBuilder let content: () -> Content
    @Environment(\.t) private var t
    var body: some View {
        let bg = tone == .surface ? t.surface : tone == .danger ? t.dangerSurface : t.card
        let border = tone == .danger ? t.danger : t.border
        VStack(alignment: .leading, spacing: spacing) { content() }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 16).fill(bg))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(border, lineWidth: 1))
    }
}

/// Lays children out in rows that wrap, like flexWrap: 'wrap' (chips, buttons).
struct WrapLayout: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, lineHeight: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0 && x + size.width > width {
                y += lineHeight + lineSpacing
                x = 0
                lineHeight = 0
            }
            x += size.width + spacing
            widest = max(widest, x - spacing)
            lineHeight = max(lineHeight, size.height)
        }
        return CGSize(width: proposal.width ?? widest, height: y + lineHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, lineHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX && x + size.width > bounds.maxX {
                y += lineHeight + lineSpacing
                x = bounds.minX
                lineHeight = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
            x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
        }
    }
}

/// Two children side by side, the first taking the room left over (at least `minLead` wide), or the second under the
/// first when there is not enough room: a list row's text and its buttons (flex: 1 + flexWrap on the web and in React Native).
struct FlexRow: Layout {
    var spacing: CGFloat = 10
    var minLead: CGFloat = 140

    private func arrange(_ width: CGFloat, _ subviews: Subviews) -> (sameLine: Bool, lead: CGSize, trail: CGSize) {
        guard subviews.count == 2 else {
            let lead = subviews.first?.sizeThatFits(ProposedViewSize(width: width, height: nil)) ?? .zero
            return (true, lead, .zero)
        }
        let natural = subviews[1].sizeThatFits(.unspecified)
        if natural.width <= 0 || natural.height <= 0 {
            return (true, subviews[0].sizeThatFits(ProposedViewSize(width: width, height: nil)), .zero)
        }
        if minLead + spacing + natural.width <= width {
            let lead = subviews[0].sizeThatFits(ProposedViewSize(width: width - spacing - natural.width, height: nil))
            return (true, lead, natural)
        }
        let lead = subviews[0].sizeThatFits(ProposedViewSize(width: width, height: nil))
        let trail = subviews[1].sizeThatFits(ProposedViewSize(width: width, height: nil))
        return (false, lead, trail)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        let a = arrange(width, subviews)
        let height = a.sameLine ? max(a.lead.height, a.trail.height) : a.lead.height + spacing + a.trail.height
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let a = arrange(bounds.width, subviews)
        if a.sameLine {
            let height = max(a.lead.height, a.trail.height)
            let leadWidth = subviews.count == 2 && a.trail.width > 0 ? bounds.width - spacing - a.trail.width : bounds.width
            subviews.first?.place(at: CGPoint(x: bounds.minX, y: bounds.minY + (height - a.lead.height) / 2),
                                  proposal: ProposedViewSize(width: leadWidth, height: a.lead.height))
            if subviews.count == 2 {
                subviews[1].place(at: CGPoint(x: bounds.maxX - a.trail.width, y: bounds.minY + (height - a.trail.height) / 2),
                                  proposal: ProposedViewSize(width: a.trail.width, height: a.trail.height))
            }
        } else {
            subviews[0].place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: a.lead.height))
            subviews[1].place(at: CGPoint(x: bounds.minX, y: bounds.minY + a.lead.height + spacing),
                              proposal: ProposedViewSize(width: bounds.width, height: a.trail.height))
        }
    }
}

// MARK: - Controls

enum ButtonVariant { case primary, secondary, ghost, onDark }

struct KitButton: View {
    let title: String
    var variant: ButtonVariant = .primary
    var small = false
    var disabled = false
    var busy = false
    var icon: String?
    var iconRight: String?
    var fill = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            EmptyView()
        }
        .buttonStyle(KitButtonStyle(title: title, variant: variant, small: small, busy: busy, icon: icon, iconRight: iconRight, fill: fill))
        .disabled(disabled || busy)
        .accessibilityLabel(title)
    }
}

private struct KitButtonStyle: ButtonStyle {
    let title: String
    let variant: ButtonVariant
    let small: Bool
    let busy: Bool
    let icon: String?
    let iconRight: String?
    let fill: Bool
    @Environment(\.t) private var t
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let c: (bg: Color, pressed: Color, fg: Color, border: Color) = {
            switch variant {
            case .primary: return (t.primary, t.primaryHover, t.onPrimary, t.primary)
            case .secondary: return (.clear, t.primarySoft, t.link, t.link)
            case .ghost: return (t.card, t.surface, t.text, t.border)
            case .onDark: return (.clear, Color.white.opacity(0.14), .white, .white)
            }
        }()
        return HStack(spacing: 8) {
            if busy { ProgressView().tint(c.fg) } else if let icon { Icon(name: icon, size: small ? 16 : 18, color: c.fg) }
            Text(noted: title).font(.system(size: small ? 14 : 16, weight: .semibold)).foregroundColor(c.fg).multilineTextAlignment(.center).lineLimit(2)
            if let iconRight, !busy { Icon(name: iconRight, size: small ? 16 : 18, color: c.fg) }
        }
        .padding(.horizontal, small ? 12 : 18)
        .padding(.vertical, small ? 6 : 10)
        .frame(minHeight: small ? 38 : 48)
        .frame(maxWidth: fill ? .infinity : nil)
        .background(RoundedRectangle(cornerRadius: small ? 10 : 12).fill(configuration.isPressed ? c.pressed : c.bg))
        .overlay(RoundedRectangle(cornerRadius: small ? 10 : 12).stroke(c.border, lineWidth: 1))
        .opacity(enabled ? 1 : 0.55)
        .contentShape(Rectangle())
    }
}

struct Field: View {
    let label: String
    @Binding var text: String
    var hint: String?
    var secure = false
    var multiline = false
    var keyboard: UIKeyboardType = .default
    var contentType: UITextContentType?
    var autocapitalize = true
    var maxLength: Int?
    var onSubmit: (() -> Void)?
    @Environment(\.t) private var t

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(noted: label).font(.system(size: 14, weight: .semibold)).foregroundColor(t.text)
            input
                .font(.system(size: 16))
                .foregroundColor(t.text)
                .tint(t.primary)
                .keyboardType(keyboard)
                .textContentType(contentType)
                .textInputAutocapitalization(autocapitalize ? .sentences : .never)
                .autocorrectionDisabled(!autocapitalize)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(minHeight: multiline ? 96 : 48, alignment: multiline ? .topLeading : .leading)
                .background(RoundedRectangle(cornerRadius: 12).fill(t.card))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
                .accessibilityLabel(label)
                .onChange(of: text) { value in
                    if let maxLength, value.count > maxLength { text = String(value.prefix(maxLength)) }
                }
                .onSubmit { onSubmit?() }
            if let hint { Text(noted: hint).font(KitFont.hint()).foregroundColor(t.muted) }
        }
    }

    @ViewBuilder private var input: some View {
        if secure {
            SecureField("", text: $text)
        } else if multiline {
            TextField("", text: $text, axis: .vertical).lineLimit(3...8)
        } else {
            TextField("", text: $text)
        }
    }
}

enum BadgeTone { case neutral, wait, live }

struct Badge: View {
    let text: String
    var tone: BadgeTone = .neutral
    init(_ text: String, tone: BadgeTone = .neutral) { self.text = text; self.tone = tone }
    @Environment(\.t) private var t
    var body: some View {
        let c: (Color, Color, Color) = tone == .wait ? (t.waitBg, t.waitText, t.waitBorder) : tone == .live ? (t.liveBg, t.liveText, t.liveBorder) : (t.surface, t.text, t.border)
        Text(noted: text).font(.system(size: 13, weight: .semibold)).foregroundColor(c.1)
            .padding(.horizontal, 10).padding(.vertical, 2)
            .background(Capsule().fill(c.0))
            .overlay(Capsule().stroke(c.2, lineWidth: 1))
    }
}

enum AlertTone { case info, error }

struct AlertBox: View {
    let text: String
    var tone: AlertTone = .info
    init(_ text: String, tone: AlertTone = .info) { self.text = text; self.tone = tone }
    @Environment(\.t) private var t
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Icon(name: tone == .error ? "alert-circle" : "check-circle", size: 18, color: tone == .error ? t.dangerText : t.link)
                .padding(.top, 3)
            Text(noted: text).font(.system(size: 16)).lineSpacing(5).foregroundColor(tone == .error ? t.dangerText : t.text)
                .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(tone == .error ? t.dangerSurface : t.surface))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(tone == .error ? t.danger : t.border, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

/// A selectable pill (day, time, toolbar button).
struct Chip: View {
    let label: String
    var sub: String?
    var selected = false
    var disabled = false
    var strike = false
    var icon: String?
    var minWidth: CGFloat?
    var pill = false
    var accessibility: String?
    let action: () -> Void
    @Environment(\.t) private var t

    var body: some View {
        Button(action: action) {
            let fg = selected ? t.onPrimary : t.text
            VStack(spacing: 0) {
                if let sub { Text(noted: sub).font(.system(size: 12)).foregroundColor(fg).opacity(0.85) }
                HStack(spacing: 6) {
                    if let icon { Icon(name: icon, size: 14, color: fg) }
                    Text(noted: label).font(.system(size: 15, weight: .semibold)).foregroundColor(fg).strikethrough(strike)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 6)
            .frame(minWidth: minWidth, minHeight: 40)
            .background(RoundedRectangle(cornerRadius: pill ? 999 : 12).fill(selected ? t.primary : t.card))
            .overlay(RoundedRectangle(cornerRadius: pill ? 999 : 12).stroke(selected ? t.primary : t.border, lineWidth: 1))
            .opacity(disabled ? 0.45 : 1)
        }
        .buttonStyle(PressedSurface(radius: pill ? 999 : 12))
        .disabled(disabled)
        .accessibilityLabel(accessibility ?? (sub.map { "\($0) \(label)" } ?? label))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A light press tint for tappable cards and rows.
struct PressedSurface: ButtonStyle {
    var radius: CGFloat = 12
    @Environment(\.t) private var t
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .overlay(RoundedRectangle(cornerRadius: radius).fill(t.surface.opacity(configuration.isPressed ? 0.5 : 0)).allowsHitTesting(false))
            .contentShape(Rectangle())
    }
}

/// A toggle row: a label (and hint) with a switch, the mobile version of the web kit's .switch.
struct SwitchRow: View {
    let label: String
    var hint: String?
    @Binding var value: Bool
    var disabled = false
    @Environment(\.t) private var t
    var body: some View {
        VStack(spacing: 0) {
            Toggle(isOn: $value) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(noted: label).font(.system(size: 16)).foregroundColor(t.text).fixedSize(horizontal: false, vertical: true)
                    if let hint { Text(noted: hint).font(KitFont.hint()).foregroundColor(t.muted) }
                }
            }
            .tint(t.primary)
            .padding(.vertical, 10)
            Rectangle().fill(t.border).frame(height: 0.5)
        }
        .disabled(disabled)
        .opacity(disabled ? 0.55 : 1)
    }
}

/// One line of a list: who / what on the left, actions on the right (wrapping under on narrow screens).
struct ListRow<Right: View>: View {
    let title: String
    var subtitle: String?
    var mono = false
    @ViewBuilder var right: () -> Right
    @Environment(\.t) private var t

    var body: some View {
        FlexRow {
            VStack(alignment: .leading, spacing: 2) {
                Text(noted: title).font(mono ? KitFont.mono() : .system(size: 16, weight: .semibold)).foregroundColor(t.text)
                    .fixedSize(horizontal: false, vertical: true)
                if let subtitle { Text(noted: subtitle).font(KitFont.hint()).foregroundColor(t.muted).fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            WrapLayout(spacing: 8, lineSpacing: 8) { right() }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(t.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
    }
}

extension ListRow where Right == EmptyView {
    init(title: String, subtitle: String? = nil, mono: Bool = false) {
        self.init(title: title, subtitle: subtitle, mono: mono) { EmptyView() }
    }
}

struct Loading: View {
    let text: String
    init(_ text: String) { self.text = text }
    @Environment(\.t) private var t
    var body: some View {
        HStack(spacing: 10) {
            ProgressView().tint(t.primary)
            Text(noted: text).font(.system(size: 16)).foregroundColor(t.muted)
        }
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}

/// The waiting room's breathing circle (still when the system asks for reduced motion).
struct Pulse: View {
    @Environment(\.t) private var t
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var big = false
    var body: some View {
        Circle().fill(t.primary)
            .frame(width: 64, height: 64)
            .scaleEffect(big ? 1 : 0.9)
            .opacity(big ? 0.95 : 0.55)
            .padding(.vertical, 8)
            .accessibilityHidden(true)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true)) { big = true }
            }
    }
}

struct KeyValue: View {
    let rows: [(String, String)]
    @Environment(\.t) private var t
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(rows, id: \.0) { row in
                HStack(alignment: .top, spacing: 14) {
                    Text(noted: row.0).font(KitFont.hint()).foregroundColor(t.muted).frame(width: 72, alignment: .leading)
                    Text(noted: row.1).font(KitFont.hint()).foregroundColor(t.text).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}

/// The rounded tinted square behind a feature icon.
struct IconTile: View {
    let name: String
    var size: CGFloat = 44
    var background: Color?
    var color: Color?
    @Environment(\.t) private var t
    var body: some View {
        Icon(name: name, size: size >= 44 ? 22 : 18, color: color ?? t.link)
            .frame(width: size, height: size)
            .background(RoundedRectangle(cornerRadius: size >= 44 ? 12 : 10).fill(background ?? t.primarySoft))
    }
}
