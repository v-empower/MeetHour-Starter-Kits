// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times and
// days for the screens.
package io.meethour.starterkit.kit;

import java.text.DateFormat;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class Fill {
    private Fill() {}

    private static final Pattern PLACEHOLDER = Pattern.compile("\\{(\\w+)\\}");

    /** Replaces {key} with vars[key] (unknown keys stay as they are) and capitalises the first letter. */
    public static String fillWith(String text, Map<String, String> vars) {
        String in = text == null ? "" : text;
        Matcher m = PLACEHOLDER.matcher(in);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String key = m.group(1);
            String value = vars.containsKey(key) ? vars.get(key) : m.group(0);
            m.appendReplacement(sb, Matcher.quoteReplacement(value == null ? "" : value));
        }
        m.appendTail(sb);
        String out = sb.toString();
        return out.isEmpty() ? out : Character.toUpperCase(out.charAt(0)) + out.substring(1);
    }

    /** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
    public static Map<String, String> vars(UseCase u) {
        Map<String, String> v = new HashMap<>();
        v.put("noun", u.noun);
        v.put("nounPlural", u.nounPlural);
        v.put("host", u.hostLabel.toLowerCase(Locale.ROOT));
        v.put("guest", u.guestLabel.toLowerCase(Locale.ROOT));
        return v;
    }

    /** fill() bound to a use case. */
    public static final class Filler {
        private final Map<String, String> base;

        Filler(Map<String, String> base) {
            this.base = base;
        }

        public String f(String text) {
            return fillWith(text, base);
        }

        /** With more words: f("{count} seats left", "count", "3"). */
        public String f(String text, String... keyValues) {
            Map<String, String> all = new HashMap<>(base);
            for (int i = 0; i + 1 < keyValues.length; i += 2) all.put(keyValues[i], keyValues[i + 1]);
            return fillWith(text, all);
        }
    }

    public static Filler filler(UseCase u) {
        return new Filler(vars(u));
    }

    // ---- Times --------------------------------------------------------------------------------------------------

    private static final String[] ISO = {
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX", "yyyy-MM-dd'T'HH:mmXXX",
        "yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss",
    };

    // SimpleDateFormat is slow to make and not thread-safe: one set per thread, made once.
    private static final ThreadLocal<SimpleDateFormat[]> PARSERS = new ThreadLocal<SimpleDateFormat[]>() {
        @Override
        protected SimpleDateFormat[] initialValue() {
            SimpleDateFormat[] out = new SimpleDateFormat[ISO.length];
            for (int i = 0; i < ISO.length; i++) {
                out[i] = new SimpleDateFormat(ISO[i], Locale.ROOT);
                out[i].setLenient(false);
                if (!ISO[i].endsWith("X")) out[i].setTimeZone(TimeZone.getTimeZone("UTC"));
            }
            return out;
        }
    };

    /** An ISO-8601 time ("2026-12-30T10:00:00Z", with or without milliseconds or an offset), or null. */
    public static Date parseIso(String iso) {
        if (iso == null || iso.trim().isEmpty()) return null;
        String s = iso.trim();
        // Java's XXX takes "Z" as well as "+01:00"; more than three fraction digits are cut to milliseconds.
        s = s.replaceAll("(\\.\\d{3})\\d+", "$1");
        for (SimpleDateFormat f : PARSERS.get()) {
            try {
                return f.parse(s);
            } catch (ParseException ignored) {
                // next pattern
            }
        }
        return null;
    }

    /** ISO-8601 in UTC with milliseconds ("2026-12-30T10:00:00.000Z"), what the kit API takes. */
    public static String toIso(Date date) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(date);
    }

    /** "Wed 30 Dec, 10:00" on this device's clock. */
    public static String formatTime(String iso) {
        return formatTime(iso, TimeZone.getDefault());
    }

    public static String formatTime(String iso, TimeZone zone) {
        Date d = parseIso(iso);
        if (d == null) return "";
        SimpleDateFormat f = new SimpleDateFormat("EEE d MMM, HH:mm", Locale.UK);
        f.setTimeZone(zone);
        return f.format(d);
    }

    /** "10:30" (or "10:30 AM", as the device's language writes times). */
    public static String formatClock(String iso) {
        Date d = parseIso(iso);
        if (d == null) return "";
        return DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(d);
    }

    /** The next `count` weekdays (Monday to Friday) from `from`, at midnight on this device's clock. */
    public static List<Calendar> nextWeekdays(int count, Calendar from) {
        List<Calendar> out = new ArrayList<>();
        Calendar d = midnight(from);
        while (out.size() < count) {
            int dow = d.get(Calendar.DAY_OF_WEEK);
            if (dow != Calendar.SATURDAY && dow != Calendar.SUNDAY) out.add((Calendar) d.clone());
            d.add(Calendar.DAY_OF_MONTH, 1);
        }
        return out;
    }

    /** The next `count` days from `from` (any weekday). */
    public static List<Calendar> nextDays(int count, Calendar from) {
        List<Calendar> out = new ArrayList<>();
        Calendar d = midnight(from);
        for (int i = 0; i < count; i++) {
            out.add((Calendar) d.clone());
            d.add(Calendar.DAY_OF_MONTH, 1);
        }
        return out;
    }

    private static Calendar midnight(Calendar from) {
        Calendar d = (Calendar) from.clone();
        d.set(Calendar.HOUR_OF_DAY, 0);
        d.set(Calendar.MINUTE, 0);
        d.set(Calendar.SECOND, 0);
        d.set(Calendar.MILLISECOND, 0);
        return d;
    }

    /** "2026-12-30". */
    public static String ymd(Calendar d) {
        return String.format(Locale.ROOT, "%04d-%02d-%02d", d.get(Calendar.YEAR), d.get(Calendar.MONTH) + 1, d.get(Calendar.DAY_OF_MONTH));
    }
}
