package io.meethour.starterkit.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import io.meethour.starterkit.App;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitError;
import io.meethour.starterkit.kit.KitService;
import io.meethour.starterkit.kit.MeetHourError;

/**
 * The kit API (contract/kit-api.md 1.1) under /api/kit, and the webhook receivers /api/webhooks/meethour and
 * /api/webhooks/stripe. The web pages and the mobile app both call it. JSON in and out, never cached; errors are
 * { error, message }. Host routes need the host code (the kit_host cookie or X-Host-Code). The logic is in
 * io.meethour.starterkit.kit.KitService.
 */
public class ApiServlet extends HttpServlet {

    private static final Logger LOG = Logger.getLogger(ApiServlet.class.getName());
    private static final String ID = "([A-Za-z0-9_-]+)";
    private static final String HOST_COOKIE = "kit_host";

    /** One request: the path's id, the JSON body, headers and the kit's public address. */
    private static final class Call {
        final HttpServletRequest req;
        final HttpServletResponse res;
        final Matcher path;
        private byte[] raw;

        Call(HttpServletRequest req, HttpServletResponse res, Matcher path) {
            this.req = req;
            this.res = res;
            this.path = path;
        }

        String id() {
            return path.group(1);
        }

        byte[] raw() throws IOException {
            if (raw == null) {
                raw = req.getInputStream().readAllBytes();
            }
            return raw;
        }

        /** The JSON body as a map; anything that is not a JSON object counts as {}. */
        Map<String, Object> body() throws IOException {
            return Json.object(new String(raw(), StandardCharsets.UTF_8));
        }

        String header(String name) {
            String v = req.getHeader(name);
            return v == null || v.isEmpty() ? null : v;
        }

        String query(String name) {
            String v = req.getParameter(name);
            return v == null ? "" : v;
        }

        /** The guest's private booking token: X-Booking-Token (or ?token=). */
        String bookingToken() {
            String token = header("X-Booking-Token");
            return token != null ? token : req.getParameter("token") == null || req.getParameter("token").isEmpty() ? null : req.getParameter("token");
        }
    }

    @FunctionalInterface
    private interface Handler {
        Object handle(Call call) throws IOException;
    }

    private record Route(String method, Pattern path, Handler handler) {}

    /** An answer with another status than 200. */
    private record Reply(int status, Object body) {}

    private final transient App app;
    private final transient Kit kit;
    private final transient KitService service;
    private final transient List<Route> routes = new ArrayList<>();

    public ApiServlet(App app) {
        this.app = app;
        this.kit = app.kit;
        this.service = app.service;

        // ---- Public ----------------------------------------------------------------------------------------------
        get("/api/kit/health", c -> Json.of("ok", true, "mode", kit.mode(), "theme", kit.theme().get("key"), "useCase", kit.useCase().get("key"),
                "version", kit.catalog().get("version")));
        get("/api/kit/config", this::config);
        get("/api/kit/slots", c -> service.slots(c.query("date")));
        get("/api/kit/sessions", c -> service.sessions());
        post("/api/kit/bookings", c -> new Reply(201, service.createBooking(c.body())));
        get("/api/kit/bookings/" + ID, c -> service.getBooking(c.id(), c.bookingToken()));
        post("/api/kit/bookings/" + ID + "/checkin", c -> service.checkin(c.id(), c.bookingToken()));
        post("/api/kit/bookings/" + ID + "/join", c -> service.join(c.id(), c.bookingToken()));
        post("/api/kit/bookings/" + ID + "/pay", c -> service.pay(c.id(), c.bookingToken(), c.body(), Pages.origin(kit, c.req)));
        get("/api/kit/products", c -> service.products(Pages.origin(kit, c.req)));
        post("/api/kit/orders", c -> new Reply(201, service.createOrder(c.body(), Pages.origin(kit, c.req))));
        get("/api/kit/orders/" + ID, c -> service.getOrder(c.id(), c.header("X-Order-Token") != null ? c.header("X-Order-Token") : c.query("order_token")));

        // ---- Host (signed in: see service()) ---------------------------------------------------------------------
        post("/api/kit/host/login", this::hostLogin);
        post("/api/kit/host/logout", c -> {
            c.res.addCookie(hostCookie("", 0, false));
            return Json.of("ok", true);
        });
        get("/api/kit/host/overview", c -> service.overview());
        post("/api/kit/host/sessions", c -> new Reply(201, service.createSession(c.body())));
        post("/api/kit/host/bookings/" + ID + "/admit", c -> service.admit(c.id()));
        post("/api/kit/host/sessions/" + ID + "/join", c -> service.hostJoin(c.id(), c.body().get("name")));
        post("/api/kit/host/sessions/" + ID + "/observe", c -> service.observe(c.id(), c.body().get("name")));
        get("/api/kit/host/contacts", c -> service.hostContacts());
        get("/api/kit/host/recordings", c -> service.hostRecordings());
        // This server's own listening address (not a port Docker or a proxy maps, and not the Host header, which is user input).
        post("/api/kit/host/webhook-test", c -> service.webhookTest("http://127.0.0.1:" + c.req.getLocalPort() + "/api/webhooks/meethour"));
        get("/api/kit/host/conference", c -> {
            Map<String, Object> conference = Json.map(kit.catalog().get("conference"));
            return Json.of("settings", app.look.settings(), "toolbar", conference.get("toolbar"), "configOptions", conference.get("configOptions"),
                    "mode", kit.mode());
        });
        post("/api/kit/host/conference", c -> Json.of("settings", app.look.saveHostChoice(c.body())));
        post("/api/kit/host/conference/reset", c -> Json.of("settings", app.look.resetHostChoice()));

        // ---- Webhooks: the signature is checked over the raw body before anything is stored ---------------------
        post("/api/webhooks/meethour", c -> service.receiveWebhook(c.raw(), c.header("X-Signature")));
        post("/api/webhooks/stripe", c -> service.receiveStripeWebhook(c.raw(), c.header("Stripe-Signature")));
    }

    private void get(String path, Handler handler) {
        routes.add(new Route("GET", Pattern.compile("^" + path + "$"), handler));
    }

    private void post(String path, Handler handler) {
        routes.add(new Route("POST", Pattern.compile("^" + path + "$"), handler));
    }

    @Override
    protected void service(HttpServletRequest req, HttpServletResponse res) throws IOException {
        String path = req.getServletPath() + (req.getPathInfo() == null ? "" : req.getPathInfo());
        res.setHeader("Cache-Control", "no-store");
        try {
            if (path.startsWith("/api/kit/host/") && !path.equals("/api/kit/host/login") && !path.equals("/api/kit/host/logout") && !signedIn(req)) {
                throw new KitError("host_auth", "Sign in with the host code.", 401);
            }
            for (Route route : routes) {
                Matcher m = route.path().matcher(path);
                if (route.method().equals(req.getMethod()) && m.matches()) {
                    Object out = route.handler().handle(new Call(req, res, m));
                    if (out instanceof Reply r) {
                        write(res, r.status(), r.body());
                    } else {
                        write(res, 200, out);
                    }
                    return;
                }
            }
            write(res, 404, Json.of("error", "not_found", "message", "No such kit API route."));
        } catch (KitError e) {
            Map<String, Object> body = Json.of("error", e.code(), "message", e.getMessage());
            body.putAll(e.extra());
            write(res, e.status(), body);
        } catch (MeetHourError e) {
            meetHourError(res, e);
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Request failed: " + req.getMethod() + " " + path, e);
            write(res, 500, Json.of("error", "server", "message", "Something went wrong. Please try again."));
        }
    }

    /**
     * Meet Hour refused or could not be reached: 402 plan_required for a missing plan feature (live mode), 503
     * demo_unavailable in demo mode (the pages then explain how to use your own account), 502 meethour in live mode.
     */
    private void meetHourError(HttpServletResponse res, MeetHourError e) throws IOException {
        // One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        LOG.warning("Meet Hour: " + e.getMessage() + " (status " + e.status() + ", code " + e.code() + ")");
        if (e.planMissing() && !kit.demo()) {
            String plan = service.plan();
            String name = plan.isEmpty() ? plan : plan.substring(0, 1).toUpperCase(Locale.ROOT) + plan.substring(1);
            write(res, 402, Json.of("error", "plan_required", "plan", plan, "message", "This needs the Meet Hour " + name + " plan."));
        } else if (kit.demo()) {
            write(res, 503, Json.of("error", "demo_unavailable", "message", e.getMessage(), "code", e.code()));
        } else {
            write(res, 502, Json.of("error", "meethour", "message", e.getMessage(), "code", e.code()));
        }
    }

    private static void write(HttpServletResponse res, int status, Object body) throws IOException {
        res.setStatus(status);
        res.setContentType("application/json;charset=UTF-8");
        res.getWriter().write(Json.write(body));
    }

    // ---- Public ------------------------------------------------------------------------------------------------------

    private Object config(Call c) {
        Map<String, Object> theme = new LinkedHashMap<>(kit.theme());
        String photo = Json.str(theme.get("photo"));
        theme.put("photoUrl", photo.matches("^https?://.*") ? photo : Pages.origin(kit, c.req) + "/" + photo.replaceFirst("^/+", ""));
        boolean mine = "my-brand".equals(theme.get("key"));
        return Json.of(
                "mode", kit.mode(),
                "appName", kit.appName(),
                "theme", theme,
                "useCase", kit.useCase(),
                // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
                "brand", mine ? Json.of("name", theme.get("name"), "logo", theme.get("logo"), "colors", theme.get("colors")) : null,
                "conference", Json.of("domain", kit.domain()),
                "hostCodeHint", kit.demo() ? kit.hostCode() : null,
                "timezone", kit.timezone(),
                // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
                "payments", kit.payments());
    }

    // ---- Host --------------------------------------------------------------------------------------------------------

    /** The kit_host cookie (web, set by POST /api/kit/host/login) or X-Host-Code (mobile). */
    private boolean signedIn(HttpServletRequest req) {
        String cookie = null;
        if (req.getCookies() != null) {
            for (Cookie c : req.getCookies()) {
                if (HOST_COOKIE.equals(c.getName())) {
                    cookie = c.getValue();
                }
            }
        }
        return service.hostAllowed(req.getHeader("X-Host-Code"), cookie);
    }

    private Object hostLogin(Call c) throws IOException {
        Object code = c.body().get("code");
        if (!service.hostAllowed(Json.str(code), null)) {
            throw new KitError("host_auth", "That host code is not right.", 401);
        }
        // Secure on HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
        boolean secure = c.req.isSecure() || kit.publicUrl().startsWith("https://");
        c.res.addCookie(hostCookie(service.hostCookieValue(), 12 * 60 * 60, secure));
        return Json.of("ok", true);
    }

    /** httpOnly, SameSite=Lax; the value is a hash of the host code, never the code itself. */
    private static Cookie hostCookie(String value, int maxAge, boolean secure) {
        Cookie cookie = new Cookie(HOST_COOKIE, value);
        cookie.setPath("/");
        cookie.setHttpOnly(true);
        cookie.setSecure(secure);
        cookie.setMaxAge(maxAge);
        cookie.setAttribute("SameSite", "Lax");
        return cookie;
    }
}
