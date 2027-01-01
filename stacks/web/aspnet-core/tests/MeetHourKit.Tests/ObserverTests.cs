namespace MeetHourKit.Tests;

/** Silent observer (quality review): ghost toolbar, ghost_owner scheduling in live mode, a visible guest in demo mode. */
public sealed class ObserverTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private KitService K => t.Service;

    [Fact]
    public async Task Use_cases_without_an_observer_answer_404()
    {
        var session = K.Overview().Upcoming[0].Session;
        await TestKit.Fails(() => K.Observe(session.Id, null), "not_found", 404);
        var res = await t.AsHost().Post($"/api/kit/host/sessions/{session.Id}/observe");
        Assert.Equal(404, (int)res.StatusCode);
        Assert.Equal("This kit has no silent observer.", (await TestKit.Json(res)).Str("message"));
    }

    [Fact]
    public async Task Demo_observers_join_as_a_visible_guest_with_the_ghost_toolbar()
    {
        t.UseCase("quality-review");
        t.FakeDemo();
        var session = K.Overview().Upcoming[0].Session;
        await TestKit.Fails(() => K.Observe("s_nope", null), "not_found", 404);
        var join = (await K.Observe(session.Id, null)).Join;
        Assert.Equal("observer", join.Role);
        Assert.Equal("Quality reviewer", join.DisplayName);
        Assert.True(join.ObserverVisible);
        Assert.Equal(KitService.GhostToolbar, join.Conference.Toolbar);
        Assert.DoesNotContain("microphone", join.Conference.Toolbar);
        Assert.False(join.Conference.FeatureFlags["recording.enabled"]);
        var sent = t.Http.Last("demo/token")!;
        Assert.Equal(("guest", "Quality reviewer (observer)"), (sent.Str("role"), sent.Str("name")));
        Assert.Equal(KitService.GhostToolbar, JsonX.Strings(sent.Obj("ui_config").Get("TOOLBAR_BUTTONS")));
        Assert.NotEqual("live", t.Store.Load().Sessions.First(s => s.Id == session.Id).Status); // watching does not start the session

        var res = await t.AsHost().Post($"/api/kit/host/sessions/{session.Id}/observe", new { name = "Sam" });
        var answer = (await TestKit.Json(res)).Obj("join")!;
        Assert.Equal(("observer", true, "Sam"), (answer.Str("role"), answer.True("observerVisible"), answer.Str("displayName")));
    }

    [Fact]
    public async Task Live_observers_get_a_moderator_token_for_the_owners_email_on_a_ghost_owner_meeting()
    {
        t.UseCase("quality-review");
        t.LiveMode();
        t.FakeLive();
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jordan Reyes", email = "jordan@example.com", startsAt = t.FirstFreeSlot() }));
        Assert.Equal(1, t.Http.Last("schedulemeeting")!.Int("ghost_owner"));
        var join = (await K.Observe(r.Booking.SessionId, "Supervisor")).Join;
        Assert.Equal(("observer", false), (join.Role, join.ObserverVisible));
        var jwt = t.Http.Last("getjwt")!;
        Assert.Equal(("observer", "Supervisor", "owner@example.com", "moderator", 1), (jwt.Str("app_user_id"), jwt.Str("app_user_name"), jwt.Str("app_user_email"), jwt.Str("role"), jwt.Int("is_host")));
        Assert.Equal(KitService.GhostToolbar, JsonX.Strings(jwt.Obj("ui_config").Get("TOOLBAR_BUTTONS")));
        Assert.Null(jwt.Get("contact_id"));
        Assert.Equal(1, t.Http.Count("schedulemeeting")); // the meeting made at booking time
    }
}
