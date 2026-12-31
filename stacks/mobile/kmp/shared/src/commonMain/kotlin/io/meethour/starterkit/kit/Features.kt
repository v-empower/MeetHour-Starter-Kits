// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Plain functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan, copy.demo); the defaults only fill gaps
// when the kit server or the bundled catalog is older than 1.1.
package io.meethour.starterkit.kit

private fun pick(own: String?, fallback: String): String = own?.takeIf { it.isNotBlank() } ?: fallback

private val PAY = PayCopy()
private val SHOP = ShopCopy()
private val OBSERVER = ObserverCopy()
const val DEMO_BOOKED =
    "Demo mode: no Meet Hour account is connected, so nothing is scheduled ahead. The video room is created when the " +
        "first person joins, and lasts 10 minutes. With your Meet Hour account, booking schedules the meeting on Meet Hour right away."
const val PLAN_WEBINAR = "Needs the Meet Hour Webinar plan in live mode"
const val PLAN_DEVELOPER = "Needs the Meet Hour Developer plan in live mode"

/** copy.pay with the defaults under every empty text. */
fun payCopy(u: UseCase): PayCopy = u.copy.pay.let {
    PayCopy(
        title = pick(it.title, PAY.title), button = pick(it.button, PAY.button), test = pick(it.test, PAY.test),
        paid = pick(it.paid, PAY.paid), unpaid = pick(it.unpaid, PAY.unpaid), required = pick(it.required, PAY.required),
        redirect = pick(it.redirect, PAY.redirect), back = pick(it.back, PAY.back),
    )
}

fun shopCopy(u: UseCase): ShopCopy = u.copy.shop.let {
    ShopCopy(
        title = pick(it.title, SHOP.title), buy = pick(it.buy, SHOP.buy), quantity = pick(it.quantity, SHOP.quantity),
        ordered = pick(it.ordered, SHOP.ordered), orders = pick(it.orders, SHOP.orders), empty = pick(it.empty, SHOP.empty),
    )
}

fun observerCopy(u: UseCase): ObserverCopy = u.copy.observer.let {
    ObserverCopy(button = pick(it.button, OBSERVER.button), title = pick(it.title, OBSERVER.title), hint = pick(it.hint, OBSERVER.hint), visible = pick(it.visible, OBSERVER.visible))
}

fun demoCopy(u: UseCase): DemoCopy = DemoCopy(booked = pick(u.copy.demo.booked, DEMO_BOOKED), scheduled = pick(u.copy.demo.scheduled, "Scheduled on Meet Hour"))

/** Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join (copy.demo.booked). */
fun demoBookedNote(u: UseCase, mode: String?): String? = if (mode == "demo") demoCopy(u).booked else null

/** Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard (copy.demo.scheduled). */
fun scheduledLabel(u: UseCase, mode: String?, session: Session): String? =
    if (mode == "live" && session.hasMeeting) demoCopy(u).scheduled else null

/** The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it). */
fun planBadge(u: UseCase): String? = if (u.plan == "webinar") pick(u.copy.plan["webinar"], PLAN_WEBINAR) else null

/**
 * How this kit takes payments: the kit server's answer (GET /api/kit/config › payments; null = no payments). Before it
 * answers, worked out from the use case with the provider unknown (null).
 */
data class KitPayments(val provider: String?, val mode: String?, val price: Long?, val currency: String?, val label: String?)

fun resolvePayments(u: UseCase, fromServer: Payments?, serverAnswered: Boolean): KitPayments? {
    if (serverAnswered) {
        val p = fromServer ?: return null
        return if (p.mode == "booking" || p.mode == "products") KitPayments(p.provider, p.mode, p.price, p.currency, p.label) else null
    }
    val p = u.payment ?: return null
    if (p.mode != "booking" && p.mode != "products") return null
    return KitPayments(null, p.mode, p.price, p.currency, p.label.ifEmpty { null })
}

/** Live shopping, fundraising: a shop on the home and visit screens, orders on the host dashboard. */
fun sellsProducts(p: KitPayments?): Boolean = p?.mode == "products"

/** Paid sessions, marketplace: a booking is paid before joining. */
fun sellsBookings(p: KitPayments?): Boolean = p?.mode == "booking"

/** Test payments: nothing is charged, and every screen that takes a payment says so (also before the server answers). */
fun isTestPayments(p: KitPayments?): Boolean = p != null && p.provider != "stripe"

fun hasObserver(u: UseCase): Boolean = u.observer

fun isWhiteLabel(u: UseCase): Boolean = u.whiteLabel

fun needsPayment(b: Booking?): Boolean = b?.paymentStatus == "unpaid"

fun isPaid(b: Booking?): Boolean = b?.paymentStatus == "paid"

data class Price(val amount: Long, val currency: String)

/** What the booking costs: its own amount, else the use case price from the kit server. */
fun bookingPrice(b: Booking, p: KitPayments?): Price? {
    val own = b.amount
    if (own != null && own > 0) return Price(own, b.currency ?: p?.currency ?: "USD")
    val price = p?.price
    if (price != null && price > 0) return Price(price, p.currency ?: "USD")
    return null
}

/** "Pay $25.00" from copy.pay.button ("Pay {amount}"). */
fun payLabel(copy: PayCopy, price: Price?): String {
    val amount = price?.let { formatMoney(it.amount, it.currency) } ?: ""
    return copy.button.replace("{amount}", amount).trimEnd()
}

/** What a payment call came back with: paid at once (test payments), a Stripe Checkout page to open, or still unpaid. */
sealed interface Outcome {
    data object Paid : Outcome
    data class Checkout(val url: String) : Outcome
    data object Pending : Outcome
}

private fun httpUrl(u: String?): Boolean = u != null && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(u)

fun payOutcome(booking: Booking, checkoutUrl: String?): Outcome = when {
    booking.paymentStatus == "paid" || booking.paymentStatus == "none" -> Outcome.Paid
    httpUrl(checkoutUrl) -> Outcome.Checkout(checkoutUrl!!)
    else -> Outcome.Pending
}

fun orderOutcome(order: Order, checkoutUrl: String?): Outcome = when {
    order.status == "paid" -> Outcome.Paid
    httpUrl(checkoutUrl) -> Outcome.Checkout(checkoutUrl!!)
    else -> Outcome.Pending
}

const val MAX_QUANTITY = 10

fun clampQuantity(n: Int?): Int = (n ?: 1).coerceIn(1, MAX_QUANTITY)

fun orderTotal(price: Long, quantity: Int?): Long = price * clampQuantity(quantity)

private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")

fun validEmail(email: String): Boolean = EMAIL.matches(email.trim())

/** The buyer's details as the kit API checks them: "" when fine, else what to fix. */
fun buyerProblem(name: String, email: String): String = when {
    name.isBlank() -> "Please enter your name."
    name.trim().length > 60 -> "Please use a shorter name (60 characters at most)."
    !validEmail(email) -> "Please enter a valid e-mail address."
    else -> ""
}
