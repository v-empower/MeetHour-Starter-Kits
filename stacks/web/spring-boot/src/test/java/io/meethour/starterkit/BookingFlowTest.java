package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.fail;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.KitError;
import io.meethour.starterkit.kit.MeetHourError;
import io.meethour.starterkit.kit.Store;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.Test;

/** Booking, waiting room, admit and join (demo mode unless said otherwise). */
class BookingFlowTest extends KitTestBase {

    private void expectKitError(Runnable fn, String code, int status) {
        try {
            fn.run();
            fail("Expected the kit error " + code);
        } catch (KitError e) {
            assertThat(e.code()).isEqualTo(code);
            assertThat(e.status()).isEqualTo(status);
        }
    }

    private Store.Booking stored(String id) {
        return store.load().bookings.stream().filter(b -> b.id.equals(id)).findFirst().orElseThrow();
    }

    private Store.Session storedSession(String id) {
        return store.load().sessions.stream().filter(s -> s.id.equals(id)).findFirst().orElseThrow();
    }

    private String readStore() {
        try {
            return java.nio.file.Files.readString(store.path());
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void books_a_free_slot_waits_is_admitted_and_joins_a_demo_meeting_with_the_kit_settings() {
        fakeDemo();
        String slot = firstFreeSlot();
        Map<String, Object> r = service.createBooking(Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "startsAt", slot));
        Map<String, Object> booking = map(r.get("booking"));
        String token = (String) r.get("guestToken");
        String id = (String) booking.get("id");
        assertThat(booking.get("status")).isEqualTo("booked");
        assertThat(booking.get("paymentStatus")).isEqualTo("none");
        assertThat(booking).doesNotContainKeys("amount", "currency", "paidAt");
        expectKitError(() -> service.createBooking(Json.of("name", "Sam", "email", "sam@example.com", "startsAt", slot)), "taken", 409);
        expectKitError(() -> service.join(id, token), "not_admitted", 409);
        expectKitError(() -> service.join(id, "wrong-token"), "not_found", 404);
        assertThat(map(service.checkin(id, token).get("booking")).get("status")).isEqualTo("waiting");
        assertThat(map(service.admit(id).get("booking")).get("status")).isEqualTo("admitted");

        Map<String, Object> join = map(service.join(id, token).get("join"));
        assertThat(join.get("meetingId")).isEqualTo("MH26123099");
        assertThat(join.get("jwt")).isEqualTo("jwt-guest");
        assertThat(join.get("demo")).isEqualTo(true);
        assertThat(join.get("role")).isEqualTo("guest");
        assertThat(join.get("displayName")).isEqualTo("Jordan Reyes");
        assertThat(join.get("scriptUrl")).isEqualTo("https://api.meethour.test/libs/v2.4.6/external_api.min.js");
        assertThat(join.get("joinUrl")).isEqualTo("https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest");
        assertThat(map(join.get("conference")).get("toolbar")).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
        assertThat(stored(id).status).isEqualTo("joined");

        Map<String, Object> sent = fake.last("demo/token").json();
        assertThat(sent.get("role")).isEqualTo("guest");
        assertThat(map(sent.get("ui_config")).get("TOOLBAR_BUTTONS")).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
        assertThat(map(sent.get("ui_config")).get("applyMeetingSettings")).isEqualTo("true");
        assertThat(map(sent.get("config")).get("prejoinPageEnabled")).isEqualTo(true);
        assertThat(list(sent.get("options"))).contains("ALLOW_GUEST");
        assertThat(sent).doesNotContainKey("meeting_id"); // a new demo meeting
        assertThat(sent.get("lobby")).isEqualTo(false);

        // The host joins the same demo meeting.
        Map<String, Object> host = map(service.hostJoin((String) booking.get("sessionId"), null).get("join"));
        assertThat(host.get("meetingId")).isEqualTo("MH26123099");
        assertThat(host.get("role")).isEqualTo("host");
        assertThat(fake.last("demo/token").json().get("meeting_id")).isEqualTo("MH26123099");
        assertThat(storedSession((String) booking.get("sessionId")).status).isEqualTo("live");
    }

    @Test
    void says_demo_meetings_are_unavailable_when_the_portal_refuses() {
        fake.on("api.meethour.test", 503, Map.of("success", false, "reason", "unavailable", "message", "Demo meetings are not available right now."));
        Map<String, Object> waiting = map(list(service.overview().get("waiting")).get(0));
        service.admit((String) map(waiting.get("booking")).get("id"));
        assertThatThrownBy(() -> service.hostJoin((String) map(waiting.get("session")).get("id"), null)).isInstanceOf(MeetHourError.class);
    }

    @Test
    void answers_503_demo_unavailable_when_the_demo_endpoint_is_not_there() {
        fake.on("api.meethour.test", r -> new Http.Response(404, "<html>Not Found</html>"));
        String session = (String) map(map(list(service.overview().get("upcoming")).get(0)).get("session")).get("id");
        Res r = post("/api/kit/host/sessions/" + session + "/join", Map.of(), host());
        assertThat(r.status()).isEqualTo(503);
        assertThat(r.json()).containsEntry("error", "demo_unavailable").containsEntry("code", "unavailable")
                .containsEntry("message", "Demo meetings are not available right now.");
    }

    @Test
    void answers_503_demo_unavailable_when_the_demo_endpoint_cannot_be_reached() {
        fake.on("api.meethour.test", r -> new java.io.IOException("refused"));
        String session = (String) map(map(list(service.overview().get("upcoming")).get(0)).get("session")).get("id");
        Res r = post("/api/kit/host/sessions/" + session + "/join", Map.of(), host());
        assertThat(r.status()).isEqualTo(503);
        assertThat(r.json()).containsEntry("error", "demo_unavailable").containsEntry("code", "unreachable");
    }

    @Test
    void asks_for_a_new_demo_meeting_when_the_old_one_is_unknown() {
        int[] calls = {0};
        fake.on("api.meethour.test", r -> {
            calls[0]++;
            if (r.json().containsKey("meeting_id")) {
                return new Http.Response(404, Json.write(Map.of("success", false, "reason", "unknown_meeting", "message", "Gone")));
            }
            return Json.of("success", true, "meeting_id", "MHNEW", "passcode", "p", "jwt", "j", "domain", "", "api_key", null,
                    "expires_at", Times.iso(Times.nowMs() + 600_000));
        });
        store.change(db -> {
            Store.Session s = new Store.Session();
            s.id = "s_old";
            s.title = "T";
            s.kind = "slot";
            s.startsAt = Times.now();
            s.durationMin = 30;
            s.capacity = 1;
            s.status = "scheduled";
            s.createdAt = Times.now();
            s.meetingId = "MHOLD";
            s.demoExpiresAt = Times.iso(Times.nowMs() + 300_000);
            db.sessions.add(s);
            db.seeded = Times.now();
        });
        Map<String, Object> join = map(service.hostJoin("s_old", null).get("join"));
        assertThat(calls[0]).isEqualTo(2);
        assertThat(join.get("meetingId")).isEqualTo("MHNEW");
        assertThat(join.get("domain")).isEqualTo("meethour.io");
        assertThat(join.get("apiKey")).isEqualTo("");
    }

    @Test
    void the_demo_answers_domain_is_used_for_the_join_and_its_link() {
        env.set("MEETHOUR_CONFERENCE_DOMAIN", "conference.example.com");
        fake.on("starter-kits/demo/token", r -> Json.of("success", true, "meeting_id", "MHD1", "passcode", "pw", "jwt", "jwt-" + r.json().get("role"),
                "domain", "demo.meethour.io", "api_key", null, "expires_at", Times.iso(Times.nowMs() + 600_000)));
        String session = (String) map(map(list(service.overview().get("upcoming")).get(0)).get("session")).get("id");
        Map<String, Object> join = map(service.hostJoin(session, null).get("join"));
        assertThat(join.get("domain")).isEqualTo("demo.meethour.io");
        assertThat(join.get("joinUrl")).isEqualTo("https://demo.meethour.io/MHD1?pcode=pw&mt=jwt-host");
    }

    @Test
    void host_and_guests_of_a_session_share_one_demo_meeting_with_their_own_roles() {
        useCase("classroom");
        fakeDemo();
        Map<String, Object> s = map(list(service.sessions().get("sessions")).get(0));
        Map<String, Object> r = service.createBooking(Json.of("name", "Lena", "email", "lena@example.com", "sessionId", s.get("id")));
        Map<String, Object> guest = map(service.join((String) map(r.get("booking")).get("id"), (String) r.get("guestToken")).get("join"));
        assertThat(fake.last("demo/token").json()).containsEntry("role", "guest").doesNotContainKey("meeting_id");
        Map<String, Object> host = map(service.hostJoin((String) s.get("id"), null).get("join"));
        assertThat(fake.last("demo/token").json()).containsEntry("role", "host").containsEntry("meeting_id", guest.get("meetingId"));
        assertThat(host.get("meetingId")).isEqualTo(guest.get("meetingId"));
        assertThat(List.of(guest.get("role"), host.get("role"))).containsExactly("guest", "host");
    }

    @Test
    void seeds_a_class_timetable_for_group_use_cases_and_enforces_seats() {
        useCase("classroom");
        List<Object> sessions = list(service.sessions().get("sessions"));
        assertThat(sessions.size()).isGreaterThanOrEqualTo(3);
        Map<String, Object> s = map(sessions.get(0));
        assertThat(s.get("capacity")).isEqualTo(30);
        assertThat(s.get("seatsLeft")).isEqualTo(27L); // three sample bookings
        Map<String, Object> r = service.createBooking(Json.of("name", "Lena Fischer", "email", "lena@example.com", "sessionId", s.get("id")));
        assertThat(map(r.get("session")).get("seatsLeft")).isEqualTo(26L);
        String token = (String) r.get("guestToken");
        Store.Booking b = stored((String) map(r.get("booking")).get("id"));
        assertThat(b.tokenHash).isNotEqualTo(token).isEqualTo(io.meethour.starterkit.kit.KitService.hash(token));
        assertThat(token).matches("^[A-Za-z0-9_-]{43,}$");
        assertThat(readStore()).doesNotContain(token);

        store.change(db -> db.sessions.stream().filter(x -> x.id.equals(s.get("id"))).forEach(x -> x.capacity = 4));
        expectKitError(() -> service.createBooking(Json.of("name", "Mateo", "email", "mateo@example.com", "sessionId", s.get("id"))), "full", 409);
        expectKitError(() -> service.createBooking(Json.of("name", "Mateo", "email", "mateo@example.com", "sessionId", "nope")), "not_found", 404);
    }

    @Test
    void full_message_comes_from_the_use_case_copy() {
        useCase("webinar");
        Map<String, Object> s = map(list(service.sessions().get("sessions")).get(0));
        store.change(db -> db.sessions.stream().filter(x -> x.id.equals(s.get("id"))).forEach(x -> x.capacity = 3));
        Res r = post("/api/kit/bookings", Json.of("name", "Aiko", "email", "aiko@example.com", "sessionId", s.get("id")));
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.json()).containsEntry("error", "full").containsEntry("message", "Registration is full");
    }

    @Test
    void validates_name_email_and_the_slot() {
        expectKitError(() -> service.createBooking(Json.of("name", "  ", "email", "a@b.co")), "invalid", 422);
        expectKitError(() -> service.createBooking(Json.of("name", "Jo", "email", "not-an-email")), "invalid", 422);
        expectKitError(() -> service.createBooking(Json.of("name", "Jo", "email", "jo@example.com")), "invalid_slot", 422);
        expectKitError(() -> service.createBooking(Json.of("name", "Jo", "email", "jo@example.com", "startsAt", "tomorrow")), "invalid_slot", 422);
        expectKitError(() -> service.createBooking(Json.of("name", "Jo", "email", "jo@example.com", "startsAt", nextWeekday() + "T09:07:00Z")), "invalid_slot", 422);
        Map<String, Object> r = service.createBooking(Json.of("name", "é".repeat(80), "email", " JO@Example.com ", "startsAt", firstFreeSlot(), "notes", "n".repeat(900)));
        Map<String, Object> b = map(r.get("booking"));
        assertThat((String) b.get("name")).hasSize(60);
        assertThat(b.get("email")).isEqualTo("jo@example.com");
        assertThat((String) b.get("notes")).hasSize(500);
    }

    @Test
    void slots_are_weekdays_09_to_17_in_the_kit_time_zone_future_only_with_taken_ones_unavailable() {
        LocalDate monday = Instant.now().atZone(ZoneOffset.UTC).toLocalDate().with(TemporalAdjusters.next(DayOfWeek.MONDAY));
        Times.travelTo(monday.atTime(6, 0).toInstant(ZoneOffset.UTC)); // a Monday, 06:00 UTC
        env.set("KIT_TIMEZONE", "America/New_York");
        Map<String, Object> r = service.slots(monday.toString());
        assertThat(r.get("timezone")).isEqualTo("America/New_York");
        List<Object> slots = list(r.get("slots"));
        assertThat(slots).hasSize(16); // 30-minute visits, 09:00-17:00
        assertThat(map(slots.get(0)).get("startsAt")).isEqualTo(Times.iso(monday.atTime(9, 0).atZone(ZoneId.of("America/New_York")).toInstant().toEpochMilli()));
        assertThat((String) map(slots.get(0)).get("startsAt")).endsWith(".000Z");
        assertThat(list(service.slots(monday.plusDays(5).toString()).get("slots"))).isEmpty(); // Saturday
        service.createBooking(Json.of("name", "Jo", "email", "jo@example.com", "startsAt", map(slots.get(2)).get("startsAt")));
        assertThat(map(list(service.slots(monday.toString()).get("slots")).get(2)).get("available")).isEqualTo(false);
        Res bad = get("/api/kit/slots?date=2026-02-31");
        assertThat(bad.status()).isEqualTo(422);
        assertThat(bad.json()).containsEntry("error", "invalid_date");
        env.set("KIT_TIMEZONE", "Not/AZone");
        assertThat(service.slots(monday.toString()).get("timezone")).isEqualTo("UTC");
    }

    @Test
    void one_to_one_kits_without_admit_join_any_time_in_demo_and_on_time_in_live_mode() {
        useCase("booking");
        fakeDemo();
        Map<String, Object> r = service.createBooking(Json.of("name", "Priya Nair", "email", "priya@example.com", "startsAt", firstFreeSlot()));
        assertThat(map(service.join((String) map(r.get("booking")).get("id"), (String) r.get("guestToken")).get("join")).get("demo")).isEqualTo(true);

        liveMode();
        fakeLive();
        Map<String, Object> live = service.createBooking(Json.of("name", "Sam Okafor", "email", "sam@example.com", "startsAt", firstFreeSlot()));
        String id = (String) map(live.get("booking")).get("id");
        String token = (String) live.get("guestToken");
        String startsAt = (String) map(live.get("session")).get("startsAt");
        try {
            service.join(id, token);
            fail("Expected too_early");
        } catch (KitError e) {
            assertThat(e.code()).isEqualTo("too_early");
            assertThat(e.extra().get("startsAt")).isEqualTo(startsAt);
        }
        Times.travelTo(Instant.ofEpochMilli(Times.ms(startsAt) - 5 * 60_000));
        Map<String, Object> join = map(service.join(id, token).get("join"));
        assertThat(join.get("jwt")).isEqualTo("live-jwt");
        assertThat(join.get("demo")).isEqualTo(false);
        assertThat(join.get("apiKey")).isEqualTo("live-api-key");
        Times.travelTo(Instant.ofEpochMilli(Times.ms(startsAt) + 2 * 3600_000));
        expectKitError(() -> service.join(id, token), "ended", 409);
    }

    @Test
    void queue_kits_need_no_time_and_email_is_optional() {
        useCase("support");
        Map<String, Object> r = service.createBooking(Json.of("name", "Lena", "email", ""));
        assertThat(map(r.get("booking")).get("status")).isEqualTo("waiting");
        assertThat(map(r.get("session")).get("kind")).isEqualTo("queue");
        expectKitError(() -> service.createBooking(Json.of("name", "Lena", "email", "bad")), "invalid", 422);
    }

    @Test
    void cancelled_bookings_cannot_join_and_free_their_place() {
        useCase("classroom");
        Map<String, Object> s = map(list(service.sessions().get("sessions")).get(0));
        Map<String, Object> r = service.createBooking(Json.of("name", "Lena", "email", "lena@example.com", "sessionId", s.get("id")));
        String id = (String) map(r.get("booking")).get("id");
        store.change(db -> db.bookings.stream().filter(b -> b.id.equals(id)).forEach(b -> b.status = "cancelled"));
        expectKitError(() -> service.join(id, (String) r.get("guestToken")), "cancelled", 409);
        assertThat(map(list(service.sessions().get("sessions")).get(0)).get("seatsLeft")).isEqualTo(s.get("seatsLeft"));
    }

    @Test
    void demo_sample_data_for_one_to_one_kits() {
        Map<String, Object> o = service.overview();
        List<Object> waiting = list(o.get("waiting"));
        assertThat(waiting).hasSize(1);
        assertThat(map(map(waiting.get(0)).get("booking")).get("name")).isEqualTo("Jordan Reyes");
        assertThat(map(map(waiting.get(0)).get("booking")).get("email")).isEqualTo("jordan@example.com");
        List<Object> upcoming = list(o.get("upcoming"));
        assertThat(upcoming).hasSize(2);
        Map<String, Object> first = map(map(upcoming.get(0)).get("session"));
        assertThat(first.get("title")).isEqualTo("Telehealth");
        assertThat(Times.ms((String) first.get("startsAt")) % 300_000).isZero(); // rounded to 5 minutes
        service.ensureSeeded();
        assertThat(store.load().sessions).hasSize(2); // only once
    }

    @Test
    void live_mode_adds_no_sample_data() {
        liveMode();
        assertThat(list(service.overview().get("upcoming"))).isEmpty();
        assertThat(service.overview().get("mode")).isEqualTo("live");
    }
}
