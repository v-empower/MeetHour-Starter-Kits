package io.meethour.starterkit;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitEnv;
import io.meethour.starterkit.kit.KitService;
import io.meethour.starterkit.kit.MeetHour;
import io.meethour.starterkit.kit.Store;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import jakarta.servlet.http.Cookie;

/**
 * Every test starts in demo mode with the clinic theme and the telehealth use case, an empty store and no real HTTP
 * (Meet Hour and Stripe answers are faked per test; any other request fails).
 */
@SpringBootTest
@AutoConfigureMockMvc
public abstract class KitTestBase {

    private static final List<String> KEYS = List.of("MEETHOUR_CLIENT_ID", "MEETHOUR_CLIENT_SECRET", "MEETHOUR_USERNAME", "MEETHOUR_PASSWORD",
            "MEETHOUR_API_KEY", "MEETHOUR_WEBHOOK_SECRET", "MEETHOUR_CONFERENCE_DOMAIN", "MEETHOUR_SDK_RELEASE", "HOST_ACCESS_CODE", "KIT_THEME",
            "KIT_USE_CASE", "KIT_APP_NAME", "KIT_BRAND_NAME", "KIT_BRAND_PRIMARY", "KIT_BRAND_ACCENT", "KIT_BRAND_LOGO_URL", "KIT_JOIN_EARLY_MINUTES",
            "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_API_BASE", "KIT_PRICE", "KIT_CURRENCY");

    @Autowired protected MockMvc mvc;
    @Autowired protected KitEnv env;
    @Autowired protected Kit kit;
    @Autowired protected KitService service;
    @Autowired protected Conference look;
    @Autowired protected MeetHour meethour;
    @Autowired protected Store store;
    @Autowired protected Http http;

    @TempDir protected Path tmp;

    protected final FakeHttp fake = new FakeHttp();

    @BeforeEach
    void kitSetUp() throws IOException {
        env.clear();
        KEYS.forEach(k -> env.set(k, ""));
        env.set("KIT_STORE_PATH", tmp.resolve("kit-store.json").toString());
        env.set("KIT_PUBLIC_URL", "http://kit.test");
        env.set("KIT_TIMEZONE", "UTC");
        env.set("MEETHOUR_API_BASE", "https://api.meethour.test");
        env.set("MEETHOUR_DEMO_TOKEN_URL", "https://api.meethour.test/api/v1.2/starter-kits/demo/token");
        writeKitConfig(Map.of("theme", "clinic", "useCase", "telehealth"));
        http.use(fake);
        meethour.forgetToken();
        Times.reset();
    }

    @AfterEach
    void kitTearDown() {
        env.clear();
        http.use(null);
        kit.configPath(Path.of("kit.config.json"));
        Times.reset();
    }

    /** Write the kit's kit.config.json (theme, useCase, brand, conference, products ...). */
    protected void writeKitConfig(Map<String, ?> config) throws IOException {
        Path path = tmp.resolve("kit.config." + System.nanoTime() + ".json");
        Files.writeString(path, Json.write(config));
        kit.configPath(path);
    }

    protected void useCase(String key) {
        env.set("KIT_USE_CASE", key);
    }

    protected void theme(String key) {
        env.set("KIT_THEME", key);
    }

    protected void liveMode() {
        env.set("MEETHOUR_CLIENT_ID", "id");
        env.set("MEETHOUR_CLIENT_SECRET", "s");
        env.set("MEETHOUR_USERNAME", "owner@example.com");
        env.set("MEETHOUR_PASSWORD", "p");
        env.set("MEETHOUR_API_KEY", "live-api-key");
        env.set("HOST_ACCESS_CODE", "live-code");
    }

    protected Map<String, String> host() {
        return Map.of("X-Host-Code", kit.hostCode());
    }

    // ---- HTTP against the app ------------------------------------------------------------------------------------

    public record Res(int status, Map<String, Object> json, String text, MockHttpServletResponse raw) {
        public Object at(String path) {
            Object cur = json;
            for (String part : path.split("\\.")) {
                if (cur instanceof Map<?, ?> m) {
                    cur = m.get(part);
                } else if (cur instanceof List<?> l) {
                    cur = l.get(Integer.parseInt(part));
                } else {
                    return null;
                }
            }
            return cur;
        }
    }

    protected Res call(HttpMethod method, String path, Object body, Map<String, String> headers, Cookie... cookies) {
        try {
            MockHttpServletRequestBuilder req = MockMvcRequestBuilders.request(method, path).accept("application/json");
            if (body != null) {
                req.contentType("application/json").content(body instanceof String s ? s : Json.write(body));
            }
            headers.forEach(req::header);
            if (cookies.length > 0) {
                req.cookie(cookies);
            }
            MockHttpServletResponse res = mvc.perform(req).andReturn().getResponse();
            String text = res.getContentAsString(StandardCharsets.UTF_8);
            return new Res(res.getStatus(), Json.object(text), text, res);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    protected Res get(String path) {
        return call(HttpMethod.GET, path, null, Map.of());
    }

    protected Res get(String path, Map<String, String> headers) {
        return call(HttpMethod.GET, path, null, headers);
    }

    protected Res post(String path, Object body) {
        return call(HttpMethod.POST, path, body, Map.of());
    }

    protected Res post(String path, Object body, Map<String, String> headers) {
        return call(HttpMethod.POST, path, body, headers);
    }

    protected Res page(String path) {
        try {
            MockHttpServletResponse res = mvc.perform(MockMvcRequestBuilders.get(path).accept("text/html")).andReturn().getResponse();
            return new Res(res.getStatus(), Map.of(), res.getContentAsString(StandardCharsets.UTF_8), res);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- Dates -----------------------------------------------------------------------------------------------------

    /** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD. */
    protected String nextWeekday() {
        LocalDate d = Instant.ofEpochMilli(Times.nowMs()).atZone(ZoneOffset.UTC).toLocalDate().plusDays(1);
        while (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) {
            d = d.plusDays(1);
        }
        return d.toString();
    }

    @SuppressWarnings("unchecked")
    protected String firstFreeSlot() {
        for (Object s : (List<Object>) service.slots(nextWeekday()).get("slots")) {
            Map<String, Object> slot = (Map<String, Object>) s;
            if (Boolean.TRUE.equals(slot.get("available"))) {
                return (String) slot.get("startsAt");
            }
        }
        throw new IllegalStateException("no free slot");
    }

    @SuppressWarnings("unchecked")
    protected static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    protected static List<Object> list(Object value) {
        return (List<Object>) value;
    }

    // ---- Fake outgoing HTTP ----------------------------------------------------------------------------------------

    public record Sent(String method, String url, Map<String, String> headers, String body) {
        public Map<String, Object> json() {
            return Json.object(body);
        }
    }

    /** Answers outgoing requests by URL part (the longest one the URL contains); records every request. */
    public static class FakeHttp implements Http.Transport {
        public final List<Sent> sent = new ArrayList<>();
        private final Map<String, Function<Sent, Object>> routes = new LinkedHashMap<>();

        /** answer: an Http.Response, a Map (200 JSON), or an IOException to throw. */
        public FakeHttp on(String urlPart, Function<Sent, Object> answer) {
            routes.put(urlPart, answer);
            return this;
        }

        public FakeHttp on(String urlPart, int status, Object json) {
            return on(urlPart, r -> new Http.Response(status, json instanceof String s ? s : Json.write(json)));
        }

        @Override
        public synchronized Http.Response send(String method, String url, Map<String, String> headers, String body) throws IOException {
            Sent s = new Sent(method, url, headers, body);
            sent.add(s);
            // The longest matching URL part wins (a route for one Checkout Session over the route that creates them).
            var match = routes.entrySet().stream().filter(r -> url.contains(r.getKey()))
                    .max(java.util.Comparator.comparingInt(r -> r.getKey().length()));
            if (match.isPresent()) {
                Object answer = match.get().getValue().apply(s);
                if (answer instanceof IOException e) {
                    throw e;
                }
                if (answer instanceof Http.Response r) {
                    return r;
                }
                return new Http.Response(200, Json.write(answer));
            }
            throw new IOException("Unexpected request in a test: " + method + " " + url);
        }

        /** The last request to a URL containing part, or null. */
        public Sent last(String part) {
            for (int i = sent.size() - 1; i >= 0; i--) {
                if (sent.get(i).url().contains(part)) {
                    return sent.get(i);
                }
            }
            return null;
        }

        public long count(String part) {
            return sent.stream().filter(s -> s.url().contains(part)).count();
        }
    }

    /** The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry. */
    protected void fakeDemo() {
        fake.on("starter-kits/demo/token", r -> {
            Map<String, Object> body = r.json();
            return Json.of("success", true, "meeting_id", body.getOrDefault("meeting_id", "MH26123099"), "passcode", "pass1234", "jwt", "jwt-" + body.get("role"),
                    "domain", "meethour.io", "api_key", "key", "starts_at", Times.now(), "expires_at", Times.iso(Times.nowMs() + 10 * 60_000));
        });
    }

    /** Meet Hour API answers for live mode. */
    protected void fakeLive() {
        fake.on("/oauth/token", 200, Map.of("access_token", "at", "expires_in", 3600));
        fake.on("/meeting/schedulemeeting", 200, Map.of("success", true, "data", Map.of("meeting_id", "MHR1", "passcode", "pw")));
        fake.on("/getjwt", 200, Map.of("success", true, "jwt", "live-jwt"));
    }

    protected static String sign(String body, String secret) {
        return MeetHour.sign(body, secret);
    }
}
