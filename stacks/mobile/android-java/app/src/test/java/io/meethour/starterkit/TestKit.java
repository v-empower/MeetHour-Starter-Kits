// Shared test data: the kit's catalog (kit/catalog.json, read like the app does) and sample sessions, bookings and join
// answers shaped the way the kit server builds them.
package io.meethour.starterkit;

import io.meethour.starterkit.api.Models.Booking;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.api.Models.Session;
import io.meethour.starterkit.kit.Catalog;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitConfig;
import io.meethour.starterkit.kit.UseCase;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

public final class TestKit {
    private TestKit() {}

    private static Catalog catalog;

    /** kit/catalog.json from the stack folder (the kit.root system property, set in app/build.gradle). */
    public static synchronized Catalog catalog() {
        if (catalog == null) {
            String root = System.getProperty("kit.root", "..");
            try {
                byte[] bytes = Files.readAllBytes(new File(root, "kit/catalog.json").toPath());
                catalog = Catalog.parse(new String(bytes, StandardCharsets.UTF_8));
            } catch (Exception e) {
                throw new IllegalStateException("kit/catalog.json is missing: run node scripts/create-kit.mjs --in-place --stack android-java", e);
            }
        }
        return catalog;
    }

    public static final JSONObject BRAND = Json.of("name", "Acme Health", "colors", Json.of("primary", "#1f6feb", "accent", "#f59e0b"));

    /** The 22 themes + "my-brand". */
    public static List<String> themes() {
        List<String> keys = new ArrayList<>(catalog().themeKeys());
        keys.add("my-brand");
        return keys;
    }

    public static List<String> useCases() {
        return new ArrayList<>(catalog().useCases.keySet());
    }

    public static Kit kitFor(String theme, String useCase) {
        return Kit.resolve(catalog(), KitConfig.of(theme, useCase, "my-brand".equals(theme) ? BRAND : null));
    }

    /** What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments). */
    public static Features.KitPayments serverPayments(UseCase u) {
        UseCase.Payment p = u.payment;
        if (p == null) return null;
        String currency = p.currency != null ? p.currency : !u.products.isEmpty() ? u.products.get(0).currency : "USD";
        return new Features.KitPayments("test", p.mode, "booking".equals(p.mode) ? (p.price == null ? 0 : p.price) : null, currency, p.label);
    }

    public static Session session(UseCase u) {
        String kind = UseCase.ONE_TO_ONE.equals(u.flow) ? "slot" : UseCase.QUEUE.equals(u.flow) ? "queue" : u.flow;
        return new Session("s_1", "Test " + u.noun, kind, "2026-12-31T10:00:00Z", u.durationMin, u.capacity, 3, "scheduled", true);
    }

    public static Booking booking(UseCase u) {
        return booking(u, UseCase.QUEUE.equals(u.flow) ? "waiting" : "booked", null);
    }

    public static Booking booking(UseCase u, String status, String paymentStatus) {
        boolean paid = u.payment != null && "booking".equals(u.payment.mode);
        String ps = paymentStatus != null ? paymentStatus : paid ? "unpaid" : "none";
        return new Booking("b_1", "s_1", "Jordan Reyes", "jordan@example.com", "", status, ps,
            paid ? u.payment.price : null, paid ? u.payment.currency : null, "2026-12-31T09:00:00Z", "2026-12-31T09:00:00Z");
    }

    /** A join answer the way the kit server builds it from the use case's conference preset. */
    public static Join joinFor(UseCase u) {
        JSONObject conference = Json.of("toolbar", Json.array(u.toolbar == null ? new ArrayList<String>() : u.toolbar),
            "config", Json.copy(u.conferenceConfig), "featureFlags", new JSONObject());
        return Join.from(Json.of("domain", "meethour.io", "meetingId", "MHR261231001", "jwt", "eyJ.test.sig", "passcode", "k3Q9xT2mPa",
            "displayName", "Jordan Reyes", "role", "guest", "demo", true, "expiresAt", "2026-12-31T10:10:00Z", "conference", conference));
    }

    public static String read(String resource) throws Exception {
        try (java.io.InputStream in = TestKit.class.getClassLoader().getResourceAsStream(resource)) {
            if (in == null) throw new IllegalStateException("missing test resource " + resource);
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }
}
