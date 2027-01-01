package io.meethour.starterkit.kit;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

/**
 * Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME /
 * KIT_USE_CASE), read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts),
 * and the kit's environment (contract/kit-api.md › Environment). Both files are read from the working directory.
 */
@Component
public class Kit {

    private static final Pattern VAR = Pattern.compile("\\{(\\w+)\\}");
    private static final Pattern HEX6 = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final KitEnv env;
    private Path catalogPath = Path.of("kit", "catalog.json");
    private Path configPath = Path.of("kit.config.json");
    private Cached catalog;
    private Cached config;

    private record Cached(Path path, long modified, Map<String, Object> value) {}

    public Kit(KitEnv env) {
        this.env = env;
    }

    public KitEnv env() {
        return env;
    }

    /** Tests: read kit.config.json from somewhere else. */
    public void configPath(Path path) {
        this.configPath = path;
        this.config = null;
    }

    private synchronized Map<String, Object> read(boolean isCatalog) {
        Path path = isCatalog ? catalogPath : configPath;
        Cached cached = isCatalog ? catalog : config;
        long modified;
        try {
            modified = Files.getLastModifiedTime(path).toMillis();
        } catch (IOException e) {
            if (isCatalog) {
                throw new IllegalStateException("The theme catalog is missing (" + path.toAbsolutePath()
                        + "). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack spring-boot");
            }
            return new LinkedHashMap<>();
        }
        if (cached != null && cached.path.equals(path) && cached.modified == modified) {
            return cached.value;
        }
        Map<String, Object> value;
        try {
            value = Json.object(Files.readString(path));
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read " + path.toAbsolutePath(), e);
        }
        Cached fresh = new Cached(path, modified, value);
        if (isCatalog) {
            catalog = fresh;
        } else {
            config = fresh;
        }
        return value;
    }

    public Map<String, Object> catalog() {
        return read(true);
    }

    /** kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products. */
    public Map<String, Object> config() {
        return read(false);
    }

    private List<Map<String, Object>> themes() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object t : Json.list(catalog().get("themes"))) {
            out.add(Json.map(t));
        }
        return out;
    }

    private Map<String, Object> findTheme(String key) {
        return themes().stream().filter(t -> key.equals(t.get("key"))).findFirst().orElse(null);
    }

    /** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
    public Map<String, Object> theme() {
        String key = first(env.get("KIT_THEME"), Json.str(config().get("theme")), "clinic");
        if (key.equals("my-brand")) {
            Map<String, Object> corporate = findTheme("corporate");
            return brandTheme(corporate != null ? corporate : themes().get(0));
        }
        Map<String, Object> found = findTheme(key);
        return found != null ? found : findTheme("clinic");
    }

    /**
     * "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
     * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets
     * all the colours: primary_hover is the same colour and dark is it 55% of the way to black.
     */
    private Map<String, Object> brandTheme(Map<String, Object> base) {
        Map<String, Object> brand = Json.map(config().get("brand"));
        Map<String, Object> brandColors = Json.map(brand.get("colors"));
        Map<String, Object> baseColors = Json.map(base.get("colors"));
        String envPrimary = hex(env.get("KIT_BRAND_PRIMARY"));
        String primary = envPrimary != null ? envPrimary : brandColors.containsKey("primary") ? Json.str(brandColors.get("primary")) : Json.str(baseColors.get("primary"));
        String envAccent = hex(env.get("KIT_BRAND_ACCENT"));
        Object accent = envAccent != null ? envAccent : brandColors.containsKey("accent") ? brandColors.get("accent") : baseColors.get("accent");
        Map<String, Object> colors;
        if (envPrimary != null) {
            colors = Json.of("primary", primary, "primary_hover", primary, "dark", mixDark(primary), "accent", accent, "on_primary", "#ffffff");
        } else {
            colors = new LinkedHashMap<>(baseColors);
            colors.putAll(brandColors);
            colors.put("accent", accent);
        }
        String envLogo = env.get("KIT_BRAND_LOGO_URL");
        Object logo = envLogo.startsWith("https://") ? envLogo : brand.get("logo");
        Map<String, Object> texts = new LinkedHashMap<>(Json.map(base.get("texts")));
        Json.map(brand.get("texts")).forEach((k, v) -> {
            boolean empty = v == null || (v instanceof String s && s.isEmpty()) || (v instanceof List<?> l && l.isEmpty());
            if (!empty) {
                texts.put(k, v);
            }
        });
        Map<String, Object> out = Json.copy(base);
        out.putAll(brand);
        out.put("key", "my-brand");
        out.put("name", first(env.get("KIT_BRAND_NAME"), Json.str(brand.get("name")), Json.str(base.get("name"))));
        out.put("colors", colors);
        out.put("logo", logo);
        out.put("texts", texts);
        return out;
    }

    /** #aabbcc (lower case), or null for anything else. */
    private static String hex(String value) {
        return HEX6.matcher(value.trim()).matches() ? value.trim().toLowerCase(Locale.ROOT) : null;
    }

    /** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
    public static String mixDark(String hex) {
        int n = Integer.parseInt(hex.substring(1, 7), 16);
        int[] c = {(n >> 16) & 255, (n >> 8) & 255, n & 255};
        StringBuilder out = new StringBuilder("#");
        for (int v : c) {
            out.append(String.format("%02x", Math.round(v * 0.45)));
        }
        return out.toString();
    }

    public Map<String, Object> useCase() {
        Map<String, Object> useCases = Json.map(catalog().get("useCases"));
        String key = first(env.get("KIT_USE_CASE"), Json.str(config().get("useCase")), Json.str(theme().get("defaultUseCase")), "telehealth");
        Object found = useCases.get(key);
        return Json.map(found != null ? found : useCases.get("telehealth"));
    }

    public String appName() {
        Map<String, Object> config = config();
        boolean mine = first(env.get("KIT_THEME"), Json.str(config.get("theme"))).equals("my-brand");
        String brandName = mine ? first(env.get("KIT_BRAND_NAME"), Json.str(Json.map(config.get("brand")).get("name"))) : "";
        return first(env.get("KIT_APP_NAME"), Json.str(config.get("appName")), brandName, Json.str(theme().get("name")));
    }

    /** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
    public Map<String, Object> vars() {
        Map<String, Object> u = useCase();
        Map<String, Object> session = Json.map(u.get("session"));
        return Json.of("noun", session.get("noun"), "nounPlural", session.get("nounPlural"),
                "host", Json.str(u.get("hostLabel")).toLowerCase(Locale.ROOT), "guest", Json.str(u.get("guestLabel")).toLowerCase(Locale.ROOT));
    }

    /** Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter. */
    public String fill(Object text) {
        return fill(text, Map.of());
    }

    public String fill(Object text, Map<String, Object> extra) {
        Map<String, Object> vars = new LinkedHashMap<>(vars());
        vars.putAll(extra);
        Matcher m = VAR.matcher(text == null ? "" : Json.str(text));
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            m.appendReplacement(out, Matcher.quoteReplacement(vars.containsKey(m.group(1)) ? String.valueOf(vars.get(m.group(1))) : m.group()));
        }
        m.appendTail(out);
        if (out.isEmpty()) {
            return "";
        }
        int first = out.offsetByCodePoints(0, 1);
        return out.substring(0, first).toUpperCase(Locale.ROOT) + out.substring(first);
    }

    /** Which session kind the use case's flow books. */
    public String sessionKind() {
        return switch (Json.str(useCase().get("flow"))) {
            case "queue" -> "queue";
            case "group" -> "group";
            case "webinar" -> "webinar";
            default -> "slot";
        };
    }

    // ---- Payments (contract › Use case features) ------------------------------------------------------------------

    /** "booking", "products" or null when the use case takes no payments. */
    public String paymentMode() {
        Object mode = Json.map(useCase().get("payment")).get("mode");
        return "booking".equals(mode) || "products".equals(mode) ? (String) mode : null;
    }

    /** The price of a paid booking in minor units: KIT_PRICE (when above 0) over the use case's price. */
    public long price() {
        Double fromEnv = Json.number(env.get("KIT_PRICE"));
        if (fromEnv != null && fromEnv > 0) {
            return Math.round(fromEnv);
        }
        Double price = Json.number(Json.map(useCase().get("payment")).get("price"));
        return price == null ? 0 : Math.round(price);
    }

    /** KIT_CURRENCY over the use case's currency over the first product's, upper case. */
    public String currency() {
        List<Map<String, Object>> products = products();
        String productCurrency = products.isEmpty() ? "" : Json.str(products.get(0).get("currency"));
        return first(env.get("KIT_CURRENCY"), Json.str(Json.map(useCase().get("payment")).get("currency")), productCurrency, "USD").toUpperCase(Locale.ROOT);
    }

    /**
     * What this use case takes payments for, and how (GET /config "payments"): Stripe Checkout when STRIPE_SECRET_KEY is
     * set, otherwise test payments (marked paid at once, nothing charged). null when the use case takes no payments.
     */
    public Map<String, Object> payments() {
        String mode = paymentMode();
        if (mode == null) {
            return null;
        }
        Object label = Json.map(useCase().get("payment")).get("label");
        return Json.of("provider", paymentProvider(), "mode", mode, "price", mode.equals("booking") ? price() : null, "currency", currency(),
                "label", label instanceof String l ? l : null);
    }

    /** Stripe Checkout when STRIPE_SECRET_KEY is set, else test payments (nothing is charged). */
    public String paymentProvider() {
        return stripeSecretKey().isEmpty() ? "test" : "stripe";
    }

    /** The use case's products (kit.config.json "products" replaces the list when it has any), as the catalog writes them. */
    public List<Map<String, Object>> products() {
        if (!"products".equals(paymentMode())) {
            return List.of();
        }
        Object own = config().get("products");
        List<Object> list = own instanceof List<?> l && !l.isEmpty() ? Json.list(own) : Json.list(useCase().get("products"));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object item : list) {
            Map<String, Object> p = Json.mapOrNull(item);
            Double price = p == null ? null : Json.number(p.get("price"));
            if (p != null && Json.truthy(p.get("id")) && Json.truthy(p.get("name")) && price != null && price > 0) {
                out.add(p);
            }
        }
        return out;
    }

    // ---- Environment ----------------------------------------------------------------------------------------------

    public String mode() {
        return !clientId().isEmpty() && !clientSecret().isEmpty() && !username().isEmpty() && !password().isEmpty() ? "live" : "demo";
    }

    public boolean demo() {
        return mode().equals("demo");
    }

    public String clientId() {
        return env.get("MEETHOUR_CLIENT_ID");
    }

    public String clientSecret() {
        return env.get("MEETHOUR_CLIENT_SECRET");
    }

    public String username() {
        return env.get("MEETHOUR_USERNAME");
    }

    public String password() {
        return env.get("MEETHOUR_PASSWORD");
    }

    public String apiKey() {
        return env.get("MEETHOUR_API_KEY");
    }

    public String webhookSecret() {
        return first(env.get("MEETHOUR_WEBHOOK_SECRET"), demo() ? "demo-secret" : "");
    }

    public String apiBase() {
        return first(env.get("MEETHOUR_API_BASE"), "https://api.meethour.io").replaceAll("/+$", "");
    }

    public String domain() {
        return first(env.get("MEETHOUR_CONFERENCE_DOMAIN"), "meethour.io");
    }

    public String sdkRelease() {
        return first(env.get("MEETHOUR_SDK_RELEASE"), "v2.4.6");
    }

    public String demoUrl() {
        return first(env.get("MEETHOUR_DEMO_TOKEN_URL"), "https://api.meethour.io/api/v1.2/starter-kits/demo/token");
    }

    public String hostCode() {
        return first(env.get("HOST_ACCESS_CODE"), demo() ? "demo" : "");
    }

    /** KIT_TIMEZONE (an IANA zone such as Europe/Berlin); UTC when empty or unknown. */
    public String timezone() {
        String tz = first(env.get("KIT_TIMEZONE"), "UTC");
        try {
            return ZoneId.of(tz).getId();
        } catch (DateTimeException e) {
            return "UTC";
        }
    }

    public int joinEarlyMinutes() {
        Double v = Json.number(env.get("KIT_JOIN_EARLY_MINUTES"));
        return v == null ? 10 : v.intValue();
    }

    /** KIT_PUBLIC_URL without the trailing slash, or "" when not set. */
    public String publicUrl() {
        return env.get("KIT_PUBLIC_URL").replaceAll("/+$", "");
    }

    public String stripeSecretKey() {
        return env.get("STRIPE_SECRET_KEY");
    }

    public String stripeWebhookSecret() {
        return env.get("STRIPE_WEBHOOK_SECRET");
    }

    /** Stripe's API address (STRIPE_API_BASE, for a local stand-in; default https://api.stripe.com). */
    public String stripeApiBase() {
        return first(env.get("STRIPE_API_BASE"), "https://api.stripe.com").replaceAll("/+$", "");
    }

    private static String first(String... values) {
        for (String v : values) {
            if (v != null && !v.isEmpty()) {
                return v;
            }
        }
        return "";
    }
}
