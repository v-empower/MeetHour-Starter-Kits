namespace MeetHourKit.Tests;

/** Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }. */
public sealed class HostAuthTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    public static TheoryData<string, string> HostRoutes => new()
    {
        { "GET", "/api/kit/host/overview" }, { "POST", "/api/kit/host/sessions" }, { "POST", "/api/kit/host/bookings/b_x/admit" },
        { "POST", "/api/kit/host/sessions/s_x/join" }, { "POST", "/api/kit/host/sessions/s_x/observe" }, { "GET", "/api/kit/host/contacts" },
        { "GET", "/api/kit/host/recordings" }, { "POST", "/api/kit/host/webhook-test" }, { "GET", "/api/kit/host/conference" },
        { "POST", "/api/kit/host/conference" }, { "POST", "/api/kit/host/conference/reset" }, { "GET", "/api/kit/host/unknown" },
        { "GET", "/api/kit/host/login" },
    };

    [Theory]
    [MemberData(nameof(HostRoutes))]
    public async Task Host_routes_answer_401_without_the_host_code(string method, string url)
    {
        var client = t.Client(cookies: false);
        var m = new HttpMethod(method);
        var res = await TestKit.Send(client, m, url, method == "POST" ? new { } : null);
        Assert.Equal(401, (int)res.StatusCode);
        Assert.Equal("""{"error":"host_auth","message":"Sign in with the host code."}""", await res.Content.ReadAsStringAsync());
        Assert.Equal("no-store", res.Headers.CacheControl?.ToString());
        Assert.Equal(401, (int)(await TestKit.Send(client, m, url, null, ("X-Host-Code", "wrong"))).StatusCode);
        Assert.Equal(401, (int)(await TestKit.Send(client, m, url, null, ("Cookie", "kit_host=forged"))).StatusCode);
    }

    [Fact]
    public async Task Login_sets_an_http_only_same_site_lax_cookie_with_the_hash_of_the_code()
    {
        var client = t.Client(cookies: false);
        var bad = await client.PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "nope" }));
        Assert.Equal(401, (int)bad.StatusCode);
        Assert.Equal("That host code is not right.", (await TestKit.Json(bad)).Str("message"));
        var res = await client.PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "demo" }));
        Assert.Equal(200, (int)res.StatusCode);
        Assert.Equal("""{"ok":true}""", await res.Content.ReadAsStringAsync());
        var cookie = res.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("kit_host="));
        var value = cookie.Split(';')[0]["kit_host=".Length..];
        Assert.Equal(KitStore.Hash("demo:meethour-kit-host"), value);
        Assert.Equal(t.Service.HostCookieValue(), value);
        Assert.Contains("httponly", cookie.ToLowerInvariant());
        Assert.Contains("samesite=lax", cookie.ToLowerInvariant());
        Assert.Contains("path=/", cookie.ToLowerInvariant());
        Assert.Contains("max-age=43200", cookie.ToLowerInvariant());
        Assert.DoesNotContain("secure", cookie.ToLowerInvariant());

        var overview = await TestKit.Send(client, HttpMethod.Get, "/api/kit/host/overview", null, ("Cookie", $"kit_host={value}"));
        Assert.Equal(200, (int)overview.StatusCode);
        var body = await TestKit.Json(overview);
        foreach (var key in new[] { "waiting", "upcoming", "events", "orders", "mode" }) Assert.NotNull(body.Get(key));
    }

    [Fact]
    public async Task The_cookie_is_secure_when_the_public_url_is_https()
    {
        t.Set("KIT_PUBLIC_URL", "https://kit.example.com");
        var res = await t.Client(cookies: false).PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "demo" }));
        Assert.Contains("secure", res.Headers.GetValues("Set-Cookie").Single().ToLowerInvariant());
    }

    [Fact]
    public async Task Mobile_apps_send_x_host_code()
    {
        var client = t.Client(cookies: false);
        Assert.Equal(200, (int)(await TestKit.Send(client, HttpMethod.Get, "/api/kit/host/overview", null, ("X-Host-Code", "demo"))).StatusCode);
        t.Set("HOST_ACCESS_CODE", "clinic-2026");
        Assert.Equal(401, (int)(await TestKit.Send(client, HttpMethod.Get, "/api/kit/host/overview", null, ("X-Host-Code", "demo"))).StatusCode);
        Assert.Equal(200, (int)(await TestKit.Send(client, HttpMethod.Get, "/api/kit/host/overview", null, ("X-Host-Code", "clinic-2026"))).StatusCode);
        // The old code's cookie no longer works.
        Assert.Equal(401, (int)(await TestKit.Send(client, HttpMethod.Get, "/api/kit/host/overview", null, ("Cookie", $"kit_host={KitStore.Hash("demo:meethour-kit-host")}"))).StatusCode);
    }

    [Fact]
    public async Task Logout_clears_the_cookie_and_the_browser_session_works_end_to_end()
    {
        var client = t.Client(cookies: true);
        Assert.Equal(401, (int)(await client.GetAsync("/api/kit/host/overview")).StatusCode);
        await client.PostAsync("/api/kit/host/login", TestKit.JsonContent(new { code = "demo" }));
        Assert.Equal(200, (int)(await client.GetAsync("/api/kit/host/overview")).StatusCode);
        var res = await client.PostAsync("/api/kit/host/logout", TestKit.JsonContent(null));
        Assert.Equal("""{"ok":true}""", await res.Content.ReadAsStringAsync());
        Assert.Contains("expires=Thu, 01 Jan 1970", res.Headers.GetValues("Set-Cookie").Single());
        Assert.Equal(401, (int)(await client.GetAsync("/api/kit/host/overview")).StatusCode);
    }

    [Fact]
    public void Host_codes_and_cookies_are_compared_exactly()
    {
        Assert.True(t.Service.HostAllowed("demo", null));
        Assert.False(t.Service.HostAllowed("Demo", null));
        Assert.False(t.Service.HostAllowed("", null));
        Assert.True(t.Service.HostAllowed(null, t.Service.HostCookieValue()));
        Assert.False(t.Service.HostAllowed(null, null));
    }
}
