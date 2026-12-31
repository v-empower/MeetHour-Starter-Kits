// What the main screens show for a kit (one theme × one use case), as plain data the Compose screens render: texts
// filled in, which buttons and sections appear, what a tap does. Keeping these decisions out of the composables lets
// the tests go through every theme with every use case (commonTest ScreenMatrixTest), pay, shop and observe included.
// The same models as the React Native kit's src/screens.ts.
package io.meethour.starterkit.kit

import io.meethour.starterkit.meeting.MeetHourOptions
import io.meethour.starterkit.meeting.meetHourOptions

// ---- Home ----

data class Item(val title: String, val text: String, val icon: String = "")

data class HomeModel(
    val kicker: String, val title: String, val lead: String,
    val cta: String,
    /** "book" (the booking screen) or "host" (kits without public booking). */
    val ctaTarget: String,
    val featuresTitle: String, val featuresText: String, val features: List<Item>,
    val howText: String, val steps: List<Item>,
    val videoTitle: String, val videoText: String, val videoFeatures: List<Item>, val summary: String,
    /** Live shopping, fundraising: the shop section. */
    val shop: Boolean,
    /** Demo mode: the hero's note. */
    val demoBanner: String?,
    /** The footer credit line: no Meet Hour credit for white-label kits. */
    val credit: String,
    val hostLink: String,
)

fun homeModel(kit: Kit, payments: KitPayments?, mode: String?): HomeModel {
    val theme = kit.theme
    val u = kit.useCase
    val f = makeFill(u)
    val t = theme.texts
    return HomeModel(
        kicker = t.title.uppercase(),
        title = t.text1,
        lead = t.text2,
        cta = f(u.copy.cta, emptyMap()),
        ctaTarget = if (hasBooking(u)) "book" else "host",
        featuresTitle = t.featuresTitle,
        featuresText = t.featuresText,
        features = t.features.mapIndexed { i, p -> Item(p.getOrElse(0) { "" }, p.getOrElse(1) { "" }, theme.featureIcons.getOrNull(i) ?: "check") },
        howText = u.summary,
        steps = u.copy.steps.map { p -> Item(f(p.getOrElse(0) { "" }, emptyMap()), f(p.getOrElse(1) { "" }, emptyMap())) },
        videoTitle = t.videoTitle,
        videoText = t.videoText,
        videoFeatures = t.videofeatures.mapIndexed { i, p -> Item(p.getOrElse(0) { "" }, p.getOrElse(1) { "" }, theme.videoFeatureIcons.getOrNull(i) ?: "video") },
        summary = theme.summary,
        shop = sellsProducts(payments),
        demoBanner = if (mode == "demo") "Demo mode: sample data and a 10-minute test meeting" else null,
        credit = if (isWhiteLabel(u)) "Photo: Unsplash" else "Video meetings by Meet Hour · Photo: Unsplash",
        hostLink = "${u.hostLabel}? Open the ${u.hostLabel.lowercase()} dashboard",
    )
}

// ---- Booking ----

data class BookModel(
    /** The header: the use case's booking title, or its call to action for queues. */
    val title: String, val intro: String,
    /** "slots" (one-to-one), "sessions" (classes, webinars) or "none" (queue). */
    val picker: String, val pickerTitle: String, val noSlots: String,
    val name: String, val email: String, val notes: String?, val submit: String,
    /** Paid bookings: "Seat: $25.00" above the form. */
    val price: String?,
    /** Queues: the e-mail address may be left out. */
    val emailOptional: Boolean,
)

fun bookModel(u: UseCase, payments: KitPayments?): BookModel {
    val f = makeFill(u)
    val c = u.copy.book
    val picker = when (u.flow) { "one_to_one" -> "slots"; "group", "webinar" -> "sessions"; else -> "none" }
    val price = if (sellsBookings(payments) || u.payment?.mode == "booking") {
        val amount = payments?.price ?: u.payment?.price ?: 0
        val currency = payments?.currency ?: u.payment?.currency
        val label = payments?.label?.takeIf { it.isNotEmpty() } ?: u.payment?.label?.takeIf { it.isNotEmpty() } ?: payCopy(u).title
        "$label: ${formatMoney(amount, currency)}"
    } else null
    return BookModel(
        title = f(if (u.flow == "queue") u.copy.cta else c.title.ifEmpty { u.copy.cta }, emptyMap()),
        intro = f(c.intro, emptyMap()),
        picker = picker,
        pickerTitle = if (picker == "slots") f(c.slots.ifEmpty { "Choose a time" }, emptyMap()) else f(u.session.nounPlural, emptyMap()),
        noSlots = f(c.noSlots.ifEmpty { "No free times on this day. Try another day." }, emptyMap()),
        name = f(c.name.ifEmpty { "Your name" }, emptyMap()),
        email = f(c.email.ifEmpty { "E-mail" }, emptyMap()),
        notes = c.notes?.takeIf { it.isNotEmpty() }?.let { f(it, emptyMap()) },
        submit = f(c.submit.ifEmpty { u.copy.cta }, emptyMap()),
        price = price,
        emailOptional = u.flow == "queue",
    )
}

/** "3 seats left" / "Full" for a session in the timetable. */
fun seatsLabel(u: UseCase, seatsLeft: Int): String {
    val f = makeFill(u)
    return if (seatsLeft > 0) f(u.copy.book.seats ?: "{count} seats left", mapOf("count" to seatsLeft)) else f(u.copy.book.full ?: "Full", emptyMap())
}

/** What is wrong with the booking form, or "" when it can be sent. */
fun bookProblem(u: UseCase, pick: String, name: String, email: String): String = when {
    u.flow != "queue" && pick.isEmpty() -> if (u.flow == "one_to_one") "Please pick a time." else "Please pick a session."
    name.isBlank() -> "Please enter your name."
    (u.flow != "queue" || email.isNotBlank()) && !validEmail(email) -> "Please enter a valid e-mail address."
    else -> ""
}

// ---- Waiting room (with the payment step of paid bookings) ----

/** pay: the payment step first; checkin: "I'm here"; wait: wait to be let in; open: join (or join again). */
enum class WaitingAction { Pay, Checkin, Wait, Open }

data class WaitingModel(
    val title: String, val text: String, val action: WaitingAction, val button: String?, val badge: String?,
    /** Pulse while waiting to be let in. */
    val pulse: Boolean, val live: Boolean,
    /** "Test payment: no money is taken." on the payment step. */
    val testNotice: String?,
    val amount: String?,
    val rows: List<Pair<String, String>>, val tips: List<String>,
    /** Admitted and paid: open the meeting by itself. */
    val autoOpen: Boolean,
    /** Demo mode: nothing is scheduled ahead, the room is made at the first join. */
    val demoNote: String?,
    /** The payment line under the details: "Paid" / "Not paid yet", null for bookings without payments. */
    val paymentBadge: String?,
)

fun waitingModel(u: UseCase, booking: Booking, session: Session, payments: KitPayments?, mode: String?): WaitingModel {
    val f = makeFill(u)
    val fill = { s: String? -> f(s, mapOf("time" to formatTime(session.startsAt), "title" to session.title)) }
    val w = u.copy.waiting
    val pay = payCopy(u)
    val status = booking.status
    val price = bookingPrice(booking, payments)
    val rows = listOf("When" to formatTime(session.startsAt), "Length" to "${session.durationMin} min", "Name" to booking.name)
    val base = WaitingModel(
        title = "", text = "", action = WaitingAction.Open, button = null, badge = null, pulse = false, live = session.status == "live",
        testNotice = null, amount = null, rows = rows, tips = w.tips, autoOpen = false, demoNote = demoBookedNote(u, mode),
        paymentBadge = if (booking.paymentStatus == "none") null else if (needsPayment(booking)) pay.unpaid else pay.paid,
    )
    if (needsPayment(booking)) {
        return base.copy(
            title = fill(u.copy.book.done), text = pay.required, action = WaitingAction.Pay, button = payLabel(pay, price), badge = pay.unpaid,
            live = false, testNotice = if (isTestPayments(payments)) pay.test else null,
            amount = price?.let { formatMoney(it.amount, it.currency) },
        )
    }
    if (!u.admit) {
        return base.copy(title = fill(u.copy.book.done), text = fill(u.copy.book.doneText), action = WaitingAction.Open, button = fill(w.checkin))
    }
    if (status == "admitted" || status == "joined") {
        return base.copy(
            title = fill(w.title), action = WaitingAction.Open, autoOpen = status == "admitted",
            text = if (status == "joined") "You joined this ${u.session.noun} earlier." else fill(w.admitted),
            button = if (status == "joined") "Join again" else fill(w.admitted),
        )
    }
    if (status == "waiting") {
        return base.copy(title = fill(w.title), text = fill(w.text), action = WaitingAction.Wait, button = null, badge = fill(w.title), pulse = true)
    }
    return base.copy(title = fill(w.title), text = fill(u.copy.book.doneText), action = WaitingAction.Checkin, button = fill(w.checkin))
}

// ---- Shop ----

data class ShopItem(val id: String, val name: String, val description: String, val price: String, val buyLabel: String)

data class ShopModel(
    val title: String, val buy: String, val quantity: String, val ordered: String, val ordersTitle: String,
    val testNotice: String?, val paid: String, val unpaid: String, val redirect: String, val back: String,
    val nameLabel: String, val emailLabel: String, val icon: String, val items: List<ShopItem>,
) {
    /** "Pay $64.00": the order button for a quantity. */
    fun orderButton(pay: PayCopy, product: Product, quantity: Int?): String =
        payLabel(pay, Price(orderTotal(product.price, quantity), product.currency))
}

fun shopModel(u: UseCase, payments: KitPayments?, products: List<Product>): ShopModel {
    val f = makeFill(u)
    val shop = shopCopy(u)
    val pay = payCopy(u)
    return ShopModel(
        title = f(shop.title, emptyMap()), buy = shop.buy, quantity = shop.quantity, ordered = shop.ordered, ordersTitle = shop.orders,
        testNotice = if (isTestPayments(payments)) pay.test else null,
        paid = pay.paid, unpaid = pay.unpaid, redirect = pay.redirect, back = pay.back,
        nameLabel = f(u.copy.book.name.ifEmpty { "Your name" }, emptyMap()),
        emailLabel = f(u.copy.book.email.ifEmpty { "E-mail" }, emptyMap()),
        icon = if (u.key == "fundraising") "heart" else "shopping-bag",
        items = products.map { p -> ShopItem(p.id, p.name, p.description, formatMoney(p.price, p.currency), "${shop.buy}: ${p.name}") },
    )
}

/** The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case). */
fun catalogProducts(u: UseCase): List<Product> =
    u.products.map { Product(it.id, it.name, it.description, it.price, it.currency, it.image) }

// ---- Host dashboard ----

data class HostModel(
    val title: String, val waitingTitle: String, val upcomingTitle: String, val admit: String, val join: String, val empty: String,
    /** Webinar plan use cases: the plan badge. */
    val planBadge: String?,
    /** Quality review: "Observe silently" on each session. */
    val observeButton: String?,
    /** Use cases that sell: the orders card. */
    val ordersTitle: String?, val ordersEmpty: String,
    /** Classes and webinars: the host adds sessions. */
    val canAdd: Boolean,
    val modeLine: String,
    private val u: UseCase, private val mode: String?,
) {
    fun showWaiting(waitingCount: Int): Boolean = u.admit || waitingCount > 0

    /** "Jordan Reyes (Paid)": a guest with the booking's payment status. */
    fun guestLine(b: Booking): String {
        val pay = payCopy(u)
        return when (b.paymentStatus) { "paid" -> "${b.name} (${pay.paid})"; "unpaid" -> "${b.name} (${pay.unpaid})"; else -> b.name }
    }

    /** Live mode: "Scheduled on Meet Hour" for a session whose meeting exists. */
    fun scheduled(session: Session): String? = scheduledLabel(u, mode, session)
}

fun hostModel(u: UseCase, payments: KitPayments?, mode: String?): HostModel {
    val f = makeFill(u)
    val h = u.copy.host
    val shop = shopCopy(u)
    return HostModel(
        title = f(h.title, emptyMap()), waitingTitle = f(h.waiting, emptyMap()), upcomingTitle = f(h.upcoming, emptyMap()),
        admit = f(h.admit, emptyMap()), join = f(h.join, emptyMap()), empty = f(h.empty, emptyMap()),
        planBadge = planBadge(u),
        observeButton = if (hasObserver(u)) observerCopy(u).button else null,
        ordersTitle = if (sellsProducts(payments)) shop.orders else null, ordersEmpty = shop.empty,
        canAdd = u.flow == "group" || u.flow == "webinar",
        modeLine = if (mode == "live") "Live: meetings on your Meet Hour account." else "Demo mode: sample data and 10-minute test meetings.",
        u = u, mode = mode,
    )
}

// ---- Meetings ----

data class VisitModel(val title: String, val leave: String, val ended: String, val shopButton: String?, val shopIcon: String)

fun visitModel(u: UseCase, payments: KitPayments?): VisitModel {
    val f = makeFill(u)
    return VisitModel(
        title = f(u.copy.visit.title, emptyMap()),
        leave = f(u.copy.visit.leave.ifEmpty { "Leave" }, emptyMap()),
        ended = f(u.copy.visit.ended, emptyMap()),
        shopButton = if (sellsProducts(payments)) f(shopCopy(u).title, emptyMap()) else null,
        shopIcon = if (u.key == "fundraising") "heart" else "shopping-bag",
    )
}

data class ObserveModel(val title: String, val notice: String, val options: MeetHourOptions)

/** The silent observer's meeting: its title, the bar's notice (visible in demo mode) and the SDK options. */
fun observeModel(u: UseCase, join: Join): ObserveModel {
    val obs = observerCopy(u)
    return ObserveModel(title = obs.title, notice = if (join.observerVisible) obs.visible else obs.hint, options = meetHourOptions(join, observer = true))
}
