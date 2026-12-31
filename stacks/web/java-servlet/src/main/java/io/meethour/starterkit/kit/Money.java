package io.meethour.starterkit.kit;

import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Amounts in minor units (cents) as text for the pages ("$32.00", "€18.00", "¥500", "12.00 CHF"). The pages' scripts
 * format booking amounts with the browser's Intl.NumberFormat; this covers what the server renders (the shop).
 */
public final class Money {

    /** Currencies without minor units (Stripe's zero-decimal currencies). */
    private static final Set<String> ZERO_DECIMAL = Set.of("BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV",
            "XAF", "XOF", "XPF");

    private static final Map<String, String> SYMBOLS = Map.ofEntries(Map.entry("USD", "$"), Map.entry("EUR", "€"), Map.entry("GBP", "£"),
            Map.entry("INR", "₹"), Map.entry("JPY", "¥"), Map.entry("AUD", "A$"), Map.entry("CAD", "CA$"), Map.entry("NZD", "NZ$"),
            Map.entry("SGD", "S$"), Map.entry("HKD", "HK$"), Map.entry("BRL", "R$"), Map.entry("MXN", "MX$"));

    private Money() {}

    public static String format(Object amount, Object currency) {
        Double value = Json.number(amount);
        long minor = value == null ? 0 : Math.round(value);
        String c = Json.str(currency).toUpperCase(Locale.ROOT);
        String n = ZERO_DECIMAL.contains(c) ? String.format(Locale.US, "%,d", minor) : String.format(Locale.US, "%,.2f", minor / 100.0);
        return SYMBOLS.containsKey(c) ? SYMBOLS.get(c) + n : n + " " + c;
    }
}
