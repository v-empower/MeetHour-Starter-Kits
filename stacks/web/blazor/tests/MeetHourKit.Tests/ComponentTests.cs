using Bunit;
using MeetHourKit.Components.Interactive;
using MeetHourKit.Components.Layout;
using MeetHourKit.Components.Pages;
using Microsoft.AspNetCore.Components;
using Microsoft.Extensions.DependencyInjection;

namespace MeetHourKit.Tests;

/**
 * The Razor components with bUnit: the pages in the layout for every theme × use case, the waiting room (check in,
 * admit, pay, the token kept on the device) and the host dashboard (tabs, admit, observe, orders, Meeting settings,
 * webhooks, new sessions), as an interactive server circuit renders them.
 */
public sealed class ComponentTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private static string[] UseCaseKeys(TestKit t) => [.. t.Kit.Catalog.Obj("useCases")!.Select(kv => kv.Key)];

    private static string[] ThemeKeys(TestKit t) => [.. t.Kit.Catalog.Arr("themes")!.Select(x => x.Str("key")), "my-brand"];

    /** A page inside the kit's layout (header, footer, scripts), as the router renders it. */
    private static IRenderedComponent<MainLayout> InLayout<TPage>(BunitContext ctx, Action<Microsoft.AspNetCore.Components.Rendering.RenderTreeBuilder>? parameters = null) where TPage : IComponent =>
        ctx.Render<MainLayout>(p => p.Add(x => x.Body, (RenderFragment)(b =>
        {
            b.OpenComponent<TPage>(0);
            parameters?.Invoke(b);
            b.CloseComponent();
        })));

    /** Razor code that ended up as text (for example "pages@if (...)", which Razor reads as an e-mail address). */
    private static void NoRazorText(string markup, string where)
    {
        foreach (var leftover in new[] { "@if", "@foreach", "@(", "@switch", "}else{", "<text>" })
        {
            Assert.False(markup.Contains(leftover, StringComparison.Ordinal), $"{where}: \"{leftover}\" in the page");
        }
    }

    private Task<NewBookingAnswer> Book(string name = "Jordan Reyes") => Book(t, name);

    /** A booking made the use case's way (a free slot, the first class or webinar, or the queue). */
    private static Task<NewBookingAnswer> Book(TestKit t, string name = "Jordan Reyes") => t.Kit.UseCase().Str("flow") switch
    {
        "one_to_one" => t.Service.CreateBooking(TestKit.Body(new { name, email = "jordan@example.com", startsAt = t.FirstFreeSlot() })),
        "group" or "webinar" => t.Service.CreateBooking(TestKit.Body(new { name, email = "jordan@example.com", sessionId = t.Service.Sessions().Sessions[0].Id })),
        _ => t.Service.CreateBooking(TestKit.Body(new { name })),
    };

    // ---- Every theme × use case -----------------------------------------------------------------------------------------

    [Fact]
    public async Task Every_theme_and_use_case_renders_the_home_page_in_the_layout()
    {
        t.Set("KIT_BRAND_NAME", "Acme Health");
        t.Set("KIT_BRAND_PRIMARY", "#1f6feb");
        using var ctx = t.Components();
        var cells = 0;
        foreach (var theme in ThemeKeys(t))
        {
            t.Theme(theme);
            foreach (var useCase in UseCaseKeys(t))
            {
                t.UseCase(useCase);
                var th = t.Kit.Theme();
                var u = t.Kit.UseCase();
                var texts = th.Obj("texts")!;
                var cut = InLayout<Home>(ctx);
                var cell = $"{theme} × {useCase}";
                Assert.True(texts.Str("text1") == cut.Find(".hero h1").TextContent, cell);
                Assert.True(texts.Str("title") == cut.Find(".hero .kicker").TextContent, cell);
                Assert.True(cut.Find(".hero").GetAttribute("style")!.Contains($"/{th.Str("photo")}"), cell);
                Assert.True(cut.Find(".hero .btn").TextContent.StartsWith(t.Kit.Fill(u.Obj("copy").Str("cta")), StringComparison.Ordinal), cell);
                Assert.True(u.Obj("copy")!.Arr("steps")!.Count == cut.FindAll("#how .card").Count, cell);
                Assert.True(t.Kit.AppName() == cut.Find(".brand-name").TextContent, cell);
                Assert.True(cut.Find(".nav").TextContent.Contains(u.Str("hostLabel")), cell);
                Assert.True(u.True("whiteLabel") != cut.Find(".footer").TextContent.Contains("Video meetings by"), cell);
                var products = t.Kit.Products();
                Assert.True(products.Count == cut.FindAll("[data-buy]").Count, cell);
                Assert.True((products.Count > 0) == (cut.FindAll("#kit-shop").Count == 1), cell);
                NoRazorText(cut.Markup, cell);
                await ctx.DisposeComponentsAsync(); // one layout (and its "scripts" section) at a time
                cells++;
            }
        }
        Assert.Equal(23 * 18, cells);
    }

    [Fact]
    public async Task Every_use_case_renders_its_booking_page()
    {
        using var ctx = t.Components();
        foreach (var useCase in UseCaseKeys(t))
        {
            t.UseCase(useCase);
            var u = t.Kit.UseCase();
            var flow = u.Str("flow");
            var cut = InLayout<Book>(ctx);
            Assert.Equal(t.Kit.Fill(flow == "queue" ? u.Obj("copy").Str("cta") : u.Obj("copy").Obj("book").Str("title")), cut.Find(".page-head h1").TextContent);
            Assert.Equal(flow == "one_to_one" ? 1 : 0, cut.FindAll("[data-slots]").Count);
            Assert.Equal(flow is "group" or "webinar" ? 1 : 0, cut.FindAll("[data-sessions]").Count);
            Assert.Equal(flow != "queue", cut.Find("#email").HasAttribute("required"));
            Assert.Contains($"\"flow\":\"{flow}\"", cut.Find("#kit-data").TextContent);
            await ctx.DisposeComponentsAsync();
        }
    }

    // ---- Waiting room ---------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Every_use_case_renders_its_waiting_room()
    {
        foreach (var useCase in UseCaseKeys(t))
        {
            using var k = new TestKit(); // its own store: the sample data follows the use case
            k.UseCase(useCase);
            var r = await Book(k);
            using var ctx = k.Components();
            var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken));
            Assert.Equal(r.Session.Title, cut.Find("aside h2").TextContent);
            Assert.Contains("Jordan Reyes", cut.Find(".kv").TextContent);
            Assert.Equal(k.Kit.PaidBookings() ? 1 : 0, cut.FindAll("[data-pay-step]").Count);
            Assert.Contains(cut.FindAll(".pay-note"), p => p.TextContent == k.Kit.UseCase().Obj("copy").Obj("demo").Str("booked"));
            NoRazorText(cut.Markup, useCase);
        }
    }

    [Fact]
    public async Task Admit_flow_checks_in_waits_and_opens_the_meeting_when_admitted()
    {
        var r = await Book();
        using var ctx = t.Components();
        var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken));
        var copy = t.Kit.UseCase().Obj("copy").Obj("waiting")!;
        Assert.Equal(t.Kit.Fill(copy.Str("title")), cut.Find("h1").TextContent);
        Assert.Empty(cut.FindAll(".pulse"));
        cut.Find("section.card button").Click(); // check in
        cut.WaitForAssertion(() => Assert.Single(cut.FindAll(".pulse")));
        Assert.Equal("waiting", t.Booking(r.Booking.Id).Status);
        Assert.Equal(new object?[] { $"kit-booking-{r.Booking.Id}", r.GuestToken }, ctx.JSInterop.VerifyInvoke("localStorage.setItem").Arguments);

        t.Service.Admit(r.Booking.Id);
        var nav = ctx.Services.GetRequiredService<NavigationManager>();
        cut.WaitForAssertion(() => Assert.Equal($"http://localhost/visit/{r.Booking.Id}?t={Uri.EscapeDataString(r.GuestToken)}", nav.Uri), TimeSpan.FromSeconds(10));
    }

    [Fact]
    public async Task Timed_flow_opens_the_meeting_with_the_join_button()
    {
        t.UseCase("classroom");
        var r = await Book();
        using var ctx = t.Components();
        var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken));
        Assert.Equal(t.Kit.Fill(t.Kit.UseCase().Obj("copy").Obj("book").Str("done")), cut.Find("h1").TextContent);
        cut.Find("section.card button.btn").Click();
        Assert.Equal($"http://localhost/visit/{r.Booking.Id}?t={Uri.EscapeDataString(r.GuestToken)}", ctx.Services.GetRequiredService<NavigationManager>().Uri);
    }

    [Fact]
    public async Task Paid_bookings_pay_in_the_waiting_room_with_test_payments()
    {
        t.UseCase("paid-sessions");
        var r = await Book();
        using var ctx = t.Components();
        var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken));
        Assert.Contains("Pay $25.00", cut.Find("[data-pay]").TextContent);
        Assert.Contains("Seat · $25.00", cut.Find(".pay-what").TextContent);
        Assert.Contains("Test payment: no money is taken.", cut.Find(".pay-note").TextContent);
        Assert.Empty(cut.FindAll("section.card > button")); // no join before paying
        Assert.Empty(cut.FindAll("[data-pay-step] .alert"));
        Assert.Equal("", cut.Find("[data-pay-step] > div[aria-live]").InnerHtml); // empty, so kit.css hides it
        cut.Find("[data-pay]").Click();
        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll("[data-pay-step]")));
        Assert.Equal("paid", t.Booking(r.Booking.Id).PaymentStatus);
        Assert.Contains("Paid · $25.00", cut.Find("aside .badge.live").TextContent);
    }

    [Fact]
    public async Task With_stripe_pay_goes_to_stripe_checkout_and_comes_back_to_the_waiting_room()
    {
        t.Set("STRIPE_SECRET_KEY", "sk_test_kit");
        t.Http.On("api.stripe.com/v1/checkout/sessions", new { id = "cs_test_1", url = "https://checkout.stripe.com/c/pay/cs_test_1" });
        t.UseCase("paid-sessions");
        var r = await Book();
        using var ctx = t.Components();
        var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken));
        Assert.DoesNotContain("Test payment", cut.Find("[data-pay-step]").TextContent);
        cut.Find("[data-pay]").Click();
        cut.WaitForAssertion(() => Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", ctx.Services.GetRequiredService<NavigationManager>().Uri));
        var form = System.Web.HttpUtility.ParseQueryString(t.Http.LastRequest("checkout/sessions")!.Body);
        Assert.Equal($"http://localhost:5090/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}&paid=1", form["success_url"]);

        using var back = t.Components();
        cut = back.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, r.GuestToken).Add(x => x.BackFromCheckout, true));
        Assert.Contains("Back from payment?", cut.Find("[data-pay-step]").TextContent);
    }

    [Fact]
    public async Task Without_a_token_in_the_link_the_waiting_room_uses_the_one_this_device_kept()
    {
        var r = await Book();
        using var ctx = t.Components();
        ctx.JSInterop.Setup<string?>("localStorage.getItem", $"kit-booking-{r.Booking.Id}").SetResult(r.GuestToken);
        var cut = ctx.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id));
        cut.WaitForAssertion(() => Assert.Equal(r.Session.Title, cut.Find("aside h2").TextContent));

        using var other = t.Components();
        cut = other.Render<WaitingRoom>(p => p.Add(x => x.Id, r.Booking.Id).Add(x => x.Token, "wrong"));
        Assert.Equal("This booking was not found.", cut.Find(".alert.error").TextContent);
    }

    // ---- Host dashboard -------------------------------------------------------------------------------------------------

    [Fact]
    public void Every_use_case_renders_the_host_dashboard()
    {
        foreach (var useCase in UseCaseKeys(t))
        {
            using var k = new TestKit(); // its own store: the sample data follows the use case
            k.UseCase(useCase);
            var u = k.Kit.UseCase();
            using var ctx = k.Components();
            var cut = ctx.Render<HostDashboard>();
            Assert.Equal(k.Kit.Fill(u.Obj("copy").Obj("host").Str("title")), cut.Find(".page-head h1").TextContent);
            var tabs = cut.FindAll("[role=tab]").Select(b => b.GetAttribute("data-tab")).ToList();
            Assert.Equal(k.Kit.Products().Count > 0 ? ["today", "settings", "orders", "webhooks", "contacts", "recordings"] : new[] { "today", "settings", "webhooks", "contacts", "recordings" }, tabs);
            Assert.Equal(u.Str("plan") == "webinar" ? 1 : 0, cut.FindAll(".badge.plan").Count);
            Assert.Equal(u.True("observer"), cut.FindAll("[data-observe]").Count > 0);
            Assert.Equal(u.Str("flow") is "group" or "webinar" ? 1 : 0, cut.FindAll("#add-title").Count);
            Assert.True(cut.FindAll("[aria-labelledby=upcoming-title] .row").Count > 0, useCase);
            // Every tab renders as markup (no Razor code shown as text).
            foreach (var tab in tabs)
            {
                cut.Find($"[data-tab={tab}]").Click();
                cut.WaitForAssertion(() => Assert.DoesNotContain("Loading…", cut.Find("[data-panel]").TextContent));
                NoRazorText(cut.Markup, $"{useCase} {tab}");
            }
        }
    }

    [Fact]
    public void The_host_admits_from_the_waiting_list_and_starts_or_observes_a_session()
    {
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        var waiting = t.Service.Overview().Waiting.Single();
        Assert.Contains("Jordan Reyes", cut.Find("[aria-labelledby=waiting-title]").TextContent);
        cut.Find($"[data-admit='{waiting.Booking.Id}']").Click();
        Assert.Equal("admitted", t.Booking(waiting.Booking.Id).Status);
        cut.WaitForAssertion(() => Assert.Contains("Nobody is waiting.", cut.Find("[aria-labelledby=waiting-title]").TextContent));
        cut.FindAll("[aria-labelledby=upcoming-title] .row button.btn.small")[0].Click();
        Assert.EndsWith($"/host/session/{t.Service.Overview().Upcoming[0].Session.Id}", ctx.Services.GetRequiredService<NavigationManager>().Uri);

        t.UseCase("quality-review");
        using var review = t.Components();
        cut = review.Render<HostDashboard>();
        Assert.Contains("Observe silently: You watch without being shown.", cut.Markup);
        cut.FindAll("[data-observe]")[0].Click();
        Assert.Matches("/host/session/s_[A-Za-z0-9_-]+/observe$", review.Services.GetRequiredService<NavigationManager>().Uri);
    }

    [Fact]
    public async Task Paid_use_cases_show_paid_badges_and_shops_show_their_orders()
    {
        t.UseCase("paid-sessions");
        await Book("Lena Fischer");
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        Assert.Contains("Paid 3", cut.Markup); // the sample bookings are paid
        Assert.Contains("Not paid yet 1", cut.Markup);

        t.UseCase("live-shopping");
        await t.Service.CreateOrder(TestKit.Body(new { productId = "p_2", quantity = 2, name = "Jordan Reyes", email = "jordan@example.com" }), "http://localhost:5090");
        using var shop = t.Components();
        cut = shop.Render<HostDashboard>(p => p.Add(x => x.Tab, "orders"));
        Assert.Contains("Jordan Reyes", cut.Find("[data-panel] .row").TextContent);
        Assert.Contains("Ceramic mug × 2 · jordan@example.com", cut.Find("[data-panel] .row").TextContent);
        Assert.Contains("$36.00", cut.Find("[data-panel] .row").TextContent);
        Assert.Equal("The latest 20. Buyers pay on the home and meeting pages: test payments, nothing is charged (set STRIPE_SECRET_KEY for real ones).", cut.Find("[data-panel] p.muted").TextContent);
        t.Set("STRIPE_SECRET_KEY", "sk_test_kit");
        using var stripe = t.Components();
        Assert.Equal("The latest 20. Buyers pay on the home and meeting pages with Stripe Checkout.", stripe.Render<HostDashboard>(p => p.Add(x => x.Tab, "orders")).Find("[data-panel] p.muted").TextContent);
        Assert.Equal("Needs the Meet Hour Webinar plan in live mode", cut.Find(".badge.plan").TextContent);
    }

    [Fact]
    public void Tabs_follow_the_address_and_load_contacts_and_recordings()
    {
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        cut.Find("[data-tab=contacts]").Click();
        cut.WaitForAssertion(() => Assert.Equal(6, cut.FindAll("[data-panel] .row").Count));
        Assert.Equal("true", cut.Find("[data-tab=contacts]").GetAttribute("aria-selected"));
        Assert.Equal("/host?tab=contacts", ctx.JSInterop.VerifyInvoke("history.replaceState").Arguments[2]);
        cut.Find("[data-tab=recordings]").Click();
        cut.WaitForAssertion(() => Assert.Contains("Recordings of your meetings show here when you use your own account", cut.Find("[data-panel]").TextContent));
        cut.Find("[data-tab=today]").Click();
        Assert.Equal("/host", ctx.JSInterop.Invocations["history.replaceState"].Last().Arguments[2]);
        using var direct = t.Components();
        Assert.Equal("true", direct.Render<HostDashboard>(p => p.Add(x => x.Tab, "webhooks")).Find("[data-tab=webhooks]").GetAttribute("aria-selected"));
        using var unknown = t.Components();
        Assert.Equal("true", unknown.Render<HostDashboard>(p => p.Add(x => x.Tab, "orders")).Find("[data-tab=today]").GetAttribute("aria-selected")); // no shop here
    }

    [Fact]
    public void The_test_webhook_button_posts_a_signed_event_to_the_kits_own_receiver()
    {
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>(p => p.Add(x => x.Tab, "webhooks"));
        Assert.Contains("No events yet.", cut.Find("[data-panel]").TextContent);
        cut.Find("[data-panel] .cta-row button").Click();
        cut.WaitForAssertion(() => Assert.Contains("Test webhook received and its signature checked.", cut.Find("[data-alerts]").TextContent));
        Assert.Equal("test", cut.Find("[data-panel] .row .mono").TextContent);
        Assert.Equal("http://localhost/api/webhooks/meethour", t.Http.LastRequest("webhooks/meethour")!.Url);
    }

    [Fact]
    public void Hosts_add_classes_and_webinars_in_the_kits_time_zone()
    {
        t.UseCase("classroom");
        t.Set("KIT_TIMEZONE", "Europe/Berlin");
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        Assert.Equal("Starts (Europe/Berlin)", cut.Find("label[for=startsAt]").TextContent);
        var day = t.Clock.Now.UtcDateTime.Date.AddDays(3);
        cut.Find("#title").Change("Algebra");
        cut.Find("#startsAt").Change($"{day:yyyy-MM-dd}T10:30");
        cut.Find("#capacity").Change("12");
        cut.Find("form.card").Submit();
        cut.WaitForAssertion(() => Assert.Contains("Algebra", cut.Find("[aria-labelledby=upcoming-title]").TextContent));
        var s = t.Service.Overview().Upcoming.Single(x => x.Session.Title == "Algebra").Session;
        Assert.Equal((12, 45), (s.Capacity, s.DurationMin));
        var berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
        Assert.Equal(new DateTime(day.Year, day.Month, day.Day, 10, 30, 0), TimeZoneInfo.ConvertTimeFromUtc(DateTimeOffset.Parse(s.StartsAt).UtcDateTime, berlin));
        Assert.Equal("", cut.Find("#title").GetAttribute("value") ?? "");

        cut.Find("#title").Change("No time");
        cut.Find("#startsAt").Change("");
        cut.Find("form.card").Submit();
        cut.WaitForAssertion(() => Assert.Contains("Enter a title and a start time in the future.", cut.Find("[data-alerts]").TextContent));
    }

    [Fact]
    public async Task Live_mode_marks_sessions_scheduled_on_meet_hour()
    {
        t.LiveMode();
        t.FakeLive();
        await Book();
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        Assert.Equal("Live: meetings on your Meet Hour account.", cut.Find(".page-head p").TextContent);
        Assert.Equal("Scheduled on Meet Hour", cut.Find("[data-scheduled]").TextContent);
    }

    [Fact]
    public async Task The_dashboard_follows_new_bookings_without_a_reload()
    {
        t.UseCase("support");
        using var ctx = t.Components();
        var cut = ctx.Render<HostDashboard>();
        await t.Service.CreateBooking(TestKit.Body(new { name = "Sam Okafor" }));
        cut.WaitForAssertion(() => Assert.Contains("Sam Okafor", cut.Find("[aria-labelledby=waiting-title]").TextContent), TimeSpan.FromSeconds(10));
    }

    // ---- Meeting settings -----------------------------------------------------------------------------------------------

    [Fact]
    public void Meeting_settings_save_and_reset_the_hosts_choices()
    {
        using var ctx = t.Components();
        var cut = ctx.Render<HostSettings>();
        var preset = t.Kit.UseCase().Obj("conference").Strings("toolbar");
        Assert.Equal(51, cut.FindAll(".chip input").Count);
        Assert.Equal(preset.Count, cut.FindAll(".chip input[checked]").Count);
        Assert.Equal($"{preset.Count} buttons · meeting options: {string.Join(", ", t.Kit.UseCase().Obj("conference").Strings("meeting_options"))}", cut.Find("#pv-title ~ p").TextContent);
        Assert.True(cut.Find("input[name=src][disabled]") is not null); // the account's Config Settings need live mode
        Assert.Equal(preset.Count, cut.FindAll(".mm-bar span").Count);

        // Turn a button on, the theme colours off, start muted after 3 people; save.
        var label = cut.FindAll(".chip").First(c => c.TextContent == "Whiteboard");
        label.QuerySelector("input")!.Change(true);
        cut.FindAll(".switch input").Last().Change(false);
        cut.Find("#c-startAudioMuted").Input("3");
        cut.Find("[data-action=save]").Click();
        Assert.Contains("Saved. Meetings joined from now on use these settings.", cut.Find("[data-messages]").TextContent);
        var saved = t.Look.Settings();
        Assert.Contains("whiteboard", saved.Toolbar);
        Assert.False(saved.ThemeColors);
        Assert.Equal(3, saved.Config.Int("startAudioMuted"));
        Assert.Equal("#111827", System.Text.RegularExpressions.Regex.Match(cut.Find(".mini-meeting").GetAttribute("style")!, "--mm: (#[0-9a-f]+)").Groups[1].Value);

        cut.Find("[data-action=reset]").Click();
        Assert.Contains("Back to the use case's settings.", cut.Find("[data-messages]").TextContent);
        Assert.Equal(preset, t.Look.Settings().Toolbar);
        Assert.True(t.Look.Settings().ThemeColors);
    }

    [Fact]
    public void Live_meeting_settings_can_follow_the_accounts_config_settings()
    {
        t.LiveMode();
        using var ctx = t.Components();
        var cut = ctx.Render<HostSettings>();
        Assert.Empty(cut.FindAll("input[name=src][disabled]"));
        cut.FindAll("input[name=src]")[1].Change(true);
        Assert.True(cut.Find("fieldset[disabled]") is not null);
        cut.Find("[data-action=save]").Click();
        Assert.Equal("account", t.Look.Settings().ConfigSource);
        Assert.Null(Conference.ConfigFor(t.Look.Settings()));
    }

    [Fact]
    public void The_full_hd_note_shows_for_1080_and_2160()
    {
        using var ctx = t.Components();
        var cut = ctx.Render<HostSettings>();
        var note = () => cut.FindAll("p.muted").Single(p => p.TextContent.StartsWith("Full HD and Ultra HD", StringComparison.Ordinal));
        cut.Find("#c-customResolution").Change("720");
        Assert.True(note().HasAttribute("hidden"));
        cut.Find("#c-customResolution").Change("1080");
        Assert.False(note().HasAttribute("hidden"));
        Assert.Equal(new[] { "", "360", "480", "720", "1080", "2160" }, cut.FindAll("#c-customResolution option").Select(o => o.GetAttribute("value")));
        Assert.Equal("Ultra HD (2160p)", cut.FindAll("#c-customResolution option").Last().TextContent);
    }
}
