using System.Net;
using System.Text;
using System.Text.Json;

namespace MeetHourKit.Tests;

/** POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it. */
public sealed class WebhookTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private Task<HttpResponseMessage> Deliver(string body, string? signature) =>
        signature is null
            ? TestKit.Send(t.Client(), HttpMethod.Post, "/api/webhooks/meethour", body)
            : TestKit.Send(t.Client(), HttpMethod.Post, "/api/webhooks/meethour", body, ("X-Signature", signature));

    [Fact]
    public async Task Accepts_only_correctly_signed_bodies()
    {
        var body = """{"event_type":"join_meeting","event_id":"e1","timestamp":1767088800,"data":{"meeting_id":"X"}}""";
        var bad = await Deliver(body, "bad");
        Assert.Equal(401, (int)bad.StatusCode);
        Assert.Equal("bad_signature", (await TestKit.Json(bad)).Str("error"));
        Assert.Equal(401, (int)(await Deliver(body, null)).StatusCode);
        Assert.Equal(401, (int)(await Deliver(body, TestKit.Sign(body, "another-secret"))).StatusCode);
        Assert.Empty(t.Store.Load().Events);
        var ok = await Deliver(body, TestKit.Sign(body).ToUpperInvariant());
        Assert.Equal(200, (int)ok.StatusCode);
        Assert.Equal("""{"ok":true}""", await ok.Content.ReadAsStringAsync());
        var e = t.Store.Load().Events.Single();
        Assert.Equal(("e1", "join_meeting", "X", true), (e.Id, e.Type, e.MeetingId, e.Verified));
        Assert.Equal("""{"meeting_id":"X"}""", e.Data!.ToJsonString());
    }

    [Fact]
    public async Task The_signature_is_over_the_raw_body()
    {
        var body = """{"event_type":"exit_meeting","data":{"room":"R1"}}""";
        var reformatted = JsonSerializer.Serialize(JsonDocument.Parse(body).RootElement, new JsonSerializerOptions { WriteIndented = true });
        Assert.Equal(401, (int)(await Deliver(reformatted, TestKit.Sign(body))).StatusCode);
        Assert.Equal(200, (int)(await Deliver(body, TestKit.Sign(body))).StatusCode);
        var e = t.Store.Load().Events.Single();
        Assert.Equal(("R1", "exit_meeting"), (e.MeetingId, e.Type));
    }

    [Fact]
    public void Join_meeting_marks_the_matching_session_live()
    {
        var now = KitTime.Iso(t.Clock.Now.ToUnixTimeMilliseconds());
        t.Store.Update(db => db.Sessions.Add(new StoredSession { Id = "s_live", Title = "T", Kind = "slot", StartsAt = now, DurationMin = 30, Capacity = 1, Status = "scheduled", CreatedAt = now, MeetingId = "MHR42" }));
        var body = """{"event_type":"join_meeting","event_id":"e2","data":{"meeting_id":"MHR42"}}""";
        t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), TestKit.Sign(body));
        Assert.Equal("live", t.Store.Load().Sessions.Single().Status);
    }

    [Fact]
    public void Uses_meethour_webhook_secret_when_set_and_rejects_non_json()
    {
        t.Set("MEETHOUR_WEBHOOK_SECRET", "whsec");
        var body = """{"event_type":"save_meeting_recording","data":{"meeting_id":"M"}}""";
        var raw = Encoding.UTF8.GetBytes(body);
        TestKit.Fails(() => t.Service.ReceiveWebhook(raw, TestKit.Sign(body)), "bad_signature", 401);
        t.Service.ReceiveWebhook(raw, TestKit.Sign(body, "whsec"));
        TestKit.Fails(() => t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes("not json"), TestKit.Sign("not json", "whsec")), "invalid", 422);
        var e = t.Store.Load().Events.Single();
        Assert.Equal("save_meeting_recording", e.Type);
        Assert.StartsWith("e_", e.Id);
    }

    [Fact]
    public void Live_mode_without_a_webhook_secret_accepts_nothing()
    {
        t.LiveMode();
        var body = """{"event_type":"test"}""";
        TestKit.Fails(() => t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), TestKit.Sign(body)), "bad_signature", 401);
        TestKit.Fails(() => t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), TestKit.Sign(body, "")), "bad_signature", 401);
    }

    [Fact]
    public async Task Keeps_the_latest_200_events_and_shows_the_latest_20()
    {
        for (var i = 1; i <= 205; i++)
        {
            var body = $$$"""{"event_type":"exit_meeting","event_id":"e{{{i}}}","data":{"meeting_id":"M"}}""";
            t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), TestKit.Sign(body));
        }
        var events = t.Store.Load().Events;
        Assert.Equal(200, events.Count);
        Assert.Equal("e6", events[0].Id);
        var shown = (await TestKit.Json(await t.AsHost().Get("/api/kit/host/overview"))).Arr("events")!;
        Assert.Equal(20, shown.Count);
        Assert.Equal("e205", shown[0].Str("id"));
    }

    [Fact]
    public async Task Send_a_test_webhook_signs_a_sample_event_and_posts_it_to_the_kits_own_receiver()
    {
        var res = await t.AsHost().Post("/api/kit/host/webhook-test");
        Assert.Equal(200, (int)res.StatusCode);
        var ev = (await TestKit.Json(res)).Obj("event")!;
        Assert.Equal(("test", "TEST", true), (ev.Str("type"), ev.Str("meetingId"), ev.True("verified")));
        Assert.Single(t.Store.Load().Events);
    }

    [Fact]
    public async Task The_test_webhook_goes_to_the_servers_own_address_not_the_host_header()
    {
        string? url = null;
        t.Http.On("127.0.0.1", (request, body) =>
        {
            url = request.RequestUri!.ToString();
            var answer = t.Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), request.Headers.GetValues("X-Signature").Single());
            return FakeHttp.Json(answer);
        });
        var ev = (await t.Service.WebhookTest("http://127.0.0.1:5000/api/webhooks/meethour")).Event!;
        Assert.Equal("http://127.0.0.1:5000/api/webhooks/meethour", url);
        Assert.Equal("test", ev.Type);
        Assert.Equal(TestKit.Sign(t.Http.Requests.Last().Body), MeetHourClient.Sign(Encoding.UTF8.GetBytes(t.Http.Requests.Last().Body), "demo-secret"));
    }

    [Fact]
    public async Task Send_a_test_webhook_fails_when_the_receiver_refuses_or_cannot_be_reached()
    {
        t.Http.On("127.0.0.1", new { error = "bad_signature" }, 401);
        await TestKit.Fails(() => t.Service.WebhookTest("http://127.0.0.1:5000/api/webhooks/meethour"), "webhook_failed", 502);
        t.Http.On("127.0.0.1", (Func<HttpRequestMessage, string, HttpResponseMessage>)((_, _) => throw new HttpRequestException("refused")));
        await TestKit.Fails(() => t.Service.WebhookTest("http://127.0.0.1:5000/api/webhooks/meethour"), "webhook_failed", 502);
    }

    [Fact]
    public void Signatures_are_checked_in_constant_time_and_need_a_secret()
    {
        var raw = Encoding.UTF8.GetBytes("{}");
        var sig = MeetHourClient.Sign(raw, "s");
        Assert.Matches("^[0-9a-f]{64}$", sig);
        Assert.True(MeetHourClient.VerifySignature(raw, $" {sig.ToUpperInvariant()} ", "s"));
        Assert.False(MeetHourClient.VerifySignature(raw, sig, ""));
        Assert.False(MeetHourClient.VerifySignature(raw, null, "s"));
        Assert.False(MeetHourClient.VerifySignature(raw, sig[..63], "s"));
    }
}
