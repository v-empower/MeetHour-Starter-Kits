using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** Booking, waiting room, admit and join (demo mode unless said otherwise). */
public sealed class BookingFlowTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private KitService K => t.Service;

    [Fact]
    public async Task Books_a_free_slot_waits_is_admitted_and_joins_a_demo_meeting_with_the_kit_settings()
    {
        t.FakeDemo();
        var slot = t.FirstFreeSlot();
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jordan Reyes", email = "jordan@example.com", startsAt = slot }));
        Assert.Equal("booked", r.Booking.Status);
        Assert.Equal("none", r.Booking.PaymentStatus);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Sam", email = "sam@example.com", startsAt = slot })), "taken", 409);
        await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, r.GuestToken), "not_admitted", 409);
        await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, "wrong-token"), "not_found", 404);
        Assert.Equal("waiting", K.Checkin(r.Booking.Id, r.GuestToken).Booking.Status);
        Assert.Equal("admitted", K.Admit(r.Booking.Id).Booking.Status);

        var join = (await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join;
        Assert.Equal("MH26123099", join.MeetingId);
        Assert.Equal("jwt-guest", join.Jwt);
        Assert.True(join.Demo);
        Assert.Equal("guest", join.Role);
        Assert.Equal("Jordan Reyes", join.DisplayName);
        Assert.Equal("https://api.meethour.test/libs/v2.4.6/external_api.min.js", join.ScriptUrl);
        Assert.Equal("https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest", join.JoinUrl);
        Assert.Equal(t.Kit.UseCase().Obj("conference").Strings("toolbar"), join.Conference.Toolbar);
        Assert.Null(join.ObserverVisible);
        Assert.Equal("joined", t.Store.Load().Bookings.First(b => b.Id == r.Booking.Id).Status);

        var sent = t.Http.Last("demo/token")!;
        Assert.Equal("guest", sent.Str("role"));
        Assert.Equal(t.Kit.UseCase().Obj("conference").Strings("toolbar"), JsonX.Strings(sent.Obj("ui_config").Get("TOOLBAR_BUTTONS")));
        Assert.Equal("true", sent.Obj("ui_config").Str("applyMeetingSettings"));
        Assert.True(sent.Obj("config").True("prejoinPageEnabled"));
        Assert.Contains("ALLOW_GUEST", JsonX.Strings(sent.Get("options")));
        Assert.Null(sent.Get("meeting_id")); // a new demo meeting
        Assert.False(sent.True("lobby"));

        // The host joins the same demo meeting.
        var host = (await K.HostJoin(r.Booking.SessionId, null)).Join;
        Assert.Equal("MH26123099", host.MeetingId);
        Assert.Equal("host", host.Role);
        Assert.Equal("Clinician", host.DisplayName);
        Assert.Equal("MH26123099", t.Http.Last("demo/token")!.Str("meeting_id"));
        Assert.Equal("live", t.Store.Load().Sessions.First(s => s.Id == r.Booking.SessionId).Status);
    }

    [Fact]
    public async Task Says_demo_meetings_are_unavailable_when_the_portal_refuses()
    {
        t.Http.On("api.meethour.test", new { success = false, reason = "unavailable", message = "Demo meetings are switched off." }, 503);
        var waiting = K.Overview().Waiting[0];
        K.Admit(waiting.Booking.Id);
        var e = await Assert.ThrowsAsync<MeetHourError>(() => K.HostJoin(waiting.Session.Id, null));
        Assert.Equal("Demo meetings are switched off.", e.Message);
        Assert.Equal("unavailable", e.CodeText);
    }

    [Fact]
    public async Task Answers_503_demo_unavailable_when_the_demo_endpoint_is_not_there()
    {
        t.Http.On("api.meethour.test", (_, _) => new HttpResponseMessage(System.Net.HttpStatusCode.NotFound) { Content = new StringContent("<html>Not Found</html>") });
        var session = K.Overview().Upcoming[0].Session;
        var r = await t.AsHost().Post($"/api/kit/host/sessions/{session.Id}/join");
        Assert.Equal(503, (int)r.StatusCode);
        var body = await TestKit.Json(r);
        Assert.Equal("demo_unavailable", body.Str("error"));
        Assert.Equal("unavailable", body.Str("code"));
        Assert.Equal("Demo meetings are not available right now.", body.Str("message"));
    }

    [Fact]
    public async Task Asks_for_a_new_demo_meeting_when_the_old_one_is_unknown()
    {
        var calls = 0;
        t.Http.On("demo/token", (_, body) =>
        {
            calls++;
            if (JsonNode.Parse(body).Get("meeting_id") is not null) return FakeHttp.Json(new { success = false, reason = "unknown_meeting", message = "Gone" }, 404);
            return FakeHttp.Json(new { success = true, meeting_id = "MHNEW", passcode = "p", jwt = "j", domain = "", api_key = (string?)null, expires_at = KitTime.Iso(t.Clock.Now.AddMinutes(10).ToUnixTimeMilliseconds()) });
        });
        var now = t.Clock.Now.ToUnixTimeMilliseconds();
        t.Store.Update(db => db.Sessions.Add(new StoredSession
        {
            Id = "s_old", Title = "T", Kind = "slot", StartsAt = KitTime.Iso(now), DurationMin = 30, Capacity = 1, Status = "scheduled", CreatedAt = KitTime.Iso(now),
            MeetingId = "MHOLD", DemoExpiresAt = KitTime.Iso(now + 5 * 60_000),
        }));
        t.Store.Update(db => db.Seeded = KitTime.Iso(now));
        var join = (await K.HostJoin("s_old", null)).Join;
        Assert.Equal(2, calls);
        Assert.Equal("MHNEW", join.MeetingId);
        Assert.Equal("meethour.io", join.Domain);
        Assert.Equal("", join.ApiKey);
        Assert.Equal("MHNEW", t.Store.Load().Sessions.First(s => s.Id == "s_old").MeetingId);
    }

    [Fact]
    public async Task Demo_joins_use_the_domain_of_the_demo_answer_and_host_and_guests_share_the_meeting()
    {
        t.Http.On("demo/token", (_, body) => FakeHttp.Json(new
        {
            success = true, meeting_id = JsonNode.Parse(body).Get("meeting_id") is null ? "MHDEMO1" : JsonNode.Parse(body).Str("meeting_id"), passcode = "",
            jwt = $"jwt-{JsonNode.Parse(body).Str("role")}", domain = "conference.example.org", api_key = (string?)null,
            expires_at = KitTime.Iso(t.Clock.Now.AddMinutes(10).ToUnixTimeMilliseconds()),
        }));
        var waiting = K.Overview().Waiting[0];
        K.Admit(waiting.Booking.Id);
        var host = (await K.HostJoin(waiting.Session.Id, null)).Join;
        Assert.Equal("conference.example.org", host.Domain); // not MEETHOUR_CONFERENCE_DOMAIN
        Assert.Equal("https://conference.example.org/MHDEMO1?mt=jwt-host", host.JoinUrl);
        Assert.Equal("host", t.Http.Last("demo/token").Str("role"));
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = t.FirstFreeSlot() }));
        t.Store.Update(db => db.Bookings.First(b => b.Id == r.Booking.Id).SessionId = waiting.Session.Id);
        K.Admit(r.Booking.Id);
        var guest = (await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join;
        Assert.Equal(("MHDEMO1", "conference.example.org", "guest"), (guest.MeetingId, guest.Domain, guest.Role)); // the same meeting
        Assert.Equal("MHDEMO1", t.Http.Last("demo/token").Str("meeting_id"));
        Assert.Equal("guest", t.Http.Last("demo/token").Str("role"));
    }

    [Fact]
    public async Task Seeds_a_class_timetable_for_group_use_cases_and_enforces_seats()
    {
        t.UseCase("classroom");
        var sessions = K.Sessions().Sessions;
        Assert.True(sessions.Count >= 3);
        var s = sessions[0];
        Assert.Equal(30, s.Capacity);
        Assert.Equal(27, s.SeatsLeft); // three sample bookings
        var r = await K.CreateBooking(TestKit.Body(new { name = "Lena Fischer", email = "lena@example.com", sessionId = s.Id }));
        Assert.Equal(s.SeatsLeft - 1, r.Session.SeatsLeft);
        var stored = t.Store.Load().Bookings.First(b => b.Id == r.Booking.Id);
        Assert.NotEqual(r.GuestToken, stored.TokenHash);
        Assert.Equal(KitStore.Hash(r.GuestToken), stored.TokenHash);
        Assert.True(r.GuestToken.Length >= 43);

        t.Store.Update(db => db.Sessions.First(x => x.Id == s.Id).Capacity = 4);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Mateo", email = "mateo@example.com", sessionId = s.Id })), "full", 409);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Mateo", email = "mateo@example.com", sessionId = "nope" })), "not_found", 404);
    }

    [Fact]
    public async Task The_full_message_comes_from_the_use_case_copy()
    {
        t.UseCase("webinar");
        var s = K.Sessions().Sessions[0];
        t.Store.Update(db => db.Sessions.First(x => x.Id == s.Id).Capacity = 3);
        var r = await t.Client().PostAsync("/api/kit/bookings", TestKit.JsonContent(new { name = "Aiko", email = "aiko@example.com", sessionId = s.Id }));
        Assert.Equal(409, (int)r.StatusCode);
        var body = await TestKit.Json(r);
        Assert.Equal("full", body.Str("error"));
        Assert.Equal(t.Kit.UseCase().Obj("copy").Obj("book").Str("full"), body.Str("message"));
    }

    [Fact]
    public async Task Validates_name_email_and_the_slot()
    {
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "  ", email = "a@b.co" })), "invalid", 422);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Jo", email = "not-an-email" })), "invalid", 422);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com" })), "invalid_slot", 422);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = "tomorrow" })), "invalid_slot", 422);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = t.NextWeekday() + "T09:07:00Z" })), "invalid_slot", 422);
        var r = await K.CreateBooking(TestKit.Body(new { name = new string('é', 80), email = " JO@Example.com ", startsAt = t.FirstFreeSlot(), notes = new string('n', 900) }));
        Assert.Equal(60, r.Booking.Name.Length);
        Assert.Equal("jo@example.com", r.Booking.Email);
        Assert.Equal(500, r.Booking.Notes.Length);
    }

    [Fact]
    public void Slots_are_weekdays_09_to_17_in_the_kit_time_zone_future_only_with_taken_ones_unavailable()
    {
        var monday = DateTimeOffset.UtcNow.Date.AddDays(1);
        while (monday.DayOfWeek != DayOfWeek.Monday) monday = monday.AddDays(1);
        t.Clock.Now = new DateTimeOffset(monday.AddHours(6), TimeSpan.Zero); // a Monday, 06:00 UTC
        t.Set("KIT_TIMEZONE", "America/New_York");
        var day = monday.ToString("yyyy-MM-dd");
        var r = K.Slots(day);
        Assert.Equal("America/New_York", r.Timezone);
        Assert.Equal(16, r.Slots.Count); // 30-minute visits, 09:00-17:00
        var nine = TimeZoneInfo.ConvertTimeToUtc(monday.AddHours(9), TimeZoneInfo.FindSystemTimeZoneById("America/New_York"));
        Assert.Equal(KitTime.Iso(new DateTimeOffset(nine, TimeSpan.Zero).ToUnixTimeMilliseconds()), r.Slots[0].StartsAt);
        Assert.EndsWith(".000Z", r.Slots[0].StartsAt);
        Assert.Empty(K.Slots(monday.AddDays(5).ToString("yyyy-MM-dd")).Slots); // Saturday
        K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = r.Slots[2].StartsAt })).GetAwaiter().GetResult();
        Assert.False(K.Slots(day).Slots[2].Available);
        TestKit.Fails(() => K.Slots("2026-02-31"), "invalid_date", 422);
        TestKit.Fails(() => K.Slots("tomorrow"), "invalid_date", 422);
    }

    [Fact]
    public async Task One_to_one_kits_without_admit_join_any_time_in_demo_and_on_time_in_live_mode()
    {
        t.UseCase("booking");
        t.FakeDemo();
        var r = await K.CreateBooking(TestKit.Body(new { name = "Priya Nair", email = "priya@example.com", startsAt = t.FirstFreeSlot() }));
        Assert.True((await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join.Demo); // tomorrow, but demo skips the time check

        t.LiveMode();
        t.FakeLive();
        r = await K.CreateBooking(TestKit.Body(new { name = "Sam Okafor", email = "sam@example.com", startsAt = t.FirstFreeSlot() }));
        var e = await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, r.GuestToken), "too_early", 409);
        Assert.Equal(r.Session.StartsAt, e.Extra["startsAt"]);
        t.Clock.Now = DateTimeOffset.FromUnixTimeMilliseconds(KitTime.Ms(r.Session.StartsAt)).AddMinutes(-5);
        var join = (await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join;
        Assert.Equal("live-jwt", join.Jwt);
        Assert.False(join.Demo);
        Assert.Equal("live-api-key", join.ApiKey);
        t.Clock.Now = t.Clock.Now.AddHours(2);
        await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, r.GuestToken), "ended", 409);
    }

    [Fact]
    public async Task Queue_kits_need_no_time_and_email_is_optional()
    {
        t.UseCase("support");
        var r = await K.CreateBooking(TestKit.Body(new { name = "Lena", email = "" }));
        Assert.Equal("waiting", r.Booking.Status);
        Assert.Equal("queue", r.Session.Kind);
        await TestKit.Fails(() => K.CreateBooking(TestKit.Body(new { name = "Lena", email = "bad" })), "invalid", 422);
    }

    [Fact]
    public async Task Cancelled_bookings_cannot_join_and_free_their_place()
    {
        t.UseCase("classroom");
        var s = K.Sessions().Sessions[0];
        var r = await K.CreateBooking(TestKit.Body(new { name = "Lena", email = "lena@example.com", sessionId = s.Id }));
        t.Store.Update(db => db.Bookings.First(b => b.Id == r.Booking.Id).Status = "cancelled");
        await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, r.GuestToken), "cancelled", 409);
        Assert.Equal(s.SeatsLeft, K.Sessions().Sessions[0].SeatsLeft);
    }

    [Fact]
    public void Demo_sample_data_for_one_to_one_kits()
    {
        var o = K.Overview();
        Assert.Single(o.Waiting);
        Assert.Equal("Jordan Reyes", o.Waiting[0].Booking.Name);
        Assert.Equal("jordan@example.com", o.Waiting[0].Booking.Email);
        Assert.Equal(2, o.Upcoming.Count);
        Assert.Equal("Telehealth", o.Upcoming[0].Session.Title);
        Assert.Equal(0, KitTime.Ms(o.Upcoming[0].Session.StartsAt) % 300_000); // rounded to 5 minutes
        K.EnsureSeeded();
        Assert.Equal(2, t.Store.Load().Sessions.Count); // only once
    }

    [Fact]
    public void Live_mode_adds_no_sample_data()
    {
        t.LiveMode();
        Assert.Empty(K.Overview().Upcoming);
        Assert.Equal("live", K.Overview().Mode);
    }

    [Fact]
    public async Task Hosts_add_sessions_to_group_and_webinar_kits()
    {
        var start = KitTime.Iso(t.Clock.Now.AddDays(2).ToUnixTimeMilliseconds());
        await TestKit.Fails(() => K.CreateSession(TestKit.Body(new { title = "Extra", startsAt = start })), "invalid", 422);
        t.UseCase("classroom");
        var s = (await K.CreateSession(TestKit.Body(new { title = "Algebra", startsAt = start, durationMin = 2, capacity = 99999 }))).Session;
        Assert.Equal(("Algebra", 5, 10000, "group"), (s.Title, s.DurationMin, s.Capacity, s.Kind));
        await TestKit.Fails(() => K.CreateSession(TestKit.Body(new { title = "Algebra", startsAt = KitTime.Iso(t.Clock.Now.AddHours(-1).ToUnixTimeMilliseconds()) })), "invalid", 422);
        s = (await K.CreateSession(TestKit.Body(new { title = "Defaults", startsAt = start }))).Session;
        Assert.Equal((45, 30), (s.DurationMin, s.Capacity));
    }
}
