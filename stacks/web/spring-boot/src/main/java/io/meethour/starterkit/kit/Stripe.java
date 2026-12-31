package io.meethour.starterkit.kit;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

/**
 * Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, look one up, and check the
 * Stripe-Signature of webhooks. Used when STRIPE_SECRET_KEY is set; without it the kit takes test payments.
 */
@Component
public class Stripe {

    /** Stripe-Signature timestamps older or newer than this are refused (replays). */
    static final long TOLERANCE_SECONDS = 300;

    private final Kit kit;
    private final Http http;

    public Stripe(Kit kit, Http http) {
        this.kit = kit;
        this.http = http;
    }

    public record Checkout(String id, String url) {}

    /** One line item, paid once; reference = booking or order id (client_reference_id and metadata). */
    public Checkout createCheckout(String name, long unitAmount, String currency, int quantity, String email, String metadataKey, String reference,
            String successUrl, String cancelUrl) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("mode", "payment");
        form.put("line_items[0][price_data][currency]", currency.toLowerCase(Locale.ROOT));
        form.put("line_items[0][price_data][unit_amount]", String.valueOf(unitAmount));
        form.put("line_items[0][price_data][product_data][name]", name);
        form.put("line_items[0][quantity]", String.valueOf(quantity));
        if (email != null && !email.isEmpty()) {
            form.put("customer_email", email);
        }
        form.put("client_reference_id", reference);
        form.put("metadata[" + metadataKey + "]", reference);
        form.put("success_url", successUrl);
        form.put("cancel_url", cancelUrl);
        Map<String, Object> json = call("POST", "checkout/sessions", encode(form));
        String id = Json.str(json.get("id"));
        String url = Json.str(json.get("url"));
        if (id.isEmpty() || url.isEmpty()) {
            throw new KitError("payment_provider", "Stripe did not return a payment page.", 502);
        }
        return new Checkout(id, url);
    }

    /** payment_status of a Checkout Session ("paid", "unpaid", ...). */
    public String paymentStatus(String checkoutSessionId) {
        return Json.str(call("GET", "checkout/sessions/" + URLEncoder.encode(checkoutSessionId, StandardCharsets.UTF_8), null).get("payment_status"));
    }

    /** Stripe errors answer 502 { error: "payment_provider" } with Stripe's own message. */
    private Map<String, Object> call(String method, String path, String form) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + kit.stripeSecretKey());
        headers.put("Content-Type", "application/x-www-form-urlencoded");
        headers.put("Accept", "application/json");
        headers.put("User-Agent", "meethour-starter-kit-spring-boot/1.1");
        Http.Response res;
        try {
            res = http.send(method, kit.stripeApiBase() + "/v1/" + path, headers, form);
        } catch (IOException e) {
            throw new KitError("payment_provider", "Stripe could not be reached. Please try again.", 502);
        }
        var tree = Json.tree(res.body());
        Map<String, Object> json = Json.object(res.body());
        if (!res.ok() || tree == null || !tree.isObject()) {
            Object message = Json.map(json.get("error")).get("message");
            throw new KitError("payment_provider", message instanceof String s && !s.isEmpty() ? s : "Stripe answered HTTP " + res.status(), 502);
        }
        return json;
    }

    static String encode(Map<String, String> form) {
        return form.entrySet().stream()
                .map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "=" + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
    }

    /**
     * Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]"; v1 = HMAC-SHA256 of "<t>.<raw body>" with the webhook signing
     * secret, compared in constant time, and t within 300 seconds of now.
     */
    public static boolean verifySignature(byte[] rawBody, String header, String secret, long nowSeconds) {
        if (header == null || header.isBlank() || secret == null || secret.isEmpty()) {
            return false;
        }
        Long t = null;
        java.util.List<String> signatures = new java.util.ArrayList<>();
        for (String part : header.split(",")) {
            int eq = part.indexOf('=');
            if (eq < 0) {
                continue;
            }
            String key = part.substring(0, eq).trim();
            String value = part.substring(eq + 1).trim();
            if (key.equals("t")) {
                try {
                    t = Long.parseLong(value);
                } catch (NumberFormatException e) {
                    return false;
                }
            } else if (key.equals("v1")) {
                signatures.add(value.toLowerCase(Locale.ROOT));
            }
        }
        if (t == null || signatures.isEmpty() || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) {
            return false;
        }
        byte[] prefix = (t + ".").getBytes(StandardCharsets.UTF_8);
        byte[] payload = new byte[prefix.length + rawBody.length];
        System.arraycopy(prefix, 0, payload, 0, prefix.length);
        System.arraycopy(rawBody, 0, payload, prefix.length, rawBody.length);
        byte[] expected = HexFormat.of().formatHex(MeetHour.hmac(secret, payload)).getBytes(StandardCharsets.UTF_8);
        boolean match = false;
        for (String s : signatures) {
            match |= MessageDigest.isEqual(expected, s.getBytes(StandardCharsets.UTF_8));
        }
        return match;
    }

    /** A Stripe-Signature header for a body (tests, and to try the receiver by hand). */
    public static String signatureHeader(byte[] rawBody, String secret, long timestamp) {
        byte[] prefix = (timestamp + ".").getBytes(StandardCharsets.UTF_8);
        byte[] payload = new byte[prefix.length + rawBody.length];
        System.arraycopy(prefix, 0, payload, 0, prefix.length);
        System.arraycopy(rawBody, 0, payload, prefix.length, rawBody.length);
        return "t=" + timestamp + ",v1=" + HexFormat.of().formatHex(MeetHour.hmac(secret, payload));
    }
}
