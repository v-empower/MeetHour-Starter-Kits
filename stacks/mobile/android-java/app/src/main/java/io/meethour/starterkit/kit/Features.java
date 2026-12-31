// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Plain functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan, copy.demo); the defaults below only fill
// gaps when the kit server or the bundled catalog is older than 1.1.
package io.meethour.starterkit.kit;

import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.Arrays;
import java.util.Collections;
import java.util.Currency;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public final class Features {
    private Features() {}

    public static final Map<String, String> PAY = defaults(
        "title", "Payment",
        "button", "Pay {amount}",
        "test", "Test payment: no money is taken.",
        "paid", "Paid",
        "unpaid", "Not paid yet",
        "required", "Please pay to join.",
        "redirect", "Opening the secure payment page…",
        "back", "Back from payment? Refresh to see it.");
    public static final Map<String, String> SHOP = defaults(
        "title", "Shop",
        "buy", "Buy",
        "quantity", "Quantity",
        "ordered", "Thank you! Your order is paid.",
        "orders", "Orders",
        "empty", "No orders yet.");
    public static final Map<String, String> OBSERVER = defaults(
        "button", "Observe silently",
        "title", "Observing",
        "hint", "You watch without being shown.",
        "visible", "Demo: the observer is visible to others.");
    public static final Map<String, String> PLAN = defaults(
        "webinar", "Needs the Meet Hour Webinar plan in live mode",
        "developer", "Needs the Meet Hour Developer plan in live mode");
    public static final Map<String, String> DEMO = defaults(
        "booked", "Demo mode: no Meet Hour account is connected, so nothing is scheduled ahead. The video room is created when the first person joins, and lasts 10 minutes. With your Meet Hour account, booking schedules the meeting on Meet Hour right away.",
        "scheduled", "Scheduled on Meet Hour");

    private static Map<String, String> defaults(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return Collections.unmodifiableMap(m);
    }

    /** The defaults with every non-empty text of the use case's own copy on top. */
    static Map<String, String> withDefaults(Map<String, String> defaults, JSONObject own) {
        Map<String, String> out = new LinkedHashMap<>(defaults);
        if (own != null) {
            for (Iterator<String> it = own.keys(); it.hasNext(); ) {
                String k = it.next();
                Object v = own.opt(k);
                if (v instanceof String && !((String) v).trim().isEmpty()) out.put(k, (String) v);
            }
        }
        return out;
    }

    public static Map<String, String> payCopy(UseCase u) { return withDefaults(PAY, Json.obj(u.copy, "pay")); }
    public static Map<String, String> shopCopy(UseCase u) { return withDefaults(SHOP, Json.obj(u.copy, "shop")); }
    public static Map<String, String> observerCopy(UseCase u) { return withDefaults(OBSERVER, Json.obj(u.copy, "observer")); }
    public static Map<String, String> planCopy(UseCase u) { return withDefaults(PLAN, Json.obj(u.copy, "plan")); }
    public static Map<String, String> demoCopy(UseCase u) { return withDefaults(DEMO, Json.obj(u.copy, "demo")); }

    /** Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join. */
    public static String demoBookedNote(UseCase u, String mode) {
        return "demo".equals(mode) ? demoCopy(u).get("booked") : null;
    }

    /** Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard. */
    public static String scheduledLabel(UseCase u, String mode, boolean hasMeeting) {
        return "live".equals(mode) && hasMeeting ? demoCopy(u).get("scheduled") : null;
    }

    // ---- What the use case does ---------------------------------------------------------------------------------

    /**
     * How this kit takes payments: the kit server's answer (GET /api/kit/config › payments; null = no payments), or,
     * before it answers (or from a 1.0 server without the field), worked out from the use case with the provider unknown.
     */
    public static final class KitPayments {
        /** "stripe", "test", or null while unknown. */
        public final String provider;
        /** "booking" or "products". */
        public final String mode;
        public final Integer price;
        public final String currency;
        public final String label;

        public KitPayments(String provider, String mode, Integer price, String currency, String label) {
            this.provider = provider;
            this.mode = mode;
            this.price = price;
            this.currency = currency;
            this.label = label;
        }

        /** From GET /api/kit/config › payments (null when null or not an object). */
        public static KitPayments fromJson(JSONObject o) {
            if (o == null) return null;
            return new KitPayments(Json.strOrNull(o, "provider"), Json.strOrNull(o, "mode"), Json.intOrNull(o, "price"),
                Json.strOrNull(o, "currency"), Json.strOrNull(o, "label"));
        }
    }

    /**
     * @param serverSaid whether the kit server answered with a payments field (1.1 servers do, even when it is null)
     * @param fromServer its value (null: the use case takes no payments)
     */
    public static KitPayments resolvePayments(UseCase u, boolean serverSaid, KitPayments fromServer) {
        if (serverSaid) {
            return fromServer != null && ("booking".equals(fromServer.mode) || "products".equals(fromServer.mode)) ? fromServer : null;
        }
        UseCase.Payment p = u.payment;
        if (p == null || !("booking".equals(p.mode) || "products".equals(p.mode))) return null;
        return new KitPayments(null, p.mode, p.price, p.currency, p.label);
    }

    /** Live shopping, fundraising: a shop on the home and meeting screens, orders on the host dashboard. */
    public static boolean sellsProducts(KitPayments p) { return p != null && "products".equals(p.mode); }
    /** Paid sessions, marketplace: a booking is paid before joining. */
    public static boolean sellsBookings(KitPayments p) { return p != null && "booking".equals(p.mode); }
    /** Test payments: nothing is charged, and every screen that takes a payment says so. */
    public static boolean isTestPayments(KitPayments p) { return p != null && "test".equals(p.provider); }
    /** Quality review: "Observe silently" on the host's sessions. */
    public static boolean hasObserver(UseCase u) { return u.observer; }
    /** White-label: no Meet Hour credit line in the app. */
    public static boolean isWhiteLabel(UseCase u) { return u.whiteLabel; }

    /** The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it). */
    public static String planBadge(UseCase u) {
        return "webinar".equals(u.plan) ? planCopy(u).get("webinar") : null;
    }

    // ---- Money --------------------------------------------------------------------------------------------------

    // Currencies without minor units, or with three (Stripe's lists): amounts arrive in the smallest unit.
    private static final Set<String> ZERO_DECIMAL = new HashSet<>(Arrays.asList(
        "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"));
    private static final Set<String> THREE_DECIMAL = new HashSet<>(Arrays.asList("BHD", "JOD", "KWD", "OMR", "TND"));

    public static int minorDigits(String currency) {
        String c = currency == null ? "" : currency.toUpperCase(Locale.ROOT);
        return ZERO_DECIMAL.contains(c) ? 0 : THREE_DECIMAL.contains(c) ? 3 : 2;
    }

    /** 2500, "usd" → "$25.00" (the device's language decides the symbol and separators). */
    public static String formatMoney(int amount, String currency) {
        return formatMoney(amount, currency, Locale.getDefault());
    }

    public static String formatMoney(int amount, String currency, Locale locale) {
        String code = currency == null || currency.isEmpty() ? "USD" : currency.toUpperCase(Locale.ROOT);
        int digits = minorDigits(code);
        double value = amount / Math.pow(10, digits);
        try {
            NumberFormat f = NumberFormat.getCurrencyInstance(locale);
            f.setCurrency(Currency.getInstance(code));
            f.setMinimumFractionDigits(digits);
            f.setMaximumFractionDigits(digits);
            return f.format(value);
        } catch (IllegalArgumentException e) {
            return String.format(Locale.ROOT, "%." + digits + "f %s", value, code);
        }
    }

    // ---- Paid bookings ------------------------------------------------------------------------------------------

    public static boolean needsPayment(String paymentStatus) { return "unpaid".equals(paymentStatus); }
    public static boolean isPaid(String paymentStatus) { return "paid".equals(paymentStatus); }

    /** An amount with its currency. */
    public static final class Price {
        public final int amount;
        public final String currency;

        public Price(int amount, String currency) {
            this.amount = amount;
            this.currency = currency;
        }
    }

    /** What the booking costs: its own amount, else the use case price from the kit server. */
    public static Price bookingPrice(Integer amount, String currency, KitPayments p) {
        if (amount != null && amount > 0) {
            String c = currency != null && !currency.isEmpty() ? currency : p != null && p.currency != null ? p.currency : "USD";
            return new Price(amount, c);
        }
        if (p != null && p.price != null && p.price > 0) return new Price(p.price, p.currency != null ? p.currency : "USD");
        return null;
    }

    /** "Pay $25.00" from copy.pay.button ("Pay {amount}"). */
    public static String payLabel(Map<String, String> payCopy, Price price) {
        String amount = price == null ? "" : formatMoney(price.amount, price.currency);
        return payCopy.get("button").replace("{amount}", amount).replaceAll("\\s+$", "");
    }

    /** What a pay or order answer means for the screen. */
    public enum OutcomeKind { PAID, CHECKOUT, PENDING }

    public static final class Outcome {
        public final OutcomeKind kind;
        /** Stripe Checkout's address (CHECKOUT only). */
        public final String url;

        Outcome(OutcomeKind kind, String url) {
            this.kind = kind;
            this.url = url;
        }
    }

    private static final Pattern HTTP_URL = Pattern.compile("^https?://.*", Pattern.CASE_INSENSITIVE);

    /** POST /bookings/{id}/pay → paid at once (test payments, or already paid), Stripe Checkout to open, or still unpaid. */
    public static Outcome payOutcome(String paymentStatus, String checkoutUrl) {
        if ("paid".equals(paymentStatus) || "none".equals(paymentStatus)) return new Outcome(OutcomeKind.PAID, null);
        if (checkoutUrl != null && HTTP_URL.matcher(checkoutUrl).matches()) return new Outcome(OutcomeKind.CHECKOUT, checkoutUrl);
        return new Outcome(OutcomeKind.PENDING, null);
    }

    /** POST /orders → paid at once (test payments), Stripe Checkout to open, or unpaid. */
    public static Outcome orderOutcome(String orderStatus, String checkoutUrl) {
        if ("paid".equals(orderStatus)) return new Outcome(OutcomeKind.PAID, null);
        if (checkoutUrl != null && HTTP_URL.matcher(checkoutUrl).matches()) return new Outcome(OutcomeKind.CHECKOUT, checkoutUrl);
        return new Outcome(OutcomeKind.PENDING, null);
    }

    // ---- Shop ---------------------------------------------------------------------------------------------------

    public static final int MAX_QUANTITY = 10;

    public static int clampQuantity(int n) {
        return Math.max(1, Math.min(MAX_QUANTITY, n));
    }

    public static int orderTotal(int price, int quantity) {
        return price * clampQuantity(quantity);
    }

    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    public static boolean validEmail(String email) {
        return email != null && EMAIL.matcher(email.trim()).matches();
    }

    /** The buyer's details as the kit API checks them: "" when fine, else what to fix. */
    public static String buyerProblem(String name, String email) {
        String n = name == null ? "" : name.trim();
        if (n.isEmpty()) return "Please enter your name.";
        if (n.length() > 60) return "Please use a shorter name (60 characters at most).";
        if (!validEmail(email)) return "Please enter a valid e-mail address.";
        return "";
    }
}
