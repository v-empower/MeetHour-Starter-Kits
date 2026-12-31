// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times.
import Foundation

func fillWith(_ text: String?, _ vars: [String: String]) -> String {
    let source = text ?? ""
    guard let regex = try? NSRegularExpression(pattern: "\\{(\\w+)\\}") else { return source }
    let ns = source as NSString
    var out = ""
    var last = 0
    for match in regex.matches(in: source, range: NSRange(location: 0, length: ns.length)) {
        out += ns.substring(with: NSRange(location: last, length: match.range.location - last))
        let key = ns.substring(with: match.range(at: 1))
        out += vars[key] ?? ns.substring(with: match.range)
        last = match.range.location + match.range.length
    }
    out += ns.substring(from: last)
    guard let first = out.first else { return out }
    return first.uppercased() + out.dropFirst()
}

/// ISO-8601 times from the kit API ("2026-12-30T10:00:00Z", with or without milliseconds).
func parseISO(_ text: String) -> Date? {
    let plain = ISO8601DateFormatter()
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return fractional.date(from: text) ?? plain.date(from: text)
}

/// "2026-12-30T10:00:00.000Z", like JavaScript's toISOString().
func isoString(_ date: Date) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.string(from: date)
}

private func zone(_ name: String?) -> TimeZone {
    name.flatMap { TimeZone(identifier: $0) } ?? .current
}

/// "Wed 30 Dec, 10:00" in the kit's time zone (the device's when none or an unknown one is given).
func formatTime(_ isoTime: String, timeZone: String? = nil) -> String {
    guard let date = parseISO(isoTime) else { return "" }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_GB")
    f.timeZone = zone(timeZone)
    f.dateFormat = "EEE d MMM, HH:mm"
    return f.string(from: date)
}

/// "10:30" (or "10:30 AM", following the device) in the kit's time zone.
func formatClock(_ isoTime: String, timeZone: String? = nil, locale: Locale = .current) -> String {
    guard let date = parseISO(isoTime) else { return "" }
    return clock(date, timeZone: timeZone, locale: locale)
}

func clock(_ date: Date, timeZone: String? = nil, locale: Locale = .current) -> String {
    let f = DateFormatter()
    f.locale = locale
    f.timeZone = zone(timeZone)
    f.setLocalizedDateFormatFromTemplate("jjmm")
    return f.string(from: date)
}

/// A day chip's two lines: "Wed" and "30 Dec" (in the device's language).
func dayParts(_ date: Date, locale: Locale = .current) -> (weekday: String, day: String) {
    let w = DateFormatter()
    w.locale = locale
    w.setLocalizedDateFormatFromTemplate("EEE")
    let d = DateFormatter()
    d.locale = locale
    d.setLocalizedDateFormatFromTemplate("dMMM")
    return (w.string(from: date), d.string(from: date))
}

/// The next `count` weekdays (Monday to Friday) from `from`, as local dates.
func nextWeekdays(_ count: Int, from: Date = Date(), calendar: Calendar = .current) -> [Date] {
    var out: [Date] = []
    var d = calendar.startOfDay(for: from)
    while out.count < count {
        let weekday = calendar.component(.weekday, from: d) // 1 = Sunday, 7 = Saturday
        if weekday != 1 && weekday != 7 { out.append(d) }
        d = calendar.date(byAdding: .day, value: 1, to: d)!
    }
    return out
}

/// The next `count` days from `from` (any weekday), as local dates.
func nextDays(_ count: Int, from: Date = Date(), calendar: Calendar = .current) -> [Date] {
    let start = calendar.startOfDay(for: from)
    return (0..<count).map { calendar.date(byAdding: .day, value: $0, to: start)! }
}

func ymd(_ date: Date, calendar: Calendar = .current) -> String {
    let c = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

/// "$25.00" from minor units (cents) and a currency code, in the device's language; zero-decimal currencies (JPY ...)
/// count whole units, as Stripe does.
func formatMoney(_ amount: Int, currency: String?, locale: Locale = .current) -> String {
    let code = (currency?.isEmpty == false ? currency! : "USD").uppercased()
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.locale = locale
    f.currencyCode = code
    let digits = f.maximumFractionDigits
    let value = Double(amount) / pow(10, Double(digits))
    return f.string(from: NSNumber(value: value)) ?? "\(code) \(value)"
}
