using System.Text.Encodings.Web;
using System.Text.Unicode;

namespace MeetHourKit.Tests;

/** Every page renders with the theme and the use case's texts. */
public sealed class PagesTests : IDisposable
{
    private readonly TestKit t = new();
    private static readonly HtmlEncoder Html = HtmlEncoder.Create(UnicodeRanges.All);

    public void Dispose() => t.Dispose();

    private async Task<string> Page(string url, int status = 200)
    {
        var res = await t.Client().GetAsync(url);
        Assert.Equal(status, (int)res.StatusCode);
        return await res.Content.ReadAsStringAsync();
    }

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
        Assert.Matches("/css/kit.css\\?v=", home);
        Assert.Matches("/js/kit.js\\?v=", home);

        var book = await Page("/book");
        Assert.Contains("<title>Book · Clinic</title>", book);
        Assert.Contains("id=\"book-form\"", book);
        Assert.Contains(Html.Encode(t.Kit.Fill(u.Str("flow") == "queue" ? u.Obj("copy").Str("cta") : u.Obj("copy").Obj("book").Str("title"))), book);
        Assert.Contains("/js/book.js", book);

        var waiting = await Page("/visit/b_abc/waiting?t=x");
        Assert.Contains("id=\"waiting\"", waiting);
        Assert.Contains("id=\"kit-data\"", waiting);
        Assert.Contains("/js/waiting.js", waiting);
        Assert.Contains($"Getting your {u.Obj("session").Str("noun")} ready…", await Page("/visit/b_abc?t=x"));
        var host = await Page("/host");
        Assert.Contains("<title>Host dashboard · Clinic</title>", host);
        Assert.Contains("id=\"host\"", host);
        Assert.Contains("/js/host.js", host);
        var hostSession = await Page("/host/session/s_abc");
        Assert.Contains("Starting…", hostSession);
        Assert.Contains("\"role\":\"host\"", hostSession);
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
        t.UseCase("webinar");
        Assert.Contains("href=\"/host\">Organiser</a>", await Page("/"));
        t.UseCase("white-label");
        Assert.DoesNotContain("Video meetings by", await Page("/"));
    }

    [Fact]
    public async Task The_page_data_carries_the_texts_for_the_scripts()
    {
        var host = await Page("/host");
        Assert.Contains("\"hint\":\"demo\"", host);
        Assert.Contains("\"hostLabel\":\"Clinician\"", host);
        Assert.Contains("\"title\":\"Clinician dashboard\"", host);
        var waiting = await Page("/visit/b_1/waiting");
        Assert.Contains("\"admit\":true", waiting);
        Assert.Contains("\"doneText\":", waiting);
        Assert.Contains("\"id\":\"b_1\"", waiting);
        t.LiveMode();
        host = await Page("/host");
        Assert.Contains("\"hint\":null", host);
        Assert.Contains("\"live\":true", host);
        Assert.DoesNotContain("Demo mode: sample data", await Page("/"));
    }

    [Fact]
    public async Task Page_data_is_safe_inside_a_script_element()
    {
        var waiting = await Page("/visit/%3C%2Fscript%3E%3Cb%3E%26/waiting");
        Assert.DoesNotContain("<b>&", waiting);
        Assert.Contains("\\u003Cb\\u003E\\u0026", waiting);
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
        Assert.Contains($"<meta name=\"description\" content=\"{Html.Encode(t.Kit.Theme().Obj("texts").Str("text2"))}\">", home);
    }

    [Fact]
    public async Task My_brand_pages_show_the_logo_and_name()
    {
        t.Theme("my-brand");
        t.Set("KIT_BRAND_NAME", "Bright Dental");
        t.Set("KIT_BRAND_LOGO_URL", "https://example.com/bright.svg");
        var home = await Page("/");
        Assert.Contains("<img src=\"https://example.com/bright.svg\" alt=\"\">", home);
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
        Assert.Equal(200, (int)(await t.Client().GetAsync("/js/host.js")).StatusCode);
    }

    [Fact]
    public async Task Use_cases_that_sell_get_the_shop_on_home_and_meeting_pages()
    {
        Assert.DoesNotContain("id=\"shop\"", await Page("/"));
        Assert.Contains("\"shop\":null", await Page("/visit/b_1?t=x"));
        t.UseCase("live-shopping");
        var home = await Page("/");
        Assert.Contains("<section class=\"section\" id=\"shop\">", home);
        Assert.Contains("data-shop-root", home);
        Assert.Contains("id=\"kit-shop\"", home);
        Assert.Contains("\"provider\":\"test\"", home);
        Assert.Contains("feather-shopping-bag", home);
        Assert.Matches("/js/shop.js\\?v=", home);
        var visit = await Page("/visit/b_1?t=x");
        Assert.Contains("\"shop\":{\"copy\":{\"title\":\"Shop\"", visit);
        Assert.True(visit.IndexOf("/js/shop.js") < visit.IndexOf("/js/visit.js"));
        t.UseCase("fundraising");
        Assert.Contains("feather-heart", await Page("/"));
    }

    [Fact]
    public async Task The_waiting_room_gets_what_the_payment_step_needs()
    {
        Assert.Contains("\"payments\":null", await Page("/visit/b_1/waiting"));
        t.UseCase("paid-sessions");
        var page = await Page("/visit/b_1/waiting");
        Assert.Contains("\"payments\":{\"provider\":\"test\",\"mode\":\"booking\",\"price\":2500,\"currency\":\"USD\",\"label\":\"Seat\"}", page);
        Assert.Contains("\"payCopy\":{\"title\":\"Payment\",\"button\":\"Pay {amount}\"", page);
    }

    [Fact]
    public async Task Demo_bookings_say_the_room_is_made_at_the_first_join_and_live_hosts_see_scheduled()
    {
        Assert.Contains("\"demoNote\":\"Demo mode: no Meet Hour account is connected", await Page("/visit/b_1/waiting"));
        Assert.Contains("\"scheduledLabel\":\"Scheduled on Meet Hour\"", await Page("/host"));
        t.LiveMode();
        Assert.Contains("\"demoNote\":null", await Page("/visit/b_1/waiting"));
    }

    [Fact]
    public async Task The_host_page_carries_the_orders_observer_and_plan_texts()
    {
        var host = await Page("/host");
        Assert.Contains("\"sells\":false,\"observer\":false,\"planBadge\":null", host);
        t.UseCase("live-shopping");
        host = await Page("/host");
        Assert.Contains("\"sells\":true", host);
        Assert.Contains("\"planBadge\":\"Needs the Meet Hour Webinar plan in live mode\"", host);
        Assert.Contains("\"shopCopy\":{\"title\":\"Shop\"", host);
        t.UseCase("quality-review");
        host = await Page("/host");
        Assert.Contains("\"observer\":true", host);
        Assert.Contains("\"observerCopy\":{\"button\":\"Observe silently\"", host);
        Assert.Contains("\"observerCopy\":{\"button\":\"Observe silently\"", await Page("/host/session/s_1"));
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
