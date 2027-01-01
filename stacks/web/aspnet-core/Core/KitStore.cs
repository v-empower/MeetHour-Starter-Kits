// A small JSON file store (data/kit-store.json, KIT_STORE_PATH in Docker) so the kit runs with no database. Swap it for
// your own database: every read and write goes through Load() / Update() here.
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace MeetHourKit;

public sealed class KitStore(string path)
{
    private readonly object gate = new();

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public string Path => path;

    public KitDb Load()
    {
        lock (gate)
        {
            if (!File.Exists(path)) return new KitDb();
            return JsonSerializer.Deserialize<KitDb>(File.ReadAllText(path), Json) ?? new KitDb();
        }
    }

    /** Run a change against the store and save it (one change at a time; nothing is saved when the change throws). */
    public T Update<T>(Func<KitDb, T> change)
    {
        lock (gate)
        {
            var db = Load();
            var result = change(db);
            Save(db);
            return result;
        }
    }

    public void Update(Action<KitDb> change) => Update(db => { change(db); return true; });

    private void Save(KitDb db)
    {
        var dir = System.IO.Path.GetDirectoryName(System.IO.Path.GetFullPath(path));
        if (dir is not null) Directory.CreateDirectory(dir);
        var tmp = $"{path}.{Environment.ProcessId}.tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(db, Json));
        File.Move(tmp, path, overwrite: true);
    }

    /** An opaque id: s_8f2k1x3a, b_..., o_..., e_... */
    public static string Id(string prefix) => $"{prefix}_{Base64Url(RandomNumberGenerator.GetBytes(6))}";

    public static string Base64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(value))).ToLowerInvariant();
}

public sealed class KitDb
{
    public List<StoredSession> Sessions { get; set; } = [];
    public List<StoredBooking> Bookings { get; set; } = [];
    public List<StoredEvent> Events { get; set; } = [];
    public List<StoredOrder> Orders { get; set; } = [];
    public string? Seeded { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public KitSettings? Settings { get; set; }
}

public sealed class KitSettings
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public HostConferenceChoice? Conference { get; set; }
}

/** One meeting: a booked slot, a class, a webinar or a queue call (contract: Session). */
public sealed class StoredSession
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string Kind { get; set; } = "slot";
    public string StartsAt { get; set; } = "";
    public int DurationMin { get; set; }
    public int Capacity { get; set; }
    public string Status { get; set; } = "scheduled";
    public string CreatedAt { get; set; } = "";
    // Not sent to browsers:
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? MeetingId { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Passcode { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? DemoExpiresAt { get; set; }

    [JsonIgnore] public long StartsAtMs => KitTime.Ms(StartsAt);
    [JsonIgnore] public long EndsAtMs => StartsAtMs + DurationMin * 60_000L;
}

/** One guest's place in a session (contract: Booking). Only the hash of the guest's private link token is kept. */
public sealed class StoredBooking
{
    public string Id { get; set; } = "";
    public string SessionId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Notes { get; set; } = "";
    public string Status { get; set; } = "booked";
    public string PaymentStatus { get; set; } = "none";
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? Amount { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Currency { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? PaidAt { get; set; }
    public string CreatedAt { get; set; } = "";
    public string UpdatedAt { get; set; } = "";
    public string TokenHash { get; set; } = "";
    // Not sent to browsers: the Stripe Checkout Session.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? CheckoutId { get; set; }

    [JsonIgnore] public bool Active => Status != "cancelled";
}

/** One purchase of a product (live shopping) or one gift (fundraising). */
public sealed class StoredOrder
{
    public string Id { get; set; } = "";
    public string ProductId { get; set; } = "";
    public string ProductName { get; set; } = "";
    public int Quantity { get; set; }
    public int Amount { get; set; }
    public string Currency { get; set; } = "";
    public string BuyerName { get; set; } = "";
    public string BuyerEmail { get; set; } = "";
    public string Status { get; set; } = "unpaid";
    public string CreatedAt { get; set; } = "";
    public string? PaidAt { get; set; }
    // Not sent to browsers:
    public string TokenHash { get; set; } = "";
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? CheckoutId { get; set; }
}

/** A webhook received from Meet Hour (contract: WebhookEvent), stored after its signature was checked. */
public sealed class StoredEvent
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string MeetingId { get; set; } = "";
    public string ReceivedAt { get; set; } = "";
    public bool Verified { get; set; }
    public JsonNode? Data { get; set; }
}

/** The host's choices on the Meeting settings tab. */
public sealed class HostConferenceChoice
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<string>? Toolbar { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public JsonObject? Config { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public bool? ThemeColors { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? ConfigSource { get; set; }
}
