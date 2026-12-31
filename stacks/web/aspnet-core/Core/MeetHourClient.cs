// Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars,
// contacts, recordings, the demo token, and the webhook signature. API reference: https://portal.meethour.io/docs/api
//
// The Meet Hour .NET SDK (NuGet: meethour) gives the access token request (its Login model is exactly the contract's
// body) and the API defaults (ApiConstants). Its MHApiService is not used for sending: it always posts to
// https://api.meethour.io (no MEETHOUR_API_BASE), cannot take an HttpClient (no timeouts, no fake client in tests) and
// answers null instead of Meet Hour's error. So every request goes through Post() below with the kit's own HttpClient.
using System.Globalization;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MeetHourKit;

public sealed class MeetHourClient(KitEnv env, IHttpClientFactory http, TimeProvider time)
{
    public const string HttpClientName = "meethour";
    private const string UserAgent = "meethour-starter-kit-aspnet-core/1.1";

    /** Schedule Meeting options the demo meetings accept. */
    public static readonly string[] DemoOptions = ["ALLOW_GUEST", "ENABLE_LOBBY", "WHITE_BOARD", "LIVEPAD", "ENABLE_BREAKOUT_ROOMS", "DISABLE_SCREEN_SHARING_FOR_GUEST", "MUTE_PARTICIPANTS", "ENABLE_EMBEED_MEETING"];

    private static readonly JsonSerializerOptions BodyJson = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private string? token;
    private long tokenExpiresAt;

    private long Now => time.GetUtcNow().ToUnixTimeMilliseconds();

    /** POST to the Meet Hour API with the account's access token; Meet Hour's own errors become MeetHourError. */
    public async Task<JsonObject> Post(string path, JsonObject body, bool auth = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{env.ApiBase}/{path.TrimStart('/')}");
        if (auth) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessToken());
        var (status, text) = await Send(request, body);
        var json = JsonX.ParseObject(text) ?? throw new MeetHourError($"Meet Hour answered HTTP {status} without JSON", 502);
        if (status is < 200 or > 299 || json.Get("success")?.GetValueKind() == JsonValueKind.False)
        {
            var message = json.StrOrNull("message") is { Length: > 0 } m ? m : $"Meet Hour answered HTTP {status}";
            throw new MeetHourError(message, status >= 400 ? status : 502, json.Get("code")?.DeepClone(), json);
        }
        return json;
    }

    private async Task<(int Status, string Text)> Send(HttpRequestMessage request, JsonObject body)
    {
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.UserAgent.ParseAdd(UserAgent);
        request.Content = new StringContent(body.ToJsonString(BodyJson), Encoding.UTF8, "application/json");
        try
        {
            using var response = await http.CreateClient(HttpClientName).SendAsync(request);
            return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            throw new MeetHourError("Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.", 503, JsonValue.Create("unreachable"));
        }
    }

    /** OAuth password grant with the account in .env; kept until a minute before it expires. */
    public async Task<string> AccessToken()
    {
        if (token is not null && tokenExpiresAt > Now + 60_000) return token;
        // The SDK's Login model: { client_id, client_secret, grant_type: "password", password, username }.
        var login = new global::Login(env.ClientId, env.ClientSecret, ApiConstants.GRANT_TYPE, env.Username, env.Password);
        var body = JsonSerializer.SerializeToNode(login.Prepare(), BodyJson) as JsonObject ?? new JsonObject();
        var json = await Post("oauth/token", body, auth: false);
        var value = json.StrOrNull("access_token");
        if (string.IsNullOrEmpty(value)) throw new MeetHourError("No access token in the Meet Hour answer", 502);
        var seconds = json.Int("expires_in", 3600);
        token = value;
        tokenExpiresAt = Now + (seconds > 0 ? seconds : 3600) * 1000L;
        return value;
    }

    /** Date parts Meet Hour's schedule API takes, in the kit's time zone. */
    public static JsonObject ScheduleParts(long startsAtMs, TimeZoneInfo zone)
    {
        var t = KitTime.Local(startsAtMs, zone);
        return new JsonObject
        {
            ["meeting_date"] = t.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture),
            ["meeting_time"] = t.ToString("hh:mm", CultureInfo.InvariantCulture),
            ["meeting_meridiem"] = t.ToString("tt", CultureInfo.InvariantCulture),
        };
    }

    /**
     * Schedule a meeting with no attendees (people join as app users). ghostOwner: the silent observer use case.
     * The SDK's ScheduleMeeting model sends is_show_portal as true/false and a null attend list, so the body is built here.
     */
    public async Task<(string MeetingId, string Passcode)> ScheduleMeeting(string title, long startsAtMs, int durationMin, string passcode, IReadOnlyList<string> options, bool ghostOwner = false)
    {
        var body = new JsonObject { ["meeting_name"] = title, ["agenda"] = title, ["passcode"] = passcode };
        body.Assign(ScheduleParts(startsAtMs, env.Zone));
        body["timezone"] = env.Timezone;
        body["duration_hr"] = durationMin / 60;
        body["duration_min"] = durationMin % 60;
        body["options"] = Strings(options.Count > 0 ? options : ["ALLOW_GUEST"]);
        body["is_show_portal"] = 0;
        body["send_calendar_invite"] = 0;
        if (ghostOwner) body["ghost_owner"] = 1;
        var json = await Post("api/v1.2/meeting/schedulemeeting", body);
        var data = json.Obj("data");
        return (data.Str("meeting_id"), data.Get("passcode") is null ? passcode : data.Str("passcode"));
    }

    /**
     * Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role
     * the kit server decides (moderator for the host and the silent observer, participant for everyone else). The token is
     * requested with the meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also
     * sends the kit's Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config).
     * The SDK's GenerateJwt model has no app user fields (it sends contact_id), so the body is built here.
     */
    public async Task<string> JoinToken(string meetingId, string userId, string name, string? email, bool host, JsonObject? ui, JsonObject? config)
    {
        var body = new JsonObject
        {
            ["meeting_id"] = meetingId, ["app_user_id"] = userId, ["app_user_name"] = name, ["app_user_email"] = email ?? "",
            ["is_host"] = host ? 1 : 0, ["role"] = host ? "moderator" : "participant",
        };
        if (ui is not null) body["ui_config"] = ui.Clone();
        if (config is not null) body["config"] = config.Clone();
        return (await Post("api/v1.2/getjwt", body)).Str("jwt");
    }

    // Webinars: the SDK has no webinar calls.
    public async Task<(string MeetingId, string Passcode)> ScheduleWebinar(string title, long startsAtMs, int durationMin)
    {
        string Local(long ms) => KitTime.Local(ms, env.Zone).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
        var json = await Post("api/v1.2/webinar/schedule", new JsonObject
        {
            ["title"] = title, ["topic"] = title, ["startAt"] = Local(startsAtMs), ["endAt"] = Local(startsAtMs + durationMin * 60_000L), ["timezone"] = env.Timezone,
        });
        var room = json.Get("room") is not null ? json.Str("room") : json.Obj("meeting").Str("meeting_id");
        return (room, "");
    }

    public async Task AddRegistrant(string meetingId, string name, string email)
    {
        var parts = name.Split(' ');
        await Post("api/v1.2/webinar/registrants/create", new JsonObject
        {
            ["meeting_id"] = meetingId, ["first_name"] = parts[0], ["last_name"] = string.Join(' ', parts.Skip(1)), ["email"] = email,
        });
    }

    public async Task<string> WebinarToken(string meetingId, bool host, string name, string? email, string userId)
    {
        var body = new JsonObject { ["room"] = meetingId, ["role"] = host ? "moderator" : "visitor", ["name"] = name };
        if (email is not null) body["email"] = email;
        body["user_id"] = userId;
        return (await Post("api/v1.2/webinar/token", body)).Str("jwt");
    }

    // The SDK's Contact model also sends exclude_hosts; the contract's body is { limit, page }.
    public async Task<List<HostContact>> Contacts()
    {
        var json = await Post("api/v1.2/customer/contacts", new JsonObject { ["limit"] = 50, ["page"] = 1 });
        return (json.Arr("contacts") ?? new JsonArray()).OfType<JsonObject>().Select(c => new HostContact(
            c.Str("id"),
            string.Join(' ', new[] { c.Str("first_name"), c.Str("last_name") }.Where(s => s.Length > 0)),
            c.Str("email"))).ToList();
    }

    // The SDK's RecordingsList model also sends filter_by and meeting_id; the contract's body is { limit, page }.
    public async Task<List<Recording>> Recordings()
    {
        var json = await Post("api/v1.2/customer/videorecordinglist", new JsonObject { ["limit"] = 20, ["page"] = 1 });
        return json.Where(kv => kv.Key.EndsWith("recordings", StringComparison.Ordinal) && kv.Value is JsonArray)
            .SelectMany(kv => ((JsonArray)kv.Value!).OfType<JsonObject>())
            .Select(r => new Recording(
                r.Get("recording_name") is not null ? r.Str("recording_name") : r.Get("name") is not null ? r.Str("name") : "Recording",
                r.Str("recording_date"), r.Str("duration"), r.Str("meeting_id")))
            .ToList();
    }

    /** Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed; not an SDK call). */
    public async Task<DemoToken> DemoToken(string role, string name, string? meetingId, bool lobby, IEnumerable<string> options, JsonObject ui, JsonObject config)
    {
        var body = new JsonObject { ["role"] = role, ["name"] = name };
        if (meetingId is not null) body["meeting_id"] = meetingId;
        body["lobby"] = lobby;
        body["ui_config"] = ui.Clone();
        body["config"] = config.Clone();
        body["options"] = Strings(options.Where(DemoOptions.Contains));
        using var request = new HttpRequestMessage(HttpMethod.Post, env.DemoUrl);
        var (status, text) = await Send(request, body);
        var json = JsonX.ParseObject(text);
        if (status is < 200 or > 299 || json is null || !IsTruthy(json.Get("success")))
        {
            var reason = json?.Get("reason") is { } r ? JsonX.AsString(r) : status == 404 && json is null ? "unavailable" : "failed";
            // The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence, not "Not Found.".
            var message = json?.Get("reason") is not null && json.StrOrNull("message") is { Length: > 0 } m ? m : "Demo meetings are not available right now.";
            throw new MeetHourError(message, status == 404 && reason == "unknown_meeting" ? 404 : 503, JsonValue.Create(reason), json);
        }
        return new DemoToken(json.Str("meeting_id"), json.Str("passcode"), json.Str("jwt"), json.Str("domain"),
            json.Get("api_key") is null ? null : json.Str("api_key"), json.Str("expires_at"));
    }

    private static bool IsTruthy(JsonNode? v) => v?.GetValueKind() switch
    {
        JsonValueKind.True => true,
        JsonValueKind.String => v.GetValue<string>().Length > 0,
        JsonValueKind.Number => JsonX.Number(v) != 0,
        JsonValueKind.Object or JsonValueKind.Array => true,
        _ => false,
    };

    private static JsonArray Strings(IEnumerable<string> values) => new(values.Select(v => (JsonNode)v).ToArray());

    /** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
    public static string Sign(byte[] rawBody, string secret) =>
        Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), rawBody)).ToLowerInvariant();

    /** Compared in constant time; no secret or no signature never matches. */
    public static bool VerifySignature(byte[] rawBody, string? signature, string secret)
    {
        if (string.IsNullOrEmpty(signature) || secret.Length == 0) return false;
        var expected = Encoding.UTF8.GetBytes(Sign(rawBody, secret));
        var given = Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant());
        return CryptographicOperations.FixedTimeEquals(expected, given);
    }
}

public sealed record HostContact(string Id, string Name, string Email);

public sealed record Recording(string Name, string Date, string Duration, string MeetingId);

public sealed record DemoToken(string MeetingId, string Passcode, string Jwt, string Domain, string? ApiKey, string ExpiresAt);
