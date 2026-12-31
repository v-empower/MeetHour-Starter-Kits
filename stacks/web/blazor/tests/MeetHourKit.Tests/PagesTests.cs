using System.Net;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using System.Text.Unicode;

namespace MeetHourKit.Tests;

/** Every page renders on the server (the whole app over HTTP) with the theme and the use case's texts. */
public sealed class PagesTests : IDisposable
{
    private readonly TestKit t = new();
    private static readonly HtmlEncoder Html = HtmlEncoder.Create(UnicodeRanges.All);

    public void Dispose() => t.Dispose();

    private async Task<string> Page(string url, int status = 200, HttpClient? client = null)
    {
        var res = await (client ?? t.Client()).GetAsync(url);
        Assert.Equal(status, (int)res.StatusCode);
        return await res.Content.ReadAsStringAsync();
    }

    /** A client with the host's kit_host cookie (what POST /api/kit/host/login sets). */
    private HttpClient HostBrowser()
    {
        var client = t.Client(cookies: false);
        client.DefaultRequestHeaders.Add("Cookie", $"kit_host={t.Service.HostCookieValue()}");
        return client;
    }

    /** A booking made the use case's way (a free slot, the first class or webinar, or the queue). */
    private Task<NewBookingAnswer> Book(string name = "Smoke Test") => t.Kit.UseCase().Str("flow") switch
    {
        "one_to_one" => t.Service.CreateBooking(TestKit.Body(new { name, email = "smoke@example.com", startsAt = t.FirstFreeSlot() })),
        "group" or "webinar" => t.Service.CreateBooking(TestKit.Body(new { name, email = "smoke@example.com", sessionId = t.Service.Sessions().Sessions[0].Id })),
        _ => t.Service.CreateBooking(TestKit.Body(new { name })),
    };

    public static TheoryData<string> UseCases => new() { "telehealth", "booking", "classroom", "webinar", "support", "paid-sessions", "live-shopping", "quality-review", "white-label" };

    [Theory]
    [MemberData(nameof(UseCases))]
    public async Task Every_page_renders_for_each_use_case(string key)
    {
        t.UseCase(key);
        var u = t.Kit.UseCase();
        var texts = t.Kit.Theme().Obj("texts");
        var home = await Page("/");
        foreach (var text in new[] { texts.Str("text1"), texts.Str("features_title"), texts.Str("video_title"), "How it works", t.Kit.Fill(u.Obj("copy").Str("cta")) })
        {
            Assert.Contains(Html.Encode(text), home);
        }
        Assert.Contains("/themes/clinic.jpg", home);
        Assert.Contains("Demo mode: sample data and a 10-minute test meeting", home);
        Assert.Contains("class=\"feather feather-", home);
        Assert.Matches("href=\"css/kit\\.[a-z0-9]+\\.css\"", home);
        Assert.Matches("src=\"js/kit\\.[a-z0-9]+\\.js\"", home);
        Assert.DoesNotContain("blazor.web.js", home); // a plain server-rendered page

        var book = await Page("/book");
        Assert.Contains("<title>Book · Clinic</title>", book);
        Assert.Contains("id=\"book-form\"", book);
        Assert.Contains(Html.Encode(t.Kit.Fill(u.Str("flow") == "queue" ? u.Obj("copy").Str("cta") : u.Obj("copy").Obj("book").Str("title"))), book);
        Assert.Matches("src=\"js/book\\.[a-z0-9]+\\.js\"", book);
        Assert.Contains($"\"flow\":\"{u.Str("flow")}\"", book);

        // The waiting room is an interactive server component, rendered on the server first.
        var r = await Book();
        var waiting = await Page($"/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}");
        Assert.Contains("<title>Waiting room · Clinic</title>", waiting);
        Assert.Contains(Html.Encode(r.Session.Title), waiting);
        Assert.Contains("Smoke Test", waiting);
        Assert.Contains("_framework/blazor.web.js", waiting);
        Assert.Contains("<!--Blazor:", waiting);
        Assert.Contains("This booking was not found.", await Page("/visit/b_abc/waiting?t=x"));

        Assert.Contains($"Getting your {u.Obj("session").Str("noun")} ready…", await Page($"/visit/{r.Booking.Id}?t=x"));

        var host = await Page("/host");
        Assert.Contains("<title>Host dashboard · Clinic</title>", host);
        Assert.Contains("id=\"host\"", host);
        Assert.Contains("name=\"Code\"", host);
        Assert.Contains("name=\"__RequestVerificationToken\"", host);
        Assert.Contains("In demo mode it is <code>demo</code>.", host);
        Assert.DoesNotContain("blazor.web.js", host);
        var dashboard = await Page("/host", client: HostBrowser());
        Assert.Contains("role=\"tablist\"", dashboard);
        Assert.Contains(Html.Encode(t.Kit.Fill(u.Obj("copy").Obj("host").Str("title"))), dashboard);
        Assert.Contains("_framework/blazor.web.js", dashboard);

        var hostSession = await Page("/host/session/s_abc");
        Assert.Contains("Starting…", hostSession);
        Assert.Contains("\"role\":\"host\"", hostSession);
        Assert.Matches("src=\"js/visit\\.[a-z0-9]+\\.js\"", hostSession);
    }

    [Fact]
    public async Task The_home_page_follows_kit_theme()
    {
        foreach (var key in new[] { "education", "events", "fitness", "legal" })
        {
            t.Theme(key);
            var theme = t.Kit.Theme();
            var home = await Page("/");
            Assert.Contains($"/themes/{key}.jpg", home);
            Assert.Contains(Html.Encode(theme.Obj("texts").Str("text1")), home);
            Assert.Contains($"<title>{Html.Encode(theme.Str("name"))}</title>", home);
            Assert.Contains(":root{--primary:" + ThemeTokens.Tokens(theme).Light["--primary"], home);
        }
    }

    [Fact]
    public async Task The_header_and_footer_follow_the_use_case()
    {
        var home = await Page("/");
        Assert.Contains("href=\"/book\">Book a video visit</a>", home);
        Assert.Contains("href=\"/host\">Clinician</a>", home);
        Assert.Contains("href=\"/book\">Book a video visit →</a>", home);
        Assert.Contains("Video meetings by <a href=\"https://meethour.io\" rel=\"noopener\">Meet Hour</a>", home);
        Assert.Contains($"© {DateTime.UtcNow.Year} Clinic · Demo mode", home);
        t.UseCase("webinar");
        Assert.Contains("href=\"/host\">Organiser</a>", await Page("/"));
        t.UseCase("white-label");
        Assert.DoesNotContain("Video meetings by", await Page("/"));
    }

    [Fact]
    public async Task The_page_data_carries_the_texts_for_the_scripts()
    {
        var visit = await Page("/visit/b_1?t=x");
        Assert.Contains("\"id\":\"b_1\",\"role\":\"guest\"", visit);
        Assert.Contains("\"pay\":null", visit);
        var observe = await Page("/host/session/s_1/observe", 404);
        Assert.Contains("This page could not be found", observe);
        t.UseCase("quality-review");
        observe = await Page("/host/session/s_1/observe");
        Assert.Contains("\"role\":\"observer\"", observe);
        Assert.Contains("\"observer\":{\"button\":\"Observe silently\"", observe);
        Assert.Contains("feather-eye-off", observe);
        t.UseCase("paid-sessions");
        visit = await Page("/visit/b_1?t=x");
        Assert.Contains("\"payments\":{\"provider\":\"test\",\"mode\":\"booking\",\"price\":2500,\"currency\":\"USD\",\"label\":\"Seat\"}", visit);
        Assert.Contains("\"pay\":{\"title\":\"Payment\",\"button\":\"Pay {amount}\"", visit);
        Assert.Contains("feather-credit-card", visit);
        await Page("/host/session/s_1/somewhere", 404);
    }

    [Fact]
    public async Task Page_data_is_safe_inside_a_script_element()
    {
        var visit = await Page("/visit/%3C%2Fscript%3E%3Cb%3E%26");
        Assert.DoesNotContain("<b>&", visit);
        Assert.Contains("\\u003C/script\\u003E\\u003Cb\\u003E\\u0026", visit);
    }

    [Fact]
    public async Task Pages_carry_the_theme_css_variables_for_light_and_dark_and_the_scheme_switch()
    {
        var (light, dark) = ThemeTokens.Tokens(t.Kit.Theme());
        var home = await Page("/");
        Assert.Contains(":root{--primary:" + light["--primary"], home);
        Assert.Contains(":root[data-scheme=\"dark\"]{--primary:", home);
        Assert.Contains("--bg:" + dark["--bg"], home);
        Assert.Contains("prefers-color-scheme: dark", home);
        Assert.Contains("localStorage.getItem('kit-scheme')", home);
        Assert.Contains("data-theme-toggle", home);
        Assert.Contains("data-enhance-nav=\"false\"", home);
        Assert.Contains($"<meta name=\"description\" content=\"{Html.Encode(t.Kit.Theme().Obj("texts").Str("text2"))}\"", home);
    }

    [Fact]
    public async Task My_brand_pages_show_the_logo_and_name()
    {
        t.Theme("my-brand");
        t.Set("KIT_BRAND_NAME", "Bright Dental");
        t.Set("KIT_BRAND_LOGO_URL", "https://example.com/bright.svg");
        var home = await Page("/");
        Assert.Contains("<img src=\"https://example.com/bright.svg\"", home);
        Assert.Contains("<title>Bright Dental</title>", home);
    }

    [Fact]
    public async Task Unknown_pages_are_themed_404s()
    {
        var page = await Page("/nowhere", 404);
        Assert.Contains("This page could not be found", page);
        Assert.Contains("class=\"brand\"", page);
        Assert.Contains("<title>Not found · Clinic</title>", page);
        Assert.Equal(200, (int)(await t.Client().GetAsync("/themes/clinic.jpg")).StatusCode);
        Assert.Equal(200, (int)(await t.Client().GetAsync("/js/visit.js")).StatusCode);
        Assert.Equal(404, (int)(await t.Client().GetAsync("/api/kit/nowhere")).StatusCode);
    }

    [Fact]
    public async Task Use_cases_that_sell_get_the_shop_on_home_and_meeting_pages()
    {
        Assert.DoesNotContain("id=\"shop\"", await Page("/"));
        Assert.DoesNotContain("id=\"shop\"", await Page("/visit/b_1?t=x"));
        t.UseCase("live-shopping");
        var home = await Page("/");
        Assert.Contains("<section class=\"section shop-section\" id=\"shop\"", home);
        Assert.Contains("data-shop-buyer", home);
        Assert.Contains("id=\"kit-shop\"", home);
        Assert.Contains("\"provider\":\"test\"", home);
        Assert.Contains("Test payment: no money is taken.", home);
        Assert.Contains("data-buy=\"p_1\"", home);
        Assert.Contains("$32.00", home);
        Assert.Matches("src=\"js/shop\\.[a-z0-9]+\\.js\"", home);
        var visit = await Page("/visit/b_1?t=x");
        Assert.Contains("<section class=\"shop-panel card\" id=\"shop\"", visit);
        Assert.True(visit.IndexOf("js/visit.", StringComparison.Ordinal) < visit.IndexOf("js/shop.", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_waiting_room_shows_the_payment_step_and_the_demo_note()
    {
        t.UseCase("paid-sessions");
        var r = await Book("Jo");
        var page = await Page($"/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}");
        Assert.Contains("data-pay-step", page);
        Assert.Contains("Pay $25.00", page);
        Assert.Contains("Test payment: no money is taken.", page);
        Assert.Contains("Demo mode: no Meet Hour account is connected", page);
        await t.Service.Pay(r.Booking.Id, r.GuestToken, new System.Text.Json.Nodes.JsonObject(), "http://localhost:5090");
        page = await Page($"/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}");
        Assert.DoesNotContain("data-pay-step", page);
        Assert.Contains("Paid · $25.00", page);
    }

    [Fact]
    public async Task The_host_dashboard_shows_orders_observer_and_the_plan()
    {
        var host = await Page("/host", client: HostBrowser());
        Assert.DoesNotContain("data-tab=\"orders\"", host);
        Assert.DoesNotContain("badge plan", host);
        Assert.DoesNotContain("data-observe", host);
        t.UseCase("live-shopping");
        await t.Service.CreateOrder(TestKit.Body(new { productId = "p_1", name = "Jordan Reyes", email = "jordan@example.com" }), "http://localhost:5090");
        host = await Page("/host", client: HostBrowser());
        Assert.Contains("data-tab=\"orders\"", host);
        Assert.Contains("Needs the Meet Hour Webinar plan in live mode", host);
        var orders = await Page("/host?tab=orders", client: HostBrowser());
        Assert.Contains("Jordan Reyes", orders);
        Assert.Contains("Linen apron × 1 · jordan@example.com", orders);
        t.UseCase("quality-review");
        host = await Page("/host", client: HostBrowser());
        Assert.Contains("data-observe=", host);
        Assert.Contains("Observe silently: You watch without being shown.", host);
    }

    [Fact]
    public async Task Live_hosts_see_scheduled_on_meet_hour_and_no_demo_note()
    {
        t.LiveMode();
        t.FakeLive();
        var r = await t.Service.CreateBooking(TestKit.Body(new { name = "Jo", email = "jo@example.com", startsAt = t.FirstFreeSlot() }));
        var host = await Page("/host", client: HostBrowser());
        Assert.Contains("Live: meetings on your Meet Hour account.", host);
        Assert.Contains("Scheduled on Meet Hour", host);
        var waiting = await Page($"/visit/{r.Booking.Id}/waiting?t={Uri.EscapeDataString(r.GuestToken)}");
        Assert.DoesNotContain("Demo mode: no Meet Hour account", waiting);
        Assert.DoesNotContain("Demo mode: sample data", await Page("/"));
    }

    [Fact]
    public async Task Signing_in_with_the_form_sets_the_host_cookie()
    {
        var client = t.Client(cookies: false);
        var wrong = await SendForm("/host?tab=settings", "wrong");
        Assert.Equal(HttpStatusCode.OK, wrong.StatusCode);
        Assert.Contains("That host code is not right.", await wrong.Content.ReadAsStringAsync());
        Assert.False(wrong.Headers.TryGetValues("Set-Cookie", out var none) && none.Any(c => c.StartsWith("kit_host=", StringComparison.Ordinal)));

        var res = await SendForm("/host?tab=settings", "demo");
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        Assert.EndsWith("/host?tab=settings", res.Headers.Location!.ToString());
        var cookie = res.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("kit_host=", StringComparison.Ordinal));
        Assert.Contains("httponly", cookie.ToLowerInvariant());
        Assert.Contains("samesite=lax", cookie.ToLowerInvariant());
        Assert.StartsWith($"kit_host={t.Service.HostCookieValue()};", cookie);

        // A form post: the sign-in form's antiforgery token and cookie from a fresh page, then the code.
        async Task<HttpResponseMessage> SendForm(string url, string code)
        {
            var page = await client.GetAsync(url);
            var cookies = string.Join("; ", page.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
            var token = Regex.Match(await page.Content.ReadAsStringAsync(), "name=\"__RequestVerificationToken\" value=\"([^\"]+)\"").Groups[1].Value;
            var request = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["_handler"] = "host-login", ["__RequestVerificationToken"] = token, ["Code"] = code }),
            };
            request.Headers.Add("Cookie", cookies);
            return await client.SendAsync(request);
        }
    }

    [Fact]
    public async Task Signing_out_clears_the_cookie()
    {
        var res = await HostBrowser().PostAsync("/host/logout", null);
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        Assert.Equal("/host", res.Headers.Location!.ToString());
        Assert.Contains(res.Headers.GetValues("Set-Cookie"), c => c.StartsWith("kit_host=;", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Every_theme_and_my_brand_render_with_their_texts_and_photo()
    {
        var keys = t.Kit.Catalog.Arr("themes")!.Select(x => x.Str("key")).Append("my-brand").ToList();
        Assert.Equal(23, keys.Count);
        t.Set("KIT_BRAND_NAME", "Acme Health");
        t.Set("KIT_BRAND_PRIMARY", "#1f6feb");
        foreach (var key in keys)
        {
            t.Theme(key);
            var config = await TestKit.Json(await t.Client().GetAsync("/api/kit/config"));
            var theme = config.Obj("theme")!;
            Assert.Equal(key, theme.Str("key"));
            var text = theme.Obj("texts").Str("text1");
            Assert.Contains(Html.Encode(text.Length > 24 ? text[..24] : text), await Page("/"));
            var photo = await t.Client().GetAsync("/" + theme.Str("photo"));
            Assert.Equal(200, (int)photo.StatusCode);
            Assert.StartsWith("image/", photo.Content.Headers.ContentType?.MediaType);
        }
        Assert.Equal("Acme Health", (await TestKit.Json(await t.Client().GetAsync("/api/kit/config"))).Str("appName"));
    }
}
