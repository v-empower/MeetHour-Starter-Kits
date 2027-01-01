package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import io.meethour.starterkit.kit.KitService;

import jakarta.servlet.http.Cookie;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpMethod;

/** Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }. */
class HostAuthTest extends KitTestBase {

    @ParameterizedTest
    @CsvSource({
        "GET, /api/kit/host/overview", "POST, /api/kit/host/sessions", "POST, /api/kit/host/bookings/b_x/admit",
        "POST, /api/kit/host/sessions/s_x/join", "POST, /api/kit/host/sessions/s_x/observe", "GET, /api/kit/host/contacts",
        "GET, /api/kit/host/recordings", "POST, /api/kit/host/webhook-test", "GET, /api/kit/host/conference", "POST, /api/kit/host/conference",
        "POST, /api/kit/host/conference/reset", "GET, /api/kit/host/unknown"})
    void host_routes_answer_401_without_the_host_code(String method, String uri) {
        HttpMethod m = HttpMethod.valueOf(method);
        Res none = call(m, uri, null, Map.of());
        assertThat(none.status()).isEqualTo(401);
        assertThat(none.json()).isEqualTo(Map.of("error", "host_auth", "message", "Sign in with the host code."));
        assertThat(call(m, uri, null, Map.of("X-Host-Code", "wrong")).status()).isEqualTo(401);
        assertThat(call(m, uri, null, Map.of(), new Cookie("kit_host", "forged")).status()).isEqualTo(401);
    }

    @Test
    void login_sets_an_http_only_same_site_lax_cookie_with_the_hash_of_the_code() {
        Res wrong = post("/api/kit/host/login", Map.of("code", "nope"));
        assertThat(wrong.status()).isEqualTo(401);
        assertThat(wrong.json()).containsEntry("error", "host_auth").containsEntry("message", "That host code is not right.");
        Res ok = post("/api/kit/host/login", Map.of("code", "demo"));
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.json()).isEqualTo(Map.of("ok", true));
        String setCookie = ok.raw().getHeader("Set-Cookie");
        String value = KitService.hash("demo:meethour-kit-host");
        assertThat(setCookie).startsWith("kit_host=" + value + ";").contains("Path=/").contains("HttpOnly").contains("SameSite=Lax")
                .contains("Max-Age=43200").doesNotContain("Secure");
        assertThat(value).isEqualTo(service.hostCookieValue());
        Res overview = call(HttpMethod.GET, "/api/kit/host/overview", null, Map.of(), new Cookie("kit_host", value));
        assertThat(overview.status()).isEqualTo(200);
        assertThat(overview.json()).containsKeys("waiting", "upcoming", "events", "orders", "mode");
    }

    @Test
    void the_cookie_is_secure_when_the_kit_runs_on_https() {
        env.set("KIT_PUBLIC_URL", "https://kit.example.com");
        assertThat(post("/api/kit/host/login", Map.of("code", "demo")).raw().getHeader("Set-Cookie")).contains("Secure");
    }

    @Test
    void mobile_apps_send_x_host_code() {
        assertThat(get("/api/kit/host/overview", Map.of("X-Host-Code", "demo")).status()).isEqualTo(200);
        env.set("HOST_ACCESS_CODE", "clinic-2026");
        assertThat(get("/api/kit/host/overview", Map.of("X-Host-Code", "demo")).status()).isEqualTo(401);
        assertThat(get("/api/kit/host/overview", Map.of("X-Host-Code", "clinic-2026")).status()).isEqualTo(200);
        // The old code's cookie no longer works.
        assertThat(call(HttpMethod.GET, "/api/kit/host/overview", null, Map.of(), new Cookie("kit_host", KitService.hash("demo:meethour-kit-host"))).status()).isEqualTo(401);
    }

    @Test
    void logout_clears_the_cookie() {
        Res r = post("/api/kit/host/logout", null);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.json()).isEqualTo(Map.of("ok", true));
        assertThat(r.raw().getHeader("Set-Cookie")).startsWith("kit_host=;").contains("Max-Age=0").contains("Path=/");
    }

    @Test
    void the_host_code_is_required_in_live_mode() {
        liveMode();
        env.set("HOST_ACCESS_CODE", "");
        assertThat(post("/api/kit/host/login", Map.of("code", "")).status()).isEqualTo(401);
        assertThat(post("/api/kit/host/login", Map.of("code", "demo")).status()).isEqualTo(401);
        assertThat(get("/api/kit/host/overview", Map.of("X-Host-Code", "")).status()).isEqualTo(401);
        Res config = get("/api/kit/config");
        assertThat(config.json()).containsEntry("hostCodeHint", null).containsEntry("mode", "live");
    }

    @Test
    void the_host_page_renders_for_a_signed_in_host() {
        Res page = page("/host?tab=settings");
        assertThat(page.status()).isEqualTo(200);
        assertThat(page.text()).contains("id=\"host\"");
    }
}
