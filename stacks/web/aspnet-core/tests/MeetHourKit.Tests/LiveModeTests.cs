using System.Globalization;
using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls), with fake HTTP. */
public sealed class LiveModeTests : IDisposable
{
    private readonly TestKit t = new();

    public LiveModeTests() => t.LiveMode();

    public void Dispose() => t.Dispose();

    private KitService K => t.Service;

    [Fact]
    public async Task Schedules_the_meeting_with_the_use_case_options_and_sends_ui_config_to_generate_jwt()
    {
        t.FakeLive();
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jordan Reyes", email = "jordan@example.com", startsAt = t.FirstFreeSlot() }));
        var schedule = t.Http.Last("schedulemeeting")!;
        Assert.Equal(t.Kit.UseCase().Obj("conference").Strings("meeting_options"), JsonX.Strings(schedule.Get("options")));
        Assert.Matches(@"^\d{2}-\d{2}-\d{4}$", schedule.Str("meeting_date"));
        Assert.Matches(@"^\d{2}:\d{2}$", schedule.Str("meeting_time"));
        Assert.Contains(schedule.Str("meeting_meridiem"), new[] { "AM", "PM" });
        Assert.Equal("UTC", schedule.Str("timezone"));
        Assert.Equal((0, 30, 0, 0), (schedule.Int("duration_hr"), schedule.Int("duration_min"), schedule.Int("is_show_portal"), schedule.Int("send_calendar_invite")));
        Assert.Equal("Telehealth", schedule.Str("meeting_name"));
        Assert.Matches("^[A-Za-z0-9]{8}$", schedule.Str("passcode"));
        Assert.Null(schedule.Get("attend"));
        Assert.Null(schedule.Get("ghost_owner"));
        Assert.True(r.Session.HasMeeting);

        var host = (await K.HostJoin(r.Booking.SessionId, null)).Join;
        Assert.Equal(("live-jwt", "MHR1", "pw"), (host.Jwt, host.MeetingId, host.Passcode));
        var jwt = t.Http.Last("getjwt")!;
        Assert.Equal(("MHR1", 1, "host", "moderator", "Clinician", ""), (jwt.Str("meeting_id"), jwt.Int("is_host"), jwt.Str("app_user_id"), jwt.Str("role"), jwt.Str("app_user_name"), jwt.Str("app_user_email")));
        Assert.Null(jwt.Get("contact_id"));
        Assert.Equal("https://meethour.io/MHR1?pcode=pw&mt=live-jwt", host.JoinUrl);
        Assert.Equal(t.Kit.UseCase().Obj("conference").Strings("toolbar"), JsonX.Strings(jwt.Obj("ui_config").Get("TOOLBAR_BUTTONS")));
        Assert.Equal("true", jwt.Obj("ui_config").Str("applyMeetingSettings"));
        Assert.Null(jwt.Get("config")); // the account's Config Settings apply
        Assert.Equal("Bearer at", t.Http.LastRequest("getjwt")!.Authorization);
    }

    [Fact]
    public async Task Sends_config_to_generate_jwt_when_the_host_picks_the_kits_config_settings()
    {
        t.FakeLive();
        t.Look.SaveHostChoice(TestKit.Body(new { configSource = "kit", config = new { customResolution = "1080" } }));
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jordan Reyes", email = "jordan@example.com", startsAt = t.FirstFreeSlot() }));
        K.Admit(r.Booking.Id);
        await K.JoinBooking(r.Booking.Id, r.GuestToken);
        var jwt = t.Http.Last("getjwt")!;
        Assert.Equal("1080", jwt.Obj("config").Str("customResolution"));
        Assert.Equal((0, $"guest-{r.Booking.Id}", "jordan@example.com", "participant"), (jwt.Int("is_host"), jwt.Str("app_user_id"), jwt.Str("app_user_email"), jwt.Str("role")));
    }

    [Fact]
    public async Task People_join_as_app_users_and_guests_cannot_ask_for_moderator()
    {
        t.FakeLive();
        var r = await K.CreateBooking(TestKit.Body(new { name = "Priya Nair", email = "priya@example.com", startsAt = t.FirstFreeSlot() }));
        K.Admit(r.Booking.Id);
        // A guest asking the API for the host role or another id gets neither: both come from the booking.
        var res = await TestKit.Send(t.Client(), HttpMethod.Post, $"/api/kit/bookings/{r.Booking.Id}/join", new { role = "host", userId = "host", is_host = 1 }, ("X-Booking-Token", r.GuestToken));
        Assert.Equal(200, (int)res.StatusCode);
        var jwt = t.Http.Last("getjwt")!;
        Assert.Equal((0, "participant", $"guest-{r.Booking.Id}"), (jwt.Int("is_host"), jwt.Str("role"), jwt.Str("app_user_id")));
        Assert.Equal(0, t.Http.Count("addcontact"));
    }

    [Fact]
    public async Task Keeps_the_access_token_until_it_expires_and_uses_the_sdk_login_body()
    {
        t.FakeLive();
        await t.MeetHour.AccessToken();
        await t.MeetHour.AccessToken();
        Assert.Equal(1, t.Http.Count("oauth/token"));
        Assert.Equal("""{"client_id":"id","client_secret":"s","grant_type":"password","password":"p","username":"owner@example.com"}""", t.Http.Last("oauth/token")!.ToJsonString());
        Assert.Null(t.Http.LastRequest("oauth/token")!.Authorization);
        t.Clock.Now = t.Clock.Now.AddMinutes(59.5);
        await t.MeetHour.AccessToken();
        Assert.Equal(2, t.Http.Count("oauth/token"));
    }

    [Fact]
    public void Schedule_parts_in_the_kit_time_zone()
    {
        var ms = DateTimeOffset.Parse("2026-12-30T23:30:00Z").ToUnixTimeMilliseconds();
        string Parts(string tz) => MeetHourClient.ScheduleParts(ms, TimeZoneInfo.FindSystemTimeZoneById(tz)).ToJsonString();
        Assert.Equal("""{"meeting_date":"30-12-2026","meeting_time":"11:30","meeting_meridiem":"PM"}""", Parts("UTC"));
        Assert.Equal("""{"meeting_date":"31-12-2026","meeting_time":"12:30","meeting_meridiem":"AM"}""", Parts("Europe/Berlin"));
        Assert.Equal("""{"meeting_date":"31-12-2026","meeting_time":"05:00","meeting_meridiem":"AM"}""", Parts("Asia/Kolkata"));
    }

    [Fact]
    public async Task Webinars_schedule_register_and_join_with_webinar_tokens()
    {
        t.UseCase("webinar");
        t.FakeLive();
        t.Http.On("/webinar/schedule", new { success = true, room = "WEB1" });
        t.Http.On("/webinar/registrants/create", new { success = true });
        t.Http.On("/webinar/token", new { success = true, jwt = "webinar-jwt" });
        var start = t.Clock.Now.UtcDateTime.Date.AddDays(1).AddHours(15);
        var res = await t.AsHost().Post("/api/kit/host/sessions", new { title = "Launch day", startsAt = KitTime.Iso(new DateTimeOffset(start, TimeSpan.Zero).ToUnixTimeMilliseconds()), durationMin = 90, capacity = 200 });
        Assert.Equal(201, (int)res.StatusCode);
        var session = (await TestKit.Json(res)).Obj("session")!;
        Assert.True(session.True("hasMeeting"));
        var schedule = t.Http.Last("webinar/schedule")!;
        Assert.Equal(("Launch day", "Launch day", start.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture), start.AddMinutes(90).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture), "UTC"),
            (schedule.Str("title"), schedule.Str("topic"), schedule.Str("startAt"), schedule.Str("endAt"), schedule.Str("timezone")));

        var r = await K.CreateBooking(TestKit.Body(new { name = "Priya Nair Rao", email = "priya@example.com", sessionId = session.Str("id") }));
        Assert.Equal("""{"meeting_id":"WEB1","first_name":"Priya","last_name":"Nair Rao","email":"priya@example.com"}""", t.Http.Last("registrants/create")!.ToJsonString());

        await K.HostJoin(session.Str("id"), null);
        Assert.Equal("""{"room":"WEB1","role":"moderator","name":"Organiser","user_id":"host"}""", t.Http.Last("webinar/token")!.ToJsonString());
        t.Clock.Now = new DateTimeOffset(start, TimeSpan.Zero);
        var join = (await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join;
        Assert.Equal("webinar-jwt", join.Jwt);
        Assert.Equal($$$"""{"room":"WEB1","role":"visitor","name":"Priya Nair Rao","email":"priya@example.com","user_id":"guest-{{{r.Booking.Id}}}"}""", t.Http.Last("webinar/token")!.ToJsonString());
    }

    [Fact]
    public async Task Contacts_and_recordings_come_from_meet_hour()
    {
        t.FakeLive();
        t.Http.On("/customer/contacts", new { success = true, contacts = new object[] { new { id = 7, first_name = "Ada", last_name = "Lovelace", email = "ada@example.com" }, new { id = 8, first_name = "Solo", last_name = (string?)null, email = "s@example.com" } } });
        t.Http.On("/customer/videorecordinglist", new
        {
            success = true, meethour_recordings = new object[] { new { recording_name = "Class 1", recording_date = "2026-12-29", duration = "00:45:00", meeting_id = "MHR1" } },
            dropbox_recordings = new object[] { new { name = "Backup" } }, total = 2,
        });
        var host = t.AsHost();
        Assert.Equal("""{"contacts":[{"id":"7","name":"Ada Lovelace","email":"ada@example.com"},{"id":"8","name":"Solo","email":"s@example.com"}]}""",
            await (await host.Get("/api/kit/host/contacts")).Content.ReadAsStringAsync());
        Assert.Equal("""{"limit":50,"page":1}""", t.Http.Last("customer/contacts")!.ToJsonString());
        Assert.Equal("""{"recordings":[{"name":"Class 1","date":"2026-12-29","duration":"00:45:00","meetingId":"MHR1"},{"name":"Backup","date":"","duration":"","meetingId":""}]}""",
            await (await host.Get("/api/kit/host/recordings")).Content.ReadAsStringAsync());
        Assert.Equal("""{"limit":20,"page":1}""", t.Http.Last("videorecordinglist")!.ToJsonString());
    }

    [Fact]
    public async Task Meet_hour_errors_answer_502_meethour()
    {
        t.FakeLive();
        t.Http.On("/meeting/schedulemeeting", new { success = false, message = "Your account is locked.", code = 403 });
        var res = await t.Client().PostAsync("/api/kit/bookings", TestKit.JsonContent(new { name = "Jordan", email = "jordan@example.com", startsAt = t.FirstFreeSlot() }));
        Assert.Equal(502, (int)res.StatusCode);
        var body = await TestKit.Json(res);
        Assert.Equal(("meethour", "Your account is locked.", 403), (body.Str("error"), body.Str("message"), body.Int("code")));
    }

    [Fact]
    public async Task A_missing_plan_feature_answers_402_plan_required()
    {
        t.UseCase("town-hall");
        t.FakeLive();
        t.Http.On("/webinar/schedule", new { success = false, message = "Upgrade your plan.", code = 1181 }, 403);
        var res = await t.AsHost().Post("/api/kit/host/sessions", new { title = "All hands", startsAt = KitTime.Iso(t.Clock.Now.AddDays(1).ToUnixTimeMilliseconds()) });
        Assert.Equal(402, (int)res.StatusCode);
        Assert.Equal("""{"error":"plan_required","plan":"webinar","message":"This needs the Meet Hour Webinar plan."}""", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Meet_hour_unreachable_is_a_meethour_error()
    {
        t.Http.On("api.meethour.test", (Func<HttpRequestMessage, string, HttpResponseMessage>)((_, _) => throw new HttpRequestException("refused")));
        var e = await Assert.ThrowsAsync<MeetHourError>(() => t.MeetHour.AccessToken());
        Assert.Equal(("unreachable", 503), (e.CodeText, e.Status));
    }

    [Fact]
    public async Task The_host_code_is_required_in_live_mode()
    {
        t.Set("HOST_ACCESS_CODE", "");
        var client = t.Client();
        Assert.Equal(401, (int)(await client.PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "" }))).StatusCode);
        Assert.Equal(401, (int)(await client.PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "demo" }))).StatusCode);
        var config = await TestKit.Json(await client.GetAsync("/api/kit/config"));
        Assert.Null(config.Get("hostCodeHint"));
        Assert.Equal("live", config.Str("mode"));
    }
}
