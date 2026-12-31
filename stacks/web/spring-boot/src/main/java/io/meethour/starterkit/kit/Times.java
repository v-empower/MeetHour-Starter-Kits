package io.meethour.starterkit.kit;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z), the
 * format every kit backend answers with. "Now" comes from a clock that tests can move.
 */
public final class Times {

    private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT);
    private static final Pattern INPUT = Pattern.compile(
            "^(\\d{4}-\\d{2}-\\d{2})(?:[Tt ](\\d{2}:\\d{2})(?::(\\d{2})(\\.\\d{1,9})?)?)?([Zz]|[+-]\\d{2}:?\\d{2})?$");

    private static volatile Clock clock = Clock.systemUTC();

    private Times() {}

    public static long nowMs() {
        return clock.millis();
    }

    public static String iso(long ms) {
        return ISO.format(Instant.ofEpochMilli(ms));
    }

    public static String now() {
        return iso(nowMs());
    }

    /** A stored ISO time back to milliseconds. */
    public static long ms(String iso) {
        return OffsetDateTime.parse(iso).toInstant().toEpochMilli();
    }

    /** The wall-clock time of an instant in a time zone. */
    public static ZonedDateTime local(long ms, String timeZone) {
        return Instant.ofEpochMilli(ms).atZone(ZoneId.of(timeZone));
    }

    /** A wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as milliseconds. */
    public static long zoned(String date, int hour, int minute, String timeZone) {
        return ZonedDateTime.of(LocalDate.parse(date, DATE), LocalTime.of(hour, minute), ZoneId.of(timeZone)).toInstant().toEpochMilli();
    }

    /** A real calendar day written as YYYY-MM-DD, or null. */
    public static LocalDate date(String value) {
        try {
            return value != null && value.matches("\\d{4}-\\d{2}-\\d{2}") ? LocalDate.parse(value, DATE) : null;
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** An ISO-8601 time from a request (offset optional, UTC when missing), as milliseconds; null when it is not one. */
    public static Long parse(Object value) {
        if (!(value instanceof String text)) {
            return null;
        }
        Matcher m = INPUT.matcher(text.strip());
        if (!m.matches()) {
            return null;
        }
        String time = m.group(2) != null ? m.group(2) : "00:00";
        String seconds = m.group(3) != null ? m.group(3) : "00";
        String fraction = m.group(4) != null ? m.group(4) : "";
        String offset = m.group(5) == null || m.group(5).equalsIgnoreCase("z") ? "Z" : m.group(5);
        if (offset.length() == 5) {
            offset = offset.substring(0, 3) + ":" + offset.substring(3);
        }
        try {
            return OffsetDateTime.parse(m.group(1) + "T" + time + ":" + seconds + fraction + offset).toInstant().toEpochMilli();
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** Tests: stop the clock at an instant. */
    public static void travelTo(Instant instant) {
        clock = Clock.fixed(instant, ZoneOffset.UTC);
    }

    /** Tests: the real clock again. */
    public static void reset() {
        clock = Clock.systemUTC();
    }
}
