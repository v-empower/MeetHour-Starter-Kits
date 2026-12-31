// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases): the theme
// tokens in light and dark, and what each main screen shows (MeetHourKit.Core/Screens/ScreenModels.cs, the models the
// pages bind to): home, booking, waiting room, the meeting, the host dashboard, plus the payment step, the shop and the
// silent observer where the use case has them. One test per cell, named "<theme> × <use case>".
using System.Collections;
using System.Text.Json;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Meeting;
using MeetHourKit.Screens;
using static MeetHourKit.Kit.Features;

namespace MeetHourKit.Tests;

public class ScreenMatrixTests
{
    static readonly Brand Acme = new() { Name = "Acme Health", Colors = new() { ["primary"] = "#1f6feb", ["accent"] = "#f59e0b" } };

    public static IEnumerable<object[]> Cells()
    {
        var themes = TestCatalog.Value.Themes.Select(t => t.Key).Append("my-brand");
        foreach (var theme in themes)
            foreach (var useCase in TestCatalog.Value.UseCases.Keys)
                yield return [theme, useCase];
    }

    static KitInfo KitFor(string theme, string useCase) =>
        KitResolver.ResolveKit(TestCatalog.Value, theme == "my-brand" ? new KitConfig { Theme = theme, UseCase = useCase, Brand = Acme } : new KitConfig { Theme = theme, UseCase = useCase });

    /// <summary>What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments).</summary>
    static Payments? ServerPayments(UseCase u) => u.Payment is not { } p ? null : new Payments
    {
        Provider = "test", Mode = p.Mode, Price = p.Mode == "booking" ? p.Price ?? 0 : null,
        Currency = p.Currency ?? u.Products?.FirstOrDefault()?.Currency ?? "USD", Label = p.Label,
    };

    /// <summary>Every text a model shows is there and filled in: no "{noun}" left, nothing "undefined" / "null".</summary>
    static void ExpectFilled(object? value, string path)
    {
        switch (value)
        {
            case null: return;
            case string s:
                Assert.False(System.Text.RegularExpressions.Regex.IsMatch(s, @"\{\w+\}"), $"{path} has an unfilled placeholder: \"{s}\"");
                Assert.False(System.Text.RegularExpressions.Regex.IsMatch(s, @"\bundefined\b|\bnull\b|NaN"), $"{path} shows \"{s}\"");
                return;
            case MeetHourOptions or PayCopy or DemoCopy or Enum or bool or int: return;
            case IEnumerable list:
                var i = 0;
                foreach (var item in list) ExpectFilled(item, $"{path}[{i++}]");
                return;
            default:
                foreach (var p in value.GetType().GetProperties().Where(p => p.GetIndexParameters().Length == 0 && p.Name != "EqualityContract"))
                    ExpectFilled(p.GetValue(value), $"{path}.{p.Name}");
                return;
        }
    }

    static void NonEmpty(params string?[] texts)
    {
        foreach (var t in texts) Assert.False(string.IsNullOrWhiteSpace(t));
    }

    static readonly (string What, Func<Tokens, string> Fg, Func<Tokens, string> Bg, double Ratio)[] Readable =
    [
        ("button text", t => t.OnPrimary, t => t.Primary, 4.5),
        ("body text", t => t.Text, t => t.Bg, 7),
        ("muted text on cards", t => t.Muted, t => t.Card, 4.5),
        ("links", t => t.Link, t => t.Card, 4.5),
        ("band text", t => t.BandText, t => t.BandBg, 4.5),
        ("waiting badge", t => t.WaitText, t => t.WaitBg, 4.5),
        ("live badge", t => t.LiveText, t => t.LiveBg, 4.5),
    ];

    static Session SessionFor(UseCase u) => new()
    {
        Id = "s_1", Title = $"Test {u.Session.Noun}", Kind = u.Flow == Flows.OneToOne ? "slot" : u.Flow == Flows.Queue ? "queue" : u.Flow,
        StartsAt = "2026-12-31T10:00:00Z", DurationMin = u.Session.DurationMin, Capacity = u.Session.Capacity, SeatsLeft = 3,
        Status = "scheduled", HasMeeting = true,
    };

    static Booking BookingFor(UseCase u, string? status = null, string? paymentStatus = null)
    {
        var paid = u.Payment?.Mode == "booking";
        return new Booking
        {
            Id = "b_1", SessionId = "s_1", Name = "Jordan Reyes", Email = "jordan@example.com",
            Status = status ?? (u.Flow == Flows.Queue ? "waiting" : "booked"),
            PaymentStatus = paymentStatus ?? (paid ? "unpaid" : "none"),
            Amount = paid ? u.Payment!.Price : null, Currency = paid ? u.Payment!.Currency : null,
            CreatedAt = "2026-12-31T09:00:00Z", UpdatedAt = "2026-12-31T09:00:00Z",
        };
    }

    /// <summary>A join answer the way the kit server builds it from the use case's conference preset.</summary>
    static Join JoinFor(UseCase u, string role = "guest", bool? observerVisible = null, List<string>? toolbar = null, string? flags = null) => new()
    {
        Domain = "meethour.io", MeetingId = "MHR261231001", Jwt = "eyJ.test.sig", Passcode = "k3Q9xT2mPa", DisplayName = "Jordan Reyes",
        Role = role, Demo = true, ExpiresAt = "2026-12-31T10:10:00Z", ObserverVisible = observerVisible,
        Conference = new JoinConference
        {
            Toolbar = toolbar ?? u.Conference?.Toolbar ?? [],
            Config = toolbar != null ? new() : u.Conference?.Config ?? new(),
            FeatureFlags = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(flags ?? "{}"),
        },
    };

    static bool Off(JsonElement? v) => v is { } e && (e.ValueKind == JsonValueKind.False || (e.ValueKind == JsonValueKind.String && e.GetString() == "false") || (e.ValueKind == JsonValueKind.Number && e.GetDouble() == 0));

    [Fact]
    public void The_matrix_covers_22_themes_plus_My_brand_and_18_use_cases()
    {
        Assert.Equal(22 + 1, TestCatalog.Value.Themes.Count + 1);
        Assert.Equal(18, TestCatalog.Value.UseCases.Count);
        Assert.Equal(23 * 18, Cells().Count());
    }

    [Theory(DisplayName = "theme × use case")]
    [MemberData(nameof(Cells))]
    public void Screens_for_every_theme_and_use_case(string themeKey, string useCaseKey)
    {
        var kit = KitFor(themeKey, useCaseKey);
        var u = kit.UseCase;
        Assert.Equal(themeKey, kit.Theme.Key);
        Assert.Equal(useCaseKey, u.Key);
        if (themeKey == "my-brand")
        {
            Assert.Equal(Acme.Name, kit.AppName);
            Assert.Equal("#1f6feb", kit.Theme.Colors.Primary);
        }
        var payments = ResolvePayments(u, ServerPayments(u), serverSaid: true);
        var sellsBookings = u.Payment?.Mode == "booking";
        var sellsProducts = u.Payment?.Mode == "products";

        // Theme tokens, light and dark: every text readable.
        var tk = ThemeTokens.For(kit.Theme);
        foreach (var scheme in new[] { Scheme.Light, Scheme.Dark })
            foreach (var (what, fg, bg, ratio) in Readable)
            {
                var t = tk.For(scheme);
                var value = ThemeTokens.Contrast(fg(t), bg(t));
                Assert.True(value >= ratio, $"{scheme}: {what} {fg(t)} on {bg(t)} is {value:F2}:1, needs {ratio}:1");
            }

        // Home: theme texts, the use case's call to action, the shop, the credit line, every icon in the font.
        var home = ScreenModels.Home(kit, payments);
        ExpectFilled(home, "home");
        NonEmpty(home.Kicker, home.Title, home.Lead, home.Cta, home.FeaturesTitle, home.VideoTitle);
        Assert.Equal(kit.Theme.Texts.Features.Count, home.Features.Count);
        Assert.NotEmpty(home.Steps);
        Assert.Equal(u.Flow == Flows.Queue || u.Pages.Contains("book") ? Routes.Book : Routes.Host, home.CtaTarget);
        Assert.Equal(sellsProducts, home.Shop);
        Assert.Equal(u.WhiteLabel != true, home.Credit.Contains("Meet Hour"));
        Assert.All(home.Features.Concat(home.VideoFeatures), f => Assert.True(FeatherIcons.Has(f.Icon), f.Icon));

        // Booking (use cases with public booking): the picker for the flow, the form, where it goes next.
        if (home.CtaTarget == Routes.Book)
        {
            var book = ScreenModels.Book(u);
            ExpectFilled(book, "book");
            NonEmpty(book.Title, book.Name, book.Email, book.Submit);
            Assert.Equal(u.Flow == Flows.OneToOne ? Picker.Slots : u.Flow == Flows.Queue ? Picker.None : Picker.Sessions, book.Picker);
            Assert.Equal(sellsBookings ? Routes.Pay : Routes.Waiting, book.Next(BookingFor(u)));
            if (book.Picker == Picker.Sessions)
            {
                Assert.DoesNotContain("{", ScreenModels.SeatsLabel(u, 3));
                NonEmpty(ScreenModels.SeatsLabel(u, 0));
            }
        }

        // Waiting room: pay first for paid bookings, else check in / wait / join by the use case's rules.
        var s = SessionFor(u);
        var first = ScreenModels.Waiting(u, BookingFor(u), s, payments, Modes.Demo);
        ExpectFilled(first, "waiting");
        NonEmpty(first.Title, first.Text);
        // Demo bookings say nothing is scheduled ahead; live ones do not.
        Assert.Equal(DemoCopyOf(u).Booked, first.DemoNote);
        Assert.Null(ScreenModels.Waiting(u, BookingFor(u), s, payments, Modes.Live).DemoNote);
        if (sellsBookings)
        {
            Assert.Equal(WaitingAction.Pay, first.Action);
            Assert.Equal($"Pay {FormatMoney(u.Payment!.Price!.Value, u.Payment.Currency)}", first.Button);
            Assert.Equal(PayCopyOf(u).Test, first.TestNotice);
            var paid = ScreenModels.Waiting(u, BookingFor(u, paymentStatus: "paid"), s, payments);
            Assert.NotEqual(WaitingAction.Pay, paid.Action);
            Assert.Contains(paid.Rows, r => r.Value.EndsWith(PayCopyOf(u).Paid));
        }
        else if (u.Admit)
        {
            Assert.Equal(u.Flow == Flows.Queue ? WaitingAction.Wait : WaitingAction.Checkin, first.Action);
            Assert.True(ScreenModels.Waiting(u, BookingFor(u, status: "admitted"), s, payments).AutoOpen);
        }
        else
        {
            Assert.Equal(WaitingAction.Open, first.Action);
            NonEmpty(first.Button);
        }

        // Payment step.
        if (sellsBookings)
        {
            var pay = ScreenModels.Pay(u, BookingFor(u), payments, Modes.Demo);
            ExpectFilled(pay, "pay");
            Assert.Equal(DemoCopyOf(u).Booked, pay.DemoNote);
            Assert.False(pay.Paid);
            Assert.Equal(FormatMoney(u.Payment!.Price!.Value, u.Payment.Currency), pay.Amount);
            Assert.Equal($"Pay {pay.Amount}", pay.Button);
            Assert.Equal(PayCopyOf(u).Test, pay.TestNotice);
            Assert.Equal(PayCopyOf(u).Paid, ScreenModels.Pay(u, BookingFor(u, paymentStatus: "paid"), payments).Status);
        }

        // Shop: every product with its price, the order button with the total; fundraising says Give.
        if (sellsProducts)
        {
            var products = ScreenModels.CatalogProducts(u);
            Assert.NotEmpty(products);
            var shop = ScreenModels.Shop(u, payments, products);
            ExpectFilled(shop, "shop");
            Assert.Equal(products.Count, shop.Items.Count);
            Assert.Equal(ShopCopyOf(u).Buy, shop.Buy);
            Assert.Equal(FormatMoney(products[0].Price, products[0].Currency), shop.Items[0].Price);
            Assert.Equal($"{shop.Buy} · {FormatMoney(products[0].Price * 2, products[0].Currency)}", shop.OrderButton(products[0], 2));
            Assert.Equal(PayCopyOf(u).Test, shop.TestNotice);
        }

        // The meeting: the shop button for use cases that sell, the SDK options and the link from the join answer.
        var visit = ScreenModels.Visit(u, payments);
        ExpectFilled(visit, "visit");
        NonEmpty(visit.Title, visit.Leave);
        Assert.Equal(sellsProducts, visit.ShopButton != null);
        var join = JoinFor(u);
        var options = JoinOptions.For(join);
        foreach (var flag in JoinOptions.IgnoredFlags) Assert.False(options.FeatureFlags.ContainsKey(flag));
        Assert.False(options.FeatureFlags["welcomepage.enabled"]);
        JsonElement? prejoin = u.Conference?.Config.TryGetValue("prejoinPageEnabled", out var pj) == true ? pj : null;
        Assert.Equal(!Off(prejoin), options.PrejoinPageEnabled);
        Assert.Equal(options.PrejoinPageEnabled, options.FeatureFlags["prejoinpage.enabled"]);
        Assert.Equal("MHR261231001", options.Room);
        Assert.StartsWith("https://meethour.io/MHR261231001?pcode=k3Q9xT2mPa&mt=", JoinOptions.MeetingLink(join));
        Assert.EndsWith("#config.disableDeepLinking=true", JoinOptions.MeetingLink(join));

        // Host dashboard: plan badge, Observe silently, orders, adding sessions, Scheduled on Meet Hour (live only).
        var host = ScreenModels.Host(u, payments, Modes.Live);
        ExpectFilled(host, "host");
        Assert.Equal(DemoCopyOf(u).Scheduled, host.Scheduled(new Session { HasMeeting = true }));
        Assert.Null(host.Scheduled(new Session { HasMeeting = false }));
        Assert.Null(ScreenModels.Host(u, payments, Modes.Demo).Scheduled(new Session { HasMeeting = true }));
        NonEmpty(host.Title, host.UpcomingTitle, host.Join);
        Assert.Equal(u.Plan == "webinar" ? PlanCopyOf(u).Webinar : null, host.PlanBadge);
        Assert.Equal(u.Observer == true, host.Observe != null);
        Assert.Equal(sellsProducts, host.Orders != null);
        Assert.Equal(u.Flow is Flows.Group or Flows.Webinar, host.CanAdd);
        if (sellsBookings) Assert.Equal($"Jordan Reyes ({PayCopyOf(u).Unpaid})", host.GuestLine(BookingFor(u)));

        // Silent observer: read-only, muted, and the demo notice.
        if (u.Observer == true)
        {
            List<string> ghost = ["closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage", "stageview", "tileview", "videoquality"];
            var observerJoin = JoinFor(u, role: "observer", observerVisible: true, toolbar: ghost, flags: """{"invite.enabled":true}""");
            var obs = ScreenModels.Observe(u, observerJoin);
            ExpectFilled(obs, "observe");
            Assert.Equal(ObserverCopyOf(u).Title, obs.Title);
            Assert.Equal(ObserverCopyOf(u).Visible, obs.Notice);
            foreach (var flag in JoinOptions.ObserverOff) Assert.False(obs.Options.FeatureFlags[flag]);
            Assert.True(obs.Options.AudioMuted);
            Assert.True(obs.Options.VideoMuted);
            Assert.True(obs.Options.DisableInviteFunctions);
            Assert.EndsWith("#config.disableDeepLinking=true&config.startWithAudioMuted=true&config.startWithVideoMuted=true", JoinOptions.MeetingLink(observerJoin));
        }
    }
}
