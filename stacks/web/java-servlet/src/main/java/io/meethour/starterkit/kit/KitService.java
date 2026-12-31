package io.meethour.starterkit.kit;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;

import io.meethour.starterkit.kit.Store.Booking;
import io.meethour.starterkit.kit.Store.Order;
import io.meethour.starterkit.kit.Store.Session;
import io.meethour.starterkit.kit.Store.WebhookEvent;

/**
 * The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining, payments and orders,
 * the host dashboard, the silent observer and webhooks. The servlets in io.meethour.starterkit.web call these methods;
 * nothing here knows about HTTP requests.
 */
public class KitService {

    public static final List<String> SAMPLE_NAMES = List.of("Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka");
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    private final Kit kit;
    private final Store store;
    private final Conference look;
    private final MeetHour mh;
    private final Stripe stripe;
    private final Http http;

    public KitService(Kit kit, Store store, Conference look, MeetHour mh, Stripe stripe, Http http) {
        this.kit = kit;
        this.store = store;
        this.look = look;
        this.mh = mh;
        this.stripe = stripe;
        this.http = http;
    }

    // ---- Helpers ---------------------------------------------------------------------------------------------------

    public static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Compared in constant time. */
    private static boolean same(String a, String b) {
        return a != null && b != null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static long now() {
        return Times.nowMs();
    }

    private static long endOf(Session s) {
        return Times.ms(s.startsAt) + s.durationMin * 60_000L;
    }

    private static String text(Object value, int max) {
        String s = Json.str(value).strip();
        return s.codePointCount(0, s.length()) > max ? s.substring(0, s.offsetByCodePoints(0, max)) : s;
    }

    private static String emailOf(String name) {
        return name.split(" ")[0].toLowerCase(Locale.ROOT) + "@example.com";
    }

    private static int number(Object value, int fallback) {
        Double n = Json.number(value);
        return n == null ? fallback : n.intValue();
    }

    private boolean observerUseCase() {
        return Boolean.TRUE.equals(kit.useCase().get("observer"));
    }

    public Map<String, Object> publicSession(Session s) {
        String status = "scheduled".equals(s.status) && endOf(s) < now() ? "ended" : s.status;
        return Json.of("id", s.id, "title", s.title, "kind", s.kind, "startsAt", s.startsAt, "durationMin", s.durationMin, "capacity", s.capacity,
                "seatsLeft", Math.max(0, s.capacity - store.activeBookings(s.id)), "status", status, "hasMeeting", s.meetingId != null && !s.meetingId.isEmpty());
    }

    /** What browsers and the mobile app see: amount and currency for paid bookings only, paidAt once paid. */
    public static Map<String, Object> publicBooking(Booking b) {
        Map<String, Object> out = Json.of("id", b.id, "sessionId", b.sessionId, "name", b.name, "email", b.email, "notes", b.notes == null ? "" : b.notes,
                "status", b.status, "paymentStatus", b.paymentStatus == null ? "none" : b.paymentStatus);
        if (b.amount != null) {
            out.put("amount", b.amount);
        }
        if (b.currency != null) {
            out.put("currency", b.currency);
        }
        if (b.paidAt != null) {
            out.put("paidAt", b.paidAt);
        }
        out.put("createdAt", b.createdAt);
        out.put("updatedAt", b.updatedAt);
        return out;
    }

    public static Map<String, Object> publicOrder(Order o) {
        return Json.of("id", o.id, "productId", o.productId, "productName", o.productName, "quantity", o.quantity, "amount", o.amount,
                "currency", o.currency, "buyerName", o.buyerName, "buyerEmail", o.buyerEmail, "status", o.status, "createdAt", o.createdAt, "paidAt", o.paidAt);
    }

    private static Map<String, Object> publicEvent(WebhookEvent e) {
        return Json.of("id", e.id, "type", e.type, "meetingId", e.meetingId, "receivedAt", e.receivedAt, "verified", e.verified, "data", Json.tree(e.data));
    }

    // ---- Sample data -----------------------------------------------------------------------------------------------

    private Session newSession(String title, String kind, String startsAt, int durationMin, int capacity) {
        Session s = new Session();
        s.id = Store.id("s");
        s.title = title;
        s.kind = kind;
        s.startsAt = startsAt;
        s.durationMin = durationMin;
        s.capacity = capacity;
        s.status = "scheduled";
        s.createdAt = Times.now();
        return s;
    }

    private Booking sampleBooking(Session s, String name, String status, boolean paid) {
        Booking b = new Booking();
        b.id = Store.id("b");
        b.sessionId = s.id;
        b.name = name;
        b.email = emailOf(name);
        b.status = status;
        if (paid) {
            b.paymentStatus = "paid";
            b.amount = kit.price();
            b.currency = kit.currency();
            b.paidAt = Times.now();
        }
        b.createdAt = Times.now();
        b.updatedAt = b.createdAt;
        b.tokenHash = hash(Store.randomToken(24));
        return b;
    }

    /** Sample data for demo mode (sessions and guests relative to now), made once per store. */
    public void ensureSeeded() {
        if (store.setting("seeded") != null) {
            return;
        }
        store.inTransaction(() -> {
            if (store.setting("seeded") != null) {
                return null;
            }
            if (kit.demo()) {
                Map<String, Object> u = kit.useCase();
                Map<String, Object> sessionInfo = Json.map(u.get("session"));
                String kind = kit.sessionKind();
                String shortName = Json.str(u.get("shortName"));
                boolean paid = "booking".equals(kit.paymentMode());
                int duration = number(sessionInfo.get("durationMin"), 30);
                int capacity = number(sessionInfo.get("capacity"), 1);
                long n = now();
                // Start times on the next 5 minutes, so the sample sessions look like a real timetable.
                java.util.function.BiFunction<String, Integer, Session> at = (title, minutes) ->
                        newSession(title, kind, Times.iso((long) Math.ceil((n + minutes * 60_000.0) / 300_000) * 300_000), duration, capacity);
                if (kind.equals("group") || kind.equals("webinar")) {
                    String title = Json.str(Json.map(kit.theme().get("texts")).get("title"));
                    if (title.isEmpty()) {
                        title = shortName;
                    }
                    List<Session> sessions = List.of(at.apply(title, 5), at.apply(title, 24 * 60), at.apply(title, 3 * 24 * 60));
                    sessions.forEach(store::save);
                    for (String name : SAMPLE_NAMES.subList(0, 3)) {
                        store.save(sampleBooking(sessions.get(0), name, "booked", paid));
                    }
                } else {
                    Session visit = at.apply(shortName, 0);
                    Session later = at.apply(shortName, 26 * 60);
                    store.save(visit);
                    store.save(later);
                    store.save(sampleBooking(visit, SAMPLE_NAMES.get(0), Boolean.TRUE.equals(u.get("admit")) ? "waiting" : "booked", paid));
                    store.save(sampleBooking(later, SAMPLE_NAMES.get(1), "booked", paid));
                }
            }
            store.setting("seeded", Times.now());
            return null;
        });
    }

    // ---- Public endpoints ------------------------------------------------------------------------------------------

    /** Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only. */
    public Map<String, Object> slots(String date) {
        LocalDate day = Times.date(date);
        if (day == null) {
            throw new KitError("invalid_date", "Use a date like 2026-12-30.", 422);
        }
        ensureSeeded();
        String tz = kit.timezone();
        int duration = Math.max(5, number(Json.map(kit.useCase().get("session")).get("durationMin"), 30));
        Set<String> taken = store.takenSlots();
        List<Map<String, Object>> out = new ArrayList<>();
        if (day.getDayOfWeek() != DayOfWeek.SATURDAY && day.getDayOfWeek() != DayOfWeek.SUNDAY) {
            for (int minutes = 9 * 60; minutes + duration <= 17 * 60; minutes += duration) {
                long t = Times.zoned(date, minutes / 60, minutes % 60, tz);
                if (t > now()) {
                    out.add(Json.of("startsAt", Times.iso(t), "available", !taken.contains(Times.iso(t))));
                }
            }
        }
        return Json.of("date", date, "timezone", tz, "slots", out);
    }

    /** Upcoming and live classes / webinars, soonest first. */
    public Map<String, Object> sessions() {
        ensureSeeded();
        List<Map<String, Object>> list = store.sessions().stream()
                .filter(s -> ("group".equals(s.kind) || "webinar".equals(s.kind)) && endOf(s) > now() && !"ended".equals(s.status))
                .map(this::publicSession).toList();
        return Json.of("sessions", list);
    }

    public Map<String, Object> createBooking(Map<String, Object> input) {
        ensureSeeded();
        Map<String, Object> u = kit.useCase();
        String kind = kit.sessionKind();
        String name = text(input.get("name"), 60);
        String email = Json.str(input.get("email")).strip().toLowerCase(Locale.ROOT);
        if (name.isEmpty()) {
            throw new KitError("invalid", "Please enter your name.", 422);
        }
        if ((!kind.equals("queue") || !email.isEmpty()) && !EMAIL.matcher(email).matches()) {
            throw new KitError("invalid", "Please enter a valid e-mail address.", 422);
        }
        String guestToken = Store.randomToken(32);
        int durationMin = number(Json.map(u.get("session")).get("durationMin"), 30);
        String shortName = Json.str(u.get("shortName"));
        boolean paid = "booking".equals(kit.paymentMode());

        Booked made = store.inTransaction(() -> {
            long n = now();
            Session s;
            if (kind.equals("slot")) {
                Long ms = Times.parse(input.get("startsAt"));
                String startsAt = ms == null ? "" : Times.iso(ms);
                if (startsAt.isEmpty() || ms < n || !slotOffered(startsAt)) {
                    throw new KitError("invalid_slot", "Please pick one of the free times.", 422);
                }
                if (store.takenSlots().contains(startsAt)) {
                    throw new KitError("taken", "Someone just booked this time. Please pick another.", 409);
                }
                s = newSession(shortName, kind, startsAt, durationMin, 1);
                store.save(s);
            } else if (kind.equals("queue")) {
                s = newSession(shortName, kind, Times.iso(n), durationMin, 1);
                store.save(s);
            } else {
                s = store.session(Json.str(input.get("sessionId")));
                if (s == null || !kind.equals(s.kind) || endOf(s) < n) {
                    throw new KitError("not_found", "This session is not available any more.", 404);
                }
                if (store.activeBookings(s.id) >= s.capacity) {
                    Object full = Json.map(Json.map(u.get("copy")).get("book")).get("full");
                    throw new KitError("full", full instanceof String f ? f : "This session is full.", 409);
                }
            }
            Booking b = new Booking();
            b.id = Store.id("b");
            b.sessionId = s.id;
            b.name = name;
            b.email = email;
            b.notes = text(input.get("notes"), 500);
            b.status = kind.equals("queue") ? "waiting" : "booked";
            if (paid) {
                b.paymentStatus = "unpaid";
                b.amount = kit.price();
                b.currency = kit.currency();
            }
            b.createdAt = Times.iso(n);
            b.updatedAt = b.createdAt;
            b.tokenHash = hash(guestToken);
            store.save(b);
            return new Booked(s, b);
        });
        Session session = made.session();

        // Live mode schedules the Meet Hour meeting right away (the host dashboard shows "Scheduled on Meet Hour").
        if (!kit.demo()) {
            if (kind.equals("webinar")) {
                ensureMeeting(session.id);
                Session s = store.session(session.id);
                if (s.meetingId != null && !s.meetingId.isEmpty() && !email.isEmpty()) {
                    try {
                        mh.addRegistrant(s.meetingId, name, email);
                    } catch (MeetHourError e) {
                        // Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
                    }
                }
            } else if (kind.equals("slot") || kind.equals("queue")) {
                ensureMeeting(session.id);
            }
        }
        return Json.of("booking", publicBooking(store.booking(made.booking().id)), "session", publicSession(store.session(session.id)), "guestToken", guestToken);
    }

    private record Booked(Session session, Booking booking) {}

    private boolean slotOffered(String startsAt) {
        String local = Times.local(Times.ms(startsAt), kit.timezone()).toLocalDate().toString();
        return Json.list(slots(local).get("slots")).stream().anyMatch(s -> startsAt.equals(Json.map(s).get("startsAt")));
    }

    /** The booking for its private token (only the token's hash is stored), else 404. */
    private Booking guestBooking(String bookingId, String token) {
        Booking b = store.booking(bookingId);
        if (b == null || token == null || token.isEmpty() || !same(b.tokenHash, hash(token))) {
            throw new KitError("not_found", "This booking was not found.", 404);
        }
        return b;
    }

    public Map<String, Object> getBooking(String bookingId, String token) {
        refreshPayment(guestBooking(bookingId, token));
        Booking b = guestBooking(bookingId, token);
        return Json.of("booking", publicBooking(b), "session", publicSession(store.session(b.sessionId)));
    }

    public Map<String, Object> checkin(String bookingId, String token) {
        return store.inTransaction(() -> {
            Booking b = guestBooking(bookingId, token);
            if ("booked".equals(b.status)) {
                b.status = "waiting";
                b.updatedAt = Times.now();
                store.save(b);
            }
            return Json.of("booking", publicBooking(b));
        });
    }

    public Map<String, Object> join(String bookingId, String token) {
        Booking b = guestBooking(bookingId, token);
        Session s = store.session(b.sessionId);
        Map<String, Object> u = kit.useCase();
        boolean admit = Boolean.TRUE.equals(u.get("admit"));
        if ("cancelled".equals(b.status)) {
            throw new KitError("cancelled", "This booking was cancelled.", 409);
        }
        if ("unpaid".equals(b.paymentStatus)) {
            Object required = Json.map(Json.map(u.get("copy")).get("pay")).get("required");
            throw new KitError("payment_required", required instanceof String r ? r : "Please pay to join.", 402);
        }
        if (admit && !List.of("admitted", "joined").contains(b.status)) {
            throw new KitError("not_admitted", "Please wait to be let in.", 409);
        }
        // Demo mode skips the time check, so the whole flow can be tried in a minute.
        if (!admit && !kit.demo()) {
            if (now() < Times.ms(s.startsAt) - kit.joinEarlyMinutes() * 60_000L) {
                throw new KitError("too_early", "It is too early to join.", 409, Map.of("startsAt", s.startsAt));
            }
            if (now() > endOf(s)) {
                throw new KitError("ended", "This session has ended.", 409);
            }
        }
        Map<String, Object> joinInfo = meetingJoin(s.id, Who.GUEST, b.name, b.email, "guest-" + b.id);
        Booking fresh = store.booking(b.id);
        fresh.status = "joined";
        fresh.updatedAt = Times.now();
        store.save(fresh);
        return Json.of("join", joinInfo);
    }

    /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
    private void ensureMeeting(String sessionId) {
        Session s = store.session(sessionId);
        if (s.meetingId != null && !s.meetingId.isEmpty()) {
            return;
        }
        String passcode = Store.randomToken(6).replaceAll("[^A-Za-z0-9]", "x");
        passcode = passcode.substring(0, Math.min(8, passcode.length()));
        MeetHour.Created created = "webinar".equals(s.kind)
                ? mh.scheduleWebinar(s.title, Times.ms(s.startsAt), s.durationMin)
                : mh.scheduleMeeting(s.title, Times.ms(s.startsAt), s.durationMin, passcode, look.settings().meetingOptions(), observerUseCase());
        Session fresh = store.session(sessionId);
        fresh.meetingId = created.meetingId();
        fresh.passcode = created.passcode().isEmpty() ? passcode : created.passcode();
        store.save(fresh);
    }

    private enum Who { GUEST, HOST, OBSERVER }

    /** The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. */
    private Map<String, Object> meetingJoin(String sessionId, Who who, String name, String email, String userId) {
        Conference.Settings conf = look.settings();
        if (who == Who.OBSERVER) {
            conf = look.observer(conf);
        }
        Map<String, Object> ui = look.uiConfig(conf);
        Map<String, Object> config = look.configFor(conf);
        Map<String, Object> forJoin = look.forJoin(conf);
        if (who == Who.OBSERVER) {
            Map<String, Object> flags = Json.map(forJoin.get("featureFlags"));
            flags.put("invite.enabled", false);
            flags.put("recording.enabled", false);
            flags.put("live-streaming.enabled", false);
        }
        String role = switch (who) {
            case HOST -> "host";
            case OBSERVER -> "observer";
            default -> "guest";
        };
        Map<String, Object> out = Json.of("domain", kit.domain(), "displayName", name, "role", role,
                "scriptUrl", kit.apiBase() + "/libs/" + kit.sdkRelease() + "/external_api.min.js", "apiBase", kit.apiBase(), "conference", forJoin);
        if (who == Who.OBSERVER) {
            out.put("observerVisible", kit.demo());
        }
        if (kit.demo()) {
            // Nothing is scheduled ahead in demo mode: the demo meeting is made at the first join and shared by the host
            // and the guests of the session while it is valid (a new one after it expires).
            Session s = store.session(sessionId);
            Long expires = Times.parse(s.demoExpiresAt);
            boolean valid = s.meetingId != null && expires != null && expires > now() + 30_000;
            // The demo token has no ghost mode: the observer joins as a guest, visibly, with the read-only buttons.
            String demoRole = who == Who.HOST ? "host" : "guest";
            String demoName = who == Who.OBSERVER ? name + " (observer)" : name;
            MeetHour.DemoToken t;
            try {
                t = mh.demoToken(demoRole, demoName, valid ? s.meetingId : null, false, conf.meetingOptions(), ui, conf.config());
            } catch (MeetHourError e) {
                if (!"unknown_meeting".equals(e.code())) {
                    throw e;
                }
                t = mh.demoToken(demoRole, demoName, null, false, conf.meetingOptions(), ui, conf.config());
            }
            Session fresh = store.session(sessionId);
            fresh.meetingId = t.meetingId();
            fresh.passcode = t.passcode();
            fresh.demoExpiresAt = t.expiresAt();
            store.save(fresh);
            // The conference the portal issued the token for, not MEETHOUR_CONFERENCE_DOMAIN.
            String domain = t.domain().isEmpty() ? kit.domain() : t.domain();
            out.put("domain", domain);
            out.put("meetingId", t.meetingId());
            out.put("jwt", t.jwt());
            out.put("passcode", t.passcode());
            out.put("apiKey", t.apiKey() == null ? "" : t.apiKey());
            out.put("demo", true);
            out.put("expiresAt", t.expiresAt());
            out.put("joinUrl", joinUrl(domain, t.meetingId(), t.passcode(), t.jwt()));
            return out;
        }
        ensureMeeting(sessionId);
        Session s = store.session(sessionId);
        // The observer: a moderator token for the account's own e-mail, which Meet Hour hides (meeting scheduled with ghost_owner).
        boolean host = who != Who.GUEST;
        String tokenEmail = who == Who.OBSERVER ? kit.username() : email;
        String jwt = "webinar".equals(s.kind)
                ? mh.webinarToken(s.meetingId, host, name, tokenEmail, userId)
                : mh.joinToken(s.meetingId, userId, name, tokenEmail, host, ui, config);
        String passcode = s.passcode == null ? "" : s.passcode;
        out.put("meetingId", s.meetingId);
        out.put("jwt", jwt);
        out.put("passcode", passcode);
        out.put("apiKey", kit.apiKey());
        out.put("demo", false);
        out.put("expiresAt", Times.iso(endOf(s)));
        out.put("joinUrl", joinUrl(kit.domain(), s.meetingId, passcode, jwt));
        return out;
    }

    /** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
    public static String joinUrl(String domain, String meetingId, String passcode, String jwt) {
        StringBuilder q = new StringBuilder();
        if (passcode != null && !passcode.isEmpty()) {
            q.append("pcode=").append(URLEncoder.encode(passcode, StandardCharsets.UTF_8)).append('&');
        }
        q.append("mt=").append(URLEncoder.encode(jwt, StandardCharsets.UTF_8));
        return "https://" + domain + "/" + encodeURIComponent(meetingId) + "?" + q;
    }

    private static String encodeURIComponent(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20").replace("%21", "!").replace("%27", "'")
                .replace("%28", "(").replace("%29", ")").replace("%7E", "~");
    }

    // ---- Payments and orders (contract › Use case features › Payments) --------------------------------------------

    /** Products over the API: { id, name, description, price, currency, imageUrl } (a relative image made absolute with origin). */
    public List<Map<String, Object>> productList(String origin) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> p : kit.products()) {
            String image = Json.str(p.get("imageUrl") != null ? p.get("imageUrl") : p.get("image"));
            String imageUrl = image.isEmpty() || image.matches("^https?://.*") ? image : origin + "/" + image.replaceFirst("^/", "");
            Double price = Json.number(p.get("price"));
            String currency = Json.str(p.get("currency")).toUpperCase(Locale.ROOT);
            out.add(Json.of("id", Json.str(p.get("id")), "name", Json.str(p.get("name")), "description", Json.str(p.get("description")),
                    "price", price == null ? 0 : Math.round(price), "currency", currency.matches("[A-Z]{3}") ? currency : "USD", "imageUrl", imageUrl));
        }
        return out;
    }

    public Map<String, Object> products(String origin) {
        return Json.of("products", productList(origin));
    }

    /** success_url / cancel_url: returnUrl when it points back at this kit (origin = KIT_PUBLIC_URL or the request's), else the kit's own page. */
    private static String backTo(Object returnUrl, String origin, String fallback) {
        String given = Json.str(returnUrl);
        if (given.equals(origin) || given.startsWith(origin + "/") || given.startsWith(origin + "?")) {
            return given;
        }
        return origin + fallback;
    }

    /** Pay for a booking: Stripe Checkout (checkoutUrl) or, with test payments, paid at once. */
    public Map<String, Object> pay(String bookingId, String token, Map<String, Object> input, String origin) {
        Booking b = guestBooking(bookingId, token);
        if (!"booking".equals(kit.paymentMode()) || b.paymentStatus == null || "none".equals(b.paymentStatus)) {
            throw new KitError("no_payment", "This booking has nothing to pay.", 409);
        }
        if ("paid".equals(b.paymentStatus)) {
            return Json.of("booking", publicBooking(b));
        }
        if (kit.paymentProvider().equals("test")) {
            return Json.of("booking", markBookingPaid(b.id));
        }
        Session s = store.session(b.sessionId);
        Object label = Json.map(kit.useCase().get("payment")).get("label");
        String name = (label instanceof String l ? l : Json.str(kit.useCase().get("shortName"))) + ": " + s.title;
        if (name.length() > 120) {
            name = name.substring(0, 120);
        }
        String page = "/visit/" + b.id + "/waiting?t=" + URLEncoder.encode(token, StandardCharsets.UTF_8);
        Stripe.Checkout checkout = stripe.createCheckout(name, b.amount == null ? kit.price() : b.amount, b.currency == null ? kit.currency() : b.currency, 1,
                b.email, "booking_id", b.id, backTo(input.get("returnUrl"), origin, page + "&paid=1"), backTo(input.get("returnUrl"), origin, page));
        Booking fresh = store.booking(b.id);
        fresh.checkoutSessionId = checkout.id();
        store.save(fresh);
        return Json.of("booking", publicBooking(fresh), "checkoutUrl", checkout.url());
    }

    private Map<String, Object> markBookingPaid(String bookingId) {
        return store.inTransaction(() -> {
            Booking b = store.booking(bookingId);
            if (b == null) {
                return null;
            }
            if (!"paid".equals(b.paymentStatus)) {
                b.paymentStatus = "paid";
                b.paidAt = Times.now();
                b.updatedAt = b.paidAt;
                store.save(b);
            }
            return publicBooking(b);
        });
    }

    private Map<String, Object> markOrderPaid(String orderId) {
        return store.inTransaction(() -> {
            Order o = store.order(orderId);
            if (o == null) {
                return null;
            }
            if (!"paid".equals(o.status)) {
                o.status = "paid";
                o.paidAt = Times.now();
                store.save(o);
            }
            return publicOrder(o);
        });
    }

    /** Without webhooks (local development): ask Stripe whether an open Checkout Session was paid. */
    private void refreshPayment(Booking b) {
        if ("unpaid".equals(b.paymentStatus) && b.checkoutSessionId != null && kit.paymentProvider().equals("stripe")) {
            try {
                if ("paid".equals(stripe.paymentStatus(b.checkoutSessionId))) {
                    markBookingPaid(b.id);
                }
            } catch (KitError e) {
                // Stripe not reachable: the webhook or the next look marks it paid.
            }
        }
    }

    /** An order of a product (live shopping) or a gift (fundraising): test payments pay it at once, else Stripe Checkout. */
    public Map<String, Object> createOrder(Map<String, Object> input, String origin) {
        String productId = Json.str(input.get("productId"));
        Map<String, Object> product = productList(origin).stream().filter(p -> productId.equals(p.get("id"))).findFirst().orElse(null);
        if (!"products".equals(kit.paymentMode()) || product == null) {
            throw new KitError("not_found", "This product is not available.", 404);
        }
        Double q = Json.number(input.get("quantity"));
        int quantity = (int) Math.max(1, Math.min(10, q == null || q.isNaN() || q == 0 ? 1 : Math.floor(q)));
        String name = text(input.get("name"), 60);
        String email = Json.str(input.get("email")).strip().toLowerCase(Locale.ROOT);
        if (name.isEmpty()) {
            throw new KitError("invalid", "Please enter your name.", 422);
        }
        if (!EMAIL.matcher(email).matches()) {
            throw new KitError("invalid", "Please enter a valid e-mail address.", 422);
        }
        long price = ((Number) product.get("price")).longValue();
        String orderToken = Store.randomToken(32);
        Order order = new Order();
        order.id = Store.id("o");
        order.productId = productId;
        order.productName = Json.str(product.get("name"));
        order.quantity = quantity;
        order.amount = price * quantity;
        order.currency = Json.str(product.get("currency"));
        order.buyerName = name;
        order.buyerEmail = email;
        order.status = "unpaid";
        order.createdAt = Times.now();
        order.tokenHash = hash(orderToken);
        store.save(order);
        if (kit.paymentProvider().equals("test")) {
            return Json.of("order", markOrderPaid(order.id), "orderToken", orderToken);
        }
        Stripe.Checkout checkout = stripe.createCheckout(order.productName, price, order.currency, quantity, email, "order_id", order.id,
                backTo(input.get("returnUrl"), origin, "/?order=" + order.id + "&paid=1"), backTo(input.get("returnUrl"), origin, "/"));
        order.checkoutSessionId = checkout.id();
        store.save(order);
        return Json.of("order", publicOrder(order), "orderToken", orderToken, "checkoutUrl", checkout.url());
    }

    public Map<String, Object> getOrder(String orderId, String token) {
        Order o = store.order(orderId);
        if (o == null || token == null || token.isEmpty() || !same(o.tokenHash, hash(token))) {
            throw new KitError("not_found", "This order was not found.", 404);
        }
        if ("unpaid".equals(o.status) && o.checkoutSessionId != null && kit.paymentProvider().equals("stripe")) {
            try {
                if ("paid".equals(stripe.paymentStatus(o.checkoutSessionId))) {
                    return Json.of("order", markOrderPaid(o.id));
                }
            } catch (KitError e) {
                // Stripe not reachable: the webhook or the next look marks it paid.
            }
        }
        return Json.of("order", publicOrder(o));
    }

    /** Stripe webhook: checkout.session.completed and paid marks the booking or order paid. */
    public Map<String, Object> receiveStripeWebhook(byte[] raw, String signature) {
        if (!Stripe.verifySignature(raw, signature, kit.stripeWebhookSecret(), now() / 1000)) {
            throw new KitError("bad_signature", "The Stripe signature does not match.", 400);
        }
        JsonNode body = Json.tree(new String(raw, StandardCharsets.UTF_8));
        if (body == null || !body.isObject()) {
            throw new KitError("invalid", "The webhook body is not JSON.", 400);
        }
        JsonNode object = body.path("data").path("object");
        if ("checkout.session.completed".equals(body.path("type").asText()) && "paid".equals(object.path("payment_status").asText())) {
            String bookingId = object.path("metadata").path("booking_id").asText("");
            String orderId = object.path("metadata").path("order_id").asText("");
            if (!bookingId.isEmpty()) {
                markBookingPaid(bookingId);
            }
            if (!orderId.isEmpty()) {
                markOrderPaid(orderId);
            }
        }
        return Json.of("received", true);
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    /** The kit_host cookie: a hash of the host code, never the code itself. */
    public String hostCookieValue() {
        return hash(kit.hostCode() + ":meethour-kit-host");
    }

    /** The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody. */
    public boolean hostAllowed(String code, String cookie) {
        String hostCode = kit.hostCode();
        if (hostCode.isEmpty()) {
            return false;
        }
        return (code != null && same(hostCode, code)) || (cookie != null && same(hostCookieValue(), cookie));
    }

    public Map<String, Object> overview() {
        ensureSeeded();
        long n = now();
        List<Map<String, Object>> waiting = new ArrayList<>();
        for (Booking b : store.waiting()) {
            Session s = store.session(b.sessionId);
            if (s != null && endOf(s) > n - 60 * 60_000L) {
                waiting.add(Json.of("booking", publicBooking(b), "session", publicSession(s)));
            }
        }
        List<Map<String, Object>> upcoming = store.sessions().stream().filter(s -> endOf(s) > n && !"ended".equals(s.status)).limit(20)
                .map(s -> Json.of("session", publicSession(s), "bookings", store.bookingsOf(s.id).stream().map(KitService::publicBooking).toList()))
                .toList();
        List<Map<String, Object>> events = store.latestEvents(20).stream().map(KitService::publicEvent).toList();
        List<Map<String, Object>> orders = store.latestOrders(20).stream().map(KitService::publicOrder).toList();
        return Json.of("waiting", waiting, "upcoming", upcoming, "events", events, "orders", orders, "mode", kit.mode());
    }

    public Map<String, Object> createSession(Map<String, Object> input) {
        String kind = kit.sessionKind();
        Map<String, Object> sessionInfo = Json.map(kit.useCase().get("session"));
        if (!kind.equals("group") && !kind.equals("webinar")) {
            throw new KitError("invalid", "This kit books sessions from free times instead.", 422);
        }
        String title = text(input.get("title"), 120);
        Long ms = Times.parse(input.get("startsAt"));
        Double d = Json.number(input.get("durationMin"));
        Double c = Json.number(input.get("capacity"));
        int durationMin = (int) Math.max(5, Math.min(480, d == null || d == 0 || d.isNaN() ? number(sessionInfo.get("durationMin"), 60) : d));
        int capacity = (int) Math.max(1, Math.min(10000, c == null || c == 0 || c.isNaN() ? number(sessionInfo.get("capacity"), 20) : c));
        if (title.isEmpty() || ms == null || ms < now() - 60_000) {
            throw new KitError("invalid", "Enter a title and a start time in the future.", 422);
        }
        Session session = newSession(title, kind, Times.iso(ms), durationMin, capacity);
        store.save(session);
        if (!kit.demo()) {
            ensureMeeting(session.id);
        }
        return Json.of("session", publicSession(store.session(session.id)));
    }

    public Map<String, Object> admit(String bookingId) {
        return store.inTransaction(() -> {
            Booking b = store.booking(bookingId);
            if (b == null) {
                throw new KitError("not_found", "This booking was not found.", 404);
            }
            b.status = "admitted";
            b.updatedAt = Times.now();
            store.save(b);
            return Json.of("booking", publicBooking(b));
        });
    }

    /** The host joins as moderator (admits from the lobby, ends the meeting for everyone). */
    public Map<String, Object> hostJoin(String sessionId, Object name) {
        Session s = store.session(sessionId);
        if (s == null) {
            throw new KitError("not_found", "This session was not found.", 404);
        }
        String display = text(Json.truthy(name) ? Json.str(name) : Json.str(kit.useCase().get("hostLabel")), 60);
        Map<String, Object> join = meetingJoin(s.id, Who.HOST, display, null, "host");
        Session fresh = store.session(s.id);
        fresh.status = "live";
        store.save(fresh);
        return Json.of("join", join);
    }

    /** Silent observer (quality review): watch a session without being shown. */
    public Map<String, Object> observe(String sessionId, Object name) {
        if (!observerUseCase()) {
            throw new KitError("not_found", "This kit has no silent observer.", 404);
        }
        Session s = store.session(sessionId);
        if (s == null) {
            throw new KitError("not_found", "This session was not found.", 404);
        }
        String display = text(Json.truthy(name) ? Json.str(name) : "Quality reviewer", 60);
        return Json.of("join", meetingJoin(s.id, Who.OBSERVER, display, kit.username(), "observer"));
    }

    public Map<String, Object> hostContacts() {
        if (kit.demo()) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (int i = 0; i < SAMPLE_NAMES.size(); i++) {
                out.add(Json.of("id", "demo-" + (i + 1), "name", SAMPLE_NAMES.get(i), "email", emailOf(SAMPLE_NAMES.get(i))));
            }
            return Json.of("contacts", out);
        }
        return Json.of("contacts", mh.contacts());
    }

    public Map<String, Object> hostRecordings() {
        return Json.of("recordings", kit.demo() ? List.of() : mh.recordings());
    }

    // ---- Webhooks --------------------------------------------------------------------------------------------------

    /** Record a webhook from Meet Hour after checking its signature (over the raw body). */
    public Map<String, Object> receiveWebhook(byte[] raw, String signature) {
        if (!MeetHour.verifySignature(raw, signature, kit.webhookSecret())) {
            throw new KitError("bad_signature", "The webhook signature does not match.", 401);
        }
        JsonNode body = Json.tree(new String(raw, StandardCharsets.UTF_8));
        if (body == null) {
            throw new KitError("invalid", "The webhook body is not JSON.", 422);
        }
        JsonNode data = body.path("data");
        JsonNode meeting = data.hasNonNull("meeting_id") ? data.get("meeting_id") : data.get("room");
        WebhookEvent event = new WebhookEvent();
        event.id = body.hasNonNull("event_id") ? scalar(body.get("event_id")) : Store.id("e");
        event.type = body.hasNonNull("event_type") ? scalar(body.get("event_type")) : "unknown";
        event.meetingId = meeting == null || meeting.isNull() ? "" : scalar(meeting);
        event.receivedAt = Times.now();
        event.verified = true;
        event.data = data.isMissingNode() || data.isNull() ? null : data.toString();
        store.inTransaction(() -> {
            store.add(event);
            if ("join_meeting".equals(event.type) && !event.meetingId.isEmpty()) {
                store.markLive(event.meetingId);
            }
            return null;
        });
        return Json.of("ok", true);
    }

    private static String scalar(JsonNode node) {
        return node.isValueNode() ? node.asText() : node.toString();
    }

    /**
     * A signed sample event, posted to this kit's own receiver (receiverUrl: the server's own listening address), so the
     * host sees the webhook path work. When the server cannot reach itself, the same signed body is checked in-process.
     */
    public Map<String, Object> webhookTest(String receiverUrl) {
        String body = Json.write(Json.of("event_type", "test", "event_id", Store.id("e"), "timestamp", now() / 1000,
                "data", Json.of("meeting_id", "TEST", "message", "Webhook test from the kit")));
        String signature = MeetHour.sign(body, kit.webhookSecret());
        boolean delivered = false;
        try {
            Http.Response res = http.send("POST", receiverUrl, Map.of("Content-Type", "application/json", "Accept", "application/json", "X-Signature", signature), body);
            if (!res.ok()) {
                throw new KitError("webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.", 502);
            }
            delivered = true;
        } catch (IOException e) {
            // The server cannot reach itself (a proxy, a firewall): check the same signed body in-process below.
        }
        if (!delivered) {
            try {
                receiveWebhook(body.getBytes(StandardCharsets.UTF_8), signature);
            } catch (KitError e) {
                throw new KitError("webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.", 502);
            }
        }
        List<WebhookEvent> latest = store.latestEvents(1);
        return Json.of("event", latest.isEmpty() ? null : publicEvent(latest.get(0)));
    }

    /** The plan a use case needs in live mode, for 402 plan_required. */
    public String plan() {
        return Objects.toString(kit.useCase().get("plan"), "developer");
    }
}
