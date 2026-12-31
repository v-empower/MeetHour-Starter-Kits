// Contract 1.1 › Payments, the mobile versions of the web kit's components/Payment.tsx and components/Shop.tsx.
// With Stripe the kit server answers a `checkoutUrl`, opened in an in-app Safari sheet; the booking or order is asked
// for again when the sheet closes (the kit server checks the Checkout Session with Stripe). With test payments (no
// STRIPE_SECRET_KEY on the server) the answer is already paid and no browser opens.
import SafariServices
import SwiftUI

/// SFSafariViewController in SwiftUI, for Stripe Checkout.
struct SafariSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

struct CheckoutLink: Identifiable {
    let url: URL
    var id: String { url.absoluteString }
}

/// "Test payment: no money is taken." with the accent bar (the web's .pay-test).
struct TestPaymentNote: View {
    let text: String
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(.system(size: 14)).foregroundColor(t.muted)
            .padding(.leading, 10)
            .overlay(Rectangle().fill(t.accent).frame(width: 3), alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// The payment step of a paid booking (paid sessions, marketplace): amount, Pay, the test-payment note.
struct PaymentStep: View {
    let bookingId: String
    let token: String?
    let amount: Int
    let currency: String?
    let provider: String
    /// Called with the booking once paid (test payments) or when the Checkout sheet closes (nil: ask again).
    let onChange: (Booking?) async -> Void
    @EnvironmentObject private var kit: KitState
    @Environment(\.t) private var t
    @State private var busy = false
    @State private var error = ""
    @State private var checkout: CheckoutLink?

    var body: some View {
        let copy = kit.useCase.copy.pay
        let money = formatMoney(amount, currency: currency)
        VStack(alignment: .leading, spacing: 14) {
            WrapLayout(spacing: 16, lineSpacing: 6) {
                Text(noted: fillWith(copy["title"], [:])).font(.system(size: 16)).foregroundColor(t.muted)
                Text(noted: money).font(.system(size: 26, weight: .bold)).foregroundColor(t.text)
            }
            .padding(.horizontal, 16).padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 12).fill(t.surface))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
            Muted(fillWith(copy["required"], [:]))
            KitButton(title: busy && provider == "stripe" ? fillWith(copy["redirect"], [:]) : fillWith(copy["button"], ["amount": money]),
                      disabled: busy, icon: "credit-card") { Task { await pay() } }
            if provider == "test" { TestPaymentNote(text: fillWith(copy["test"], [:])) }
            if !error.isEmpty { AlertBox(error, tone: .error) }
        }
        .sheet(item: $checkout, onDismiss: {
            busy = false
            Task { await onChange(nil) }
        }) { link in
            SafariSheet(url: link.url).ignoresSafeArea()
        }
    }

    private func pay() async {
        error = ""
        busy = true
        do {
            let answer = try await kit.api.pay(bookingId, token: token)
            if let url = answer.checkoutUrl.flatMap(URL.init(string:)) {
                checkout = CheckoutLink(url: url)
            } else {
                busy = false
                await onChange(answer.booking)
            }
        } catch {
            self.error = error.localizedDescription
            busy = false
        }
    }
}

/// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay. Orders are
/// remembered on this device with their private token so their status shows here.
struct ShopPanel: View {
    var compact = false
    var prefillName: String?
    @EnvironmentObject private var kit: KitState
    @Environment(\.t) private var t
    @State private var products: [Product]?
    @State private var loadError: Error?
    @State private var picked: Product?
    @State private var name = ""
    @State private var email = ""
    @State private var quantity = 1
    @State private var orders: [Order] = []
    @State private var busy = false
    @State private var error = ""
    @State private var checkout: CheckoutLink?

    private static let emailPattern = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$"

    init(compact: Bool = false, prefillName: String? = nil, preview: (products: [Product], orders: [Order])? = nil) {
        self.compact = compact
        self.prefillName = prefillName
        _products = State(initialValue: preview?.products)
        _orders = State(initialValue: preview?.orders ?? [])
    }

    var body: some View {
        let copy = kit.useCase.copy.shop
        let pay = kit.useCase.copy.pay
        let provider = kit.payments?.provider ?? "test"
        let icon = kit.useCase.key == "fundraising" ? "heart" : "shopping-bag"
        VStack(alignment: .leading, spacing: 14) {
            if let products {
                Text(noted: fillWith(copy["title"], [:])).font(.system(size: compact ? 20 : 21, weight: .bold)).foregroundColor(t.text)
                    .accessibilityAddTraits(.isHeader)
                if provider == "test" { TestPaymentNote(text: fillWith(pay["test"], [:])) }
                ForEach(products) { p in productCard(p, icon: icon, buy: fillWith(copy["buy"], [:])) }
                if let picked { orderForm(picked, copy: copy, pay: pay, provider: provider) }
                if !error.isEmpty { AlertBox(error, tone: .error) }
                if !orders.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(orders) { o in
                            ListRow(title: "\(o.productName)\(o.quantity > 1 ? " × \(o.quantity)" : "")", subtitle: formatMoney(o.amount, currency: o.currency)) {
                                Badge(o.status == "paid" ? fillWith(pay["paid"], [:]) : fillWith(pay["unpaid"], [:]), tone: o.status == "paid" ? .live : .wait)
                            }
                        }
                        if orders.contains(where: { $0.status == "paid" }) { Muted(fillWith(copy["ordered"], [:])) }
                    }
                    .padding(.top, 2)
                }
            } else if let loadError {
                AlertBox(loadError.localizedDescription, tone: .error)
            } else {
                Loading("Loading…")
            }
        }
        .task {
            if products == nil { await load() }
            await refreshOrders()
        }
        .sheet(item: $checkout, onDismiss: {
            busy = false
            Task { await refreshOrders() }
        }) { link in
            SafariSheet(url: link.url).ignoresSafeArea()
        }
    }

    private func productCard(_ p: Product, icon: String, buy: String) -> some View {
        let isPicked = picked?.id == p.id
        return VStack(alignment: .leading, spacing: 6) {
            IconTile(name: icon)
            H3(p.name)
            if let d = p.description, !d.isEmpty { Muted(d) }
            FlexRow(spacing: 10, minLead: 80) {
                Text(noted: formatMoney(p.price, currency: p.currency)).font(.system(size: 16, weight: .bold)).foregroundColor(t.text)
                    .frame(maxWidth: .infinity, alignment: .leading)
                KitButton(title: buy, small: true, fill: false) {
                    picked = p
                    quantity = 1
                    if name.isEmpty, let prefillName { name = prefillName }
                }
                .accessibilityAddTraits(isPicked ? .isSelected : [])
            }
            .padding(.top, 6)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 16).fill(t.card))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(isPicked ? t.primary : t.border, lineWidth: isPicked ? 2 : 1))
    }

    private func orderForm(_ p: Product, copy: [String: String], pay: [String: String], provider: String) -> some View {
        let money = formatMoney(p.price, currency: p.currency)
        return Card {
            H3("\(p.name) · \(money)")
            Field(label: "Your name", text: $name, contentType: .name, maxLength: 60)
            Field(label: "E-mail", text: $email, keyboard: .emailAddress, contentType: .emailAddress, autocapitalize: false)
            StepperControl(label: fillWith(copy["quantity"], [:]), value: quantity, min: 1, max: 10) { quantity = $0 }
            WrapLayout(spacing: 10, lineSpacing: 10) {
                KitButton(title: busy && provider == "stripe" ? fillWith(pay["redirect"], [:]) : fillWith(pay["button"], ["amount": money]),
                          disabled: busy, fill: false) { Task { await buy(p) } }
                KitButton(title: "Cancel", variant: .ghost, fill: false) { picked = nil }
            }
        }
    }

    private func load() async {
        loadError = nil
        do { products = try await kit.api.products().products } catch { loadError = error }
    }

    private func refreshOrders() async {
        var list: [Order] = []
        for saved in kit.store.listOrders().suffix(5) {
            if let order = try? await kit.api.order(saved.id, token: saved.token).order { list.append(order) }
        }
        if !list.isEmpty || !kit.store.listOrders().isEmpty { orders = list.reversed() }
    }

    private func buy(_ p: Product) async {
        error = ""
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty else { error = "Please enter your name."; return }
        guard cleanEmail.range(of: Self.emailPattern, options: .regularExpression) != nil else { error = "Please enter a valid e-mail address."; return }
        busy = true
        do {
            let answer = try await kit.api.order(NewOrder(productId: p.id, quantity: quantity, name: cleanName, email: cleanEmail))
            if let token = answer.orderToken { kit.store.saveOrder(id: answer.order.id, token: token) }
            if let url = answer.checkoutUrl.flatMap(URL.init(string:)) {
                checkout = CheckoutLink(url: url)
                return
            }
            picked = nil
            await refreshOrders()
        } catch {
            self.error = error.localizedDescription
        }
        busy = false
    }
}
