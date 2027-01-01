using System.Text;
using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** Payments (contract "Payments"): paid bookings, products and orders, test payments and Stripe Checkout (HTTP faked). */
public sealed class PaymentsTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private KitService K => t.Service;

    private async Task<NewBookingAnswer> BookPaidSession()
    {
        t.UseCase("paid-sessions");
        var s = K.Sessions().Sessions[0];
        return await K.CreateBooking(TestKit.Body(new { name = "Jordan Reyes", email = "jordan@example.com", sessionId = s.Id }));
    }

    private void UseStripe()
    {
        t.Set("STRIPE_SECRET_KEY", "sk_test_kit");
        t.Set("STRIPE_WEBHOOK_SECRET", "whsec_kit");
        t.Http.On("stripe.test/v1/checkout/sessions", new { id = "cs_test_1", url = "https://checkout.stripe.com/c/pay/cs_test_1" });
    }

    [Fact]
    public void Config_payments_follow_the_use_case_and_the_env()
    {
        Assert.Null(t.Kit.Payments());
        t.UseCase("paid-sessions");
        Assert.Equal(new Payments("test", "booking", 2500, "USD", "Seat"), t.Kit.Payments());
        t.Set("KIT_PRICE", "1999");
        t.Set("KIT_CURRENCY", "eur");
        Assert.Equal(new Payments("test", "booking", 1999, "EUR", "Seat"), t.Kit.Payments());
        t.Set("STRIPE_SECRET_KEY", "sk_test_kit");
        Assert.Equal("stripe", t.Kit.Payments()!.Provider);
        t.UseCase("live-shopping");
        var p = t.Kit.Payments()!;
        Assert.Equal(("products", (int?)null), (p.Mode, p.Price));
    }

    [Fact]
    public async Task Paid_bookings_are_unpaid_until_paid_and_cannot_join_before()
    {
        t.FakeDemo();
        var r = await BookPaidSession();
        Assert.Equal(("unpaid", 2500, "USD"), (r.Booking.PaymentStatus, r.Booking.Amount, r.Booking.Currency));
        var e = await TestKit.Fails(() => K.JoinBooking(r.Booking.Id, r.GuestToken), "payment_required", 402);
        Assert.Equal(t.Kit.UseCase().Obj("copy").Obj("pay").Str("required"), e.Message);
        await TestKit.Fails(() => K.Pay(r.Booking.Id, "wrong", new JsonObject(), "http://kit.test"), "not_found", 404);

        var paid = await K.Pay(r.Booking.Id, r.GuestToken, new JsonObject(), "http://kit.test");
        Assert.Equal("paid", paid.Booking.PaymentStatus);
        Assert.NotNull(paid.Booking.PaidAt);
        Assert.Null(paid.CheckoutUrl);
        Assert.Equal(0, t.Http.Count("stripe")); // test payments never call Stripe
        Assert.Equal("paid", (await K.Pay(r.Booking.Id, r.GuestToken, new JsonObject(), "http://kit.test")).Booking.PaymentStatus);
        Assert.True((await K.JoinBooking(r.Booking.Id, r.GuestToken)).Join.Demo);
    }

    [Fact]
    public async Task Bookings_of_use_cases_without_payments_have_nothing_to_pay()
    {
        var r = await K.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = t.FirstFreeSlot() }));
        Assert.Equal("none", r.Booking.PaymentStatus);
        Assert.Null(r.Booking.Amount);
        await TestKit.Fails(() => K.Pay(r.Booking.Id, r.GuestToken, new JsonObject(), "http://kit.test"), "no_payment", 409);
    }

    [Fact]
    public void Sample_bookings_of_paid_use_cases_are_paid()
    {
        t.UseCase("paid-sessions");
        var bookings = K.Overview().Upcoming.SelectMany(u => u.Bookings).ToList();
        Assert.NotEmpty(bookings);
        Assert.All(bookings, b => Assert.Equal("paid", b.PaymentStatus));
    }

    [Fact]
    public async Task Stripe_checkout_for_a_booking_sends_the_contract_fields()
    {
        UseStripe();
        var r = await BookPaidSession();
        var answer = await K.Pay(r.Booking.Id, r.GuestToken, TestKit.Body(new { returnUrl = "https://elsewhere.example/steal" }), "http://localhost:5000");
        Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", answer.CheckoutUrl);
        Assert.Equal("unpaid", answer.Booking.PaymentStatus);
        var sent = t.Http.LastRequest("checkout/sessions")!;
        Assert.Equal("Bearer sk_test_kit", sent.Authorization);
        var form = System.Web.HttpUtility.ParseQueryString(sent.Body);
        Assert.Equal("payment", form["mode"]);
        Assert.Equal("usd", form["line_items[0][price_data][currency]"]);
        Assert.Equal("2500", form["line_items[0][price_data][unit_amount]"]);
        Assert.StartsWith("Seat: ", form["line_items[0][price_data][product_data][name]"]);
        Assert.Equal("1", form["line_items[0][quantity]"]);
        Assert.Equal("jordan@example.com", form["customer_email"]);
        Assert.Equal(r.Booking.Id, form["client_reference_id"]);
        Assert.Equal(r.Booking.Id, form["metadata[booking_id]"]);
        // returnUrl outside the kit is not used: back to the kit's own waiting page (KIT_PUBLIC_URL).
        Assert.StartsWith($"http://kit.test/visit/{r.Booking.Id}/waiting?t=", form["success_url"]);
        Assert.EndsWith("&paid=1", form["success_url"]);
        Assert.Equal($"http://kit.test/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}", form["cancel_url"]);
        Assert.Equal("cs_test_1", t.Store.Load().Bookings.First(b => b.Id == r.Booking.Id).CheckoutId);

        // A returnUrl inside the kit is used.
        await K.Pay(r.Booking.Id, r.GuestToken, TestKit.Body(new { returnUrl = "http://kit.test/visit/x?back=1" }), "http://localhost:5000");
        Assert.Equal("http://kit.test/visit/x?back=1", System.Web.HttpUtility.ParseQueryString(t.Http.LastRequest("checkout/sessions")!.Body)["success_url"]);
    }

    [Fact]
    public async Task Without_webhooks_reading_the_booking_asks_stripe_whether_it_was_paid()
    {
        UseStripe();
        var r = await BookPaidSession();
        await K.Pay(r.Booking.Id, r.GuestToken, new JsonObject(), "http://kit.test");
        t.Http.On("checkout/sessions/cs_test_1", new { id = "cs_test_1", payment_status = "unpaid" });
        Assert.Equal("unpaid", (await K.GetBooking(r.Booking.Id, r.GuestToken)).Booking.PaymentStatus);
        t.Http.On("checkout/sessions/cs_test_1", new { id = "cs_test_1", payment_status = "paid" });
        Assert.Equal("paid", (await K.GetBooking(r.Booking.Id, r.GuestToken)).Booking.PaymentStatus);
        Assert.Equal(HttpMethod.Get, t.Http.LastRequest("checkout/sessions/cs_test_1")!.Method);
    }

    [Fact]
    public async Task Stripe_errors_answer_502_payment_provider()
    {
        t.Set("STRIPE_SECRET_KEY", "sk_test_kit");
        t.Http.On("stripe.test", new { error = new { message = "Invalid API Key provided" } }, 401);
        var r = await BookPaidSession();
        var res = await TestKit.Send(t.Client(), HttpMethod.Post, $"/api/kit/bookings/{r.Booking.Id}/pay", new { }, ("X-Booking-Token", r.GuestToken));
        Assert.Equal(502, (int)res.StatusCode);
        var body = await TestKit.Json(res);
        Assert.Equal(("payment_provider", "Invalid API Key provided"), (body.Str("error"), body.Str("message")));
    }

    [Fact]
    public async Task Products_and_test_orders()
    {
        Assert.Empty(K.Products().Products);
        t.UseCase("live-shopping");
        var products = K.Products().Products;
        Assert.Equal(4, products.Count);
        Assert.Equal(new PublicProduct("p_1", "Linen apron", "Stonewashed linen, adjustable straps.", 3200, "USD", ""), products[0]);

        await TestKit.Fails(() => K.CreateOrder(TestKit.Body(new { productId = "nope", name = "Jo", email = "jo@example.com" }), "http://kit.test"), "not_found", 404);
        await TestKit.Fails(() => K.CreateOrder(TestKit.Body(new { productId = "p_1", name = "", email = "jo@example.com" }), "http://kit.test"), "invalid", 422);
        await TestKit.Fails(() => K.CreateOrder(TestKit.Body(new { productId = "p_1", name = "Jo", email = "nope" }), "http://kit.test"), "invalid", 422);

        var o = await K.CreateOrder(TestKit.Body(new { productId = "p_2", quantity = 3, name = "Jordan Reyes", email = "Jordan@Example.com" }), "http://kit.test");
        Assert.Equal(("paid", 5400, 3, "USD", "Ceramic mug", "jordan@example.com"), (o.Order.Status, o.Order.Amount, o.Order.Quantity, o.Order.Currency, o.Order.ProductName, o.Order.BuyerEmail));
        Assert.NotNull(o.Order.PaidAt);
        Assert.Null(o.CheckoutUrl);
        Assert.True(o.OrderToken!.Length >= 43);
        Assert.Equal(KitStore.Hash(o.OrderToken), t.Store.Load().Orders.Single().TokenHash);
        Assert.Equal(10, (await K.CreateOrder(TestKit.Body(new { productId = "p_3", quantity = 99, name = "Jo", email = "jo@example.com" }), "http://kit.test")).Order.Quantity);
        Assert.Equal(1, (await K.CreateOrder(TestKit.Body(new { productId = "p_3", quantity = "x", name = "Jo", email = "jo@example.com" }), "http://kit.test")).Order.Quantity);

        Assert.Equal(o.Order.Id, (await K.GetOrder(o.Order.Id, o.OrderToken)).Order.Id);
        await TestKit.Fails(() => K.GetOrder(o.Order.Id, "wrong"), "not_found", 404);
        Assert.Equal(o.Order.Id, K.Overview().Orders.Last().Id);
        Assert.Equal(3, K.Overview().Orders.Count);
    }

    [Fact]
    public async Task Kit_config_products_replace_the_catalog_list()
    {
        t.WriteKitConfig(new { theme = "clinic", useCase = "fundraising", products = new object[] { new { id = "g1", name = "Give $5", price = 500, currency = "eur", image = "https://example.com/g.png" }, new { id = "bad", name = "No price" } } });
        var p = Assert.Single(K.Products().Products);
        Assert.Equal(new PublicProduct("g1", "Give $5", "", 500, "EUR", "https://example.com/g.png"), p);
        var o = await K.CreateOrder(TestKit.Body(new { productId = "g1", name = "Jo", email = "jo@example.com" }), "http://kit.test");
        Assert.Equal(("EUR", 500), (o.Order.Currency, o.Order.Amount));
    }

    [Fact]
    public async Task Stripe_checkout_for_an_order()
    {
        UseStripe();
        t.UseCase("live-shopping");
        var o = await K.CreateOrder(TestKit.Body(new { productId = "p_1", quantity = 2, name = "Jo", email = "jo@example.com" }), "http://kit.test");
        Assert.Equal(("unpaid", "https://checkout.stripe.com/c/pay/cs_test_1"), (o.Order.Status, o.CheckoutUrl));
        var form = System.Web.HttpUtility.ParseQueryString(t.Http.LastRequest("checkout/sessions")!.Body);
        Assert.Equal(("3200", "2", "Linen apron", o.Order.Id), (form["line_items[0][price_data][unit_amount]"], form["line_items[0][quantity]"], form["line_items[0][price_data][product_data][name]"], form["metadata[order_id]"]));
        Assert.Equal($"http://kit.test/?order={o.Order.Id}&paid=1", form["success_url"]);
        Assert.Equal("http://kit.test/", form["cancel_url"]);
        t.Http.On("checkout/sessions/cs_test_1", new { payment_status = "paid" });
        Assert.Equal("paid", (await K.GetOrder(o.Order.Id, o.OrderToken)).Order.Status);
    }

    [Fact]
    public async Task Stripe_webhooks_mark_bookings_and_orders_paid_only_when_signed()
    {
        UseStripe();
        var r = await BookPaidSession();
        var body = System.Text.Json.JsonSerializer.Serialize(new { type = "checkout.session.completed", data = new { @object = new { id = "cs_1", payment_status = "paid", metadata = new { booking_id = r.Booking.Id } } } });
        var raw = Encoding.UTF8.GetBytes(body);
        var now = t.Clock.Now.ToUnixTimeSeconds();
        TestKit.Fails(() => K.ReceiveStripeWebhook(raw, null), "bad_signature", 400);
        TestKit.Fails(() => K.ReceiveStripeWebhook(raw, "t=1,v1=bad"), "bad_signature", 400);
        TestKit.Fails(() => K.ReceiveStripeWebhook(raw, StripeClient.SignatureHeader(raw, "another-secret", now)), "bad_signature", 400);
        TestKit.Fails(() => K.ReceiveStripeWebhook(raw, StripeClient.SignatureHeader(raw, "whsec_kit", now - 301)), "bad_signature", 400); // too old
        TestKit.Fails(() => K.ReceiveStripeWebhook(Encoding.UTF8.GetBytes(body + " "), StripeClient.SignatureHeader(raw, "whsec_kit", now)), "bad_signature", 400); // other bytes
        Assert.Equal("unpaid", t.Store.Load().Bookings.First(b => b.Id == r.Booking.Id).PaymentStatus);

        K.ReceiveStripeWebhook(raw, $"t={now},v1=0000,{StripeClient.SignatureHeader(raw, "whsec_kit", now).Split(',')[1]}");
        Assert.Equal("paid", t.Store.Load().Bookings.First(b => b.Id == r.Booking.Id).PaymentStatus);

        var bad = Encoding.UTF8.GetBytes("not json");
        TestKit.Fails(() => K.ReceiveStripeWebhook(bad, StripeClient.SignatureHeader(bad, "whsec_kit", now)), "invalid", 400);
    }

    [Fact]
    public async Task Stripe_webhook_route_answers_received_true()
    {
        t.Set("STRIPE_WEBHOOK_SECRET", "whsec_kit");
        t.UseCase("live-shopping");
        var order = await K.CreateOrder(TestKit.Body(new { productId = "p_1", name = "Jo", email = "jo@example.com" }), "http://kit.test");
        t.Store.Update(db => { db.Orders[0].Status = "unpaid"; db.Orders[0].PaidAt = null; });
        var body = System.Text.Json.JsonSerializer.Serialize(new { type = "checkout.session.completed", data = new { @object = new { payment_status = "paid", metadata = new { order_id = order.Order.Id } } } });
        var client = t.Client();
        var res = await TestKit.Send(client, HttpMethod.Post, "/api/webhooks/stripe", body,
            ("Stripe-Signature", StripeClient.SignatureHeader(Encoding.UTF8.GetBytes(body), "whsec_kit", t.Clock.Now.ToUnixTimeSeconds())));
        Assert.Equal(200, (int)res.StatusCode);
        Assert.Equal("""{"received":true}""", await res.Content.ReadAsStringAsync());
        Assert.Equal("paid", t.Store.Load().Orders[0].Status);
        Assert.Equal(400, (int)(await TestKit.Send(client, HttpMethod.Post, "/api/webhooks/stripe", body, ("Stripe-Signature", "t=1,v1=bad"))).StatusCode);
    }
}
