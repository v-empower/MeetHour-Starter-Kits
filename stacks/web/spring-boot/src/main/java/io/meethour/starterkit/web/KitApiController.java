package io.meethour.starterkit.web;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitError;
import io.meethour.starterkit.kit.KitService;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The kit API (contract/kit-api.md) under /api/kit. The web pages and the mobile app both call it. JSON in and out,
 * never cached; errors are { error, message } (ApiErrors). The logic is in io.meethour.starterkit.kit.KitService.
 */
@RestController
@RequestMapping("/api/kit")
public class KitApiController {

    private static final String ID = "{id:[\\w-]+}";

    private final Kit kit;
    private final KitService service;
    private final Conference look;

    public KitApiController(Kit kit, KitService service, Conference look) {
        this.kit = kit;
        this.service = service;
        this.look = look;
    }

    /** The JSON body as a map; anything that is not a JSON object counts as {}. */
    private static Map<String, Object> body(String raw) {
        return Json.object(raw);
    }

    private static String token(String header, String query) {
        String token = header != null ? header : query;
        return token == null || token.isEmpty() ? null : token;
    }

    // ---- Public ----------------------------------------------------------------------------------------------------

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Json.of("ok", true, "mode", kit.mode(), "theme", kit.theme().get("key"), "useCase", kit.useCase().get("key"), "version", kit.catalog().get("version"));
    }

    @GetMapping("/config")
    public Map<String, Object> config(HttpServletRequest request) {
        Map<String, Object> theme = new LinkedHashMap<>(kit.theme());
        String photo = Json.str(theme.get("photo"));
        theme.put("photoUrl", photo.matches("^https?://.*") ? photo : Requests.origin(kit, request) + "/" + photo.replaceFirst("^/", ""));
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
                "payments", service.paymentsInfo());
    }

    @GetMapping("/slots")
    public Map<String, Object> slots(@RequestParam(required = false, defaultValue = "") String date) {
        return service.slots(date);
    }

    @GetMapping("/sessions")
    public Map<String, Object> sessions() {
        return service.sessions();
    }

    @PostMapping("/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createBooking(@RequestBody(required = false) String raw) {
        return service.createBooking(body(raw));
    }

    @GetMapping("/bookings/" + ID)
    public Map<String, Object> booking(@PathVariable String id, @RequestHeader(value = "X-Booking-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query) {
        return service.getBooking(id, token(header, query));
    }

    @PostMapping("/bookings/" + ID + "/checkin")
    public Map<String, Object> checkin(@PathVariable String id, @RequestHeader(value = "X-Booking-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query) {
        return service.checkin(id, token(header, query));
    }

    @PostMapping("/bookings/" + ID + "/join")
    public Map<String, Object> join(@PathVariable String id, @RequestHeader(value = "X-Booking-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query) {
        return service.join(id, token(header, query));
    }

    @PostMapping("/bookings/" + ID + "/pay")
    public Map<String, Object> pay(@PathVariable String id, @RequestHeader(value = "X-Booking-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query, @RequestBody(required = false) String raw, HttpServletRequest request) {
        return service.pay(id, token(header, query), body(raw), Requests.origin(kit, request));
    }

    @GetMapping("/products")
    public Map<String, Object> products(HttpServletRequest request) {
        return service.products(Requests.origin(kit, request));
    }

    @PostMapping("/orders")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createOrder(@RequestBody(required = false) String raw, HttpServletRequest request) {
        return service.createOrder(body(raw), Requests.origin(kit, request));
    }

    @GetMapping("/orders/" + ID)
    public Map<String, Object> order(@PathVariable String id, @RequestHeader(value = "X-Order-Token", required = false) String header,
            @RequestParam(value = "order_token", required = false) String query) {
        return service.getOrder(id, token(header, query));
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    @PostMapping("/host/login")
    public ResponseEntity<Map<String, Object>> hostLogin(@RequestBody(required = false) String raw, HttpServletRequest request) {
        Object code = body(raw).get("code");
        if (!service.hostAllowed(Json.str(code), null)) {
            throw new KitError("host_auth", "That host code is not right.", 401);
        }
        // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
        // (also behind a proxy when KIT_PUBLIC_URL is https).
        boolean secure = request.isSecure() || kit.publicUrl().startsWith("https://");
        ResponseCookie cookie = ResponseCookie.from("kit_host", service.hostCookieValue())
                .httpOnly(true).sameSite("Lax").path("/").secure(secure).maxAge(Duration.ofHours(12)).build();
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, cookie.toString()).body(Json.of("ok", true));
    }

    @PostMapping("/host/logout")
    public ResponseEntity<Map<String, Object>> hostLogout() {
        ResponseCookie cookie = ResponseCookie.from("kit_host", "").httpOnly(true).sameSite("Lax").path("/").maxAge(0).build();
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, cookie.toString()).body(Json.of("ok", true));
    }

    @GetMapping("/host/overview")
    public Map<String, Object> overview() {
        return service.overview();
    }

    @PostMapping("/host/sessions")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createSession(@RequestBody(required = false) String raw) {
        return service.createSession(body(raw));
    }

    @PostMapping("/host/bookings/" + ID + "/admit")
    public Map<String, Object> admit(@PathVariable String id) {
        return service.admit(id);
    }

    @PostMapping("/host/sessions/" + ID + "/join")
    public Map<String, Object> hostJoin(@PathVariable String id, @RequestBody(required = false) String raw) {
        return service.hostJoin(id, body(raw).get("name"));
    }

    @PostMapping("/host/sessions/" + ID + "/observe")
    public Map<String, Object> observe(@PathVariable String id, @RequestBody(required = false) String raw) {
        return service.observe(id, body(raw).get("name"));
    }

    @GetMapping("/host/contacts")
    public Map<String, Object> contacts() {
        return service.hostContacts();
    }

    @GetMapping("/host/recordings")
    public Map<String, Object> recordings() {
        return service.hostRecordings();
    }

    @PostMapping("/host/webhook-test")
    public Map<String, Object> webhookTest(HttpServletRequest request) {
        // This server's own listening address (the port it listens on, not one a proxy or Docker maps, and not the
        // request's Host header, which is user input).
        return service.webhookTest("http://127.0.0.1:" + request.getLocalPort() + "/api/webhooks/meethour");
    }

    @GetMapping("/host/conference")
    public Map<String, Object> conference() {
        Map<String, Object> conference = Json.map(kit.catalog().get("conference"));
        return Json.of("settings", look.settings(), "toolbar", conference.get("toolbar"), "configOptions", conference.get("configOptions"), "mode", kit.mode());
    }

    @PostMapping("/host/conference")
    public Map<String, Object> saveConference(@RequestBody(required = false) String raw) {
        return Json.of("settings", look.saveHostChoice(body(raw)));
    }

    @PostMapping("/host/conference/reset")
    public Map<String, Object> resetConference() {
        return Json.of("settings", look.resetHostChoice());
    }

    /** Any other /api/kit path (and method). Host paths answer 401 first when not signed in. */
    @RequestMapping("/**")
    public ResponseEntity<Map<String, Object>> notFound() {
        return ResponseEntity.status(404).body(Json.of("error", "not_found", "message", "No such kit API route."));
    }
}
