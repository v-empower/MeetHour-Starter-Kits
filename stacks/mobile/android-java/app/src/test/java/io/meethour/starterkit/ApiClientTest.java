// The kit API client (api/KitApi.java) against a fake transport: every endpoint's method, path, headers and body, the
// answers it reads, and every kind of failure (401 host_auth, 402 payment_required / plan_required, 409 not_admitted /
// too_early / full, 404, 503 demo_unavailable, no network, time-outs, answers that are not JSON).
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import io.meethour.starterkit.api.KitApi;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models;
import io.meethour.starterkit.api.Transport;
import io.meethour.starterkit.kit.Features;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class ApiClientTest {
    /** One request the fake transport was asked. */
    static final class Call {
        final String method, url, body;
        final Map<String, String> headers;

        Call(String method, String url, Map<String, String> headers, String body) {
            this.method = method;
            this.url = url;
            this.headers = headers;
            this.body = body;
        }

        JSONObject json() throws Exception {
            return new JSONObject(body);
        }
    }

    /** Answers from a table (path, without the query → status and body) and records what it was asked. */
    static final class FakeTransport implements Transport {
        final List<Call> calls = new ArrayList<>();
        final Map<String, Object[]> answers = new LinkedHashMap<>();
        IOException fail;

        FakeTransport answer(String path, int status, String body) {
            answers.put(path, new Object[] {status, body});
            return this;
        }

        @Override
        public Response send(String method, String url, Map<String, String> headers, String body, int timeoutMs) throws IOException {
            calls.add(new Call(method, url, new LinkedHashMap<>(headers), body));
            if (fail != null) throw fail;
            String path = url.replaceFirst("^https?://[^/]+", "").replaceFirst("\\?.*$", "");
            Object[] a = answers.get(path);
            if (a == null) return new Response(404, "{\"error\":\"not_found\",\"message\":\"No such kit API route.\"}");
            return new Response((Integer) a[0], (String) a[1]);
        }

        Call last() {
            return calls.get(calls.size() - 1);
        }
    }

    private FakeTransport fake;
    private KitApi api;

    @Before
    public void setUp() {
        fake = new FakeTransport();
        api = new KitApi("http://10.0.2.2:3270/", fake);
    }

    private KitApiError expectError(ThrowingRunnable r) {
        try {
            r.run();
        } catch (KitApiError e) {
            return e;
        } catch (Exception e) {
            throw new AssertionError("expected a KitApiError, got " + e, e);
        }
        fail("expected a KitApiError");
        return null;
    }

    interface ThrowingRunnable {
        void run() throws Exception;
    }

    // ---- Base URL -------------------------------------------------------------------------------------------------

    @Test
    public void apiBaseUsesTheExplicitAddressElseTheEmulatorHost() {
        assertEquals("http://192.168.1.20:3000", KitApi.resolveApiBase("http://192.168.1.20:3000/", "android", null));
        assertEquals("http://kit.example.com", KitApi.resolveApiBase("kit.example.com", "android", null));
        assertEquals("http://10.0.2.2:3000", KitApi.resolveApiBase(null, "android", null));
        assertEquals("http://10.0.2.2:3270", KitApi.resolveApiBase("", "android", 3270));
        assertEquals("http://localhost:8000", KitApi.resolveApiBase("  ", "ios", 8000));
        assertEquals("http://10.0.2.2:3000", KitApi.resolveApiBase(null, "android", 0));
        assertEquals("http://192.168.1.20:5000", KitApi.resolveApiBase("http://192.168.1.20:5000", "android", 8080));
        assertEquals("https://kit.example.com", KitApi.normaliseBase("https://kit.example.com///"));
        assertEquals("http://10.0.2.2:3270", api.baseUrl);
    }

    // ---- Public endpoints -----------------------------------------------------------------------------------------

    @Test
    public void healthAndConfig() throws Exception {
        fake.answer("/api/kit/health", 200, "{\"ok\":true,\"mode\":\"demo\",\"theme\":\"clinic\",\"useCase\":\"telehealth\",\"version\":\"1.1.0\"}");
        fake.answer("/api/kit/config", 200, "{\"mode\":\"demo\",\"appName\":\"Clinic\",\"theme\":{\"key\":\"clinic\"},\"useCase\":{\"key\":\"telehealth\"},"
            + "\"conference\":{\"domain\":\"meethour.io\"},\"hostCodeHint\":\"demo\",\"payments\":null}");
        assertEquals("demo", api.health().getString("mode"));
        assertEquals("GET", fake.last().method);
        assertEquals("application/json", fake.last().headers.get("Accept"));
        assertFalse(fake.last().headers.containsKey("Content-Type"));
        assertNull(fake.last().body);
        Models.ServerConfig c = api.config();
        assertEquals("http://10.0.2.2:3270/api/kit/config", fake.last().url);
        assertEquals("demo", c.mode);
        assertEquals("Clinic", c.appName);
        assertEquals("meethour.io", c.conferenceDomain);
        assertEquals("demo", c.hostCodeHint);
        assertTrue(c.paymentsSaid);
        assertNull(c.payments);
    }

    @Test
    public void configWithPaymentsAndFromAnOlderServer() throws Exception {
        fake.answer("/api/kit/config", 200, "{\"mode\":\"live\",\"payments\":{\"provider\":\"test\",\"mode\":\"booking\",\"price\":2500,\"currency\":\"USD\",\"label\":\"Seat\"}}");
        Models.ServerConfig c = api.config();
        assertEquals("live", c.mode);
        assertNull(c.hostCodeHint);
        assertEquals("test", c.payments.provider);
        assertEquals("booking", c.payments.mode);
        assertEquals(Integer.valueOf(2500), c.payments.price);
        assertEquals("Seat", c.payments.label);
        fake.answer("/api/kit/config", 200, "{\"mode\":\"demo\"}");
        assertFalse(api.config().paymentsSaid);
    }

    @Test
    public void slotsAndSessions() throws Exception {
        fake.answer("/api/kit/slots", 200, "{\"date\":\"2026-12-30\",\"timezone\":\"UTC\",\"slots\":[{\"startsAt\":\"2026-12-30T09:00:00Z\",\"available\":true},"
            + "{\"startsAt\":\"2026-12-30T09:30:00Z\",\"available\":false}]}");
        fake.answer("/api/kit/sessions", 200, "{\"sessions\":[{\"id\":\"s_1\",\"title\":\"Yoga\",\"kind\":\"group\",\"startsAt\":\"2026-12-30T10:00:00Z\","
            + "\"durationMin\":60,\"capacity\":20,\"seatsLeft\":3,\"status\":\"live\",\"hasMeeting\":true}]}");
        Models.Slots slots = api.slots("2026-12-30");
        assertEquals("http://10.0.2.2:3270/api/kit/slots?date=2026-12-30", fake.last().url);
        assertEquals("UTC", slots.timezone);
        assertEquals(2, slots.slots.size());
        assertTrue(slots.slots.get(0).available);
        assertFalse(slots.slots.get(1).available);
        List<Models.Session> sessions = api.sessions();
        assertEquals(1, sessions.size());
        Models.Session s = sessions.get(0);
        assertEquals("s_1", s.id);
        assertEquals(60, s.durationMin);
        assertEquals(3, s.seatsLeft);
        assertEquals("live", s.status);
        assertTrue(s.hasMeeting);
    }

    @Test
    public void bookingSendsJsonAndTheGuestTokenGoesToGuestEndpoints() throws Exception {
        fake.answer("/api/kit/bookings", 201, "{\"booking\":{\"id\":\"b_1\",\"status\":\"booked\",\"paymentStatus\":\"none\"},\"session\":{\"id\":\"s_1\"},\"guestToken\":\"tok\"}");
        fake.answer("/api/kit/bookings/b_1", 200, "{\"booking\":{\"id\":\"b_1\",\"status\":\"booked\"},\"session\":{\"id\":\"s_1\",\"title\":\"Video visit\"}}");
        fake.answer("/api/kit/bookings/b_1/checkin", 200, "{\"booking\":{\"id\":\"b_1\",\"status\":\"waiting\"}}");
        Models.Booked booked = api.book("Jordan Reyes", "jordan@example.com", "", "2026-12-30T10:00:00.000Z", null);
        assertEquals("tok", booked.guestToken);
        assertEquals("b_1", booked.booking.id);
        Call c = fake.last();
        assertEquals("POST", c.method);
        assertEquals("application/json", c.headers.get("Content-Type"));
        assertFalse(c.headers.containsKey("X-Booking-Token"));
        JSONObject body = c.json();
        assertEquals("Jordan Reyes", body.getString("name"));
        assertEquals("jordan@example.com", body.getString("email"));
        assertEquals("2026-12-30T10:00:00.000Z", body.getString("startsAt"));
        assertFalse(body.has("sessionId"));
        assertFalse(body.has("notes"));

        api.book("Sam", "sam@example.com", "Back pain", null, "s_9");
        body = fake.last().json();
        assertEquals("s_9", body.getString("sessionId"));
        assertEquals("Back pain", body.getString("notes"));
        assertFalse(body.has("startsAt"));

        Models.BookingView view = api.booking("b_1", "tok");
        assertEquals("http://10.0.2.2:3270/api/kit/bookings/b_1", fake.last().url);
        assertEquals("GET", fake.last().method);
        assertEquals("tok", fake.last().headers.get("X-Booking-Token"));
        assertFalse(fake.last().headers.containsKey("X-Host-Code"));
        assertEquals("Video visit", view.session.title);

        assertEquals("waiting", api.checkin("b_1", "tok").status);
        assertEquals("POST", fake.last().method);
        assertEquals("{}", fake.last().body);
        assertEquals("tok", fake.last().headers.get("X-Booking-Token"));
    }

    @Test
    public void encodesPathParts() throws Exception {
        expectError(() -> api.booking("b/../x y", "t"));
        assertEquals("http://10.0.2.2:3270/api/kit/bookings/b%2F..%2Fx%20y", fake.last().url);
    }

    @Test
    public void joinAnswerAndItsErrors() throws Exception {
        fake.answer("/api/kit/bookings/b_1/join", 200, "{\"join\":{\"domain\":\"meethour.io\",\"meetingId\":\"MHR1\",\"jwt\":\"eyJ\",\"passcode\":\"pc\","
            + "\"displayName\":\"Jordan\",\"role\":\"guest\",\"demo\":true,\"expiresAt\":\"2026-12-30T10:10:00Z\","
            + "\"conference\":{\"toolbar\":[\"microphone\",\"camera\"],\"config\":{\"prejoinPageEnabled\":true},\"featureFlags\":{\"recording.enabled\":false}}}}");
        fake.answer("/api/kit/bookings/b_2/join", 409, "{\"error\":\"not_admitted\",\"message\":\"Wait for the host to let you in.\"}");
        fake.answer("/api/kit/bookings/b_3/join", 409, "{\"error\":\"too_early\",\"message\":\"It is too early to join.\",\"startsAt\":\"2026-12-30T10:00:00Z\"}");
        fake.answer("/api/kit/bookings/b_4/join", 402, "{\"error\":\"payment_required\",\"message\":\"Please pay to join.\"}");
        fake.answer("/api/kit/bookings/b_5/join", 503, "{\"error\":\"demo_unavailable\",\"message\":\"Demo meetings are switched off.\"}");
        fake.answer("/api/kit/bookings/b_6/join", 402, "{\"error\":\"plan_required\",\"plan\":\"webinar\"}");

        Models.Join j = api.join("b_1", "tok");
        assertEquals("POST", fake.last().method);
        assertEquals("tok", fake.last().headers.get("X-Booking-Token"));
        assertEquals("MHR1", j.meetingId);
        assertEquals("eyJ", j.jwt);
        assertEquals("pc", j.passcode);
        assertTrue(j.demo);
        assertEquals(2, j.toolbar.size());
        assertTrue(j.config.getBoolean("prejoinPageEnabled"));
        assertFalse(j.featureFlags.getBoolean("recording.enabled"));

        KitApiError e = expectError(() -> api.join("b_2", "t"));
        assertEquals("not_admitted", e.code);
        assertEquals(409, e.status);
        assertEquals("http://10.0.2.2:3270/api/kit/bookings/b_2/join", e.url);
        assertEquals("Wait for the host to let you in.", e.getMessage());

        e = expectError(() -> api.join("b_3", "t"));
        assertEquals("too_early", e.code);
        assertEquals("2026-12-30T10:00:00Z", e.startsAt());

        e = expectError(() -> api.join("b_4", "t"));
        assertTrue(e.isPaymentRequired());
        assertFalse(e.isPlanRequired());
        assertEquals("Please pay to join.", e.userMessage());

        e = expectError(() -> api.join("b_5", "t"));
        assertTrue(e.isDemoUnavailable());
        assertFalse(e.isUnreachable());

        e = expectError(() -> api.join("b_6", "t"));
        assertTrue(e.isPlanRequired());
        assertFalse(e.isPaymentRequired());
        assertEquals("This needs the Meet Hour Webinar plan.", e.userMessage());
        assertEquals("Webinar", KitApiError.planName(e.body.opt("plan")));
    }

    @Test
    public void payWithTestPaymentsAndWithStripe() throws Exception {
        fake.answer("/api/kit/bookings/b_1/pay", 200, "{\"booking\":{\"id\":\"b_1\",\"paymentStatus\":\"paid\",\"amount\":2500,\"currency\":\"USD\"}}");
        Models.PayAnswer paid = api.pay("b_1", "tok", null);
        assertEquals("POST", fake.last().method);
        assertEquals("tok", fake.last().headers.get("X-Booking-Token"));
        assertEquals("{}", fake.last().body);
        assertEquals("paid", paid.booking.paymentStatus);
        assertEquals(Integer.valueOf(2500), paid.booking.amount);
        assertNull(paid.checkoutUrl);
        assertEquals(Features.OutcomeKind.PAID, Features.payOutcome(paid.booking.paymentStatus, paid.checkoutUrl).kind);

        fake.answer("/api/kit/bookings/b_1/pay", 200, "{\"booking\":{\"id\":\"b_1\",\"paymentStatus\":\"unpaid\"},\"checkoutUrl\":\"https://checkout.stripe.com/c/pay/cs_test_1\"}");
        Models.PayAnswer stripe = api.pay("b_1", "tok", "http://localhost:3270/visit/b_1");
        assertEquals("http://localhost:3270/visit/b_1", fake.last().json().getString("returnUrl"));
        Features.Outcome out = Features.payOutcome(stripe.booking.paymentStatus, stripe.checkoutUrl);
        assertEquals(Features.OutcomeKind.CHECKOUT, out.kind);
        assertEquals("https://checkout.stripe.com/c/pay/cs_test_1", out.url);

        fake.answer("/api/kit/bookings/b_1/pay", 409, "{\"error\":\"no_payment\",\"message\":\"Nothing to pay.\"}");
        assertEquals("no_payment", expectError(() -> api.pay("b_1", "tok", null)).code);
    }

    @Test
    public void productsAndOrders() throws Exception {
        fake.answer("/api/kit/products", 200, "{\"products\":[{\"id\":\"p_1\",\"name\":\"Linen apron\",\"description\":\"Stonewashed\",\"price\":3200,\"currency\":\"USD\",\"imageUrl\":\"\"}]}");
        fake.answer("/api/kit/orders", 201, "{\"order\":{\"id\":\"o_1\",\"productId\":\"p_1\",\"productName\":\"Linen apron\",\"quantity\":2,\"amount\":6400,"
            + "\"currency\":\"USD\",\"buyerName\":\"Jordan\",\"buyerEmail\":\"j@example.com\",\"status\":\"paid\",\"createdAt\":\"2026-12-30T10:00:00Z\",\"paidAt\":\"2026-12-30T10:00:00Z\"},"
            + "\"orderToken\":\"otok\"}");
        fake.answer("/api/kit/orders/o_1", 200, "{\"order\":{\"id\":\"o_1\",\"status\":\"paid\"}}");
        List<Models.Product> products = api.products();
        assertEquals(1, products.size());
        assertEquals(3200, products.get(0).price);
        assertEquals("Stonewashed", products.get(0).description);

        Models.OrderAnswer r = api.order("p_1", 2, "Jordan", "j@example.com", null);
        JSONObject body = fake.last().json();
        assertEquals("p_1", body.getString("productId"));
        assertEquals(2, body.getInt("quantity"));
        assertEquals("Jordan", body.getString("name"));
        assertEquals("j@example.com", body.getString("email"));
        assertFalse(body.has("returnUrl"));
        assertFalse(fake.last().headers.containsKey("X-Order-Token"));
        assertEquals("otok", r.orderToken);
        assertEquals(6400, r.order.amount);
        assertEquals(Features.OutcomeKind.PAID, Features.orderOutcome(r.order.status, r.checkoutUrl).kind);

        assertEquals("paid", api.getOrder("o_1", "otok").status);
        assertEquals("GET", fake.last().method);
        assertEquals("otok", fake.last().headers.get("X-Order-Token"));
        assertFalse(fake.last().headers.containsKey("X-Booking-Token"));

        fake.answer("/api/kit/orders", 404, "{\"error\":\"not_found\",\"message\":\"No such product.\"}");
        KitApiError e = expectError(() -> api.order("p_9", 1, "Jordan", "j@example.com", null));
        assertEquals(404, e.status);
        assertEquals("No such product.", e.getMessage());
    }

    // ---- Host endpoints -------------------------------------------------------------------------------------------

    @Test
    public void hostCallsCarryTheHostCode() throws Exception {
        fake.answer("/api/kit/host/login", 200, "{\"ok\":true}");
        fake.answer("/api/kit/host/logout", 200, "{\"ok\":true}");
        fake.answer("/api/kit/host/overview", 200, "{\"waiting\":[{\"booking\":{\"id\":\"b_9\",\"name\":\"Sam\",\"status\":\"waiting\"},\"session\":{\"id\":\"s_9\"}}],"
            + "\"upcoming\":[{\"session\":{\"id\":\"s_9\",\"hasMeeting\":true},\"bookings\":[{\"id\":\"b_9\",\"name\":\"Sam\",\"paymentStatus\":\"paid\"}]}],"
            + "\"events\":[{\"id\":\"e_1\",\"type\":\"test\",\"verified\":true}],\"orders\":[{\"id\":\"o_1\",\"status\":\"paid\",\"amount\":3200}],\"mode\":\"live\"}");
        fake.answer("/api/kit/host/bookings/b_9/admit", 200, "{\"booking\":{\"id\":\"b_9\",\"status\":\"admitted\"}}");
        fake.answer("/api/kit/host/sessions/s_9/join", 200, "{\"join\":{\"meetingId\":\"MHR9\",\"role\":\"host\",\"jwt\":\"h\"}}");
        fake.answer("/api/kit/host/sessions/s_9/observe", 200, "{\"join\":{\"meetingId\":\"MHR9\",\"role\":\"observer\",\"observerVisible\":true,"
            + "\"conference\":{\"toolbar\":[\"tileview\",\"hangup\"]}}}");
        fake.answer("/api/kit/host/sessions", 201, "{\"session\":{\"id\":\"s_10\",\"title\":\"Morning class\",\"capacity\":12}}");

        api.hostLogin("demo");
        assertEquals("demo", fake.last().json().getString("code"));
        assertFalse(fake.last().headers.containsKey("X-Host-Code"));

        Models.Overview o = api.hostOverview("demo");
        assertEquals("GET", fake.last().method);
        assertEquals("demo", fake.last().headers.get("X-Host-Code"));
        assertEquals("live", o.mode);
        assertEquals("Sam", o.waiting.get(0).booking.name);
        assertTrue(o.upcoming.get(0).session.hasMeeting);
        assertEquals("paid", o.upcoming.get(0).bookings.get(0).paymentStatus);
        assertEquals("test", o.events.get(0).type);
        assertEquals(3200, o.orders.get(0).amount);

        assertEquals("admitted", api.hostAdmit("demo", "b_9").status);
        assertEquals("POST", fake.last().method);
        assertEquals("demo", fake.last().headers.get("X-Host-Code"));

        Models.Join host = api.hostJoin("demo", "s_9", "Doctor");
        assertEquals("Doctor", fake.last().json().getString("name"));
        assertEquals("host", host.role);

        Models.Join obs = api.hostObserve("demo", "s_9", null);
        assertEquals("{}", fake.last().body);
        assertEquals("demo", fake.last().headers.get("X-Host-Code"));
        assertEquals("observer", obs.role);
        assertTrue(obs.observerVisible);

        Models.Session s = api.hostCreateSession("demo", "Morning class", "2026-12-31T09:00:00.000Z", 45, 12);
        JSONObject body = fake.last().json();
        assertEquals("Morning class", body.getString("title"));
        assertEquals(45, body.getInt("durationMin"));
        assertEquals(12, body.getInt("capacity"));
        assertEquals("2026-12-31T09:00:00.000Z", body.getString("startsAt"));
        assertEquals("s_10", s.id);

        api.hostLogout("demo");
        assertEquals("http://10.0.2.2:3270/api/kit/host/logout", fake.last().url);
    }

    @Test
    public void hostSettingsWebhooksContactsRecordings() throws Exception {
        fake.answer("/api/kit/host/conference", 200, "{\"settings\":{\"toolbar\":[\"chat\"],\"configSource\":\"kit\"},\"toolbar\":[],\"configOptions\":[],\"mode\":\"demo\"}");
        fake.answer("/api/kit/host/conference/reset", 200, "{\"settings\":{\"toolbar\":[\"microphone\"]}}");
        fake.answer("/api/kit/host/webhook-test", 200, "{\"event\":{\"id\":\"e_2\",\"type\":\"test\",\"verified\":true}}");
        fake.answer("/api/kit/host/contacts", 200, "{\"contacts\":[{\"id\":\"c_1\",\"name\":\"Ada\",\"email\":\"ada@example.com\"}]}");
        fake.answer("/api/kit/host/recordings", 200, "{\"recordings\":[{\"name\":\"Visit\",\"date\":\"2026-12-30\",\"duration\":\"00:30:00\",\"meetingId\":\"MHR1\"}]}");

        assertEquals("kit", api.hostConference("demo").getJSONObject("settings").getString("configSource"));
        assertEquals("demo", fake.last().headers.get("X-Host-Code"));
        fake.answer("/api/kit/host/conference", 200, "{\"settings\":{\"toolbar\":[\"chat\"],\"themeColors\":false}}");
        JSONObject saved = api.hostSaveConference("demo", new JSONObject("{\"toolbar\":[\"chat\"],\"themeColors\":false}"));
        assertEquals("POST", fake.last().method);
        assertFalse(fake.last().json().getBoolean("themeColors"));
        assertFalse(saved.getBoolean("themeColors"));
        assertEquals("microphone", api.hostResetConference("demo").getJSONArray("toolbar").getString(0));
        assertTrue(api.hostWebhookTest("demo").verified);
        assertEquals("ada@example.com", api.hostContacts("demo").get(0).email);
        Models.Recording rec = api.hostRecordings("demo").get(0);
        assertEquals("00:30:00", rec.duration);
        assertEquals("MHR1", rec.meetingId);
    }

    @Test
    public void wrongHostCodeIs401() {
        fake.answer("/api/kit/host/overview", 401, "{\"error\":\"host_auth\",\"message\":\"Sign in with the host code.\"}");
        KitApiError e = expectError(() -> api.hostOverview("wrong"));
        assertTrue(e.isHostAuth());
        assertEquals(401, e.status);
        assertFalse(e.isUnreachable());
        fake.answer("/api/kit/host/login", 401, "");
        e = expectError(() -> api.hostLogin("wrong"));
        assertEquals("http_401", e.code);
        assertTrue(e.isHostAuth());
        assertEquals("The kit server answered 401.", e.getMessage());
    }

    @Test
    public void fullSessionIs409() {
        fake.answer("/api/kit/bookings", 409, "{\"error\":\"full\",\"message\":\"This class is full.\"}");
        KitApiError e = expectError(() -> api.book("Sam", "sam@example.com", null, null, "s_1"));
        assertEquals("full", e.code);
        assertEquals(409, e.status);
    }

    // ---- Failures without an answer -------------------------------------------------------------------------------

    @Test
    public void unreachableServerSaysWhichUrlItTried() {
        fake.fail = new ConnectException("Connection refused");
        KitApiError e = expectError(() -> api.config());
        assertTrue(e.isUnreachable());
        assertEquals("network", e.code);
        assertEquals(0, e.status);
        assertEquals("http://10.0.2.2:3270/api/kit/config", e.url);
        assertEquals("Can't reach the kit server at http://10.0.2.2:3270.", e.getMessage());
    }

    @Test
    public void timeOut() {
        fake.fail = new SocketTimeoutException("Read timed out");
        KitApiError e = expectError(() -> api.sessions());
        assertEquals("timeout", e.code);
        assertTrue(e.isUnreachable());
        assertEquals("The kit server at http://10.0.2.2:3270 did not answer in time.", e.getMessage());
    }

    @Test
    public void notJson() {
        fake.answer("/api/kit/config", 200, "<html>Not the kit</html>");
        KitApiError e = expectError(() -> api.config());
        assertEquals("bad_response", e.code);
        assertEquals(200, e.status);
        fake.answer("/api/kit/sessions", 500, "<html>Oops</html>");
        e = expectError(() -> api.sessions());
        assertEquals("http_500", e.code);
        assertEquals("The kit server answered 500.", e.getMessage());
    }

    @Test
    public void userMessages() {
        KitApiError plan = new KitApiError("This needs the Meet Hour Webinar plan.", "plan_required", 402, "u", null);
        assertEquals("This needs the Meet Hour Webinar plan.", plan.userMessage());
        KitApiError bare = new KitApiError("The kit server answered 402.", "http_402", 402, "u", null);
        assertTrue(bare.isPaymentRequired());
        assertEquals("Please pay to join.", bare.userMessage());
        assertEquals("This needs a Meet Hour plan with this feature.",
            new KitApiError("The kit server answered 402.", "plan_required", 402, "u", null).userMessage());
        assertEquals("boom", KitApiError.messageOf(new IllegalStateException("boom")));
    }
}
