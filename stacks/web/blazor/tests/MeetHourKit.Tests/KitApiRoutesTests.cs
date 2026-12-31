using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** One test per kit API route: status, JSON shape (contract/kit-api.md 1.1) and no caching. */
public sealed class KitApiRoutesTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private async Task<JsonObject> Book(HttpClient client)
    {
        var res = await client.PostAsync("/api/kit/bookings", TestKit.JsonContent(new { name = "Jordan Reyes", email = "jordan@example.com", startsAt = t.FirstFreeSlot() }));
        Assert.Equal(201, (int)res.StatusCode);
        return await TestKit.Json(res);
    }

    [Fact]
    public async Task Get_health()
    {
        var res = await t.Client().GetAsync("/api/kit/health");
        Assert.Equal(200, (int)res.StatusCode);
        Assert.Equal("no-store", res.Headers.CacheControl?.ToString());
        Assert.Equal($$$"""{"ok":true,"mode":"demo","theme":"clinic","useCase":"telehealth","version":"{{{t.Kit.Catalog.Str("version")}}}"}""", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Get_config()
    {
        var body = await TestKit.Json(await t.Client().GetAsync("/api/kit/config"));
        Assert.Equal(("demo", "Clinic", "clinic", "http://localhost:5090/themes/clinic.jpg", "telehealth"),
            (body.Str("mode"), body.Str("appName"), body.Obj("theme").Str("key"), body.Obj("theme").Str("photoUrl"), body.Obj("useCase").Str("key")));
        Assert.Equal("""{"domain":"meethour.io"}""", body.Obj("conference")!.ToJsonString());
        Assert.Equal(("demo", "UTC"), (body.Str("hostCodeHint"), body.Str("timezone")));
        Assert.True(body.ContainsKey("brand") && body["brand"] is null);
        Assert.True(body.ContainsKey("payments") && body["payments"] is null);
        Assert.NotNull(body.Obj("theme").Obj("colors").Get("primary_hover"));
        Assert.NotNull(body.Obj("theme").Obj("texts").Get("features"));
        Assert.NotNull(body.Obj("useCase").Obj("copy"));
        t.Set("KIT_PUBLIC_URL", "");
        Assert.Equal("http://localhost/themes/clinic.jpg", (await TestKit.Json(await t.Client().GetAsync("/api/kit/config"))).Obj("theme").Str("photoUrl"));
        t.UseCase("paid-sessions");
        Assert.Equal("""{"provider":"test","mode":"booking","price":2500,"currency":"USD","label":"Seat"}""",
            (await TestKit.Json(await t.Client().GetAsync("/api/kit/config"))).Obj("payments")!.ToJsonString());
    }

    [Fact]
    public async Task Get_config_for_my_brand_kits_has_the_brand()
    {
        t.Theme("my-brand");
        t.Set("KIT_BRAND_NAME", "Bright Dental");
        t.Set("KIT_BRAND_PRIMARY", "#0ea5e9");
        var body = await TestKit.Json(await t.Client().GetAsync("/api/kit/config"));
        Assert.Equal(("my-brand", "Bright Dental", "Bright Dental", "#0ea5e9"), (body.Obj("theme").Str("key"), body.Str("appName"), body.Obj("brand").Str("name"), body.Obj("brand").Obj("colors").Str("primary")));
        Assert.EndsWith("/themes/corporate.jpg", body.Obj("theme").Str("photoUrl"));
    }

    [Fact]
    public async Task Get_slots()
    {
        var date = t.NextWeekday();
        var body = await TestKit.Json(await t.Client().GetAsync($"/api/kit/slots?date={date}"));
        Assert.Equal((date, "UTC", 16), (body.Str("date"), body.Str("timezone"), body.Arr("slots")!.Count));
        Assert.Equal(new[] { "startsAt", "available" }, body.Arr("slots")![0]!.AsObject().Select(kv => kv.Key));
        var bad = await t.Client().GetAsync("/api/kit/slots");
        Assert.Equal(422, (int)bad.StatusCode);
        Assert.Equal("""{"error":"invalid_date","message":"Use a date like 2026-12-30."}""", await bad.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Get_sessions_is_empty_for_one_to_one_kits()
    {
        Assert.Equal("""{"sessions":[]}""", await (await t.Client().GetAsync("/api/kit/sessions")).Content.ReadAsStringAsync()); // they book free times
    }

    [Fact]
    public async Task Get_sessions()
    {
        t.UseCase("classroom");
        var body = await TestKit.Json(await t.Client().GetAsync("/api/kit/sessions"));
        Assert.Equal(3, body.Arr("sessions")!.Count);
        Assert.Equal(new[] { "id", "title", "kind", "startsAt", "durationMin", "capacity", "seatsLeft", "status", "hasMeeting" }, body.Arr("sessions")![0]!.AsObject().Select(kv => kv.Key));
        Assert.Equal("group", body.Arr("sessions")![0].Str("kind"));
    }

    [Fact]
    public async Task Post_bookings()
    {
        var client = t.Client();
        var r = await Book(client);
        Assert.Equal(new[] { "booking", "session", "guestToken" }, r.Select(kv => kv.Key));
        Assert.Equal(new[] { "id", "sessionId", "name", "email", "notes", "status", "paymentStatus", "createdAt", "updatedAt" }, r.Obj("booking")!.Select(kv => kv.Key));
        Assert.Equal(("slot", 0, false), (r.Obj("session").Str("kind"), r.Obj("session").Int("seatsLeft"), r.Obj("session").True("hasMeeting")));
        Assert.Matches("^[A-Za-z0-9_-]{43,}$", r.Str("guestToken"));
        var invalid = await client.PostAsync("/api/kit/bookings", TestKit.JsonContent(new { name = "", email = "x@y.z" }));
        Assert.Equal(422, (int)invalid.StatusCode);
        Assert.Equal("""{"error":"invalid","message":"Please enter your name."}""", await invalid.Content.ReadAsStringAsync());
        Assert.Equal(422, (int)(await client.PostAsync("/api/kit/bookings", TestKit.JsonContent("not json"))).StatusCode);
    }

    [Fact]
    public async Task Get_booking()
    {
        var client = t.Client();
        var r = await Book(client);
        var id = r.Obj("booking").Str("id");
        var token = r.Str("guestToken");
        var body = await TestKit.Json(await TestKit.Send(client, HttpMethod.Get, $"/api/kit/bookings/{id}", null, ("X-Booking-Token", token)));
        Assert.Equal((id, r.Obj("session").Str("id")), (body.Obj("booking").Str("id"), body.Obj("session").Str("id")));
        Assert.Null(body.Obj("booking").Get("tokenHash"));
        Assert.Equal(200, (int)(await client.GetAsync($"/api/kit/bookings/{id}?token={token}")).StatusCode);
        var missing = await client.GetAsync($"/api/kit/bookings/{id}");
        Assert.Equal(404, (int)missing.StatusCode);
        Assert.Equal("not_found", (await TestKit.Json(missing)).Str("error"));
        Assert.Equal(404, (int)(await TestKit.Send(client, HttpMethod.Get, "/api/kit/bookings/b_missing", null, ("X-Booking-Token", token))).StatusCode);
    }

    [Fact]
    public async Task Post_booking_checkin()
    {
        var client = t.Client();
        var r = await Book(client);
        var id = r.Obj("booking").Str("id");
        var res = await TestKit.Send(client, HttpMethod.Post, $"/api/kit/bookings/{id}/checkin", new { }, ("X-Booking-Token", r.Str("guestToken")));
        Assert.Equal("waiting", (await TestKit.Json(res)).Obj("booking").Str("status"));
        Assert.Equal(404, (int)(await TestKit.Send(client, HttpMethod.Post, $"/api/kit/bookings/{id}/checkin", new { }, ("X-Booking-Token", "x"))).StatusCode);
    }

    [Fact]
    public async Task Post_booking_join()
    {
        t.FakeDemo();
        var client = t.Client();
        var r = await Book(client);
        var url = $"/api/kit/bookings/{r.Obj("booking").Str("id")}/join";
        var early = await TestKit.Send(client, HttpMethod.Post, url, new { }, ("X-Booking-Token", r.Str("guestToken")));
        Assert.Equal(409, (int)early.StatusCode);
        Assert.Equal("not_admitted", (await TestKit.Json(early)).Str("error"));
        t.Service.Admit(r.Obj("booking").Str("id"));
        var join = (await TestKit.Json(await TestKit.Send(client, HttpMethod.Post, url, new { }, ("X-Booking-Token", r.Str("guestToken"))))).Obj("join")!;
        Assert.Equal(new[] { "domain", "displayName", "role", "scriptUrl", "apiBase", "conference", "meetingId", "jwt", "passcode", "apiKey", "demo", "expiresAt", "joinUrl" }, join.Select(kv => kv.Key));
        Assert.Equal(new[] { "toolbar", "config", "featureFlags" }, join.Obj("conference")!.Select(kv => kv.Key));
        Assert.NotNull(join.Obj("conference").Obj("featureFlags").Get("prejoinpage.enabled"));
        Assert.NotNull(join.Obj("conference").Obj("config").Get("prejoinPageEnabled"));
    }

    [Fact]
    public async Task Post_booking_pay_and_the_payment_required_answer()
    {
        t.UseCase("paid-sessions");
        var client = t.Client();
        var sessionId = (await TestKit.Json(await client.GetAsync("/api/kit/sessions"))).Arr("sessions")![0].Str("id");
        var r = await TestKit.Json(await client.PostAsync("/api/kit/bookings", TestKit.JsonContent(new { name = "Jo", email = "jo@example.com", sessionId })));
        Assert.Equal(new[] { "id", "sessionId", "name", "email", "notes", "status", "paymentStatus", "amount", "currency", "createdAt", "updatedAt" }, r.Obj("booking")!.Select(kv => kv.Key));
        var id = r.Obj("booking").Str("id");
        var unpaid = await TestKit.Send(client, HttpMethod.Post, $"/api/kit/bookings/{id}/join", new { }, ("X-Booking-Token", r.Str("guestToken")));
        Assert.Equal(402, (int)unpaid.StatusCode);
        Assert.Equal("payment_required", (await TestKit.Json(unpaid)).Str("error"));
        Assert.Equal(404, (int)(await TestKit.Send(client, HttpMethod.Post, $"/api/kit/bookings/{id}/pay", new { }, ("X-Booking-Token", "wrong"))).StatusCode);
        var paid = await TestKit.Json(await TestKit.Send(client, HttpMethod.Post, $"/api/kit/bookings/{id}/pay", new { }, ("X-Booking-Token", r.Str("guestToken"))));
        Assert.Equal("paid", paid.Obj("booking").Str("paymentStatus"));
        Assert.False(paid.ContainsKey("checkoutUrl"));
    }

    [Fact]
    public async Task Products_and_orders()
    {
        var client = t.Client();
        Assert.Equal("""{"products":[]}""", await (await client.GetAsync("/api/kit/products")).Content.ReadAsStringAsync());
        t.UseCase("fundraising");
        var products = (await TestKit.Json(await client.GetAsync("/api/kit/products"))).Arr("products")!;
        Assert.Equal(new[] { "id", "name", "description", "price", "currency", "imageUrl" }, products[0]!.AsObject().Select(kv => kv.Key));
        Assert.Equal(404, (int)(await client.PostAsync("/api/kit/orders", TestKit.JsonContent(new { productId = "nope", name = "Jo", email = "jo@example.com" }))).StatusCode);
        var res = await client.PostAsync("/api/kit/orders", TestKit.JsonContent(new { productId = products[0].Str("id"), name = "Jo", email = "jo@example.com" }));
        Assert.Equal(201, (int)res.StatusCode);
        var o = await TestKit.Json(res);
        Assert.Equal(new[] { "order", "orderToken" }, o.Select(kv => kv.Key));
        Assert.Equal(new[] { "id", "productId", "productName", "quantity", "amount", "currency", "buyerName", "buyerEmail", "status", "createdAt", "paidAt" }, o.Obj("order")!.Select(kv => kv.Key));
        var id = o.Obj("order").Str("id");
        Assert.Equal(404, (int)(await TestKit.Send(client, HttpMethod.Get, $"/api/kit/orders/{id}", null, ("X-Order-Token", "wrong"))).StatusCode);
        Assert.Equal(id, (await TestKit.Json(await TestKit.Send(client, HttpMethod.Get, $"/api/kit/orders/{id}", null, ("X-Order-Token", o.Str("orderToken"))))).Obj("order").Str("id"));
        Assert.Equal(id, (await TestKit.Json(await t.AsHost().Get("/api/kit/host/overview"))).Arr("orders")![0].Str("id"));
    }

    [Fact]
    public async Task Get_host_overview()
    {
        var body = await TestKit.Json(await t.AsHost().Get("/api/kit/host/overview"));
        Assert.Equal(("demo", 1, 2, 0, 0), (body.Str("mode"), body.Arr("waiting")!.Count, body.Arr("upcoming")!.Count, body.Arr("events")!.Count, body.Arr("orders")!.Count));
        Assert.NotNull(body.Arr("waiting")![0].Obj("booking").Get("status"));
        Assert.NotNull(body.Arr("upcoming")![0].Arr("bookings"));
    }

    [Fact]
    public async Task Post_host_sessions()
    {
        var host = t.AsHost();
        var start = KitTime.Iso(t.Clock.Now.AddDays(2).ToUnixTimeMilliseconds());
        var res = await host.Post("/api/kit/host/sessions", new { title = "Extra", startsAt = start });
        Assert.Equal(422, (int)res.StatusCode);
        Assert.Equal("This kit books sessions from free times instead.", (await TestKit.Json(res)).Str("message"));
        t.UseCase("classroom");
        res = await host.Post("/api/kit/host/sessions", new { title = "Algebra", startsAt = start, durationMin = 2, capacity = 99999 });
        Assert.Equal(201, (int)res.StatusCode);
        var s = (await TestKit.Json(res)).Obj("session")!;
        Assert.Equal(("Algebra", 5, 10000, "group"), (s.Str("title"), s.Int("durationMin"), s.Int("capacity"), s.Str("kind")));
    }

    [Fact]
    public async Task Post_host_booking_admit()
    {
        var host = t.AsHost();
        var waiting = (await TestKit.Json(await host.Get("/api/kit/host/overview"))).Arr("waiting")![0].Obj("booking").Str("id");
        Assert.Equal("admitted", (await TestKit.Json(await host.Post($"/api/kit/host/bookings/{waiting}/admit"))).Obj("booking").Str("status"));
        Assert.Equal(404, (int)(await host.Post("/api/kit/host/bookings/b_nope/admit")).StatusCode);
    }

    [Fact]
    public async Task Post_host_session_join()
    {
        t.FakeDemo();
        var host = t.AsHost();
        var session = (await TestKit.Json(await host.Get("/api/kit/host/overview"))).Arr("upcoming")![0].Obj("session").Str("id");
        var join = (await TestKit.Json(await host.Post($"/api/kit/host/sessions/{session}/join", new { name = "Dr. Ada" }))).Obj("join")!;
        Assert.Equal(("host", "Dr. Ada", true), (join.Str("role"), join.Str("displayName"), join.True("demo")));
        Assert.Equal("host", t.Http.Last("demo/token").Str("role"));
        var missing = await host.Post("/api/kit/host/sessions/s_nope/join");
        Assert.Equal(404, (int)missing.StatusCode);
        Assert.Equal("not_found", (await TestKit.Json(missing)).Str("error"));
    }

    [Fact]
    public async Task Get_host_contacts_and_recordings()
    {
        var host = t.AsHost();
        var contacts = (await TestKit.Json(await host.Get("/api/kit/host/contacts"))).Arr("contacts")!;
        Assert.Equal(6, contacts.Count);
        Assert.Equal("""{"id":"demo-1","name":"Jordan Reyes","email":"jordan@example.com"}""", contacts[0]!.ToJsonString());
        Assert.Equal("mateo@example.com", contacts[4].Str("email"));
        Assert.Equal("""{"recordings":[]}""", await (await host.Get("/api/kit/host/recordings")).Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Unknown_routes_answer_404_json()
    {
        var client = t.Client();
        var res = await client.GetAsync("/api/kit/nope");
        Assert.Equal(404, (int)res.StatusCode);
        Assert.Equal("""{"error":"not_found","message":"No such kit API route."}""", await res.Content.ReadAsStringAsync());
        Assert.Equal(404, (int)(await client.GetAsync("/api/kit/bookings")).StatusCode);
        Assert.Equal(404, (int)(await client.PostAsync("/api/kit/health", TestKit.JsonContent(null))).StatusCode);
        Assert.Equal(404, (int)(await t.AsHost().Get("/api/kit/host/nope")).StatusCode);
        Assert.Equal(404, (int)(await client.GetAsync("/api/webhooks/meethour")).StatusCode);
    }
}
