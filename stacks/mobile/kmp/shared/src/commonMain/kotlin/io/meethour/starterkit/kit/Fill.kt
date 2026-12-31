// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times, days
// and money for the screens (kotlinx-datetime, so the same code runs on Android and iOS).
package io.meethour.starterkit.kit

import io.meethour.starterkit.platform.formatLocalClock
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.DayOfWeek
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.plus
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import kotlin.time.Clock
import kotlin.time.Instant

private val WORD = Regex("""\{(\w+)\}""")

/** Replaces the known {words} and capitalises the first letter; unknown words stay as they are. */
fun fillWith(text: String?, vars: Map<String, Any>): String {
    val out = WORD.replace(text ?: "") { m -> vars[m.groupValues[1]]?.toString() ?: m.value }
    return out.replaceFirstChar { it.uppercase() }
}

/** An ISO-8601 time ("2026-12-30T10:00:00Z", "...+01:00"), or null. */
fun parseInstant(iso: String?): Instant? {
    if (iso.isNullOrBlank()) return null
    return runCatching { Instant.parse(iso.trim()) }.getOrNull()
}

/** The time zone by its id ("Europe/London"), the device's when null or unknown. */
fun zoneOrDevice(zone: String?): TimeZone =
    zone?.takeIf { it.isNotBlank() }?.let { runCatching { TimeZone.of(it) }.getOrNull() } ?: TimeZone.currentSystemDefault()

/** The device's time zone id ("Europe/London"). */
fun deviceZoneId(): String = TimeZone.currentSystemDefault().id

private val WEEKDAYS = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

private fun two(n: Int) = n.toString().padStart(2, '0')

fun weekdayName(d: DayOfWeek): String = WEEKDAYS[d.ordinal]

fun monthName(d: LocalDate): String = MONTHS[d.month.ordinal]

/** "Wed 30 Dec, 10:00" in the given time zone (the device's when null or unknown). */
fun formatTime(iso: String?, zone: String? = null): String {
    val instant = parseInstant(iso) ?: return ""
    val t = instant.toLocalDateTime(zoneOrDevice(zone))
    return "${weekdayName(t.dayOfWeek)} ${t.date.day} ${monthName(t.date)}, ${two(t.hour)}:${two(t.minute)}"
}

/** "10:30" (or "10:30 AM", as the device shows times). */
fun formatClock(iso: String?): String {
    val instant = parseInstant(iso) ?: return ""
    return formatLocalClock(instant.toEpochMilliseconds())
}

/** "Mon" and "30 Dec" for the day chips. */
fun dayLabels(d: LocalDate): Pair<String, String> = weekdayName(d.dayOfWeek) to "${d.day} ${monthName(d)}"

/** Today on this device. */
fun today(): LocalDate = Clock.System.todayIn(TimeZone.currentSystemDefault())

/** The next [count] weekdays (Monday to Friday) from [from]. */
fun nextWeekdays(count: Int, from: LocalDate = today()): List<LocalDate> {
    val out = mutableListOf<LocalDate>()
    var d = from
    while (out.size < count) {
        if (d.dayOfWeek != DayOfWeek.SATURDAY && d.dayOfWeek != DayOfWeek.SUNDAY) out += d
        d = d.plus(1, DateTimeUnit.DAY)
    }
    return out
}

/** The next [count] days from [from] (any weekday). */
fun nextDays(count: Int, from: LocalDate = today()): List<LocalDate> = List(count) { from.plus(it, DateTimeUnit.DAY) }

/** "2026-12-30". */
fun ymd(d: LocalDate): String = d.toString()

// Currencies without minor units, or with three (Stripe's lists): amounts arrive in the smallest unit.
private val ZERO_DECIMAL = setOf("BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF")
private val THREE_DECIMAL = setOf("BHD", "JOD", "KWD", "OMR", "TND")
private val SYMBOLS = mapOf(
    "USD" to "$", "EUR" to "€", "GBP" to "£", "INR" to "₹", "JPY" to "¥", "CNY" to "CN¥", "AUD" to "A$", "CAD" to "CA$",
    "NZD" to "NZ$", "HKD" to "HK$", "MXN" to "MX$", "BRL" to "R$", "KRW" to "₩", "ILS" to "₪", "VND" to "₫", "PHP" to "₱",
)

fun minorDigits(currency: String?): Int {
    val c = (currency ?: "").uppercase()
    return if (c in ZERO_DECIMAL) 0 else if (c in THREE_DECIMAL) 3 else 2
}

/** An amount in minor units as money: 2500 USD → "$25.00", 3200 EUR → "€32.00", 900 SEK → "9.00 SEK". */
fun formatMoney(amount: Long, currency: String?): String {
    val code = (currency?.takeIf { it.isNotBlank() } ?: "USD").uppercase()
    val digits = minorDigits(code)
    var div = 1L
    repeat(digits) { div *= 10 }
    val abs = if (amount < 0) -amount else amount
    val whole = (abs / div).toString().reversed().chunked(3).joinToString(",").reversed()
    val number = if (digits > 0) "$whole.${(abs % div).toString().padStart(digits, '0')}" else whole
    val sign = if (amount < 0) "-" else ""
    val symbol = SYMBOLS[code]
    return if (symbol != null) "$sign$symbol$number" else "$sign$number $code"
}

/** The year on this device (the footer's ©). */
fun currentYear(): Int = today().year

/** Now, in milliseconds. */
fun nowMillis(): Long = Clock.System.now().toEpochMilliseconds()
