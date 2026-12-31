// The kit API client against a fake HTTP handler: every route (method, path, headers, body), the errors as codes
// (network, time-out, not JSON, 401, 402 payment / plan, 404, 409), payments, orders and the observer.
using System.Text.Json;
using MeetHourKit.Api;

namespace MeetHourKit.Tests;

public class ApiClientTests
{
    static JsonElement Body(Call c) => JsonDocument.Parse(c.Body ?? "null").RootElement;
    static string? H(Call c, string name) => c.Headers.TryGetValue(name, out var v) ? v : null;

    [Fact]
    public void Base_url_is_the_explicit_address_else_the_simulator_or_emulator_host()
    {
        Assert.Equal("http://192.168.1.20:3000", ApiBase.Resolve("http://192.168.1.20:3000/", android: false));
        Assert.Equal("http://kit.example.com", ApiBase.Resolve("kit.example.com", android: true));
        Assert.Equal("http://localhost:3000", ApiBase.Resolve("", android: false));
        Assert.Equal("http://10.0.2.2:3000", ApiBase.Resolve(null, android: true));
        Assert.Equal("http://localhost:4130", ApiBase.Resolve("", android: false, 4130));
        Assert.Equal("http://10.0.2.2:8080", ApiBase.Resolve(null, android: true, 8080));
        Assert.Equal("http://192.168.1.20:5000", ApiBase.Resolve("http://192.168.1.20:5000", android: true, 8080));
        Assert.Equal("https://kit.example.com", ApiBase.Normalise("https://kit.example.com///"));
    }

    [Fact]
    public async Task Health_and_config_with_the_server_theme_use_case_and_payments()
    {
        var config = JsonSerializer.Serialize(new
        {
            mode = "demo", appName = "Clinic", hostCodeHint = "demo", conference = new { domain = "meethour.io" },
            theme = new { key = "clinic", name = "Clinic", colors = new { primary = "#0f766e", primary_hover = "#115e59", dark = "#042f2e", accent = "#f59e0b" }, texts = new { title = "Care", text1 = "a", text2 = "b" } },
            useCase = new { key = "telehealth", flow = "one_to_one", copy = new { cta = "Book a visit", waiting = new { title = "Waiting", tips = new[] { "One", "Two" } } }, session = new { noun = "visit", nounPlural = "visits", durationMin = 30, capacity = 1 } },
            payments = (object?)null,
        });
        var fake = new FakeHandler()
            .On("/api/kit/health", 200, """{"ok":true,"mode":"demo","theme":"clinic","useCase":"telehealth","version":"1.1.0"}""")
            .On("/api/kit/config", 200, config);
        var api = new KitApiClient("http://localhost:4130", fake);
        var health = await api.HealthAsync();
        Assert.True(health.Ok);
        Assert.Equal("1.1.0", health.Version);
        var c = await api.ConfigAsync();
        Assert.Equal("demo", c.Mode);
        Assert.Equal("demo", c.HostCodeHint);
        Assert.Equal("#115e59", c.Theme!.Colors.PrimaryHover);
        Assert.Equal("Book a visit", c.UseCase!.Copy.Cta);
        Assert.Equal(["One", "Two"], c.UseCase.Copy.Waiting.List("tips"));
        Assert.Equal("Waiting", c.UseCase.Copy.Waiting.Get("title"));
        Assert.True(c.PaymentsSaid);
        Assert.Null(c.Payments);
        Assert.Equal(HttpMethod.Get, fake.Calls[1].Method);
        Assert.Equal("application/json", H(fake.Calls[1], "Accept"));

        // A 1.0 server sends no payments field at all.
        var old = new KitApiClient("http://localhost:4130", new FakeHandler().On("/api/kit/config", 200, """{"mode":"live"}"""));
        Assert.False((await old.ConfigAsync()).PaymentsSaid);
    }

    [Fact]
    public async Task Sends_the_booking_token_to_guest_endpoints_and_JSON_bodies_to_POSTs()
    {
        var fake = new FakeHandler()
            .On("/api/kit/bookings", 201, """{"booking":{"id":"b_1","paymentStatus":"none"},"session":{"id":"s_1"},"guestToken":"tok"}""")
            .On("/api/kit/bookings/b_1", 200, """{"booking":{"id":"b_1","status":"booked"},"session":{"id":"s_1"}}""")
            .On("/api/kit/bookings/b_1/checkin", 200, """{"booking":{"id":"b_1","status":"waiting"}}""")
            .On("/api/kit/bookings/b_1/join", 200, """{"join":{"domain":"meethour.io","meetingId":"MHR1","jwt":"j","passcode":"p","displayName":"Jordan","role":"guest","demo":true,"joinUrl":"https://meethour.io/MHR1?pcode=p&mt=j"}}""");
        var api = new KitApiClient("http://localhost:3000", fake);

        var booked = await api.BookAsync(new BookRequest("Jordan Reyes", "jordan@example.com", "", StartsAt: "2026-12-30T10:00:00.000Z"));
        Assert.Equal("tok", booked.GuestToken);
        var first = fake.Calls[0];
        Assert.Equal(HttpMethod.Post, first.Method);
        Assert.Equal("application/json", first.ContentType);
        Assert.Equal("Jordan Reyes", Body(first).GetProperty("name").GetString());
        Assert.Equal("2026-12-30T10:00:00.000Z", Body(first).GetProperty("startsAt").GetString());
        Assert.False(Body(first).TryGetProperty("sessionId", out _));
        Assert.Null(H(first, "X-Booking-Token"));

        await api.BookingAsync("b_1", "tok");
        Assert.Equal("http://localhost:3000/api/kit/bookings/b_1", fake.Calls[1].Url);
        Assert.Equal(HttpMethod.Get, fake.Calls[1].Method);
        Assert.Equal("tok", H(fake.Calls[1], "X-Booking-Token"));
        Assert.Null(H(fake.Calls[1], "X-Host-Code"));

        var checkedIn = await api.CheckinAsync("b_1", "tok");
        Assert.Equal("waiting", checkedIn.Booking.Status);
        Assert.Equal("tok", H(fake.Calls[2], "X-Booking-Token"));
        Assert.Equal("{}", fake.Calls[2].Body);

        var join = await api.JoinAsync("b_1", "tok");
        Assert.Equal("MHR1", join.Join.MeetingId);
        Assert.Equal("https://meethour.io/MHR1?pcode=p&mt=j", join.Join.JoinUrl);
        Assert.Equal(HttpMethod.Post, fake.Calls[3].Method);
    }

    [Fact]
    public async Task Group_and_webinar_bookings_send_the_session_queue_bookings_neither()
    {
        var fake = new FakeHandler()
            .On("/api/kit/sessions", 200, """{"sessions":[{"id":"s_2","title":"Algebra","kind":"group","seatsLeft":3,"capacity":20}]}""")
            .On("/api/kit/bookings", 201, """{"booking":{"id":"b_2"},"session":{"id":"s_2"},"guestToken":"t2"}""");
        var api = new KitApiClient("http://localhost:3000", fake);
        var sessions = await api.SessionsAsync();
        Assert.Equal(3, sessions.Sessions[0].SeatsLeft);
        await api.BookAsync(new BookRequest("Sam", "sam@example.com", SessionId: "s_2"));
        Assert.Equal("s_2", Body(fake.Calls[1]).GetProperty("sessionId").GetString());
        Assert.False(Body(fake.Calls[1]).TryGetProperty("startsAt", out _));
        await api.BookAsync(new BookRequest("Sam", ""));
        Assert.False(Body(fake.Calls[2]).TryGetProperty("sessionId", out _));
        Assert.False(Body(fake.Calls[2]).TryGetProperty("startsAt", out _));
    }

    [Fact]
    public async Task Sends_the_host_code_to_host_endpoints()
    {
        var fake = new FakeHandler()
            .On("/api/kit/host/login", 200, """{"ok":true}""")
            .On("/api/kit/host/overview", 200, """{"waiting":[],"upcoming":[{"session":{"id":"s_1","hasMeeting":true},"bookings":[]}],"events":[],"orders":[],"mode":"live"}""")
            .On("/api/kit/host/bookings/b_9/admit", 200, """{"booking":{"id":"b_9","status":"admitted"}}""")
            .On("/api/kit/host/sessions/s_1/join", 200, """{"join":{"meetingId":"MHR1","role":"host","jwt":"j"}}""")
            .On("/api/kit/host/sessions", 201, """{"session":{"id":"s_3","title":"Algebra"}}""")
            .On("/api/kit/host/contacts", 200, """{"contacts":[{"id":"c_1","name":"Ada","email":"ada@example.com"}]}""")
            .On("/api/kit/host/recordings", 200, """{"recordings":[]}""")
            .On("/api/kit/host/webhook-test", 200, """{"event":{"id":"e_1","type":"test","verified":true}}""");
        var api = new KitApiClient("http://10.0.2.2:3000/", fake);

        Assert.True((await api.HostLoginAsync("demo")).Ok);
        Assert.Equal("demo", Body(fake.Calls[0]).GetProperty("code").GetString());
        Assert.Null(H(fake.Calls[0], "X-Host-Code"));

        var overview = await api.HostOverviewAsync("demo");
        Assert.Equal("http://10.0.2.2:3000/api/kit/host/overview", fake.Calls[1].Url);
        Assert.Equal("demo", H(fake.Calls[1], "X-Host-Code"));
        Assert.Equal("live", overview.Mode);
        Assert.True(overview.Upcoming[0].Session.HasMeeting);

        await api.HostAdmitAsync("demo", "b_9");
        Assert.Equal(HttpMethod.Post, fake.Calls[2].Method);
        Assert.Equal("demo", H(fake.Calls[2], "X-Host-Code"));

        var join = await api.HostJoinAsync("demo", "s_1", "Doctor");
        Assert.Equal("host", join.Join.Role);
        Assert.Equal("Doctor", Body(fake.Calls[3]).GetProperty("name").GetString());

        await api.HostCreateSessionAsync("demo", new NewSessionRequest("Algebra", "2026-12-31T10:00:00.000Z", 45, 20));
        var created = Body(fake.Calls[4]);
        Assert.Equal("Algebra", created.GetProperty("title").GetString());
        Assert.Equal(45, created.GetProperty("durationMin").GetInt32());
        Assert.Equal(20, created.GetProperty("capacity").GetInt32());

        Assert.Equal("Ada", (await api.HostContactsAsync("demo")).Contacts[0].Name);
        Assert.Empty((await api.HostRecordingsAsync("demo")).Recordings);
        Assert.Equal("test", (await api.HostWebhookTestAsync("demo")).Event.Type);
        Assert.All(fake.Calls.Skip(1), c => Assert.Equal("demo", H(c, "X-Host-Code")));
    }

    [Fact]
    public async Task Encodes_path_and_query_parts()
    {
        var fake = new FakeHandler().On("/api/kit/slots", 200, """{"date":"2026-12-30","timezone":"UTC","slots":[{"startsAt":"2026-12-30T09:00:00Z","available":true}]}""");
        var api = new KitApiClient("http://localhost:3000", fake);
        var slots = await api.SlotsAsync("2026-12-30");
        Assert.True(slots.Slots[0].Available);
        Assert.Equal("http://localhost:3000/api/kit/slots?date=2026-12-30", fake.Calls[0].Url);
        await Assert.ThrowsAsync<KitApiException>(() => api.BookingAsync("b/../x", "t"));
        Assert.Equal("http://localhost:3000/api/kit/bookings/b%2F..%2Fx", fake.Calls[1].Url);
    }

    [Fact]
    public async Task Maps_API_errors_to_their_codes_with_the_extra_fields()
    {
        var fake = new FakeHandler()
            .On("/api/kit/bookings/b_1/join", 409, """{"error":"too_early","message":"It is too early to join.","startsAt":"2026-12-30T10:00:00Z"}""")
            .On("/api/kit/bookings/b_2/join", 503, """{"error":"demo_unavailable","message":"Demo meetings are switched off."}""")
            .On("/api/kit/bookings/b_3/join", 409, """{"error":"not_admitted","message":"Wait to be let in."}""")
            .On("/api/kit/bookings", 409, """{"error":"full","message":"This class is full."}""")
            .On("/api/kit/host/overview", 401, """{"error":"host_auth","message":"Sign in with the host code."}""");
        var api = new KitApiClient("http://localhost:3000", fake);

        var early = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_1", "t"));
        Assert.Equal("too_early", early.Code);
        Assert.Equal(409, early.Status);
        Assert.Equal("2026-12-30T10:00:00Z", early.BodyString("startsAt"));
        Assert.Equal("http://localhost:3000/api/kit/bookings/b_1/join", early.Url);

        var demo = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_2", "t"));
        Assert.True(demo.IsDemoUnavailable);
        Assert.Equal("Demo meetings are switched off.", demo.Message);

        var notAdmitted = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_3", "t"));
        Assert.Equal("not_admitted", notAdmitted.Code);
        Assert.False(notAdmitted.IsPaymentRequired);

        var full = await Assert.ThrowsAsync<KitApiException>(() => api.BookAsync(new BookRequest("Sam", "sam@example.com", SessionId: "s_1")));
        Assert.Equal("full", full.Code);

        var auth = await Assert.ThrowsAsync<KitApiException>(() => api.HostOverviewAsync("wrong"));
        Assert.True(auth.IsHostAuth);
        Assert.False(auth.IsUnreachable);
    }

    [Fact]
    public async Task Reports_an_unreachable_server_with_the_url_it_tried()
    {
        var api = new KitApiClient("http://localhost:3000", new FakeHandler().Throw("/api/kit/config", new HttpRequestException("Connection refused")));
        var e = await Assert.ThrowsAsync<KitApiException>(() => api.ConfigAsync());
        Assert.True(e.IsUnreachable);
        Assert.Equal("network", e.Code);
        Assert.Equal(0, e.Status);
        Assert.Equal("http://localhost:3000/api/kit/config", e.Url);
        Assert.Contains("http://localhost:3000", e.Message);
    }

    [Fact]
    public async Task Times_out_a_server_that_never_answers()
    {
        var api = new KitApiClient("http://localhost:3000", new FakeHandler().Hang("/api/kit/health"), TimeSpan.FromMilliseconds(50));
        var e = await Assert.ThrowsAsync<KitApiException>(() => api.HealthAsync());
        Assert.Equal("timeout", e.Code);
        Assert.True(e.IsUnreachable);
    }

    [Fact]
    public async Task Explains_answers_that_are_not_JSON()
    {
        var api = new KitApiClient("http://localhost:3000", new FakeHandler()
            .On("/api/kit/health", 200, "<html>hello</html>")
            .On("/api/kit/config", 502, "<html>Bad gateway</html>"));
        var notJson = await Assert.ThrowsAsync<KitApiException>(() => api.HealthAsync());
        Assert.Equal("bad_response", notJson.Code);
        var gateway = await Assert.ThrowsAsync<KitApiException>(() => api.ConfigAsync());
        Assert.Equal("http_502", gateway.Code);
        Assert.Equal(502, gateway.Status);
        Assert.Equal("The kit server answered 502.", gateway.Message);
    }

    // ---- 1.1: payments, products, orders, observer ------------------------------------------------------------------

    const string Unpaid = """{"id":"b_1","sessionId":"s_1","name":"Jordan Reyes","email":"jordan@example.com","status":"booked","paymentStatus":"unpaid","amount":2500,"currency":"USD"}""";
    const string Paid = """{"id":"b_1","sessionId":"s_1","name":"Jordan Reyes","email":"jordan@example.com","status":"booked","paymentStatus":"paid","amount":2500,"currency":"USD"}""";

    [Fact]
    public async Task Pays_a_booking_with_its_token_test_payments_paid_at_once()
    {
        var fake = new FakeHandler().On("/api/kit/bookings/b_1/pay", 200, $$"""{"booking":{{Paid}}}""");
        var api = new KitApiClient("http://localhost:4130", fake);
        var r = await api.PayAsync("b_1", "tok");
        Assert.Equal("paid", r.Booking.PaymentStatus);
        Assert.Null(r.CheckoutUrl);
        Assert.Equal("http://localhost:4130/api/kit/bookings/b_1/pay", fake.Calls[0].Url);
        Assert.Equal(HttpMethod.Post, fake.Calls[0].Method);
        Assert.Equal("tok", H(fake.Calls[0], "X-Booking-Token"));
        Assert.Equal("{}", fake.Calls[0].Body);
    }

    [Fact]
    public async Task Passes_returnUrl_and_hands_back_the_Stripe_Checkout_url()
    {
        var fake = new FakeHandler().On("/api/kit/bookings/b_1/pay", 200, $$"""{"booking":{{Unpaid}},"checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_1"}""");
        var api = new KitApiClient("http://localhost:4130", fake);
        var r = await api.PayAsync("b_1", "tok", "http://localhost:4130/visit/b_1");
        Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", r.CheckoutUrl);
        Assert.Equal(2500, r.Booking.Amount);
        Assert.Equal("http://localhost:4130/visit/b_1", Body(fake.Calls[0]).GetProperty("returnUrl").GetString());
    }

    [Fact]
    public async Task Lists_products_and_places_an_order_without_any_token()
    {
        var fake = new FakeHandler()
            .On("/api/kit/products", 200, """{"products":[{"id":"p_1","name":"Linen apron","description":"Hand-made","price":3200,"currency":"USD","imageUrl":""}]}""")
            .On("/api/kit/orders", 201, """{"order":{"id":"o_1","productId":"p_1","productName":"Linen apron","quantity":2,"amount":6400,"currency":"USD","buyerName":"Jordan Reyes","buyerEmail":"jordan@example.com","status":"paid","createdAt":"2026-12-31T10:00:00Z","paidAt":"2026-12-31T10:00:00Z"},"orderToken":"otok"}""");
        var api = new KitApiClient("http://localhost:4130", fake);
        var products = await api.ProductsAsync();
        Assert.Equal(3200, products.Products[0].Price);
        Assert.Equal(HttpMethod.Get, fake.Calls[0].Method);
        var r = await api.OrderAsync(new OrderRequest("p_1", 2, "Jordan Reyes", "jordan@example.com"));
        Assert.Equal("otok", r.OrderToken);
        Assert.Equal(6400, r.Order.Amount);
        Assert.Equal("http://localhost:4130/api/kit/orders", fake.Calls[1].Url);
        var body = Body(fake.Calls[1]);
        Assert.Equal("p_1", body.GetProperty("productId").GetString());
        Assert.Equal(2, body.GetProperty("quantity").GetInt32());
        Assert.False(body.TryGetProperty("returnUrl", out _));
        Assert.Null(H(fake.Calls[1], "X-Booking-Token"));
        Assert.Null(H(fake.Calls[1], "X-Order-Token"));
    }

    [Fact]
    public async Task Looks_an_order_up_with_X_Order_Token_never_the_booking_token()
    {
        var fake = new FakeHandler().On("/api/kit/orders/o_1", 200, """{"order":{"id":"o_1","status":"unpaid"}}""");
        var api = new KitApiClient("http://localhost:4130", fake);
        var r = await api.GetOrderAsync("o_1", "otok");
        Assert.Equal("unpaid", r.Order.Status);
        Assert.Equal(HttpMethod.Get, fake.Calls[0].Method);
        Assert.Equal("otok", H(fake.Calls[0], "X-Order-Token"));
        Assert.Null(H(fake.Calls[0], "X-Booking-Token"));
        await Assert.ThrowsAsync<KitApiException>(() => api.GetOrderAsync("o/1", "otok"));
        Assert.Equal("http://localhost:4130/api/kit/orders/o%2F1", fake.Calls[1].Url);
    }

    [Fact]
    public async Task Asks_to_observe_a_session_with_the_host_code_name_only_when_given()
    {
        var fake = new FakeHandler().On("/api/kit/host/sessions/s_1/observe", 200,
            """{"join":{"domain":"meethour.io","meetingId":"MHR1","jwt":"j","passcode":"p","displayName":"Quality reviewer (observer)","role":"observer","demo":true,"observerVisible":true,"conference":{"toolbar":["hangup"],"featureFlags":{"chat.enabled":false}}}}""");
        var api = new KitApiClient("http://localhost:4130", fake);
        var r = await api.HostObserveAsync("demo", "s_1");
        Assert.Equal("observer", r.Join.Role);
        Assert.True(r.Join.ObserverVisible);
        Assert.Equal(HttpMethod.Post, fake.Calls[0].Method);
        Assert.Equal("demo", H(fake.Calls[0], "X-Host-Code"));
        Assert.Equal("{}", fake.Calls[0].Body);
        await api.HostObserveAsync("demo", "s_1", "Sam");
        Assert.Equal("Sam", Body(fake.Calls[1]).GetProperty("name").GetString());
    }

    [Fact]
    public async Task Maps_402_payment_required_and_plan_required_apart()
    {
        var fake = new FakeHandler()
            .On("/api/kit/bookings/b_1/join", 402, """{"error":"payment_required","message":"Please pay to join."}""")
            .On("/api/kit/bookings/b_2/join", 402, """{"error":"plan_required","plan":"webinar","message":"This needs the Meet Hour Webinar plan."}""")
            .On("/api/kit/bookings/b_3/join", 402, "{}")
            .On("/api/kit/host/sessions/s_9/observe", 404, """{"error":"not_found","message":"This kit has no silent observer."}""");
        var api = new KitApiClient("http://localhost:4130", fake);

        var pay = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_1", "t"));
        Assert.Equal(402, pay.Status);
        Assert.True(pay.IsPaymentRequired);
        Assert.False(pay.IsPlanRequired);
        Assert.Equal("Please pay to join.", ApiErrors.Message(pay));

        var plan = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_2", "t"));
        Assert.True(plan.IsPlanRequired);
        Assert.False(plan.IsPaymentRequired);
        Assert.Equal("webinar", plan.BodyString("plan"));
        Assert.Equal("This needs the Meet Hour Webinar plan.", ApiErrors.Message(plan));

        // A bare 402 (an older or different server) still means "pay first".
        var bare = await Assert.ThrowsAsync<KitApiException>(() => api.JoinAsync("b_3", "t"));
        Assert.True(bare.IsPaymentRequired);
        Assert.Equal("Please pay to join.", ApiErrors.Message(bare));

        var none = await Assert.ThrowsAsync<KitApiException>(() => api.HostObserveAsync("demo", "s_9"));
        Assert.Equal(404, none.Status);
        Assert.False(none.IsPaymentRequired);
    }

    [Fact]
    public void Writes_a_clear_plan_required_sentence_when_the_server_sends_no_message()
    {
        var withPlan = new Dictionary<string, JsonElement> { ["plan"] = JsonDocument.Parse("\"webinar\"").RootElement };
        Assert.Equal("This needs the Meet Hour Webinar plan.", ApiErrors.PlanRequiredMessage(new KitApiException("The kit server answered 402.", "plan_required", 402, "", withPlan)));
        Assert.Equal("This needs a Meet Hour plan with this feature.", ApiErrors.PlanRequiredMessage(new KitApiException("", "plan_required", 402, "")));
        Assert.Equal("Developer", ApiErrors.PlanName("developer"));
        Assert.Equal("", ApiErrors.PlanName(null));
        Assert.Equal("boom", ApiErrors.Message(new InvalidOperationException("boom")));
    }
}
