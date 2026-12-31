// Use case features (payments, shop, observer, white-label, plans), the copy fallbacks, money, and the demo / live
// scheduling texts.
using MeetHourKit.Api;
using MeetHourKit.Kit;
using static MeetHourKit.Kit.Features;

namespace MeetHourKit.Tests;

public class FeaturesTests
{
    static UseCase Uc(string key) => TestCatalog.UseCase(key);

    static Booking Booking(string? paymentStatus = "unpaid", int? amount = 2500, string? currency = "USD") => new()
    {
        Id = "b_1", SessionId = "s_1", Name = "Jordan Reyes", Email = "jordan@example.com", Status = "booked",
        PaymentStatus = paymentStatus, Amount = amount, Currency = currency,
    };

    static Order Order(string status = "unpaid", string id = "o_1") => new()
    {
        Id = id, ProductId = "p_1", ProductName = "Linen apron", Quantity = 1, Amount = 3200, Currency = "USD",
        BuyerName = "Jordan Reyes", BuyerEmail = "jordan@example.com", Status = status, CreatedAt = "2026-12-31T10:00:00Z",
    };

    [Fact]
    public void Knows_which_use_cases_sell_bookings_sell_products_observe_and_are_white_label()
    {
        Payments? Sells(string k) => ResolvePayments(Uc(k), null, serverSaid: false);
        Assert.True(SellsBookings(Sells("paid-sessions")));
        Assert.True(SellsBookings(Sells("marketplace")));
        Assert.True(SellsProducts(Sells("live-shopping")));
        Assert.True(SellsProducts(Sells("fundraising")));
        foreach (var k in new[] { "telehealth", "classroom", "webinar", "support", "quality-review", "white-label" }) Assert.Null(Sells(k));
        Assert.True(HasObserver(Uc("quality-review")));
        Assert.False(HasObserver(Uc("telehealth")));
        Assert.True(IsWhiteLabel(Uc("white-label")));
        Assert.False(IsWhiteLabel(Uc("telehealth")));
    }

    [Fact]
    public void Follows_the_kit_server_payments_over_the_catalog_null_meaning_none()
    {
        var server = new Payments { Provider = "test", Mode = "booking", Price = 1500, Currency = "EUR", Label = "Seat" };
        Assert.Same(server, ResolvePayments(Uc("telehealth"), server, true));
        Assert.Null(ResolvePayments(Uc("paid-sessions"), null, true));
        Assert.True(IsTestPayments(ResolvePayments(Uc("paid-sessions"), server, true)));
        Assert.False(IsTestPayments(ResolvePayments(Uc("paid-sessions"), new Payments { Provider = "stripe", Mode = "booking" }, true)));
        // Before the server answers (or a 1.0 server): from the use case, provider unknown, so no test notice yet.
        var guessed = ResolvePayments(Uc("paid-sessions"), null, false)!;
        Assert.Null(guessed.Provider);
        Assert.Equal("booking", guessed.Mode);
        Assert.Equal(2500, guessed.Price);
        Assert.Equal("USD", guessed.Currency);
        Assert.Equal("Seat", guessed.Label);
        Assert.False(IsTestPayments(guessed));
        Assert.Null(ResolvePayments(Uc("telehealth"), new Payments { Provider = "test", Mode = null }, true));
    }

    [Fact]
    public void Shows_the_plan_badge_for_Webinar_plan_use_cases_only()
    {
        Assert.Equal(Uc("webinar").Copy.Plan!.Get("webinar"), PlanBadge(Uc("webinar")));
        Assert.NotNull(PlanBadge(Uc("live-shopping")));
        Assert.Null(PlanBadge(Uc("telehealth")));
        Assert.Equal(DefaultPlan.Webinar, PlanBadge(new UseCase { Plan = "webinar" }));
    }

    [Fact]
    public void Uses_the_catalog_texts_of_every_use_case_fundraising_says_Give()
    {
        foreach (var u in TestCatalog.Value.UseCases.Values)
        {
            Assert.Contains("{amount}", PayCopyOf(u).Button);
            Assert.False(string.IsNullOrWhiteSpace(ShopCopyOf(u).Title));
            Assert.False(string.IsNullOrWhiteSpace(ObserverCopyOf(u).Visible));
            Assert.False(string.IsNullOrWhiteSpace(PlanCopyOf(u).Webinar));
        }
        Assert.Equal("Give", ShopCopyOf(Uc("fundraising")).Buy);
        Assert.Equal("Give", ShopCopyOf(Uc("fundraising")).Title);
        Assert.Equal("Buy", ShopCopyOf(Uc("live-shopping")).Buy);
    }

    [Fact]
    public void Fills_texts_a_1_0_catalog_lacks_and_empty_ones_from_the_defaults()
    {
        var old = new UseCase { Copy = new Copy { Cta = "Book" } };
        Assert.Equal(DefaultPay, PayCopyOf(old));
        Assert.Equal(DefaultShop, ShopCopyOf(old));
        Assert.Equal(DefaultObserver, ObserverCopyOf(old));
        Assert.Equal(DefaultPlan, PlanCopyOf(old));
        Assert.Equal(DefaultDemo, DemoCopyOf(old));
        var partial = new UseCase { Copy = new Copy { Pay = TextMap.Of(("title", "Checkout"), ("test", "  ")), Shop = TextMap.Of(("buy", "Give")) } };
        Assert.Equal("Checkout", PayCopyOf(partial).Title);
        Assert.Equal(DefaultPay.Test, PayCopyOf(partial).Test);
        Assert.Equal("Give", ShopCopyOf(partial).Buy);
        Assert.Equal(DefaultShop.Title, ShopCopyOf(partial).Title);
    }

    [Fact]
    public void Tells_demo_bookings_that_the_room_is_made_at_the_first_join()
    {
        Assert.Equal(Uc("telehealth").Copy.Demo!.Get("booked"), DemoBookedNote(Uc("telehealth"), "demo"));
        Assert.Contains("nothing is scheduled ahead", DemoBookedNote(Uc("telehealth"), "demo"));
        Assert.Null(DemoBookedNote(Uc("telehealth"), "live"));
        Assert.Null(DemoBookedNote(Uc("telehealth"), null));
    }

    [Fact]
    public void Shows_Scheduled_on_Meet_Hour_only_in_live_mode_for_sessions_with_a_meeting()
    {
        Assert.Equal("Scheduled on Meet Hour", ScheduledLabel(Uc("classroom"), "live", true));
        Assert.Null(ScheduledLabel(Uc("classroom"), "live", false));
        Assert.Null(ScheduledLabel(Uc("classroom"), "demo", true));
    }

    [Fact]
    public void Formats_minor_units_in_the_currency()
    {
        Assert.Equal("$25.00", FormatMoney(2500, "USD"));
        Assert.Equal("$32.00", FormatMoney(3200, "usd"));
        Assert.Equal("€49.00", FormatMoney(4900, "EUR"));
        Assert.Equal("¥1,500", FormatMoney(1500, "JPY"));
        Assert.Contains("12.345", FormatMoney(12345, "KWD"));
        Assert.Equal("$25.00", FormatMoney(2500, null));
        Assert.Equal("25.00 NOTACURRENCY", FormatMoney(2500, "NOTACURRENCY"));
        Assert.Equal(0, MinorDigits("jpy"));
        Assert.Equal(3, MinorDigits("BHD"));
        Assert.Equal(2, MinorDigits("GBP"));
    }

    [Fact]
    public void Needs_payment_only_for_unpaid_bookings()
    {
        Assert.True(NeedsPayment(Booking()));
        Assert.False(NeedsPayment(Booking("paid")));
        Assert.False(NeedsPayment(Booking("none")));
        Assert.False(NeedsPayment(Booking(null)));
        Assert.False(NeedsPayment(null));
        Assert.True(IsPaid(Booking("paid")));
    }

    [Fact]
    public void Shows_the_booking_own_amount_else_the_use_case_price()
    {
        var p = ResolvePayments(Uc("paid-sessions"), null, false);
        Assert.Equal(new Price(1999, "EUR"), BookingPrice(Booking(amount: 1999, currency: "EUR"), p));
        Assert.Equal(new Price(2500, "USD"), BookingPrice(Booking(amount: null, currency: null), p));
        Assert.Null(BookingPrice(Booking(amount: 0, currency: null), null));
    }

    [Fact]
    public void Labels_the_Pay_button_with_the_amount()
    {
        var copy = PayCopyOf(Uc("paid-sessions"));
        Assert.Equal("Pay $25.00", PayLabel(copy, new Price(2500, "USD")));
        Assert.Equal("Pay", PayLabel(copy, null));
    }

    [Fact]
    public void Tells_paid_at_once_Stripe_Checkout_and_still_unpaid_apart()
    {
        Assert.Equal(OutcomeKind.Paid, PayOutcome(new PayAnswer { Booking = Booking("paid") }).Kind);
        // Already paid: no new checkout even if a URL came along.
        Assert.Equal(OutcomeKind.Paid, PayOutcome(new PayAnswer { Booking = Booking("paid"), CheckoutUrl = "https://checkout.stripe.com/x" }).Kind);
        var checkout = PayOutcome(new PayAnswer { Booking = Booking(), CheckoutUrl = "https://checkout.stripe.com/c/pay/cs_test_1" });
        Assert.Equal(OutcomeKind.Checkout, checkout.Kind);
        Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", checkout.Url);
        Assert.Equal(OutcomeKind.Pending, PayOutcome(new PayAnswer { Booking = Booking(), CheckoutUrl = "javascript:alert(1)" }).Kind);
        Assert.Equal(OutcomeKind.Pending, PayOutcome(new PayAnswer { Booking = Booking(), CheckoutUrl = null }).Kind);
    }

    [Fact]
    public void Keeps_the_quantity_between_1_and_10_and_totals_the_order()
    {
        Assert.Equal(1, ClampQuantity(0));
        Assert.Equal(3, ClampQuantity(3.7));
        Assert.Equal(10, ClampQuantity(99));
        Assert.Equal(1, ClampQuantity(double.NaN));
        Assert.Equal(9600, OrderTotal(3200, 3));
        Assert.Equal(10000, OrderTotal(1000, 50));
    }

    [Fact]
    public void Checks_the_buyer_like_the_kit_API_does()
    {
        Assert.Equal("", BuyerProblem("Jordan", "jordan@example.com"));
        Assert.Contains("name", BuyerProblem("  ", "jordan@example.com"));
        Assert.Contains("shorter", BuyerProblem(new string('x', 61), "jordan@example.com"));
        Assert.Contains("e-mail", BuyerProblem("Jordan", "jordan@"));
    }

    [Fact]
    public void Starts_the_order_form_with_the_booking_name_and_e_mail_when_there_is_one()
    {
        Assert.Equal(("Jordan Reyes", "jordan@example.com"), BuyerPrefill(" Jordan Reyes ", "jordan@example.com"));
        Assert.Equal(("", ""), BuyerPrefill(null, null));
        Assert.Equal(("Sam", ""), BuyerPrefill("Sam", null));
    }

    [Fact]
    public void Tells_a_paid_order_a_Stripe_Checkout_and_an_unpaid_order_apart()
    {
        Assert.Equal(OutcomeKind.Paid, OrderOutcome(new OrderPlaced { Order = Order("paid") }).Kind);
        Assert.Equal(OutcomeKind.Checkout, OrderOutcome(new OrderPlaced { Order = Order(), CheckoutUrl = "https://checkout.stripe.com/c/pay/cs_test_2" }).Kind);
        Assert.Equal(OutcomeKind.Pending, OrderOutcome(new OrderPlaced { Order = Order() }).Kind);
    }

    [Fact]
    public void Asks_the_kit_server_again_only_about_unpaid_orders()
    {
        var list = new[] { Order("paid", "o_1"), Order(id: "o_2"), Order(id: "o_3") };
        Assert.Equal(["o_2", "o_3"], OrdersToRefresh(list, o => o.Status).Select(o => o.Id).ToArray());
    }
}
