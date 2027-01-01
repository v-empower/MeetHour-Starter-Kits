package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Store;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/** POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it. */
class WebhookTest extends KitTestBase {

    private Res deliver(String body, String signature) {
        Map<String, String> headers = new HashMap<>();
        if (signature != null) {
            headers.put("X-Signature", signature);
        }
        return call(org.springframework.http.HttpMethod.POST, "/api/webhooks/meethour", body, headers);
    }

    private List<Store.WebhookEvent> events() {
        return store.load().events;
    }

    @Test
    void accepts_only_correctly_signed_bodies() {
        String body = Json.write(Json.of("event_type", "join_meeting", "event_id", "e1", "timestamp", 1767088800, "data", Map.of("meeting_id", "X")));
        Res bad = deliver(body, "bad");
        assertThat(bad.status()).isEqualTo(401);
        assertThat(bad.json()).containsEntry("error", "bad_signature");
        assertThat(deliver(body, null).status()).isEqualTo(401);
        assertThat(deliver(body, sign(body, "another-secret")).status()).isEqualTo(401);
        assertThat(events()).isEmpty();
        Res ok = deliver(body, sign(body, "demo-secret").toUpperCase());
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.json()).isEqualTo(Map.of("ok", true));
        Store.WebhookEvent e = events().get(0);
        assertThat(List.of(e.id, e.type, e.meetingId, e.verified)).containsExactly("e1", "join_meeting", "X", true);
        assertThat(e.data.get("meeting_id").asText()).isEqualTo("X");
    }

    @Test
    void the_signature_is_over_the_raw_body() {
        String body = "{\"event_type\":\"exit_meeting\",\"data\":{\"room\":\"R1\"}}";
        String reformatted = "{ \"event_type\": \"exit_meeting\", \"data\": { \"room\": \"R1\" } }"; // same JSON, other bytes
        assertThat(deliver(reformatted, sign(body, "demo-secret")).status()).isEqualTo(401);
        assertThat(deliver(body, sign(body, "demo-secret")).status()).isEqualTo(200);
        assertThat(events().get(0).meetingId).isEqualTo("R1");
        assertThat(events().get(0).type).isEqualTo("exit_meeting");
    }

    @Test
    void join_meeting_marks_the_matching_session_live() {
        store.change(db -> {
            Store.Session s = new Store.Session();
            s.id = "s_live";
            s.title = "T";
            s.kind = "slot";
            s.startsAt = Times.now();
            s.durationMin = 30;
            s.capacity = 1;
            s.status = "scheduled";
            s.createdAt = Times.now();
            s.meetingId = "MHR42";
            db.sessions.add(s);
        });
        String body = Json.write(Json.of("event_type", "join_meeting", "event_id", "e2", "data", Map.of("meeting_id", "MHR42")));
        assertThat(deliver(body, sign(body, "demo-secret")).status()).isEqualTo(200);
        assertThat(store.load().sessions.get(0).status).isEqualTo("live");
    }

    @Test
    void uses_meethour_webhook_secret_when_set_and_rejects_non_json() {
        env.set("MEETHOUR_WEBHOOK_SECRET", "whsec");
        String body = Json.write(Json.of("event_type", "save_meeting_recording", "data", Map.of("meeting_id", "M")));
        assertThat(deliver(body, sign(body, "demo-secret")).status()).isEqualTo(401);
        assertThat(deliver(body, sign(body, "whsec")).status()).isEqualTo(200);
        Res notJson = deliver("not json", sign("not json", "whsec"));
        assertThat(notJson.status()).isEqualTo(422);
        assertThat(notJson.json()).containsEntry("error", "invalid");
        assertThat(events().get(0).type).isEqualTo("save_meeting_recording");
        assertThat(events().get(0).id).isNotEmpty();
    }

    @Test
    void live_mode_without_a_webhook_secret_accepts_nothing() {
        liveMode();
        String body = "{\"event_type\":\"test\"}";
        assertThat(deliver(body, sign(body, "demo-secret")).status()).isEqualTo(401);
        assertThat(deliver(body, sign(body, "")).status()).isEqualTo(401);
    }

    @Test
    void keeps_the_latest_200_events() {
        for (int i = 1; i <= 205; i++) {
            String body = Json.write(Json.of("event_type", "exit_meeting", "event_id", "e" + i, "data", Map.of("meeting_id", "M")));
            assertThat(deliver(body, sign(body, "demo-secret")).status()).isEqualTo(200);
        }
        assertThat(events()).hasSize(200);
        assertThat(events().get(0).id).isEqualTo("e6");
        List<Object> latest = list(get("/api/kit/host/overview", host()).at("events"));
        assertThat(latest).hasSize(20);
        assertThat(map(latest.get(0)).get("id")).isEqualTo("e205");
    }

    @Test
    void send_a_test_webhook_signs_a_sample_event_and_posts_it_to_the_kits_own_receiver() {
        fake.on("127.0.0.1", r -> {
            // Hand the request to the kit's receiver exactly as it arrived.
            try {
                MockHttpServletResponse res = mvc.perform(MockMvcRequestBuilders.post("/api/webhooks/meethour").contentType("application/json")
                        .header("X-Signature", r.headers().get("X-Signature")).content(r.body().getBytes(StandardCharsets.UTF_8))).andReturn().getResponse();
                return new Http.Response(res.getStatus(), res.getContentAsString());
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        Res r = post("/api/kit/host/webhook-test", Map.of(), host());
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.at("event.type")).isEqualTo("test");
        assertThat(r.at("event.meetingId")).isEqualTo("TEST");
        assertThat(r.at("event.verified")).isEqualTo(true);
        KitTestBase.Sent sent = fake.last("127.0.0.1");
        // The server's own listening address, not the Host header of the request.
        assertThat(sent.url()).matches("^http://127\\.0\\.0\\.1:\\d+/api/webhooks/meethour$");
        assertThat(sent.headers().get("X-Signature")).isEqualTo(sign(sent.body(), "demo-secret"));
    }

    @Test
    void send_a_test_webhook_falls_back_to_the_receiver_when_the_server_cannot_reach_itself() {
        fake.on("127.0.0.1", r -> new java.io.IOException("refused"));
        Res r = post("/api/kit/host/webhook-test", Map.of(), host());
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.at("event.type")).isEqualTo("test");
        assertThat(events()).hasSize(1);
    }

    @Test
    void send_a_test_webhook_fails_when_the_receiver_refuses() {
        fake.on("127.0.0.1", 401, Map.of("error", "bad_signature"));
        Res r = post("/api/kit/host/webhook-test", Map.of(), host());
        assertThat(r.status()).isEqualTo(502);
        assertThat(r.json()).containsEntry("error", "webhook_failed");
    }
}
