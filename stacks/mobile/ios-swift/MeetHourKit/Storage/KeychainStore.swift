// What the app keeps on the device, in the iOS Keychain:
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again;
//  - the orders bought in the shop with their private order tokens, so their status shows there.
import Foundation
import Security

struct SavedBooking: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var startsAt: String
    var durationMin: Int
}

struct SavedOrder: Codable, Hashable {
    var id: String
    var token: String
}

final class KeychainStore {
    static let shared = KeychainStore()

    private let prefix: String
    private static let maxSaved = 5

    /// One keychain item per key: service "<prefix>.<key>", the value as its data.
    init(prefix: String = "io.meethour.starterkit") {
        self.prefix = prefix
    }

    private func service(_ key: String) -> String { "\(prefix).\(key)" }
    private func tokenKey(_ bookingId: String) -> String {
        "kit.booking." + bookingId.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
    }

    private func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service(key), kSecAttrAccount as String: key]
    }

    func read(_ key: String) -> String? {
        var q = query(key)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func write(_ key: String, _ value: String) {
        let data = Data(value.utf8)
        let update: [String: Any] = [kSecValueData as String: data]
        let status = SecItemUpdate(query(key) as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = query(key)
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            // The keychain can refuse writes (locked device, simulator quirks); the app keeps working for this run.
            _ = SecItemAdd(add as CFDictionary, nil)
        }
    }

    func remove(_ key: String) {
        SecItemDelete(query(key) as CFDictionary)
    }

    // MARK: Host code

    var hostCode: String? { read("kit.hostCode") }
    func setHostCode(_ code: String) { write("kit.hostCode", code) }
    func clearHostCode() { remove("kit.hostCode") }

    // MARK: Bookings

    func bookingToken(_ bookingId: String) -> String? { read(tokenKey(bookingId)) }

    func listBookings() -> [SavedBooking] {
        guard let raw = read("kit.bookings"), let data = raw.data(using: .utf8),
              let list = try? JSONDecoder().decode([SavedBooking].self, from: data) else { return [] }
        return list
    }

    /// Remember a booking and its guest token (newest first, the last few only).
    func saveBooking(_ booking: SavedBooking, token: String) {
        write(tokenKey(booking.id), token)
        let list = listBookings().filter { $0.id != booking.id }
        let keep = Array(([booking] + list).prefix(Self.maxSaved))
        for dropped in list.dropFirst(Self.maxSaved - 1) { remove(tokenKey(dropped.id)) }
        writeList(keep)
    }

    func forgetBooking(_ bookingId: String) {
        remove(tokenKey(bookingId))
        writeList(listBookings().filter { $0.id != bookingId })
    }

    // MARK: Orders

    func listOrders() -> [SavedOrder] {
        guard let raw = read("kit.orders"), let data = raw.data(using: .utf8),
              let list = try? JSONDecoder().decode([SavedOrder].self, from: data) else { return [] }
        return list
    }

    /// Remember an order and its token (the last 20).
    func saveOrder(id: String, token: String) {
        let list = Array((listOrders().filter { $0.id != id } + [SavedOrder(id: id, token: token)]).suffix(20))
        if let data = try? JSONEncoder().encode(list), let text = String(data: data, encoding: .utf8) { write("kit.orders", text) }
    }

    private func writeList(_ list: [SavedBooking]) {
        if let data = try? JSONEncoder().encode(list), let text = String(data: data, encoding: .utf8) { write("kit.bookings", text) }
    }
}
