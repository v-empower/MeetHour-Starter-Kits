package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;

/** One test per kit API route: status, JSON shape (contract/kit-api.md) and no caching. */
class KitApiRoutesTest extends KitTestBase {

    private Map<String, Object> book() {
        Res r = post("/api/kit/bookings", Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", firstFreeSlot()));
        assertThat(r.status()).isEqualTo(201);
        return r.json();
    }

    private String start(int days) {
        return Instant.ofEpochMilli(Times.nowMs()).plus(days, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS).toString();
    }

    @Test
    void get_health() {
        Res r = get("/api/kit/health");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.raw().getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(r.json()).isEqualTo(Json.of("ok", true, "mode", "demo", "theme", "clinic", "useCase", "telehealth", "version", kit.catalog().get("version")));
    }

    @Test
    void get_config() {
        Res r = get("/api/kit/config");
        assertThat(r.json()).containsEntry("mode", "demo").containsEntry("appName", "Clinic").containsEntry("hostCodeHint", "demo").containsEntry("brand", null)
                .containsEntry("timezone", "UTC").containsEntry("payments", null);
        assertThat(r.at("theme.key")).isEqualTo("clinic");
        assertThat(r.at("theme.photoUrl")).isEqualTo("http://kit.test/themes/clinic.jpg");
        assertThat(r.at("useCase.key")).isEqualTo("telehealth");
        assertThat(r.at("conference")).isEqualTo(Map.of("domain", "meethour.io"));
        assertThat(map(r.at("theme.colors"))).containsKeys("primary", "primary_hover", "dark", "accent");
        assertThat(map(r.at("theme.texts"))).containsKeys("title", "features", "videofeatures");
        assertThat(map(r.at("useCase"))).containsKeys("flow", "copy", "session", "conference");
        env.set("KIT_PUBLIC_URL", "");
        assertThat(get("/api/kit/config").at("theme.photoUrl")).isEqualTo("http://localhost/themes/clinic.jpg");
    }

    @Test
    void get_slots() {
        String date = nextWeekday();
        Res r = get("/api/kit/slots?date=" + date);
        assertThat(r.json()).containsEntry("date", date).containsEntry("timezone", "UTC");
        assertThat(list(r.at("slots"))).hasSize(16);
        assertThat(map(list(r.at("slots")).get(0))).containsOnlyKeys("startsAt", "available");
        Res bad = get("/api/kit/slots");
        assertThat(bad.status()).isEqualTo(422);
        assertThat(bad.json()).isEqualTo(Map.of("error", "invalid_date", "message", "Use a date like 2026-12-30."));
    }

    @Test
    void get_sessions() {
        useCase("classroom");
        Res r = get("/api/kit/sessions");
        assertThat(list(r.at("sessions"))).hasSize(3);
        assertThat(map(list(r.at("sessions")).get(0))).containsOnlyKeys("id", "title", "kind", "startsAt", "durationMin", "capacity", "seatsLeft", "status", "hasMeeting")
                .containsEntry("kind", "group");
    }

    @Test
    void get_sessions_is_empty_for_one_to_one_kits() {
        assertThat(get("/api/kit/sessions").json()).isEqualTo(Map.of("sessions", List.of())); // they book free times
    }

    @Test
    void post_bookings() {
        Map<String, Object> r = book();
        assertThat(List.copyOf(r.keySet())).containsExactly("booking", "session", "guestToken");
        assertThat(List.copyOf(map(r.get("booking")).keySet())).containsExactly("id", "sessionId", "name", "email", "notes", "status", "paymentStatus",
                "createdAt", "updatedAt");
        assertThat(map(r.get("session"))).containsEntry("kind", "slot").containsEntry("seatsLeft", 0).containsEntry("hasMeeting", false);
        assertThat((String) r.get("guestToken")).matches("^[A-Za-z0-9_-]{43,}$");
        Res noName = post("/api/kit/bookings", Json.of("name", "", "email", "x@y.z"));
        assertThat(noName.status()).isEqualTo(422);
        assertThat(noName.json()).isEqualTo(Map.of("error", "invalid", "message", "Please enter your name."));
        Res notJson = post("/api/kit/bookings", "not json");
        assertThat(notJson.status()).isEqualTo(422);
        assertThat(notJson.json()).containsEntry("error", "invalid");
    }

    @Test
    void get_booking() {
        Map<String, Object> r = book();
        String id = (String) map(r.get("booking")).get("id");
        String token = (String) r.get("guestToken");
        Res ok = get("/api/kit/bookings/" + id, Map.of("X-Booking-Token", token));
        assertThat(ok.at("booking.id")).isEqualTo(id);
        assertThat(ok.at("session.id")).isEqualTo(map(r.get("session")).get("id"));
        assertThat(map(ok.at("booking"))).doesNotContainKey("tokenHash");
        assertThat(get("/api/kit/bookings/" + id + "?token=" + token).status()).isEqualTo(200);
        Res missing = get("/api/kit/bookings/" + id);
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.json()).containsEntry("error", "not_found");
        assertThat(get("/api/kit/bookings/b_missing", Map.of("X-Booking-Token", token)).status()).isEqualTo(404);
    }

    @Test
    void post_booking_checkin() {
        Map<String, Object> r = book();
        String id = (String) map(r.get("booking")).get("id");
        assertThat(post("/api/kit/bookings/" + id + "/checkin", null, Map.of("X-Booking-Token", (String) r.get("guestToken"))).at("booking.status")).isEqualTo("waiting");
        assertThat(post("/api/kit/bookings/" + id + "/checkin", null, Map.of("X-Booking-Token", "x")).status()).isEqualTo(404);
    }

    @Test
    void post_booking_join() {
        fakeDemo();
        Map<String, Object> r = book();
        String id = (String) map(r.get("booking")).get("id");
        Map<String, String> token = Map.of("X-Booking-Token", (String) r.get("guestToken"));
        Res early = post("/api/kit/bookings/" + id + "/join", null, token);
        assertThat(early.status()).isEqualTo(409);
        assertThat(early.json()).containsEntry("error", "not_admitted");
        service.admit(id);
        Map<String, Object> join = map(post("/api/kit/bookings/" + id + "/join", null, token).at("join"));
        assertThat(join).containsKeys("domain", "meetingId", "jwt", "passcode", "apiKey", "displayName", "role", "demo", "expiresAt", "scriptUrl", "apiBase",
                "conference", "joinUrl");
        assertThat(List.copyOf(map(join.get("conference")).keySet())).containsExactly("toolbar", "config", "featureFlags");
        assertThat(map(map(join.get("conference")).get("featureFlags"))).containsKey("prejoinpage.enabled").doesNotContainKey("chat.enabled");
        assertThat(map(map(join.get("conference")).get("config"))).containsKey("prejoinPageEnabled");
    }

    @Test
    void post_host_login_and_logout() {
        assertThat(post("/api/kit/host/login", Map.of("code", "demo")).raw().getHeader("Set-Cookie")).startsWith("kit_host=");
        assertThat(post("/api/kit/host/logout", null).json()).isEqualTo(Map.of("ok", true));
    }

    @Test
    void get_host_overview() {
        Res r = get("/api/kit/host/overview", host());
        assertThat(r.json()).containsEntry("mode", "demo");
        assertThat(list(r.at("waiting"))).hasSize(1);
        assertThat(list(r.at("upcoming"))).hasSize(2);
        assertThat(list(r.at("events"))).isEmpty();
        assertThat(list(r.at("orders"))).isEmpty();
        assertThat(map(r.at("waiting.0"))).containsOnlyKeys("booking", "session");
        assertThat(map(r.at("upcoming.0"))).containsOnlyKeys("session", "bookings");
        assertThat(map(r.at("upcoming.0.bookings.0"))).containsKeys("id", "name");
    }

    @Test
    void post_host_sessions() {
        Res oneToOne = post("/api/kit/host/sessions", Json.of("title", "Extra", "startsAt", start(2)), host());
        assertThat(oneToOne.status()).isEqualTo(422);
        assertThat(oneToOne.json()).isEqualTo(Map.of("error", "invalid", "message", "This kit books sessions from free times instead."));
        useCase("classroom");
        Res created = post("/api/kit/host/sessions", Json.of("title", "Algebra", "startsAt", start(2), "durationMin", 2, "capacity", 99999), host());
        assertThat(created.status()).isEqualTo(201);
        assertThat(map(created.at("session"))).containsEntry("title", "Algebra").containsEntry("durationMin", 5).containsEntry("capacity", 10000).containsEntry("kind", "group");
        assertThat(post("/api/kit/host/sessions", Json.of("title", "Algebra", "startsAt", Instant.ofEpochMilli(Times.nowMs() - 3600_000).toString()), host()).status())
                .isEqualTo(422);
        Res defaults = post("/api/kit/host/sessions", Json.of("title", "Defaults", "startsAt", start(2)), host());
        assertThat(map(defaults.at("session"))).containsEntry("durationMin", 45).containsEntry("capacity", 30);
    }

    @Test
    void post_host_booking_admit() {
        String waiting = (String) get("/api/kit/host/overview", host()).at("waiting.0.booking.id");
        assertThat(post("/api/kit/host/bookings/" + waiting + "/admit", null, host()).at("booking.status")).isEqualTo("admitted");
        assertThat(post("/api/kit/host/bookings/b_nope/admit", null, host()).status()).isEqualTo(404);
    }

    @Test
    void post_host_session_join() {
        fakeDemo();
        String session = (String) get("/api/kit/host/overview", host()).at("upcoming.0.session.id");
        Res r = post("/api/kit/host/sessions/" + session + "/join", Map.of("name", "Dr. Ada"), host());
        assertThat(r.at("join.role")).isEqualTo("host");
        assertThat(r.at("join.displayName")).isEqualTo("Dr. Ada");
        assertThat(r.at("join.demo")).isEqualTo(true);
        assertThat(fake.last("demo/token").json().get("role")).isEqualTo("host");
        Res missing = post("/api/kit/host/sessions/s_nope/join", Map.of(), host());
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.json()).containsEntry("error", "not_found");
    }

    @Test
    void get_host_contacts() {
        Res r = get("/api/kit/host/contacts", host());
        assertThat(list(r.at("contacts"))).hasSize(6);
        assertThat(r.at("contacts.0")).isEqualTo(Map.of("id", "demo-1", "name", "Jordan Reyes", "email", "jordan@example.com"));
        assertThat(r.at("contacts.4.email")).isEqualTo("mateo@example.com");
    }

    @Test
    void get_host_recordings() {
        assertThat(get("/api/kit/host/recordings", host()).json()).isEqualTo(Map.of("recordings", List.of()));
    }

    @Test
    void unknown_routes_answer_404_json() {
        Map<String, Object> notFound = Map.of("error", "not_found", "message", "No such kit API route.");
        assertThat(get("/api/kit/nope").json()).isEqualTo(notFound);
        assertThat(get("/api/kit/nope").status()).isEqualTo(404);
        assertThat(get("/api/kit/bookings").status()).isEqualTo(404);
        assertThat(post("/api/kit/health", null).status()).isEqualTo(404);
        assertThat(get("/api/kit/host/nope", host()).json()).isEqualTo(notFound);
        assertThat(call(HttpMethod.GET, "/api/webhooks/meethour", null, Map.of()).status()).isEqualTo(404);
        assertThat(get("/api/other").json()).isEqualTo(notFound);
    }
}
