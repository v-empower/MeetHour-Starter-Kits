// Test helpers. Every test starts in demo mode with the clinic theme and the telehealth use case, its own empty SQLite
// store and kit.config.json in a temporary folder, its own clock, and no real HTTP (Meet Hour and Stripe answers are
// faked per test; the addresses are the live Meet Hour ones, nothing is sent).
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Bunit;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace MeetHourKit.Tests;

public sealed class TestKit : IDisposable
{
    /** The stack folder (the web app's project folder), where kit/catalog.json is. */
    public static readonly string AppFolder = FindAppFolder();

    public readonly string Dir = Directory.CreateTempSubdirectory("kit-test-").FullName;
    public readonly FakeHttp Http = new();
    public readonly TestClock Clock = new();
    public readonly IConfigurationRoot Config;
    private KitApp? app;

    public KitEnv Env { get; private set; } = null!;
    public Kit Kit { get; private set; } = null!;
    public KitStore Store { get; private set; } = null!;
    public Conference Look { get; private set; } = null!;
    public MeetHourClient MeetHour { get; private set; } = null!;
    public StripeClient Stripe { get; private set; } = null!;
    public KitService Service { get; private set; } = null!;

    public string ConfigPath => Path.Combine(Dir, "kit.config.json");
    public string DbPath => Path.Combine(Dir, "kit.sqlite");
    public static string CatalogPath => Path.Combine(AppFolder, "kit", "catalog.json");

    public TestKit()
    {
        if (!File.Exists(CatalogPath)) throw new InvalidOperationException("kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place --stack blazor");
        Config = new ConfigurationBuilder().AddInMemoryCollection(Defaults()).Build();
        File.WriteAllText(ConfigPath, """{ "theme": "clinic", "useCase": "telehealth" }""");
        Env = new KitEnv(Config);
        Kit = new Kit(Env, CatalogPath, ConfigPath);
        Store = new KitStore(DbPath);
        Look = new Conference(Kit, Env, Store);
        var factory = new FakeHttpClientFactory(Http);
        MeetHour = new MeetHourClient(Env, factory, Clock);
        Stripe = new StripeClient(Env, factory);
        Service = new KitService(Kit, Env, Store, Look, MeetHour, Stripe, Clock, factory);
    }

    private Dictionary<string, string?> Defaults() => new()
    {
        ["MEETHOUR_CLIENT_ID"] = "", ["MEETHOUR_CLIENT_SECRET"] = "", ["MEETHOUR_USERNAME"] = "", ["MEETHOUR_PASSWORD"] = "",
        ["MEETHOUR_API_KEY"] = "", ["MEETHOUR_WEBHOOK_SECRET"] = "", ["MEETHOUR_API_BASE"] = "https://api.meethour.io",
        ["MEETHOUR_CONFERENCE_DOMAIN"] = "meethour.io", ["MEETHOUR_SDK_RELEASE"] = "v2.4.6",
        ["MEETHOUR_DEMO_TOKEN_URL"] = "https://api.meethour.io/api/v1.2/starter-kits/demo/token",
        ["HOST_ACCESS_CODE"] = "", ["KIT_THEME"] = "", ["KIT_USE_CASE"] = "", ["KIT_APP_NAME"] = "", ["KIT_TIMEZONE"] = "UTC",
        ["KIT_JOIN_EARLY_MINUTES"] = "10", ["KIT_PUBLIC_URL"] = "http://localhost:5090", ["KIT_DB_PATH"] = DbPath,
        ["KIT_BRAND_NAME"] = "", ["KIT_BRAND_PRIMARY"] = "", ["KIT_BRAND_ACCENT"] = "", ["KIT_BRAND_LOGO_URL"] = "",
        ["STRIPE_SECRET_KEY"] = "", ["STRIPE_WEBHOOK_SECRET"] = "", ["STRIPE_API_BASE"] = "https://api.stripe.com", ["KIT_PRICE"] = "", ["KIT_CURRENCY"] = "",
    };

    public void Dispose()
    {
        app?.Dispose();
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(Dir, recursive: true); } catch (IOException) { }
    }

    // ---- Settings ------------------------------------------------------------------------------------------------------

    /** Change a setting (an .env value) for the services and the running app. */
    public void Set(string key, string? value)
    {
        Config[key] = value;
        app?.Set(key, value);
    }

    public void UseCase(string key) => Set("KIT_USE_CASE", key);

    public void Theme(string key) => Set("KIT_THEME", key);

    public void LiveMode()
    {
        Set("MEETHOUR_CLIENT_ID", "id");
        Set("MEETHOUR_CLIENT_SECRET", "s");
        Set("MEETHOUR_USERNAME", "owner@example.com");
        Set("MEETHOUR_PASSWORD", "p");
        Set("MEETHOUR_API_KEY", "live-api-key");
        Set("HOST_ACCESS_CODE", "live-code");
    }

    /** Write the kit's kit.config.json (theme, useCase, brand, products, conference ...). */
    public void WriteKitConfig(object config)
    {
        File.WriteAllText(ConfigPath, JsonSerializer.Serialize(config));
        Kit.Reload();
        app?.Reload();
    }

    // ---- Fake Meet Hour ------------------------------------------------------------------------------------------------

    /** The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry. */
    public void FakeDemo() => Http.On("starter-kits/demo/token", (_, body) =>
    {
        var b = JsonNode.Parse(body)!;
        return FakeHttp.Json(new
        {
            success = true, meeting_id = b.Get("meeting_id") is null ? "MH26123099" : b.Str("meeting_id"), passcode = "pass1234", jwt = $"jwt-{b.Str("role")}",
            domain = "meethour.io", api_key = "key", starts_at = Clock.Now.ToString("O"), expires_at = KitTime.Iso(Clock.Now.AddMinutes(10).ToUnixTimeMilliseconds()),
        });
    });

    /** Meet Hour API answers for live mode. */
    public void FakeLive()
    {
        Http.On("/oauth/token", new { access_token = "at", expires_in = 3600 });
        Http.On("/meeting/schedulemeeting", new { success = true, data = new { meeting_id = "MHR1", passcode = "pw" } });
        Http.On("/getjwt", new { success = true, jwt = "live-jwt" });
    }

    // ---- The store -------------------------------------------------------------------------------------------------------

    public StoredBooking Booking(string id) => Store.Read(db => db.Booking(id)) ?? throw new InvalidOperationException($"no booking {id}");

    public StoredSession Session(string id) => Store.Read(db => db.Session(id)) ?? throw new InvalidOperationException($"no session {id}");

    /** Every stored webhook event, oldest first. */
    public List<StoredEvent> Events() => Store.Read(db => db.LatestEvents(int.MaxValue)).AsEnumerable().Reverse().ToList();

    /** Every stored order, oldest first. */
    public List<StoredOrder> Orders() => Store.Read(db => db.LatestOrders(int.MaxValue)).AsEnumerable().Reverse().ToList();

    /** The number of rows in a table. */
    public long Count(string table)
    {
        using var connection = new SqliteConnection($"Data Source={DbPath}");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = $"SELECT COUNT(*) FROM {table}";
        return (long)command.ExecuteScalar()!;
    }

    /** Change the store directly (a test's starting point): one SQL statement with $parameters. */
    public void Sql(string sql, params (string Name, object? Value)[] args)
    {
        using var connection = new SqliteConnection($"Data Source={DbPath}");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value ?? DBNull.Value);
        command.ExecuteNonQuery();
    }

    // ---- Helpers ---------------------------------------------------------------------------------------------------------

    /** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD. */
    public string NextWeekday()
    {
        var d = Clock.Now.UtcDateTime.Date.AddDays(1);
        while (d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) d = d.AddDays(1);
        return d.ToString("yyyy-MM-dd");
    }

    public string FirstFreeSlot() => Service.Slots(NextWeekday()).Slots.First(s => s.Available).StartsAt;

    public static JsonObject Body(object value) => (JsonObject)JsonSerializer.SerializeToNode(value)!;

    public static string Sign(string body, string secret = "demo-secret") => MeetHourClient.Sign(Encoding.UTF8.GetBytes(body), secret);

    public static async Task<KitError> Fails(Func<Task> action, string code, int? status = null)
    {
        var e = await Assert.ThrowsAsync<KitError>(action);
        Assert.Equal(code, e.Code);
        if (status is not null) Assert.Equal(status, e.Status);
        return e;
    }

    public static KitError Fails(Action action, string code, int? status = null)
    {
        var e = Assert.Throws<KitError>(action);
        Assert.Equal(code, e.Code);
        if (status is not null) Assert.Equal(status, e.Status);
        return e;
    }

    // ---- Components (bUnit) ---------------------------------------------------------------------------------------------

    /**
     * A bUnit context with the kit's services (the same store, settings, clock and fake HTTP), rendering as an interactive
     * server circuit would. Browser calls (localStorage, history) answer nothing unless a test sets them up. The webhook
     * test's call to the kit's own receiver is handed to KitService.ReceiveWebhook.
     */
    public BunitContext Components()
    {
        var ctx = new BunitContext();
        foreach (var service in new object[] { Env, Kit, Store, Look, MeetHour, Stripe, Service, new SelfAddress(new NoServer()) })
        {
            ctx.Services.AddSingleton(service.GetType(), service);
        }
        ctx.JSInterop.Mode = JSRuntimeMode.Loose;
        ctx.SetRendererInfo(new RendererInfo("Server", isInteractive: true));
        Http.On("localhost/api/webhooks/meethour", (request, body) =>
            FakeHttp.Json(Service.ReceiveWebhook(Encoding.UTF8.GetBytes(body), request.Headers.GetValues("X-Signature").Single())));
        return ctx;
    }

    /** A server with no addresses (SelfAddress then answers http://localhost). */
    private sealed class NoServer : IServer
    {
        public IFeatureCollection Features { get; } = new FeatureCollection();
        public Task StartAsync<TContext>(IHttpApplication<TContext> application, CancellationToken cancellationToken) where TContext : notnull => Task.CompletedTask;
        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
        public void Dispose() { }
    }

    // ---- The app over HTTP (WebApplicationFactory) ----------------------------------------------------------------------

    /** A client of the running app (the same store, kit.config.json, settings, clock and fake HTTP as the services). */
    public HttpClient Client(bool cookies = true)
    {
        app ??= new KitApp(this);
        return app.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false, HandleCookies = cookies, BaseAddress = new Uri("http://localhost") });
    }

    public HostClient AsHost(string? code = null) => new(Client(false), code ?? Env.HostCode);

    public static async Task<JsonObject> Json(HttpResponseMessage response) =>
        JsonNode.Parse(await response.Content.ReadAsStringAsync()) as JsonObject ?? throw new InvalidOperationException("not a JSON object");

    /** Send a request with headers (X-Booking-Token, X-Signature ...); body: an object as JSON, or a string as it is. */
    public static Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string url, object? body = null, params (string Name, string Value)[] headers)
    {
        var request = new HttpRequestMessage(method, url);
        if (body is not null) request.Content = JsonContent(body);
        foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
        return client.SendAsync(request);
    }

    public static StringContent JsonContent(object? value) => new(value is string s ? s : JsonSerializer.Serialize(value ?? new { }), Encoding.UTF8, "application/json");

    private static string FindAppFolder()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "MeetHourKit.csproj"))) return dir.FullName;
        }
        throw new InvalidOperationException("MeetHourKit.csproj not found above the test folder");
    }

    private sealed class KitApp(TestKit t) : WebApplicationFactory<Program>
    {
        public void Set(string key, string? value) => Services.GetRequiredService<IConfiguration>()[key] = value;

        public void Reload() => Services.GetRequiredService<Kit>().Reload();

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Production");
            builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(t.Config.AsEnumerable()));
            builder.ConfigureServices(services =>
            {
                services.AddSingleton<TimeProvider>(t.Clock);
                services.AddSingleton(sp => new Kit(sp.GetRequiredService<KitEnv>(), CatalogPath, t.ConfigPath));
                services.AddHttpClient(MeetHourClient.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => t.Http);
                services.AddHttpClient(StripeClient.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => t.Http);
                // The webhook test posts to the app itself: hand it to the test server.
                services.AddHttpClient(KitService.SelfClientName).ConfigurePrimaryHttpMessageHandler(() => new ToServer(() => Server.CreateHandler()));
            });
        }
    }

    private sealed class ToServer(Func<HttpMessageHandler> server) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            new HttpMessageInvoker(server(), disposeHandler: false).SendAsync(request, cancellationToken);
    }
}

/** A client signed in as the host with X-Host-Code (the mobile apps' way). */
public sealed class HostClient(HttpClient client, string code)
{
    public HttpClient Client => client;

    private HttpRequestMessage Request(HttpMethod method, string url, object? body)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Add("X-Host-Code", code);
        if (body is not null) request.Content = TestKit.JsonContent(body);
        return request;
    }

    public Task<HttpResponseMessage> Get(string url) => client.SendAsync(Request(HttpMethod.Get, url, null));

    public Task<HttpResponseMessage> Post(string url, object? body = null) => client.SendAsync(Request(HttpMethod.Post, url, body ?? new { }));
}

/** The clock the services read (TimeProvider); tests move it. */
public sealed class TestClock : TimeProvider
{
    public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;

    public override DateTimeOffset GetUtcNow() => Now;
}

/** Fake HTTP for Meet Hour, the demo token and Stripe: answers by URL part (the last one added wins) and records requests. */
public sealed class FakeHttp : HttpMessageHandler
{
    public sealed record Sent(HttpMethod Method, string Url, string Body, string? Authorization);

    private readonly List<(string Part, Func<HttpRequestMessage, string, Task<HttpResponseMessage>> Answer)> routes = [];
    private readonly List<Sent> sent = [];

    public IReadOnlyList<Sent> Requests { get { lock (sent) return sent.ToList(); } }

    public void On(string part, Func<HttpRequestMessage, string, HttpResponseMessage> answer) => routes.Add((part, (r, b) => Task.FromResult(answer(r, b))));

    public void On(string part, Func<HttpRequestMessage, string, Task<HttpResponseMessage>> answer) => routes.Add((part, answer));

    public void On(string part, object json, int status = 200) => On(part, (_, _) => Json(json, status));

    public static HttpResponseMessage Json(object body, int status = 200) =>
        new((HttpStatusCode)status) { Content = new StringContent(body as string ?? JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") };

    /** The JSON body of the last request to a URL containing part. */
    public JsonObject? Last(string part) => Requests.LastOrDefault(r => r.Url.Contains(part)) is { } r ? JsonNode.Parse(r.Body) as JsonObject : null;

    public Sent? LastRequest(string part) => Requests.LastOrDefault(r => r.Url.Contains(part));

    public int Count(string part) => Requests.Count(r => r.Url.Contains(part));

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var url = request.RequestUri!.ToString();
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
        lock (sent) sent.Add(new Sent(request.Method, url, body, request.Headers.Authorization?.ToString()));
        for (var i = routes.Count - 1; i >= 0; i--)
        {
            if (url.Contains(routes[i].Part)) return await routes[i].Answer(request, body);
        }
        throw new InvalidOperationException($"No fake answer for {request.Method} {url}");
    }

    // Shared by every client the factory makes: never disposed with one of them.
    protected override void Dispose(bool disposing) { }
}

public sealed class FakeHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
}
