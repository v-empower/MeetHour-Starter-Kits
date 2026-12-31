// Kit API client (contract/kit-api.md, 1.1). The app talks to the kit's web backend only: guest calls carry the
// booking's private token (X-Booking-Token), order look-ups the order's token (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes a KitApiException with a code the screens can act on: the API's own `error`
// ("not_admitted", "payment_required", "plan_required", "demo_unavailable", "host_auth" ...), or "network" when the
// server could not be reached at all (with the URL that was tried).
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using MeetHourKit.Kit;

namespace MeetHourKit.Api;

public sealed class KitApiException : Exception
{
    public KitApiException(string message, string code, int status, string url, IReadOnlyDictionary<string, JsonElement>? body = null)
        : base(message)
    {
        Code = code;
        Status = status;
        Url = url;
        Body = body ?? new Dictionary<string, JsonElement>();
    }

    /// <summary>The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_&lt;status&gt;".</summary>
    public string Code { get; }
    /// <summary>HTTP status; 0 when the server was not reached.</summary>
    public int Status { get; }
    /// <summary>The full URL that was requested.</summary>
    public string Url { get; }
    /// <summary>The parsed error body (extra fields such as startsAt for "too_early", plan for "plan_required").</summary>
    public IReadOnlyDictionary<string, JsonElement> Body { get; }

    public string? BodyString(string key) => Body.TryGetValue(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    public bool IsUnreachable => Code is "network" or "timeout";
    public bool IsDemoUnavailable => Code == "demo_unavailable";
    public bool IsHostAuth => Code == "host_auth" || Status == 401;
    /// <summary>402 payment_required: the booking must be paid before joining.</summary>
    public bool IsPaymentRequired => Code == "payment_required" || (Status == 402 && Code != "plan_required");
    /// <summary>402 plan_required (live mode): the Meet Hour account lacks the plan this use case needs (Body["plan"]).</summary>
    public bool IsPlanRequired => Code == "plan_required";
}

public static class ApiErrors
{
    /// <summary>"Webinar" from "webinar": the plan's name as Meet Hour writes it.</summary>
    public static string PlanName(string? plan) => string.IsNullOrEmpty(plan) ? "" : char.ToUpperInvariant(plan[0]) + plan[1..];

    static bool FromServer(string? message) => !string.IsNullOrEmpty(message) && !message.StartsWith("The kit server answered", StringComparison.Ordinal);

    /// <summary>A clear sentence for plan_required, whatever the server put in message.</summary>
    public static string PlanRequiredMessage(KitApiException e)
    {
        if (FromServer(e.Message)) return e.Message;
        var name = PlanName(e.BodyString("plan"));
        return name.Length > 0 ? $"This needs the Meet Hour {name} plan." : "This needs a Meet Hour plan with this feature.";
    }

    /// <summary>The text to show for a failed call: plan_required and payment_required get clear sentences.</summary>
    public static string Message(Exception e)
    {
        if (e is KitApiException k)
        {
            if (k.IsPlanRequired) return PlanRequiredMessage(k);
            if (k.IsPaymentRequired) return FromServer(k.Message) ? k.Message : "Please pay to join.";
        }
        return e.Message;
    }
}

public static class ApiBase
{
    /// <summary>Normalise a base URL: no trailing slash, http:// added when no scheme is given.</summary>
    public static string Normalise(string? url)
    {
        var trimmed = (url ?? "").Trim().TrimEnd('/');
        if (trimmed.Length == 0) return trimmed;
        return trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            ? trimmed : $"http://{trimmed}";
    }

    /// <summary>
    /// The kit API base URL: an explicit address, else the computer running the simulator / emulator on the web stack's
    /// port (kit.config.json "apiPort", written by the kit generator: Next.js 3000, Laravel 8000 ...). The Android
    /// emulator reaches the computer at 10.0.2.2; the iOS Simulator shares its network (localhost).
    /// </summary>
    public static string Resolve(string? explicitUrl, bool android, int? port = null)
    {
        if (!string.IsNullOrWhiteSpace(explicitUrl)) return Normalise(explicitUrl);
        var p = port is > 0 ? port.Value : 3000;
        return android ? $"http://10.0.2.2:{p}" : $"http://localhost:{p}";
    }
}

public sealed class KitApiClient
{
    readonly HttpClient http;
    readonly TimeSpan timeout;

    public KitApiClient(string baseUrl, HttpMessageHandler? handler = null, TimeSpan? timeout = null)
    {
        BaseUrl = ApiBase.Normalise(baseUrl);
        this.timeout = timeout ?? TimeSpan.FromSeconds(15);
        http = handler == null ? new HttpClient() : new HttpClient(handler, disposeHandler: false);
        http.Timeout = Timeout.InfiniteTimeSpan; // our own timeout below, so it can be told apart from "no answer"
    }

    public string BaseUrl { get; }

    public sealed record Auth(string? BookingToken = null, string? OrderToken = null, string? HostCode = null);

    static string Esc(string s) => Uri.EscapeDataString(s);

    /// <summary>One call: JSON in and out, errors as KitApiException.</summary>
    public async Task<T> RequestAsync<T>(string path, HttpMethod method, object? body = null, Auth? auth = null, CancellationToken ct = default)
    {
        var url = $"{BaseUrl}{path}";
        using var req = new HttpRequestMessage(method, url);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (!string.IsNullOrEmpty(auth?.BookingToken)) req.Headers.Add("X-Booking-Token", auth!.BookingToken);
        if (!string.IsNullOrEmpty(auth?.OrderToken)) req.Headers.Add("X-Order-Token", auth!.OrderToken);
        if (!string.IsNullOrEmpty(auth?.HostCode)) req.Headers.Add("X-Host-Code", auth!.HostCode);
        if (method == HttpMethod.Post)
        {
            var json = body == null ? "{}" : JsonSerializer.Serialize(body, KitJson.Options);
            req.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        HttpResponseMessage res;
        string text;
        try
        {
            res = await http.SendAsync(req, cts.Token).ConfigureAwait(false);
            text = await res.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new KitApiException($"The kit server at {BaseUrl} did not answer in time.", "timeout", 0, url);
        }
        catch (HttpRequestException)
        {
            throw new KitApiException($"Can't reach the kit server at {BaseUrl}.", "network", 0, url);
        }
        catch (Exception e) when (e is IOException or System.Net.Sockets.SocketException)
        {
            throw new KitApiException($"Can't reach the kit server at {BaseUrl}.", "network", 0, url);
        }

        using (res)
        {
            JsonDocument? doc = null;
            try { doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text); } catch (JsonException) { }
            using (doc)
            {
                var status = (int)res.StatusCode;
                if (!res.IsSuccessStatusCode)
                {
                    var fields = new Dictionary<string, JsonElement>();
                    if (doc?.RootElement.ValueKind == JsonValueKind.Object)
                        foreach (var p in doc.RootElement.EnumerateObject()) fields[p.Name] = p.Value.Clone();
                    var code = fields.TryGetValue("error", out var err) && err.ValueKind == JsonValueKind.String ? err.GetString()! : $"http_{status}";
                    var message = fields.TryGetValue("message", out var m) && m.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(m.GetString())
                        ? m.GetString()! : $"The kit server answered {status}.";
                    throw new KitApiException(message, code, status, url, fields);
                }
                if (doc == null || doc.RootElement.ValueKind != JsonValueKind.Object)
                    throw new KitApiException($"The kit server at {BaseUrl} did not answer with JSON. Is apiUrl pointing at the kit's web app?", "bad_response", status, url);
                if (typeof(T) == typeof(JsonElement)) return (T)(object)doc.RootElement.Clone();
                return doc.RootElement.Deserialize<T>(KitJson.Options)
                    ?? throw new KitApiException($"The kit server at {BaseUrl} sent an empty answer.", "bad_response", status, url);
            }
        }
    }

    Task<T> Get<T>(string path, Auth? auth = null, CancellationToken ct = default) => RequestAsync<T>(path, HttpMethod.Get, null, auth, ct);
    Task<T> Post<T>(string path, object? body = null, Auth? auth = null, CancellationToken ct = default) => RequestAsync<T>(path, HttpMethod.Post, body, auth, ct);
    static Auth Guest(string? token) => new(BookingToken: token ?? "");
    static Auth Host(string? code) => new(HostCode: code ?? "");

    public Task<HealthAnswer> HealthAsync(CancellationToken ct = default) => Get<HealthAnswer>("/api/kit/health", ct: ct);

    public async Task<ServerConfig> ConfigAsync(CancellationToken ct = default)
    {
        var raw = await Get<JsonElement>("/api/kit/config", ct: ct).ConfigureAwait(false);
        var config = raw.Deserialize<ServerConfig>(KitJson.Options) ?? new ServerConfig();
        config.PaymentsSaid = raw.TryGetProperty("payments", out _);
        return config;
    }

    public Task<SlotsAnswer> SlotsAsync(string date, CancellationToken ct = default) => Get<SlotsAnswer>($"/api/kit/slots?date={Esc(date)}", ct: ct);
    public Task<SessionsAnswer> SessionsAsync(CancellationToken ct = default) => Get<SessionsAnswer>("/api/kit/sessions", ct: ct);
    public Task<BookedAnswer> BookAsync(BookRequest body, CancellationToken ct = default) => Post<BookedAnswer>("/api/kit/bookings", body, ct: ct);
    public Task<BookingAnswer> BookingAsync(string id, string? token, CancellationToken ct = default) => Get<BookingAnswer>($"/api/kit/bookings/{Esc(id)}", Guest(token), ct);
    public Task<BookingOnly> CheckinAsync(string id, string? token, CancellationToken ct = default) => Post<BookingOnly>($"/api/kit/bookings/{Esc(id)}/checkin", null, Guest(token), ct);
    public Task<JoinAnswer> JoinAsync(string id, string? token, CancellationToken ct = default) => Post<JoinAnswer>($"/api/kit/bookings/{Esc(id)}/join", null, Guest(token), ct);

    /// <summary>Stripe: { booking, checkoutUrl } (open it in the browser); test payments: { booking } paid at once.</summary>
    public Task<PayAnswer> PayAsync(string id, string? token, string? returnUrl = null, CancellationToken ct = default) =>
        Post<PayAnswer>($"/api/kit/bookings/{Esc(id)}/pay", returnUrl != null ? new { returnUrl } : null, Guest(token), ct);

    public Task<ProductsAnswer> ProductsAsync(CancellationToken ct = default) => Get<ProductsAnswer>("/api/kit/products", ct: ct);
    /// <summary>201 { order, orderToken, checkoutUrl? }: keep orderToken, it is the only key to the order.</summary>
    public Task<OrderPlaced> OrderAsync(OrderRequest body, CancellationToken ct = default) => Post<OrderPlaced>("/api/kit/orders", body, ct: ct);
    public Task<OrderAnswer> GetOrderAsync(string id, string? orderToken, CancellationToken ct = default) =>
        Get<OrderAnswer>($"/api/kit/orders/{Esc(id)}", new Auth(OrderToken: orderToken ?? ""), ct);

    // ---- Host (X-Host-Code) --------------------------------------------------------------------------------------
    public Task<OkAnswer> HostLoginAsync(string code, CancellationToken ct = default) => Post<OkAnswer>("/api/kit/host/login", new { code }, ct: ct);
    public Task<Overview> HostOverviewAsync(string code, CancellationToken ct = default) => Get<Overview>("/api/kit/host/overview", Host(code), ct);
    public Task<BookingOnly> HostAdmitAsync(string code, string bookingId, CancellationToken ct = default) =>
        Post<BookingOnly>($"/api/kit/host/bookings/{Esc(bookingId)}/admit", null, Host(code), ct);
    public Task<JoinAnswer> HostJoinAsync(string code, string sessionId, string? name = null, CancellationToken ct = default) =>
        Post<JoinAnswer>($"/api/kit/host/sessions/{Esc(sessionId)}/join", name != null ? new { name } : null, Host(code), ct);
    /// <summary>Silent observer (use cases with observer: true, else 404): a join with role "observer".</summary>
    public Task<JoinAnswer> HostObserveAsync(string code, string sessionId, string? name = null, CancellationToken ct = default) =>
        Post<JoinAnswer>($"/api/kit/host/sessions/{Esc(sessionId)}/observe", name != null ? new { name } : null, Host(code), ct);
    public Task<SessionAnswer> HostCreateSessionAsync(string code, NewSessionRequest body, CancellationToken ct = default) =>
        Post<SessionAnswer>("/api/kit/host/sessions", body, Host(code), ct);
    public Task<EventAnswer> HostWebhookTestAsync(string code, CancellationToken ct = default) => Post<EventAnswer>("/api/kit/host/webhook-test", null, Host(code), ct);
    public Task<ContactsAnswer> HostContactsAsync(string code, CancellationToken ct = default) => Get<ContactsAnswer>("/api/kit/host/contacts", Host(code), ct);
    public Task<RecordingsAnswer> HostRecordingsAsync(string code, CancellationToken ct = default) => Get<RecordingsAnswer>("/api/kit/host/recordings", Host(code), ct);
}
