// Feather icons (https://feathericons.com, MIT), the same set as the web kit and the React Native app, drawn from their
// SVG shapes in Resources/feather.json (24 × 24, 2 px round strokes). The theme catalog names them ("heart", "book-open").
import SwiftUI

struct Icon: View {
    let name: String
    var size: CGFloat = 22
    var color: Color?
    var label: String?
    @Environment(\.t) private var t

    var body: some View {
        FeatherShape(name: FeatherIcons.shared.has(name) ? name : "circle")
            .stroke(color ?? t.text, style: StrokeStyle(lineWidth: 2 * size / 24, lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size)
            .accessibilityHidden(label == nil)
            .accessibilityLabel(label ?? "")
    }
}

/// The icon as a Shape, scaled from the 24 × 24 grid into its frame.
struct FeatherShape: Shape {
    let name: String
    func path(in rect: CGRect) -> Path {
        let base = FeatherIcons.shared.path(name)
        let scale = min(rect.width, rect.height) / 24
        return base.applying(CGAffineTransform(scaleX: scale, y: scale).concatenating(CGAffineTransform(translationX: rect.minX, y: rect.minY)))
    }
}

/// Reads feather.json once and turns each icon's SVG elements into a Path (cached).
final class FeatherIcons {
    static let shared = FeatherIcons()

    private let sources: [String: String]
    private var cache: [String: Path] = [:]
    private let lock = NSLock()

    init(bundle: Bundle = .main) {
        if let url = bundle.url(forResource: "feather", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let json = try? JSONDecoder().decode([String: String].self, from: data) {
            sources = json
        } else {
            sources = [:]
        }
    }

    init(sources: [String: String]) { self.sources = sources }

    var names: [String] { Array(sources.keys) }
    func has(_ name: String) -> Bool { sources[name] != nil }

    func path(_ name: String) -> Path {
        lock.lock()
        defer { lock.unlock() }
        if let hit = cache[name] { return hit }
        let made = SVGShapes.path(sources[name] ?? "")
        cache[name] = made
        return made
    }
}

/// The handful of SVG elements Feather uses: path, circle, ellipse, line, polyline, polygon, rect.
enum SVGShapes {
    static func path(_ svg: String) -> Path {
        var p = Path()
        guard let tag = try? NSRegularExpression(pattern: "<(\\w+)([^>]*)>") else { return p }
        let ns = svg as NSString
        for m in tag.matches(in: svg, range: NSRange(location: 0, length: ns.length)) {
            let name = ns.substring(with: m.range(at: 1))
            let a = attributes(ns.substring(with: m.range(at: 2)))
            func n(_ k: String) -> CGFloat { CGFloat(Double(a[k] ?? "") ?? 0) }
            switch name {
            case "path": p.addPath(SVGPathParser.path(a["d"] ?? ""))
            case "circle": p.addEllipse(in: CGRect(x: n("cx") - n("r"), y: n("cy") - n("r"), width: 2 * n("r"), height: 2 * n("r")))
            case "ellipse": p.addEllipse(in: CGRect(x: n("cx") - n("rx"), y: n("cy") - n("ry"), width: 2 * n("rx"), height: 2 * n("ry")))
            case "line":
                p.move(to: CGPoint(x: n("x1"), y: n("y1")))
                p.addLine(to: CGPoint(x: n("x2"), y: n("y2")))
            case "polyline", "polygon":
                let v = numbers(a["points"] ?? "")
                let pts = stride(from: 0, to: v.count - 1, by: 2).map { CGPoint(x: v[$0], y: v[$0 + 1]) }
                if let first = pts.first {
                    p.move(to: first)
                    for pt in pts.dropFirst() { p.addLine(to: pt) }
                    if name == "polygon" { p.closeSubpath() }
                }
            case "rect":
                let r = CGRect(x: n("x"), y: n("y"), width: n("width"), height: n("height"))
                let rx = a["rx"] != nil ? n("rx") : n("ry")
                let ry = a["ry"] != nil ? n("ry") : rx
                if rx > 0 || ry > 0 { p.addRoundedRect(in: r, cornerSize: CGSize(width: rx, height: ry)) } else { p.addRect(r) }
            default: break
            }
        }
        return p
    }

    static func attributes(_ text: String) -> [String: String] {
        var out: [String: String] = [:]
        guard let re = try? NSRegularExpression(pattern: "([\\w-]+)=\"([^\"]*)\"") else { return out }
        let ns = text as NSString
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            out[ns.substring(with: m.range(at: 1))] = ns.substring(with: m.range(at: 2))
        }
        return out
    }

    static func numbers(_ text: String) -> [CGFloat] {
        guard let re = try? NSRegularExpression(pattern: "-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?") else { return [] }
        let ns = text as NSString
        return re.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap { Double(ns.substring(with: $0.range)).map { CGFloat($0) } }
    }
}

/// SVG path data (M L H V C S Q T A Z, absolute and relative) to a Path.
struct SVGPathParser {
    private var tokens: [Token] = []
    private var i = 0

    enum Token: Equatable { case command(Character), number(CGFloat) }

    static func path(_ d: String) -> Path {
        var parser = SVGPathParser(d)
        return parser.parse()
    }

    init(_ d: String) {
        guard let re = try? NSRegularExpression(pattern: "[MmLlHhVvCcSsQqTtAaZz]|-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?") else { return }
        let ns = d as NSString
        tokens = re.matches(in: d, range: NSRange(location: 0, length: ns.length)).map { m in
            let s = ns.substring(with: m.range)
            if let c = s.first, c.isLetter, c != "e", c != "E" { return .command(c) }
            return .number(CGFloat(Double(s) ?? 0))
        }
    }

    private mutating func number() -> CGFloat? {
        guard i < tokens.count, case .number(let v) = tokens[i] else { return nil }
        i += 1
        return v
    }

    /// Arc flags may be written without separators ("a2 2 0 011 1"): read one digit as a flag.
    private mutating func flag() -> Bool? {
        guard let v = number() else { return nil }
        return v != 0
    }

    mutating func parse() -> Path {
        var p = Path()
        var current = CGPoint.zero
        var start = CGPoint.zero
        var lastControl: CGPoint?
        var lastCommand: Character = " "
        while i < tokens.count {
            guard case .command(let c) = tokens[i] else { i += 1; continue }
            i += 1
            let rel = c.isLowercase
            let upper = Character(c.uppercased())
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y) }
            repeat {
                switch upper {
                case "M":
                    guard let x = number(), let y = number() else { break }
                    current = pt(x, y); start = current; p.move(to: current)
                    // Extra pairs after a move are lines.
                    while let x2 = number(), let y2 = number() { current = pt(x2, y2); p.addLine(to: current) }
                    lastControl = nil
                case "L":
                    guard let x = number(), let y = number() else { break }
                    current = pt(x, y); p.addLine(to: current); lastControl = nil
                case "H":
                    guard let x = number() else { break }
                    current = CGPoint(x: rel ? current.x + x : x, y: current.y); p.addLine(to: current); lastControl = nil
                case "V":
                    guard let y = number() else { break }
                    current = CGPoint(x: current.x, y: rel ? current.y + y : y); p.addLine(to: current); lastControl = nil
                case "C":
                    guard let x1 = number(), let y1 = number(), let x2 = number(), let y2 = number(), let x = number(), let y = number() else { break }
                    let c1 = pt(x1, y1), c2 = pt(x2, y2), end = pt(x, y)
                    p.addCurve(to: end, control1: c1, control2: c2); current = end; lastControl = c2
                case "S":
                    guard let x2 = number(), let y2 = number(), let x = number(), let y = number() else { break }
                    let c1 = (lastControl != nil && "CS".contains(lastCommand)) ? CGPoint(x: 2 * current.x - lastControl!.x, y: 2 * current.y - lastControl!.y) : current
                    let c2 = pt(x2, y2), end = pt(x, y)
                    p.addCurve(to: end, control1: c1, control2: c2); current = end; lastControl = c2
                case "Q":
                    guard let x1 = number(), let y1 = number(), let x = number(), let y = number() else { break }
                    let c1 = pt(x1, y1), end = pt(x, y)
                    p.addQuadCurve(to: end, control: c1); current = end; lastControl = c1
                case "T":
                    guard let x = number(), let y = number() else { break }
                    let c1 = (lastControl != nil && "QT".contains(lastCommand)) ? CGPoint(x: 2 * current.x - lastControl!.x, y: 2 * current.y - lastControl!.y) : current
                    let end = pt(x, y)
                    p.addQuadCurve(to: end, control: c1); current = end; lastControl = c1
                case "A":
                    guard let rx = number(), let ry = number(), let rot = number(), let large = flag(), let sweep = flag(),
                          let x = number(), let y = number() else { break }
                    let end = pt(x, y)
                    SVGPathParser.arc(&p, from: current, to: end, rx: rx, ry: ry, rotation: rot, largeArc: large, sweep: sweep)
                    current = end; lastControl = nil
                case "Z":
                    p.closeSubpath(); current = start; lastControl = nil
                default: break
                }
                lastCommand = upper
            } while upper != "Z" && i < tokens.count && { if case .number = tokens[i] { return true } else { return false } }()
        }
        return p
    }

    /// An SVG elliptical arc as cubic curves (the endpoint-to-centre conversion of the SVG spec, appendix F.6).
    static func arc(_ p: inout Path, from p0: CGPoint, to p1: CGPoint, rx rxIn: CGFloat, ry ryIn: CGFloat, rotation: CGFloat, largeArc: Bool, sweep: Bool) {
        var rx = abs(rxIn), ry = abs(ryIn)
        if rx == 0 || ry == 0 || p0 == p1 { p.addLine(to: p1); return }
        let phi = rotation * .pi / 180
        let cosPhi = cos(phi), sinPhi = sin(phi)
        let dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2
        let x1p = cosPhi * dx + sinPhi * dy
        let y1p = -sinPhi * dx + cosPhi * dy
        let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if lambda > 1 { rx *= sqrt(lambda); ry *= sqrt(lambda) }
        let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
        let den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
        var coef = den == 0 ? 0 : sqrt(max(0, num / den))
        if largeArc == sweep { coef = -coef }
        let cxp = coef * rx * y1p / ry
        let cyp = -coef * ry * x1p / rx
        let cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2
        let cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2
        func angle(_ ux: CGFloat, _ uy: CGFloat, _ vx: CGFloat, _ vy: CGFloat) -> CGFloat {
            let a = atan2(ux * vy - uy * vx, ux * vx + uy * vy)
            return a
        }
        let theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
        var delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
        if !sweep && delta > 0 { delta -= 2 * .pi }
        if sweep && delta < 0 { delta += 2 * .pi }
        let segments = max(1, Int(ceil(abs(delta) / (.pi / 2))))
        let step = delta / CGFloat(segments)
        let k = 4 / 3 * tan(step / 4)
        var t = theta1
        func point(_ a: CGFloat) -> CGPoint {
            CGPoint(x: cx + rx * cos(a) * cosPhi - ry * sin(a) * sinPhi, y: cy + rx * cos(a) * sinPhi + ry * sin(a) * cosPhi)
        }
        func derivative(_ a: CGFloat) -> CGPoint {
            CGPoint(x: -rx * sin(a) * cosPhi - ry * cos(a) * sinPhi, y: -rx * sin(a) * sinPhi + ry * cos(a) * cosPhi)
        }
        for _ in 0..<segments {
            let t2 = t + step
            let a = point(t), b = point(t2), da = derivative(t), db = derivative(t2)
            p.addCurve(to: b, control1: CGPoint(x: a.x + k * da.x, y: a.y + k * da.y), control2: CGPoint(x: b.x - k * db.x, y: b.y - k * db.y))
            t = t2
        }
    }
}
