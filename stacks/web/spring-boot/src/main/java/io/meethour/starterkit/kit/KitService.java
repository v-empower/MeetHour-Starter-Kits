package io.meethour.starterkit.kit;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;

import io.meethour.starterkit.kit.Store.Booking;
import io.meethour.starterkit.kit.Store.Db;
import io.meethour.starterkit.kit.Store.Order;
import io.meethour.starterkit.kit.Store.Session;
import io.meethour.starterkit.kit.Store.WebhookEvent;

import org.springframework.stereotype.Service;

/**
 * The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining, payments and orders,
 * the host dashboard, the silent observer and webhooks. The controllers in io.meethour.starterkit.web call these
 * methods; nothing here knows about HTTP requests.
 */
@Service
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

    private static boolean same(String a, String b) {
        return a != null && b != null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static long now() {
        return Times.nowMs();
    }

    private static long endOf(Session s) {
        return Times.ms(s.startsAt) + s.durationMin * 60_000L;
    }

    private static boolean active(Booking b) {
        return !"cancelled".equals(b.status);
    }

    private static String text(Object value, int max) {
        String s = Json.str(value).strip();
        return s.codePointCount(0, s.length()) > max ? s.substring(0, s.offsetByCodePoints(0, max)) : s;
    }

    private static Session session(Db db, String id) {
        return db.sessions.stream().filter(s -> s.id.equals(id)).findFirst().orElse(null);
    }

    private Session session(String id) {
        return session(store.load(), id);
    }

    private static String emailOf(String name) {
        return name.split(" ")[0].toLowerCase(Locale.ROOT) + "@example.com";
    }

    private boolean observerUseCase() {
        return Boolean.TRUE.equals(kit.useCase().get("observer"));
    }

    public Map<String, Object> publicSession(Session s, Db db) {
        long taken = db.bookings.stream().filter(b -> b.sessionId.equals(s.id) && active(b)).count();
        String status = "scheduled".equals(s.status) && endOf(s) < now() ? "ended" : s.status;
        return Json.of("id", s.id, "title", s.title, "kind", s.kind, "startsAt", s.startsAt, "durationMin", s.durationMin, "capacity", s.capacity,
                "seatsLeft", Math.max(0, s.capacity - taken), "status", status, "hasMeeting", s.meetingId != null && !s.meetingId.isEmpty());
    }

    /** What browsers and the mobile app see: amount and currency for paid bookings, paidAt once paid. */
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
        return Json.of("id", e.id, "type", e.type, "meetingId", e.meetingId, "receivedAt", e.receivedAt, "verified", e.verified, "data", e.data);
    }

    // ---- Sample data -----------------------------------------------------------------------------------------------

    /** Sample data for demo mode (and the first run of group / webinar kits), relative to now. */
    public void ensureSeeded() {
        if (store.load().seeded != null) {
            return;
        }
        store.change(d -> {
            if (d.seeded != null) {
                return;
            }
            Map<String, Object> u = kit.useCase();
            Map<String, Object> t = kit.theme();
            Map<String, Object> sessionInfo = Json.map(u.get("session"));
            String kind = kit.sessionKind();
            long n = now();
            String shortName = Json.str(u.get("shortName"));
            boolean paid = "booking".equals(kit.paymentMode());
            if (kit.demo()) {
                java.util.function.BiFunction<String, Integer, Session> mk = (title, minutes) -> {
                    Session s = new Session();
                    s.id = Store.id("s");
                    s.title = title;
                    s.kind = kind;
                    s.startsAt = Times.iso((long) Math.ceil((n + minutes * 60_000.0) / 300_000) * 300_000);
                    s.durationMin = Json.number(sessionInfo.get("durationMin")).intValue();
                    s.capacity = Json.number(sessionInfo.get("capacity")).intValue();
                    s.status = "scheduled";
                    s.createdAt = Times.iso(n);
                    return s;
                };
                java.util.function.Function<Object[], Booking> book = (a) -> {
                    Booking b = new Booking();
                    b.id = Store.id("b");
                    b.sessionId = ((Session) a[0]).id;
                    b.name = (String) a[1];
                    b.email = emailOf(b.name);
                    b.notes = "";
                    b.status = (String) a[2];
                    if (paid) {
                        b.paymentStatus = "paid";
                        b.amount = kit.price();
                        b.currency = kit.currency();
                        b.paidAt = Times.iso(n);
                    }
                    b.createdAt = Times.iso(n);
                    b.updatedAt = Times.iso(n);
                    b.tokenHash = hash(Store.randomToken(24));
                    return b;
                };
                if (kind.equals("group") || kind.equals("webinar")) {
                    String title = Json.str(Json.map(t.get("texts")).get("title"));
                    if (title.isEmpty()) {
                        title = shortName;
                    }
                    List<Session> sessions = List.of(mk.apply(title, 5), mk.apply(title, 24 * 60), mk.apply(title, 3 * 24 * 60));
                    d.sessions.addAll(sessions);
                    for (String name : SAMPLE_NAMES.subList(0, 3)) {
                        d.bookings.add(book.apply(new Object[] {sessions.get(0), name, "booked"}));
                    }
                } else {
                    Session visit = mk.apply(shortName, 0);
                    Session later = mk.apply(shortName, 26 * 60);
                    d.sessions.add(visit);
                    d.sessions.add(later);
                    d.bookings.add(book.apply(new Object[] {visit, SAMPLE_NAMES.get(0), Boolean.TRUE.equals(u.get("admit")) ? "waiting" : "booked"}));
                    d.bookings.add(book.apply(new Object[] {later, SAMPLE_NAMES.get(1), "booked"}));
                }
            }
            d.seeded = Times.iso(n);
        });
    }

    // ---- Public endpoints ------------------------------------------------------------------------------------------

    /** Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only. */
    public Map<String, Object> slots(String date) {
        var day = Times.date(date);
        if (day == null) {
            throw new KitError("invalid_date", "Use a date like 2026-12-30.", 422);
        }
        ensureSeeded();
        Db db = store.load();
        String tz = kit.timezone();
        int duration = Math.max(5, Json.number(Json.map(kit.useCase().get("session")).get("durationMin")).intValue());
        Set<String> taken = new HashSet<>();
        for (Session s : db.sessions) {
            if ("slot".equals(s.kind) && db.bookings.stream().anyMatch(b -> b.sessionId.equals(s.id) && active(b))) {
                taken.add(s.startsAt);
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        var weekday = day.getDayOfWeek();
        if (weekday != java.time.DayOfWeek.SATURDAY && weekday != java.time.DayOfWeek.SUNDAY) {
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
        Db db = store.load();
        List<Map<String, Object>> list = db.sessions.stream()
                .filter(s -> ("group".equals(s.kind) || "webinar".equals(s.kind)) && endOf(s) > now() && !"ended".equals(s.status))
                .sorted(Comparator.comparing((Session s) -> s.startsAt))
                .map(s -> publicSession(s, db)).toList();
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
        int durationMin = Json.number(Json.map(u.get("session")).get("durationMin")).intValue();
        String shortName = Json.str(u.get("shortName"));
        boolean paid = "booking".equals(kit.paymentMode());

        Object[] made = store.update(db -> {
            long n = now();
            Session session;
            if (kind.equals("slot")) {
                Long ms = Times.parse(input.get("startsAt"));
                String startsAt = ms == null ? "" : Times.iso(ms);
                if (startsAt.isEmpty() || ms < n || !slotOffered(startsAt)) {
                    throw new KitError("invalid_slot", "Please pick one of the free times.", 422);
                }
                boolean clash = db.sessions.stream().anyMatch(s -> "slot".equals(s.kind) && s.startsAt.equals(startsAt)
                        && db.bookings.stream().anyMatch(b -> b.sessionId.equals(s.id) && active(b)));
                if (clash) {
                    throw new KitError("taken", "Someone just booked this time. Please pick another.", 409);
                }
                session = newSession(shortName, kind, startsAt, durationMin, 1, n);
                db.sessions.add(session);
            } else if (kind.equals("queue")) {
                session = newSession(shortName, kind, Times.iso(n), durationMin, 1, n);
                db.sessions.add(session);
            } else {
                String sessionId = Json.str(input.get("sessionId"));
                session = db.sessions.stream().filter(s -> s.id.equals(sessionId) && kind.equals(s.kind)).findFirst().orElse(null);
                if (session == null || endOf(session) < n) {
                    throw new KitError("not_found", "This session is not available any more.", 404);
                }
                Session found = session;
                long taken = db.bookings.stream().filter(b -> b.sessionId.equals(found.id) && active(b)).count();
                if (taken >= session.capacity) {
                    Object full = Json.map(Json.map(u.get("copy")).get("book")).get("full");
                    throw new KitError("full", full instanceof String s ? s : "This session is full.", 409);
                }
            }
            Booking b = new Booking();
            b.id = Store.id("b");
            b.sessionId = session.id;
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
            b.updatedAt = Times.iso(n);
            b.tokenHash = hash(guestToken);
            db.bookings.add(b);
            return new Object[] {b, session};
        });
        Booking booking = (Booking) made[0];
        Session session = (Session) made[1];

        if (!kit.demo()) {
            if (kind.equals("webinar")) {
                ensureMeeting(session.id);
                Session s = session(session.id);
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
        Db db = store.load();
        return Json.of("booking", publicBooking(booking), "session", publicSession(session(db, session.id), db), "guestToken", guestToken);
    }

    private static Session newSession(String title, String kind, String startsAt, int durationMin, int capacity, long n) {
        Session s = new Session();
        s.id = Store.id("s");
        s.title = title;
        s.kind = kind;
        s.startsAt = startsAt;
        s.durationMin = durationMin;
        s.capacity = capacity;
        s.status = "scheduled";
        s.createdAt = Times.iso(n);
        return s;
    }

    private boolean slotOffered(String startsAt) {
        String local = Times.local(Times.ms(startsAt), kit.timezone()).toLocalDate().toString();
        return Json.list(slots(local).get("slots")).stream().anyMatch(s -> startsAt.equals(Json.map(s).get("startsAt")));
    }

    private static Booking guestBooking(Db db, String bookingId, String token) {
        Booking b = db.bookings.stream().filter(x -> x.id.equals(bookingId)).findFirst().orElse(null);
        if (b == null || token == null || token.isEmpty() || !same(b.tokenHash, hash(token))) {
            throw new KitError("not_found", "This booking was not found.", 404);
        }
        return b;
    }

    public Map<String, Object> getBooking(String bookingId, String token) {
        Booking b = guestBooking(store.load(), bookingId, token);
        refreshPayment(b);
        Db db = store.load();
        Booking fresh = guestBooking(db, bookingId, token);
        return Json.of("booking", publicBooking(fresh), "session", publicSession(session(db, fresh.sessionId), db));
    }

    public Map<String, Object> checkin(String bookingId, String token) {
        return store.update(db -> {
            Booking b = guestBooking(db, bookingId, token);
            if ("booked".equals(b.status)) {
                b.status = "waiting";
                b.updatedAt = Times.now();
            }
            return Json.of("booking", publicBooking(b));
        });
    }

    public Map<String, Object> join(String bookingId, String token) {
        Db db = store.load();
        Booking b = guestBooking(db, bookingId, token);
        Session s = session(db, b.sessionId);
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
        if (!admit && !kit.demo()) {
            if (now() < Times.ms(s.startsAt) - kit.joinEarlyMinutes() * 60_000L) {
                throw new KitError("too_early", "It is too early to join.", 409, Map.of("startsAt", s.startsAt));
            }
            if (now() > endOf(s)) {
                throw new KitError("ended", "This session has ended.", 409);
            }
        }
        Map<String, Object> joinInfo = meetingJoin(s.id, Who.GUEST, b.name, b.email, "guest-" + b.id);
        store.change(d -> d.bookings.stream().filter(x -> x.id.equals(b.id)).forEach(x -> {
            x.status = "joined";
            x.updatedAt = Times.now();
        }));
        return Json.of("join", joinInfo);
    }

    /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
    private void ensureMeeting(String sessionId) {
        Session s = session(sessionId);
        if (s.meetingId != null && !s.meetingId.isEmpty()) {
            return;
        }
        String passcode = Store.randomToken(6).replaceAll("[^A-Za-z0-9]", "x");
        passcode = passcode.substring(0, Math.min(8, passcode.length()));
        MeetHour.Created created = "webinar".equals(s.kind)
                ? mh.scheduleWebinar(s.title, Times.ms(s.startsAt), s.durationMin)
                : mh.scheduleMeeting(s.title, Times.ms(s.startsAt), s.durationMin, passcode, look.settings().meetingOptions(), observerUseCase());
        String code = created.passcode().isEmpty() ? passcode : created.passcode();
        store.change(db -> {
            Session x = session(db, sessionId);
            x.meetingId = created.meetingId();
            x.passcode = code;
        });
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
        String displayName = name;
        String role = switch (who) {
            case HOST -> "host";
            case OBSERVER -> "observer";
            default -> "guest";
        };
        Map<String, Object> out = Json.of("domain", kit.domain(), "displayName", displayName, "role", role,
                "scriptUrl", kit.apiBase() + "/libs/" + kit.sdkRelease() + "/external_api.min.js", "apiBase", kit.apiBase(), "conference", forJoin);
        if (who == Who.OBSERVER) {
            out.put("observerVisible", kit.demo());
        }
        if (kit.demo()) {
            Session s = session(sessionId);
            boolean valid = s.meetingId != null && s.demoExpiresAt != null && Times.parse(s.demoExpiresAt) != null
                    && Times.parse(s.demoExpiresAt) > now() + 30_000;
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
            MeetHour.DemoToken token = t;
            store.change(db -> {
                Session x = session(db, sessionId);
                x.meetingId = token.meetingId();
                x.passcode = token.passcode();
                x.demoExpiresAt = token.expiresAt();
            });
            String domain = token.domain().isEmpty() ? kit.domain() : token.domain();
            out.put("domain", domain);
            out.put("meetingId", token.meetingId());
            out.put("jwt", token.jwt());
            out.put("passcode", token.passcode());
            out.put("apiKey", token.apiKey() == null ? "" : token.apiKey());
            out.put("demo", true);
            out.put("expiresAt", token.expiresAt());
            out.put("joinUrl", joinUrl(domain, token.meetingId(), token.passcode(), token.jwt()));
            return out;
        }
        ensureMeeting(sessionId);
        Session s = session(sessionId);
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

    /** config.payments: provider, mode, price, currency, label; null when the use case takes no payments. */
    public Map<String, Object> paymentsInfo() {
        return kit.payments();
    }

    /** Products over the API: { id, name, description, price, currency, imageUrl }. */
    public Map<String, Object> products(String origin) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> p : kit.products()) {
            String image = Json.str(p.get("image"));
            String imageUrl = image.isEmpty() || image.matches("^https?://.*") ? image : origin + "/" + image.replaceFirst("^/", "");
            Double price = Json.number(p.get("price"));
            out.add(Json.of("id", Json.str(p.get("id")), "name", Json.str(p.get("name")), "description", Json.str(p.get("description")),
                    "price", price == null ? 0 : Math.round(price), "currency", Json.str(p.get("currency")).isEmpty() ? "USD" : Json.str(p.get("currency")).toUpperCase(Locale.ROOT),
                    "imageUrl", imageUrl));
        }
        return Json.of("products", out);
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
        Db db = store.load();
        Booking b = guestBooking(db, bookingId, token);
        if (!"booking".equals(kit.paymentMode()) || "none".equals(b.paymentStatus) || b.paymentStatus == null) {
            throw new KitError("no_payment", "This booking has nothing to pay.", 409);
        }
        if ("paid".equals(b.paymentStatus)) {
            return Json.of("booking", publicBooking(b));
        }
        if (kit.paymentProvider().equals("test")) {
            return Json.of("booking", markBookingPaid(b.id));
        }
        Session s = session(db, b.sessionId);
        Object label = Json.map(kit.useCase().get("payment")).get("label");
        String name = (label instanceof String l ? l : Json.str(kit.useCase().get("shortName"))) + ": " + s.title;
        if (name.length() > 120) {
            name = name.substring(0, 120);
        }
        String page = "/visit/" + b.id + "/waiting?t=" + URLEncoder.encode(token, StandardCharsets.UTF_8);
        Stripe.Checkout checkout = stripe.createCheckout(name, b.amount == null ? kit.price() : b.amount, b.currency == null ? kit.currency() : b.currency, 1,
                b.email, "booking_id", b.id, backTo(input.get("returnUrl"), origin, page + "&paid=1"), backTo(input.get("returnUrl"), origin, page));
        Map<String, Object> booking = store.update(d -> {
            Booking x = guestBooking(d, bookingId, token);
            x.checkoutSessionId = checkout.id();
            return publicBooking(x);
        });
        return Json.of("booking", booking, "checkoutUrl", checkout.url());
    }

    private Map<String, Object> markBookingPaid(String bookingId) {
        return store.update(db -> {
            Booking b = db.bookings.stream().filter(x -> x.id.equals(bookingId)).findFirst().orElse(null);
            if (b == null) {
                return null;
            }
            if (!"paid".equals(b.paymentStatus)) {
                b.paymentStatus = "paid";
                b.paidAt = Times.now();
                b.updatedAt = b.paidAt;
            }
            return publicBooking(b);
        });
    }

    private Map<String, Object> markOrderPaid(String orderId) {
        return store.update(db -> {
            Order o = db.orders.stream().filter(x -> x.id.equals(orderId)).findFirst().orElse(null);
            if (o == null) {
                return null;
            }
            if (!"paid".equals(o.status)) {
                o.status = "paid";
                o.paidAt = Times.now();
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
        Map<String, Object> product = Json.list(products(origin).get("products")).stream().map(Json::map)
                .filter(p -> productId.equals(p.get("id"))).findFirst().orElse(null);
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
        order.paidAt = null;
        order.tokenHash = hash(orderToken);
        store.change(db -> {
            db.orders.add(order);
            if (db.orders.size() > 500) {
                db.orders = new ArrayList<>(db.orders.subList(db.orders.size() - 500, db.orders.size()));
            }
        });
        if (kit.paymentProvider().equals("test")) {
            return Json.of("order", markOrderPaid(order.id), "orderToken", orderToken);
        }
        Stripe.Checkout checkout = stripe.createCheckout(order.productName, price, order.currency, quantity, email, "order_id", order.id,
                backTo(input.get("returnUrl"), origin, "/?order=" + order.id + "&paid=1"), backTo(input.get("returnUrl"), origin, "/"));
        Map<String, Object> saved = store.update(db -> {
            Order o = db.orders.stream().filter(x -> x.id.equals(order.id)).findFirst().orElseThrow();
            o.checkoutSessionId = checkout.id();
            return publicOrder(o);
        });
        return Json.of("order", saved, "orderToken", orderToken, "checkoutUrl", checkout.url());
    }

    public Map<String, Object> getOrder(String orderId, String token) {
        Order o = store.load().orders.stream().filter(x -> x.id.equals(orderId)).findFirst().orElse(null);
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
        Db db = store.load();
        long n = now();
        List<Map<String, Object>> waiting = new ArrayList<>();
        for (Booking b : db.bookings) {
            Session s = session(db, b.sessionId);
            if (active(b) && s != null && "waiting".equals(b.status) && endOf(s) > n - 60 * 60_000L) {
                waiting.add(Json.of("booking", publicBooking(b), "session", publicSession(s, db)));
            }
        }
        List<Map<String, Object>> upcoming = db.sessions.stream().filter(s -> endOf(s) > n && !"ended".equals(s.status))
                .sorted(Comparator.comparing((Session s) -> s.startsAt)).limit(20)
                .map(s -> Json.of("session", publicSession(s, db),
                        "bookings", db.bookings.stream().filter(b -> b.sessionId.equals(s.id) && active(b)).map(KitService::publicBooking).toList()))
                .toList();
        List<Map<String, Object>> events = new ArrayList<>(db.events.subList(Math.max(0, db.events.size() - 20), db.events.size()).stream().map(KitService::publicEvent).toList());
        Collections.reverse(events);
        List<Map<String, Object>> orders = new ArrayList<>(db.orders.subList(Math.max(0, db.orders.size() - 20), db.orders.size()).stream().map(KitService::publicOrder).toList());
        Collections.reverse(orders);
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
        int durationMin = (int) Math.max(5, Math.min(480, d == null || d == 0 || d.isNaN() ? Json.number(sessionInfo.get("durationMin")) : d));
        int capacity = (int) Math.max(1, Math.min(10000, c == null || c == 0 || c.isNaN() ? Json.number(sessionInfo.get("capacity")) : c));
        if (title.isEmpty() || ms == null || ms < now() - 60_000) {
            throw new KitError("invalid", "Enter a title and a start time in the future.", 422);
        }
        Session session = newSession(title, kind, Times.iso(ms), durationMin, capacity, now());
        store.change(db -> db.sessions.add(session));
        if (!kit.demo()) {
            ensureMeeting(session.id);
        }
        Db db = store.load();
        return Json.of("session", publicSession(session(db, session.id), db));
    }

    public Map<String, Object> admit(String bookingId) {
        return store.update(db -> {
            Booking b = db.bookings.stream().filter(x -> x.id.equals(bookingId)).findFirst().orElse(null);
            if (b == null) {
                throw new KitError("not_found", "This booking was not found.", 404);
            }
            b.status = "admitted";
            b.updatedAt = Times.now();
            return Json.of("booking", publicBooking(b));
        });
    }

    public Map<String, Object> hostJoin(String sessionId, Object name) {
        Session s = session(sessionId);
        if (s == null) {
            throw new KitError("not_found", "This session was not found.", 404);
        }
        String display = text(Json.truthy(name) ? Json.str(name) : Json.str(kit.useCase().get("hostLabel")), 60);
        Map<String, Object> join = meetingJoin(s.id, Who.HOST, display, null, "host");
        store.change(db -> session(db, s.id).status = "live");
        return Json.of("join", join);
    }

    /** Silent observer (quality review): watch a session without being shown. */
    public Map<String, Object> observe(String sessionId, Object name) {
        if (!observerUseCase()) {
            throw new KitError("not_found", "This kit has no silent observer.", 404);
        }
        Session s = session(sessionId);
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
        event.data = data.isMissingNode() || data.isNull() ? null : data;
        store.change(db -> {
            db.events.add(event);
            if (db.events.size() > 200) {
                db.events = new ArrayList<>(db.events.subList(db.events.size() - 200, db.events.size()));
            }
            if ("join_meeting".equals(event.type) && !event.meetingId.isEmpty()) {
                db.sessions.stream().filter(s -> event.meetingId.equals(s.meetingId)).forEach(s -> s.status = "live");
            }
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
        List<WebhookEvent> events = store.load().events;
        return Json.of("event", events.isEmpty() ? null : publicEvent(events.get(events.size() - 1)));
    }

    /** The plan a use case needs in live mode, for 402 plan_required. */
    public String plan() {
        return Objects.toString(kit.useCase().get("plan"), "developer");
    }
}
