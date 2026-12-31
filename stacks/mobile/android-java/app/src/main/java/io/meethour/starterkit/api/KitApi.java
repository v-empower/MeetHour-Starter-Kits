// Kit API client (contract/kit-api.md, 1.1). The app talks to the kit's web backend only: guest calls carry the
// booking's private token (X-Booking-Token), order look-ups the order's token (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes a KitApiError with a code the screens can act on. Calls block: run them on a
// background thread (Async).
package io.meethour.starterkit.api;

import io.meethour.starterkit.api.Models.Booked;
import io.meethour.starterkit.api.Models.Booking;
import io.meethour.starterkit.api.Models.BookingView;
import io.meethour.starterkit.api.Models.Contact;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.api.Models.Order;
import io.meethour.starterkit.api.Models.OrderAnswer;
import io.meethour.starterkit.api.Models.Overview;
import io.meethour.starterkit.api.Models.PayAnswer;
import io.meethour.starterkit.api.Models.Product;
import io.meethour.starterkit.api.Models.Recording;
import io.meethour.starterkit.api.Models.ServerConfig;
import io.meethour.starterkit.api.Models.Session;
import io.meethour.starterkit.api.Models.Slots;
import io.meethour.starterkit.api.Models.WebhookEvent;
import io.meethour.starterkit.kit.Json;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.UnsupportedEncodingException;
import java.net.SocketTimeoutException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class KitApi {
    public static final int DEFAULT_TIMEOUT_MS = 15000;

    public final String baseUrl;
    private final Transport transport;
    private final int timeoutMs;

    public KitApi(String baseUrl, Transport transport) {
        this(baseUrl, transport, DEFAULT_TIMEOUT_MS);
    }

    public KitApi(String baseUrl, Transport transport, int timeoutMs) {
        this.baseUrl = normaliseBase(baseUrl);
        this.transport = transport;
        this.timeoutMs = timeoutMs;
    }

    /** Normalise a base URL: no trailing slash, http:// added when no scheme is given. */
    public static String normaliseBase(String url) {
        String trimmed = url == null ? "" : url.trim().replaceAll("/+$", "");
        if (trimmed.isEmpty()) return trimmed;
        return trimmed.matches("(?i)^https?://.*") ? trimmed : "http://" + trimmed;
    }

    /**
     * The kit API base URL: an explicit address, else the computer running the emulator (10.0.2.2) or simulator
     * (localhost) on the web stack's port (kit.config.json "apiPort": Next.js 3000, Laravel 8000 ...).
     */
    public static String resolveApiBase(String explicit, String os, Integer port) {
        if (explicit != null && !explicit.trim().isEmpty()) return normaliseBase(explicit);
        int p = port != null && port > 0 ? port : 3000;
        return "android".equals(os) ? "http://10.0.2.2:" + p : "http://localhost:" + p;
    }

    static String enc(String part) {
        try {
            return URLEncoder.encode(part == null ? "" : part, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- Requests -----------------------------------------------------------------------------------------------

    /** Which secret a call carries. */
    static final class Auth {
        final String header;
        final String value;

        Auth(String header, String value) {
            this.header = header;
            this.value = value;
        }
    }

    static Auth guest(String token) { return new Auth("X-Booking-Token", token == null ? "" : token); }
    static Auth order(String token) { return new Auth("X-Order-Token", token == null ? "" : token); }
    static Auth host(String code) { return new Auth("X-Host-Code", code == null ? "" : code); }

    /** One call: GET when body is null, else POST with the body as JSON. Answers the parsed JSON object. */
    public JSONObject request(String method, String path, JSONObject body, Auth auth) throws KitApiError {
        String url = baseUrl + path;
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "application/json");
        boolean post = "POST".equals(method);
        if (post) headers.put("Content-Type", "application/json");
        if (auth != null && auth.value != null && !auth.value.isEmpty()) headers.put(auth.header, auth.value);
        String payload = post ? (body == null ? "{}" : body.toString()) : null;

        Transport.Response res;
        try {
            res = transport.send(method, url, headers, payload, timeoutMs);
        } catch (SocketTimeoutException e) {
            throw new KitApiError("The kit server at " + baseUrl + " did not answer in time.", "timeout", 0, url, null);
        } catch (IOException | RuntimeException e) {
            throw new KitApiError("Can't reach the kit server at " + baseUrl + ".", "network", 0, url, null);
        }

        JSONObject json;
        try {
            json = res.body.trim().isEmpty() ? new JSONObject() : new JSONObject(res.body);
        } catch (JSONException e) {
            json = null;
        }
        if (res.status < 200 || res.status >= 300) {
            String code = json != null && !Json.str(json, "error").isEmpty() ? Json.str(json, "error") : "http_" + res.status;
            String message = json != null && !Json.str(json, "message").isEmpty() ? Json.str(json, "message") : "The kit server answered " + res.status + ".";
            throw new KitApiError(message, code, res.status, url, json);
        }
        if (json == null) {
            throw new KitApiError("The kit server at " + baseUrl + " did not answer with JSON. Is apiUrl pointing at the kit's web app?",
                "bad_response", res.status, url, null);
        }
        return json;
    }

    private JSONObject get(String path, Auth auth) throws KitApiError {
        return request("GET", path, null, auth);
    }

    private JSONObject post(String path, JSONObject body, Auth auth) throws KitApiError {
        return request("POST", path, body == null ? new JSONObject() : body, auth);
    }

    // ---- Public endpoints ---------------------------------------------------------------------------------------

    /** GET /health: { ok, mode, theme, useCase, version }. */
    public JSONObject health() throws KitApiError {
        return get("/api/kit/health", null);
    }

    public ServerConfig config() throws KitApiError {
        return ServerConfig.from(get("/api/kit/config", null));
    }

    /** One-to-one flows: the free times of a day (YYYY-MM-DD). */
    public Slots slots(String date) throws KitApiError {
        return new Slots(get("/api/kit/slots?date=" + enc(date), null));
    }

    /** Group and webinar flows: upcoming and live sessions, soonest first. */
    public List<Session> sessions() throws KitApiError {
        List<Session> out = new ArrayList<>();
        for (JSONObject s : Json.objects(Json.arr(get("/api/kit/sessions", null), "sessions"))) out.add(Session.from(s));
        return out;
    }

    /** POST /bookings: startsAt for one-to-one, sessionId for groups and webinars, neither for queues. */
    public Booked book(String name, String email, String notes, String startsAt, String sessionId) throws KitApiError {
        JSONObject body = Json.of("name", name, "email", email);
        if (notes != null && !notes.isEmpty()) Json.put(body, "notes", notes);
        if (startsAt != null) Json.put(body, "startsAt", startsAt);
        if (sessionId != null) Json.put(body, "sessionId", sessionId);
        return new Booked(post("/api/kit/bookings", body, null));
    }

    public BookingView booking(String bookingId, String token) throws KitApiError {
        return BookingView.from(get("/api/kit/bookings/" + enc(bookingId), guest(token)));
    }

    public Booking checkin(String bookingId, String token) throws KitApiError {
        return Booking.from(Json.objOrEmpty(post("/api/kit/bookings/" + enc(bookingId) + "/checkin", null, guest(token)), "booking"));
    }

    /** The guest's join answer, or 409 not_admitted / too_early, 402 payment_required. */
    public Join join(String bookingId, String token) throws KitApiError {
        return Join.from(Json.obj(post("/api/kit/bookings/" + enc(bookingId) + "/join", null, guest(token)), "join"));
    }

    /** Stripe: { booking, checkoutUrl } (open it in the browser); test payments: { booking } paid at once. */
    public PayAnswer pay(String bookingId, String token, String returnUrl) throws KitApiError {
        JSONObject body = returnUrl == null ? new JSONObject() : Json.of("returnUrl", returnUrl);
        return new PayAnswer(post("/api/kit/bookings/" + enc(bookingId) + "/pay", body, guest(token)));
    }

    public List<Product> products() throws KitApiError {
        List<Product> out = new ArrayList<>();
        for (JSONObject p : Json.objects(Json.arr(get("/api/kit/products", null), "products"))) out.add(Product.from(p));
        return out;
    }

    /** 201 { order, orderToken, checkoutUrl? }: keep orderToken, it is the only key to the order. */
    public OrderAnswer order(String productId, int quantity, String name, String email, String returnUrl) throws KitApiError {
        JSONObject body = Json.of("productId", productId, "quantity", quantity, "name", name, "email", email, "returnUrl", returnUrl);
        return new OrderAnswer(post("/api/kit/orders", body, null));
    }

    public Order getOrder(String orderId, String orderToken) throws KitApiError {
        return Order.from(Json.objOrEmpty(get("/api/kit/orders/" + enc(orderId), order(orderToken)), "order"));
    }

    // ---- Host endpoints (X-Host-Code) ---------------------------------------------------------------------------

    /** Checks the host code: 401 host_auth when it is wrong. */
    public void hostLogin(String code) throws KitApiError {
        post("/api/kit/host/login", Json.of("code", code), null);
    }

    public void hostLogout(String code) throws KitApiError {
        post("/api/kit/host/logout", null, host(code));
    }

    public Overview hostOverview(String code) throws KitApiError {
        return new Overview(get("/api/kit/host/overview", host(code)));
    }

    public Booking hostAdmit(String code, String bookingId) throws KitApiError {
        return Booking.from(Json.objOrEmpty(post("/api/kit/host/bookings/" + enc(bookingId) + "/admit", null, host(code)), "booking"));
    }

    /** The host's join answer (moderator). */
    public Join hostJoin(String code, String sessionId, String name) throws KitApiError {
        JSONObject body = name == null || name.isEmpty() ? new JSONObject() : Json.of("name", name);
        return Join.from(Json.obj(post("/api/kit/host/sessions/" + enc(sessionId) + "/join", body, host(code)), "join"));
    }

    /** Silent observer (use cases with observer: true, else 404): a join with role "observer". */
    public Join hostObserve(String code, String sessionId, String name) throws KitApiError {
        JSONObject body = name == null || name.isEmpty() ? new JSONObject() : Json.of("name", name);
        return Join.from(Json.obj(post("/api/kit/host/sessions/" + enc(sessionId) + "/observe", body, host(code)), "join"));
    }

    /** Groups and webinars: a new session. */
    public Session hostCreateSession(String code, String title, String startsAt, int durationMin, int capacity) throws KitApiError {
        JSONObject body = Json.of("title", title, "startsAt", startsAt, "durationMin", durationMin, "capacity", capacity);
        return Session.from(Json.objOrEmpty(post("/api/kit/host/sessions", body, host(code)), "session"));
    }

    /** Meeting settings: { settings, toolbar, configOptions, mode }. */
    public JSONObject hostConference(String code) throws KitApiError {
        return get("/api/kit/host/conference", host(code));
    }

    /** { toolbar?, config?, themeColors?, configSource? } → { settings }. */
    public JSONObject hostSaveConference(String code, JSONObject changes) throws KitApiError {
        return Json.objOrEmpty(post("/api/kit/host/conference", changes, host(code)), "settings");
    }

    public JSONObject hostResetConference(String code) throws KitApiError {
        return Json.objOrEmpty(post("/api/kit/host/conference/reset", null, host(code)), "settings");
    }

    public WebhookEvent hostWebhookTest(String code) throws KitApiError {
        return WebhookEvent.from(Json.obj(post("/api/kit/host/webhook-test", null, host(code)), "event"));
    }

    public List<Contact> hostContacts(String code) throws KitApiError {
        List<Contact> out = new ArrayList<>();
        for (JSONObject c : Json.objects(Json.arr(get("/api/kit/host/contacts", host(code)), "contacts"))) out.add(new Contact(c));
        return out;
    }

    public List<Recording> hostRecordings(String code) throws KitApiError {
        List<Recording> out = new ArrayList<>();
        for (JSONObject r : Json.objects(Json.arr(get("/api/kit/host/recordings", host(code)), "recordings"))) out.add(new Recording(r));
        return out;
    }
}
