// The kit API (contract/kit-api.md 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers, as minimal API
// endpoints. The web pages' scripts and the mobile app both call it. JSON in and out, never cached; errors are
// { error, message }. The logic is in Core/KitService.cs.
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;

namespace MeetHourKit;

public static partial class KitApi
{
    public static IServiceCollection AddKit(this IServiceCollection services, string contentRoot)
    {
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<KitEnv>();
        services.AddSingleton(sp => new Kit(sp.GetRequiredService<KitEnv>(), Path.Combine(contentRoot, "kit", "catalog.json"), Path.Combine(contentRoot, "kit.config.json")));
        services.AddSingleton(sp =>
        {
            var path = sp.GetRequiredService<KitEnv>().DbPath;
            return new KitStore(path.Length > 0 ? path : Path.Combine(contentRoot, "data", "kit.sqlite"));
        });
        services.AddSingleton<Conference>();
        services.AddSingleton<MeetHourClient>();
        services.AddSingleton<StripeClient>();
        services.AddSingleton<KitService>();
        services.AddSingleton<SelfAddress>();
        services.AddHttpClient(MeetHourClient.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(20))
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(8) });
        services.AddHttpClient(StripeClient.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(20))
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(8) });
        // The webhook test calls this server itself on 127.0.0.1: a certificate made for the public name cannot match that.
        services.AddHttpClient(KitService.SelfClientName, c => c.Timeout = TimeSpan.FromSeconds(30))
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                ConnectTimeout = TimeSpan.FromSeconds(10),
                SslOptions = { RemoteCertificateValidationCallback = (_, _, _, _) => true },
            });
        return services;
    }

    /** Errors of /api/* as { error, message }: KitError as it says, Meet Hour and Stripe failures, and anything else as 500. */
    public static IApplicationBuilder UseKitApiErrors(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        if (!context.Request.Path.StartsWithSegments("/api"))
        {
            await next(context);
            return;
        }
        context.Response.Headers.CacheControl = "no-store";
        try
        {
            await next(context);
        }
        catch (Exception e) when (!context.Response.HasStarted)
        {
            context.Response.Clear();
            context.Response.Headers.CacheControl = "no-store";
            var (status, body) = ErrorBody(e, context.RequestServices);
            await Results.Json(body, Json, statusCode: status).ExecuteAsync(context);
        }
    });

    /** The status and { error, message } of a failure (the API's answers; the interactive pages show the message). */
    public static (int Status, object Body) ErrorBody(Exception e, IServiceProvider services)
    {
        var env = services.GetRequiredService<KitEnv>();
        switch (e)
        {
            case KitError k:
                var body = new Dictionary<string, object?> { ["error"] = k.Code, ["message"] = k.Message };
                foreach (var (key, value) in k.Extra) body[key] = value;
                return (k.Status, body);
            case MeetHourError m when m.PlanMissing && !env.Demo:
                // Meet Hour's "your plan does not include this feature": the plan this use case needs.
                var plan = services.GetRequiredService<Kit>().UseCase().Str("plan");
                var planName = plan.Length > 0 ? char.ToUpperInvariant(plan[0]) + plan[1..] : plan;
                return (402, new { error = "plan_required", plan, message = $"This needs the Meet Hour {planName} plan." });
            case StripeError s:
                return (s.Status, new { error = "payment_provider", message = s.Message });
            case MeetHourError m:
                services.GetRequiredService<ILoggerFactory>().CreateLogger("MeetHour").LogWarning("Meet Hour: {Message} ({Status}, {Code})", m.Message, m.Status, m.CodeText);
                return env.Demo
                    ? (503, new { error = "demo_unavailable", message = m.Message, code = m.Code?.DeepClone() })
                    : (502, new { error = "meethour", message = m.Message, code = m.Code?.DeepClone() });
            default:
                services.GetRequiredService<ILoggerFactory>().CreateLogger("KitApi").LogError(e, "Kit API error");
                return (500, new { error = "server", message = "Something went wrong. Please try again." });
        }
    }

    public static void MapKitApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/kit");

        api.MapGet("/health", (Kit kit, KitEnv env) =>
            new { ok = true, mode = env.Mode, theme = kit.Theme().Str("key"), useCase = kit.UseCase().Str("key"), version = kit.Catalog.Str("version") });

        api.MapGet("/config", (HttpContext context, Kit kit, KitEnv env) =>
        {
            var theme = kit.Theme().Clone();
            var photo = theme.Str("photo");
            theme["photoUrl"] = AbsoluteUrl().IsMatch(photo) ? photo : $"{Origin(context, env)}/{photo.TrimStart('/')}";
            return new
            {
                mode = env.Mode,
                appName = kit.AppName(),
                theme,
                useCase = kit.UseCase(),
                // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
                brand = theme.Str("key") == "my-brand" ? new { name = theme.Str("name"), logo = theme.Get("logo")?.DeepClone(), colors = theme.Obj("colors")?.Clone() } : null,
                conference = new { domain = env.Domain },
                hostCodeHint = env.Demo ? env.HostCode : null,
                timezone = env.Timezone,
                payments = kit.Payments(),
            };
        });

        api.MapGet("/slots", (string? date, KitService k) => k.Slots(date ?? ""));
        api.MapGet("/sessions", (KitService k) => k.Sessions());
        api.MapPost("/bookings", async (HttpRequest req, KitService k) => Results.Json(await k.CreateBooking(await Body(req)), Json, statusCode: 201));
        api.MapGet("/bookings/{id}", (string id, HttpRequest req, KitService k) => k.GetBooking(id, BookingToken(req)));
        api.MapPost("/bookings/{id}/checkin", (string id, HttpRequest req, KitService k) => k.Checkin(id, BookingToken(req)));
        api.MapPost("/bookings/{id}/join", (string id, HttpRequest req, KitService k) => k.JoinBooking(id, BookingToken(req)));
        api.MapPost("/bookings/{id}/pay", async (string id, HttpContext context, KitService k, KitEnv env) =>
            await k.Pay(id, BookingToken(context.Request), await Body(context.Request), Origin(context, env)));
        api.MapGet("/products", (KitService k) => k.Products());
        api.MapPost("/orders", async (HttpContext context, KitService k, KitEnv env) =>
            Results.Json(await k.CreateOrder(await Body(context.Request), Origin(context, env)), Json, statusCode: 201));
        api.MapGet("/orders/{id}", (string id, HttpRequest req, KitService k) =>
            k.GetOrder(id, req.Headers.TryGetValue("X-Order-Token", out var t) ? t.ToString() : req.Query["order_token"].FirstOrDefault()));

        api.MapPost("/host/login", async (HttpContext context, KitService k, KitEnv env) =>
        {
            var code = JsonX.AsString((await Body(context.Request)).Get("code"));
            if (!k.HostAllowed(code, null)) throw new KitError("host_auth", "That host code is not right.", 401);
            SignInHost(context, k, env);
            return new { ok = true };
        });
        api.MapPost("/host/logout", (HttpContext context) =>
        {
            SignOutHost(context);
            return new { ok = true };
        });

        // Host endpoints: the kit_host cookie (web, set by POST /api/kit/host/login or the /host sign-in form) or
        // X-Host-Code (mobile).
        var host = api.MapGroup("/host").AddEndpointFilter(async (context, next) =>
        {
            var req = context.HttpContext.Request;
            var k = context.HttpContext.RequestServices.GetRequiredService<KitService>();
            var code = req.Headers.TryGetValue("X-Host-Code", out var v) ? v.ToString() : null;
            if (!k.HostAllowed(code, req.Cookies[HostCookie])) throw new KitError("host_auth", "Sign in with the host code.", 401);
            return await next(context);
        });
        host.MapGet("/overview", (KitService k) => k.Overview());
        host.MapPost("/sessions", async (HttpRequest req, KitService k) => Results.Json(await k.CreateSession(await Body(req)), Json, statusCode: 201));
        host.MapPost("/bookings/{id}/admit", (string id, KitService k) => k.Admit(id));
        host.MapPost("/sessions/{id}/join", async (string id, HttpRequest req, KitService k) => await k.HostJoin(id, Name(await Body(req))));
        host.MapPost("/sessions/{id}/observe", async (string id, HttpRequest req, KitService k) => await k.Observe(id, Name(await Body(req))));
        host.MapGet("/contacts", (KitService k) => k.HostContacts());
        host.MapGet("/recordings", (KitService k) => k.HostRecordings());
        host.MapPost("/webhook-test", (KitService k, SelfAddress self) => k.WebhookTest(self.Url("/api/webhooks/meethour")));
        host.MapGet("/conference", (Conference look, Kit kit, KitEnv env) => ConferenceAnswer(look, kit, env));
        host.MapPost("/conference", async (HttpRequest req, Conference look) => new { settings = look.SaveHostChoice(await Body(req)) });
        host.MapPost("/conference/reset", (Conference look) => new { settings = look.ResetHostChoice() });
        host.Map("/{**rest}", NotFound);

        // Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
        // (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
        app.MapPost("/api/webhooks/meethour", async (HttpRequest req, KitService k) =>
            k.ReceiveWebhook(await RawBody(req), req.Headers.TryGetValue("X-Signature", out var s) ? s.ToString() : null));
        // Stripe webhooks (event checkout.session.completed): a paid Checkout Session marks its booking or order paid.
        app.MapPost("/api/webhooks/stripe", async (HttpRequest req, KitService k) =>
            k.ReceiveStripeWebhook(await RawBody(req), req.Headers.TryGetValue("Stripe-Signature", out var s) ? s.ToString() : null));

        app.Map("/api/{**rest}", NotFound);

        // The host dashboard's Sign out button (a plain form post from /host).
        app.MapPost("/host/logout", (HttpContext context) =>
        {
            SignOutHost(context);
            return Results.Redirect("/host");
        });
    }

    /** GET /api/kit/host/conference: the effective settings, the buttons and options to choose from, the mode. */
    public static JsonObject ConferenceAnswer(Conference look, Kit kit, KitEnv env)
    {
        var answer = new JsonObject { ["settings"] = System.Text.Json.JsonSerializer.SerializeToNode(look.Settings(), Json) };
        foreach (var (key, value) in kit.Catalog.Obj("conference") ?? new JsonObject()) answer[key] = value?.DeepClone();
        answer["mode"] = env.Mode;
        return answer;
    }

    public const string HostCookie = "kit_host";

    /**
     * The host's cookie: httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself.
     * Secure on HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
     */
    public static void SignInHost(HttpContext context, KitService k, KitEnv env) =>
        context.Response.Cookies.Append(HostCookie, k.HostCookieValue(), new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Lax, Path = "/", MaxAge = TimeSpan.FromHours(12),
            Secure = context.Request.IsHttps || env.PublicUrl.StartsWith("https://", StringComparison.Ordinal),
        });

    public static void SignOutHost(HttpContext context) => context.Response.Cookies.Delete(HostCookie, new CookieOptions { Path = "/" });

    private static IResult NotFound() => Results.Json(new { error = "not_found", message = "No such kit API route." }, statusCode: 404);

    /** The JSON options of the API answers (camelCase names, text as written). */
    public static readonly System.Text.Json.JsonSerializerOptions Json = new(System.Text.Json.JsonSerializerDefaults.Web)
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    [GeneratedRegex("^https?://")]
    private static partial Regex AbsoluteUrl();

    /** KIT_PUBLIC_URL, else the address the request came in on. */
    public static string Origin(HttpContext context, KitEnv env) =>
        env.PublicUrl.Length > 0 ? env.PublicUrl : $"{context.Request.Scheme}://{context.Request.Host}";

    /** The JSON body as an object; anything that is not a JSON object counts as {}. */
    private static async Task<JsonObject> Body(HttpRequest req)
    {
        using var reader = new StreamReader(req.Body);
        return JsonX.ParseObject(await reader.ReadToEndAsync()) ?? new JsonObject();
    }

    private static async Task<byte[]> RawBody(HttpRequest req)
    {
        using var buffer = new MemoryStream();
        await req.Body.CopyToAsync(buffer);
        return buffer.ToArray();
    }

    /** The guest's booking token: X-Booking-Token, else ?token=. */
    private static string? BookingToken(HttpRequest req) =>
        req.Headers.TryGetValue("X-Booking-Token", out var t) ? t.ToString() : req.Query["token"].FirstOrDefault();

    private static string? Name(JsonObject body) => body.Get("name") is JsonValue v ? JsonX.AsString(v) : null;
}

/**
 * This server's own address, for calls to itself (the webhook test posts to /api/webhooks/meethour): the address Kestrel
 * listens on, never the Host header (the caller chooses that), with 127.0.0.1 for "every address".
 */
public sealed class SelfAddress(IServer server)
{
    public string Url(string path)
    {
        var addresses = server.Features.Get<IServerAddressesFeature>()?.Addresses ?? [];
        var address = addresses.FirstOrDefault(a => a.StartsWith("http://", StringComparison.Ordinal)) ?? addresses.FirstOrDefault() ?? "http://localhost";
        foreach (var any in new[] { "://+", "://*", "://0.0.0.0", "://[::]" }) address = address.Replace(any, "://127.0.0.1");
        return address.TrimEnd('/') + path;
    }
}
