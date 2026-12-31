package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.MeetHour;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls). */
class LiveModeTest extends KitTestBase {

    @BeforeEach
    void live() {
        liveMode();
    }

    @Test
    void schedules_the_meeting_with_the_use_case_options_and_sends_ui_config_to_generate_jwt() {
        fakeLive();
        Map<String, Object> booking = map(service.createBooking(Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", firstFreeSlot())).get("booking"));
        Map<String, Object> schedule = fake.last("schedulemeeting").json();
        assertThat(schedule.get("options")).isEqualTo(map(kit.useCase().get("conference")).get("meeting_options"));
        assertThat((String) schedule.get("meeting_date")).matches("^\\d{2}-\\d{2}-\\d{4}$");
        assertThat((String) schedule.get("meeting_time")).matches("^\\d{2}:\\d{2}$");
        assertThat(schedule.get("meeting_meridiem")).isIn("AM", "PM");
        assertThat(schedule.get("timezone")).isEqualTo("UTC");
        assertThat(schedule.get("duration_hr")).isEqualTo(0);
        assertThat(schedule.get("duration_min")).isEqualTo(30);
        assertThat(schedule.get("is_show_portal")).isEqualTo(0);
        assertThat(schedule.get("send_calendar_invite")).isEqualTo(0);
        assertThat(schedule.get("meeting_name")).isEqualTo("Telehealth");
        assertThat((String) schedule.get("passcode")).matches("^[A-Za-z0-9]{8}$");
        assertThat(schedule).doesNotContainKeys("attend", "ghost_owner", "contact_id");

        Map<String, Object> host = map(service.hostJoin((String) booking.get("sessionId"), null).get("join"));
        assertThat(host.get("jwt")).isEqualTo("live-jwt");
        assertThat(host.get("meetingId")).isEqualTo("MHR1");
        assertThat(host.get("passcode")).isEqualTo("pw");
        assertThat(host.get("joinUrl")).isEqualTo("https://meethour.io/MHR1?pcode=pw&mt=live-jwt");
        Map<String, Object> jwt = fake.last("getjwt").json();
        assertThat(jwt.get("meeting_id")).isEqualTo("MHR1");
        assertThat(jwt.get("is_host")).isEqualTo(1);
        assertThat(jwt.get("app_user_id")).isEqualTo("host");
        assertThat(jwt.get("app_user_name")).isEqualTo("Clinician");
        assertThat(jwt.get("app_user_email")).isEqualTo("");
        assertThat(jwt.get("role")).isEqualTo("moderator");
        assertThat(jwt).doesNotContainKey("contact_id");
        assertThat(map(jwt.get("ui_config")).get("TOOLBAR_BUTTONS")).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
        assertThat(jwt).doesNotContainKey("config"); // the account's Config Settings apply
        assertThat(map(jwt.get("ui_config")).get("applyMeetingSettings")).isEqualTo("true");
        assertThat(fake.last("getjwt").headers().get("Authorization")).isEqualTo("Bearer at");
    }

    @Test
    void sends_config_to_generate_jwt_when_the_host_picks_the_kits_config_settings() {
        fakeLive();
        look.saveHostChoice(Json.of("configSource", "kit", "config", Json.of("customResolution", "1080")));
        Map<String, Object> r = service.createBooking(Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", firstFreeSlot()));
        String id = (String) map(r.get("booking")).get("id");
        service.admit(id);
        service.join(id, (String) r.get("guestToken"));
        Map<String, Object> jwt = fake.last("getjwt").json();
        assertThat(map(jwt.get("config")).get("customResolution")).isEqualTo("1080");
        assertThat(jwt.get("is_host")).isEqualTo(0);
        assertThat(jwt.get("app_user_id")).isEqualTo("guest-" + id);
        assertThat(jwt.get("app_user_email")).isEqualTo("jordan@example.com");
        assertThat(jwt.get("role")).isEqualTo("participant");
    }

    @Test
    void people_join_as_app_users_with_no_contact_and_guests_cannot_ask_for_moderator() {
        fakeLive();
        Map<String, Object> r = service.createBooking(Json.of("name", "Priya Nair", "email", "priya@example.com", "startsAt", firstFreeSlot()));
        String id = (String) map(r.get("booking")).get("id");
        service.admit(id);
        // A guest asking the API for the host role or another id gets neither: both come from the booking.
        Res res = post("/api/kit/bookings/" + id + "/join", Json.of("role", "host", "userId", "host", "is_host", 1), Map.of("X-Booking-Token", (String) r.get("guestToken")));
        assertThat(res.status()).isEqualTo(200);
        Map<String, Object> jwt = fake.last("getjwt").json();
        assertThat(jwt.get("is_host")).isEqualTo(0);
        assertThat(jwt.get("role")).isEqualTo("participant");
        assertThat(jwt.get("app_user_id")).isEqualTo("guest-" + id);
        assertThat(fake.last("schedulemeeting").json()).doesNotContainKey("attend");
        assertThat(fake.count("addcontact")).isZero();
    }

    @Test
    void keeps_the_access_token_until_it_expires_and_sends_the_sdk_login_body() {
        fakeLive();
        meethour.accessToken();
        meethour.accessToken();
        assertThat(fake.count("oauth/token")).isEqualTo(1);
        // Built by the Meet Hour Java SDK (LoginType), exactly the contract's body.
        assertThat(fake.last("oauth/token").json()).isEqualTo(Map.of("grant_type", "password", "client_id", "id", "client_secret", "s",
                "username", "owner@example.com", "password", "p"));
        assertThat(fake.last("oauth/token").headers()).doesNotContainKey("Authorization");
        Times.travelTo(Instant.ofEpochMilli(Times.nowMs() + 3600_000));
        meethour.accessToken();
        assertThat(fake.count("oauth/token")).isEqualTo(2);
    }

    @Test
    void joining_a_queue_schedules_the_meeting_at_once() {
        useCase("support");
        fakeLive();
        Map<String, Object> r = service.createBooking(Json.of("name", "Lena", "email", ""));
        assertThat(map(r.get("session")).get("hasMeeting")).isEqualTo(true);
        assertThat(fake.count("schedulemeeting")).isEqualTo(1);
        assertThat(fake.count("getjwt")).isZero(); // tokens only when someone joins
    }

    @Test
    void schedule_parts_in_the_kit_time_zone() {
        long ms = Instant.parse("2026-12-30T23:30:00Z").toEpochMilli();
        assertThat(MeetHour.scheduleParts(ms, "UTC")).isEqualTo(Map.of("meeting_date", "30-12-2026", "meeting_time", "11:30", "meeting_meridiem", "PM"));
        assertThat(MeetHour.scheduleParts(ms, "Europe/Berlin")).isEqualTo(Map.of("meeting_date", "31-12-2026", "meeting_time", "12:30", "meeting_meridiem", "AM"));
        assertThat(MeetHour.scheduleParts(ms, "Asia/Kolkata")).isEqualTo(Map.of("meeting_date", "31-12-2026", "meeting_time", "05:00", "meeting_meridiem", "AM"));
    }

    @Test
    void webinars_schedule_register_and_join_with_webinar_tokens() {
        useCase("webinar");
        fakeLive();
        fake.on("webinar/schedule", 200, Map.of("success", true, "room", "WEB1"));
        fake.on("webinar/registrants/create", 200, Map.of("success", true));
        fake.on("webinar/token", 200, Map.of("success", true, "jwt", "webinar-jwt"));
        Instant start = Instant.ofEpochMilli(Times.nowMs()).plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);
        Res created = post("/api/kit/host/sessions", Json.of("title", "Launch day", "startsAt", start.toString(), "durationMin", 90, "capacity", 200), host());
        assertThat(created.status()).isEqualTo(201);
        assertThat(created.at("session.hasMeeting")).isEqualTo(true);
        Map<String, Object> schedule = fake.last("webinar/schedule").json();
        DateTimeFormatter local = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneOffset.UTC);
        assertThat(schedule.get("title")).isEqualTo("Launch day");
        assertThat(schedule.get("startAt")).isEqualTo(local.format(start));
        assertThat(schedule.get("endAt")).isEqualTo(local.format(start.plus(90, ChronoUnit.MINUTES)));
        String sessionId = (String) created.at("session.id");

        Map<String, Object> r = service.createBooking(Json.of("name", "Priya Nair Rao", "email", "priya@example.com", "sessionId", sessionId));
        assertThat(fake.last("registrants/create").json()).isEqualTo(Map.of("meeting_id", "WEB1", "first_name", "Priya", "last_name", "Nair Rao", "email", "priya@example.com"));

        service.hostJoin(sessionId, null);
        assertThat(fake.last("webinar/token").json()).isEqualTo(Map.of("room", "WEB1", "role", "moderator", "name", "Organiser", "user_id", "host"));
        Times.travelTo(start);
        String id = (String) map(r.get("booking")).get("id");
        Map<String, Object> join = map(service.join(id, (String) r.get("guestToken")).get("join"));
        assertThat(join.get("jwt")).isEqualTo("webinar-jwt");
        assertThat(fake.last("webinar/token").json()).isEqualTo(Map.of("room", "WEB1", "role", "visitor", "name", "Priya Nair Rao", "email", "priya@example.com",
                "user_id", "guest-" + id));
    }

    @Test
    void contacts_and_recordings_come_from_meet_hour() {
        fakeLive();
        fake.on("customer/contacts", 200, Map.of("success", true, "contacts", List.of(
                Json.of("id", 7, "first_name", "Ada", "last_name", "Lovelace", "email", "ada@example.com"),
                Json.of("id", 8, "first_name", "Solo", "last_name", null, "email", "s@example.com"))));
        fake.on("customer/videorecordinglist", 200, Json.of("success", true,
                "meethour_recordings", List.of(Json.of("recording_name", "Class 1", "recording_date", "2026-12-29", "duration", "00:45:00", "meeting_id", "MHR1")),
                "dropbox_recordings", List.of(Json.of("name", "Backup")), "total", 2));
        Res contacts = get("/api/kit/host/contacts", host());
        assertThat(contacts.json()).isEqualTo(Map.of("contacts", List.of(
                Map.of("id", "7", "name", "Ada Lovelace", "email", "ada@example.com"), Map.of("id", "8", "name", "Solo", "email", "s@example.com"))));
        assertThat(fake.last("customer/contacts").json()).isEqualTo(Map.of("limit", 50, "page", 1));
        Res recordings = get("/api/kit/host/recordings", host());
        assertThat(recordings.json()).isEqualTo(Map.of("recordings", List.of(
                Map.of("name", "Class 1", "date", "2026-12-29", "duration", "00:45:00", "meetingId", "MHR1"),
                Map.of("name", "Backup", "date", "", "duration", "", "meetingId", ""))));
        // Built by the Meet Hour Java SDK (RecordingsList).
        assertThat(fake.last("videorecordinglist").json()).isEqualTo(Map.of("limit", 20, "page", 1));
    }

    @Test
    void meet_hour_errors_answer_502_meethour() {
        fakeLive();
        fake.on("/meeting/schedulemeeting", 200, Map.of("success", false, "message", "Your plan does not allow this.", "code", 403));
        Res r = post("/api/kit/bookings", Json.of("name", "Jordan", "email", "jordan@example.com", "startsAt", firstFreeSlot()));
        assertThat(r.status()).isEqualTo(502);
        assertThat(r.json()).containsEntry("error", "meethour").containsEntry("message", "Your plan does not allow this.").containsEntry("code", 403);
    }

    @Test
    void a_missing_plan_feature_answers_402_plan_required() {
        useCase("webinar");
        fakeLive();
        fake.on("webinar/schedule", r -> new Http.Response(403, Json.write(Map.of("success", false, "message", "Upgrade", "code", 1181))));
        Res r = post("/api/kit/host/sessions", Json.of("title", "Launch", "startsAt", Instant.ofEpochMilli(Times.nowMs() + 86_400_000).toString()), host());
        assertThat(r.status()).isEqualTo(402);
        assertThat(r.json()).containsExactlyEntriesOf(Json.of("error", "plan_required", "plan", "webinar", "message", "This needs the Meet Hour Webinar plan."));
        assertThat(new io.meethour.starterkit.kit.MeetHourError("Nope", 403, 1004, null).planMissing()).isFalse();
        assertThat(new io.meethour.starterkit.kit.MeetHourError("Upgrade", 200, 1181, null).planMissing()).isFalse();
    }

    @Test
    void meet_hour_answers_without_json_are_errors() {
        fake.on("/oauth/token", r -> new Http.Response(500, "<html>oops</html>"));
        Res r = get("/api/kit/host/contacts", host());
        assertThat(r.status()).isEqualTo(502);
        assertThat(r.json()).containsEntry("error", "meethour").containsEntry("message", "Meet Hour answered HTTP 500 without JSON");
    }
}
