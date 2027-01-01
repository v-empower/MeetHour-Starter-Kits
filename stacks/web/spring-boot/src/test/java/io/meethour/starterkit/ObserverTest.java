package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Json;

import org.junit.jupiter.api.Test;

/** The silent observer (quality review): ghost toolbar, ghost_owner scheduling and the owner's token in live mode; visible in demo mode. */
class ObserverTest extends KitTestBase {

    private String firstSession() {
        return (String) map(map(list(service.overview().get("upcoming")).get(0)).get("session")).get("id");
    }

    @Test
    void use_cases_without_an_observer_answer_404() {
        Res r = post("/api/kit/host/sessions/" + firstSession() + "/observe", Map.of(), host());
        assertThat(r.status()).isEqualTo(404);
        assertThat(r.json()).containsEntry("error", "not_found");
    }

    @Test
    void demo_observers_join_as_a_visible_guest_with_the_ghost_toolbar() {
        useCase("quality-review");
        fakeDemo();
        assertThat(post("/api/kit/host/sessions/s_nope/observe", Map.of(), host()).status()).isEqualTo(404);
        Res r = post("/api/kit/host/sessions/" + firstSession() + "/observe", Map.of(), host());
        assertThat(r.status()).isEqualTo(200);
        Map<String, Object> join = map(r.at("join"));
        assertThat(join).containsEntry("role", "observer").containsEntry("observerVisible", true).containsEntry("displayName", "Quality reviewer")
                .containsEntry("demo", true);
        assertThat(map(join.get("conference")).get("toolbar")).isEqualTo(Conference.GHOST_TOOLBAR);
        assertThat(map(map(join.get("conference")).get("featureFlags"))).containsEntry("recording.enabled", false).doesNotContainKey("chat.enabled");
        Map<String, Object> sent = fake.last("demo/token").json();
        assertThat(sent.get("role")).isEqualTo("guest");
        assertThat(sent.get("name")).isEqualTo("Quality reviewer (observer)");
        assertThat(map(sent.get("ui_config")).get("TOOLBAR_BUTTONS")).isEqualTo(Conference.GHOST_TOOLBAR);
        assertThat(map(sent.get("ui_config")).get("applyMeetingSettings")).isEqualTo("true");
        // Observing does not start the session.
        assertThat(store.load().sessions.stream().noneMatch(s -> "live".equals(s.status))).isTrue();
    }

    @Test
    void live_meetings_of_observer_use_cases_are_scheduled_with_ghost_owner_and_the_observer_gets_the_owners_token() {
        useCase("quality-review");
        liveMode();
        fakeLive();
        Map<String, Object> r = service.createBooking(Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", firstFreeSlot()));
        assertThat(fake.last("schedulemeeting").json()).containsEntry("ghost_owner", 1).doesNotContainKey("attend");
        String sessionId = (String) map(r.get("booking")).get("sessionId");
        Res observe = post("/api/kit/host/sessions/" + sessionId + "/observe", Map.of("name", "QA lead"), host());
        assertThat(observe.status()).isEqualTo(200);
        assertThat(observe.at("join.role")).isEqualTo("observer");
        assertThat(observe.at("join.observerVisible")).isEqualTo(false);
        assertThat(observe.at("join.displayName")).isEqualTo("QA lead");
        assertThat(observe.at("join.jwt")).isEqualTo("live-jwt");
        assertThat(observe.at("join.conference.toolbar")).isEqualTo(Conference.GHOST_TOOLBAR);
        Map<String, Object> jwt = fake.last("getjwt").json();
        assertThat(jwt).containsEntry("meeting_id", "MHR1").containsEntry("app_user_id", "observer").containsEntry("app_user_name", "QA lead")
                .containsEntry("app_user_email", "owner@example.com").containsEntry("role", "moderator").containsEntry("is_host", 1).doesNotContainKey("contact_id");
        assertThat(map(jwt.get("ui_config")).get("TOOLBAR_BUTTONS")).isEqualTo(List.copyOf(Conference.GHOST_TOOLBAR));
    }

    @Test
    void other_use_cases_schedule_without_ghost_owner() {
        useCase("booking");
        liveMode();
        fakeLive();
        service.createBooking(Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", firstFreeSlot()));
        assertThat(fake.last("schedulemeeting").json()).doesNotContainKey("ghost_owner");
    }
}
