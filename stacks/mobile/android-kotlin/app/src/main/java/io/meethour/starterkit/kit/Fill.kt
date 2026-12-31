// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times.
package io.meethour.starterkit.kit

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Currency
import java.util.Locale

private val WORD = Regex("""\{(\w+)\}""")

/** Replaces the known {words} and capitalises the first letter; unknown words stay as they are. */
fun fillWith(text: String?, vars: Map<String, Any>): String {
    val out = WORD.replace(text ?: "") { m -> vars[m.groupValues[1]]?.toString() ?: m.value }
    return out.replaceFirstChar { it.uppercase() }
}

/** An ISO-8601 time ("2026-12-30T10:00:00Z", "...+01:00"), or null. */
fun parseInstant(iso: String?): Instant? {
    if (iso.isNullOrBlank()) return null
    return runCatching { Instant.parse(iso) }.getOrNull()
        ?: runCatching { OffsetDateTime.parse(iso).toInstant() }.getOrNull()
}

private fun zoneOrDevice(zone: String?): ZoneId =
    zone?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: ZoneId.systemDefault()

/** "Wed 30 Dec, 10:00" in the given time zone (the device's when null or unknown). */
fun formatTime(iso: String?, zone: String? = null, locale: Locale = Locale.UK): String {
    val instant = parseInstant(iso) ?: return ""
    return DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", locale).format(instant.atZone(zoneOrDevice(zone)))
}

/** "10:30" (or "10:30 AM", by locale) in the given time zone. */
fun formatClock(iso: String?, zone: String? = null, locale: Locale = Locale.getDefault()): String {
    val instant = parseInstant(iso) ?: return ""
    return DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).format(instant.atZone(zoneOrDevice(zone)))
}

/** The next [count] weekdays (Monday to Friday) from [from]. */
fun nextWeekdays(count: Int, from: LocalDate = LocalDate.now()): List<LocalDate> {
    val out = mutableListOf<LocalDate>()
    var d = from
    while (out.size < count) {
        if (d.dayOfWeek != DayOfWeek.SATURDAY && d.dayOfWeek != DayOfWeek.SUNDAY) out += d
        d = d.plusDays(1)
    }
    return out
}

/** The next [count] days from [from] (any weekday). */
fun nextDays(count: Int, from: LocalDate = LocalDate.now()): List<LocalDate> = List(count) { from.plusDays(it.toLong()) }

/** "2026-12-30". */
fun ymd(d: LocalDate): String = d.toString()

/** An amount in minor units as money: 2500 USD → "$25.00", 3200 EUR → "€32.00". */
fun formatMoney(amount: Long, currency: String?, locale: Locale = Locale.US): String {
    val code = (currency ?: "USD").uppercase()
    return runCatching {
        val cur = Currency.getInstance(code)
        val format = java.text.NumberFormat.getCurrencyInstance(locale).apply { this.currency = cur }
        val digits = cur.defaultFractionDigits.coerceAtLeast(0)
        format.minimumFractionDigits = digits
        format.maximumFractionDigits = digits
        var value = amount.toDouble()
        repeat(digits) { value /= 10 }
        format.format(value)
    }.getOrElse { "${"%.2f".format(Locale.US, amount / 100.0)} $code" }
}
