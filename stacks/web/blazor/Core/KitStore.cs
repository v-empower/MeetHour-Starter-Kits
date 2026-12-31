// The kit's store: SQLite (data/kit.sqlite, KIT_DB_PATH to move it) through Microsoft.Data.Sqlite, so the kit runs with
// no database server. Tables: sessions, bookings, orders, webhook_events, settings (created at start). Swap it for your
// own database: every read and write goes through Read() / Write() and the KitDb methods below.
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace MeetHourKit;

public sealed class KitStore
{
    private readonly object gate = new();
    private readonly string connectionString;

    public KitStore(string path)
    {
        Path = System.IO.Path.GetFullPath(path);
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path)!);
        connectionString = new SqliteConnectionStringBuilder { DataSource = Path, Mode = SqliteOpenMode.ReadWriteCreate, ForeignKeys = true }.ToString();
        CreateTables();
    }

    public string Path { get; }

    /** Read with a connection of its own. */
    public T Read<T>(Func<KitDb, T> read)
    {
        using var connection = Open();
        return read(new KitDb(connection, null));
    }

    /** Change the store in one transaction, one change at a time (nothing is saved when the change throws). */
    public T Write<T>(Func<KitDb, T> change)
    {
        lock (gate)
        {
            using var connection = Open();
            using var transaction = connection.BeginTransaction();
            var result = change(new KitDb(connection, transaction));
            transaction.Commit();
            return result;
        }
    }

    public void Write(Action<KitDb> change) => Write(db => { change(db); return true; });

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(connectionString);
        connection.Open();
        return connection;
    }

    private void CreateTables()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS sessions (
              id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
              duration_min INTEGER NOT NULL, capacity INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
              meeting_id TEXT, passcode TEXT, demo_expires_at TEXT);
            CREATE INDEX IF NOT EXISTS sessions_ends_at ON sessions (ends_at);
            CREATE TABLE IF NOT EXISTS bookings (
              id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions (id), name TEXT NOT NULL, email TEXT NOT NULL,
              notes TEXT NOT NULL, status TEXT NOT NULL, payment_status TEXT NOT NULL, amount INTEGER, currency TEXT, paid_at TEXT,
              checkout_id TEXT, token_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id);
            CREATE TABLE IF NOT EXISTS orders (
              id TEXT PRIMARY KEY, product_id TEXT NOT NULL, product_name TEXT NOT NULL, quantity INTEGER NOT NULL,
              amount INTEGER NOT NULL, currency TEXT NOT NULL, buyer_name TEXT NOT NULL, buyer_email TEXT NOT NULL,
              status TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT, checkout_id TEXT, token_hash TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS webhook_events (
              seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, type TEXT NOT NULL, meeting_id TEXT NOT NULL,
              received_at TEXT NOT NULL, verified INTEGER NOT NULL, data TEXT);
            CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """;
        command.ExecuteNonQuery();
    }

    /** An opaque id: s_8f2k1x3a, b_..., o_..., e_... */
    public static string Id(string prefix) => $"{prefix}_{Base64Url(RandomNumberGenerator.GetBytes(6))}";

    public static string Base64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(value))).ToLowerInvariant();
}

/** The queries of the kit, on one connection (and its transaction when writing). */
public sealed class KitDb(SqliteConnection connection, SqliteTransaction? transaction)
{
    private SqliteCommand Command(string sql, params (string Name, object? Value)[] args)
    {
        var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value ?? DBNull.Value);
        return command;
    }

    private int Run(string sql, params (string, object?)[] args)
    {
        using var command = Command(sql, args);
        return command.ExecuteNonQuery();
    }

    private List<T> All<T>(string sql, Func<SqliteDataReader, T> map, params (string, object?)[] args)
    {
        using var command = Command(sql, args);
        using var reader = command.ExecuteReader();
        var list = new List<T>();
        while (reader.Read()) list.Add(map(reader));
        return list;
    }

    private T? One<T>(string sql, Func<SqliteDataReader, T> map, params (string, object?)[] args) where T : class =>
        All(sql, map, args).FirstOrDefault();

    private static string? Text(SqliteDataReader r, string column) => r[column] is DBNull ? null : (string)r[column];

    private static int? Number(SqliteDataReader r, string column) => r[column] is DBNull ? null : Convert.ToInt32(r[column]);

    // ---- Sessions ----------------------------------------------------------------------------------------------------

    private static StoredSession ToSession(SqliteDataReader r) => new()
    {
        Id = Text(r, "id")!, Title = Text(r, "title")!, Kind = Text(r, "kind")!, StartsAt = Text(r, "starts_at")!,
        DurationMin = Number(r, "duration_min") ?? 0, Capacity = Number(r, "capacity") ?? 0, Status = Text(r, "status")!,
        CreatedAt = Text(r, "created_at")!, MeetingId = Text(r, "meeting_id"), Passcode = Text(r, "passcode"), DemoExpiresAt = Text(r, "demo_expires_at"),
    };

    public StoredSession? Session(string id) => One("SELECT * FROM sessions WHERE id = $id", ToSession, ("$id", id));

    /** Sessions that have not ended by nowIso (and are not marked ended), soonest first; kind null = every kind. */
    public List<StoredSession> UpcomingSessions(string nowIso, string? kind = null, int limit = 200) => All(
        "SELECT * FROM sessions WHERE ends_at > $now AND status <> 'ended' AND ($kind IS NULL OR kind = $kind) ORDER BY starts_at LIMIT $limit",
        ToSession, ("$now", nowIso), ("$kind", kind), ("$limit", limit));

    public void Insert(StoredSession s) => Run("""
        INSERT INTO sessions (id, title, kind, starts_at, ends_at, duration_min, capacity, status, created_at, meeting_id, passcode, demo_expires_at)
        VALUES ($id, $title, $kind, $starts, $ends, $duration, $capacity, $status, $created, $meeting, $passcode, $demo)
        """, ("$id", s.Id), ("$title", s.Title), ("$kind", s.Kind), ("$starts", s.StartsAt), ("$ends", KitTime.Iso(s.EndsAtMs)),
        ("$duration", s.DurationMin), ("$capacity", s.Capacity), ("$status", s.Status), ("$created", s.CreatedAt),
        ("$meeting", s.MeetingId), ("$passcode", s.Passcode), ("$demo", s.DemoExpiresAt));

    /** The Meet Hour meeting of a session (and, for demo meetings, when it expires). */
    public void SetMeeting(string sessionId, string meetingId, string? passcode, string? demoExpiresAt) => Run(
        "UPDATE sessions SET meeting_id = $meeting, passcode = $passcode, demo_expires_at = $demo WHERE id = $id",
        ("$id", sessionId), ("$meeting", meetingId), ("$passcode", passcode), ("$demo", demoExpiresAt));

    public void SetStatus(string sessionId, string status) => Run("UPDATE sessions SET status = $status WHERE id = $id", ("$id", sessionId), ("$status", status));

    /** join_meeting webhook: the sessions of that Meet Hour meeting are live. */
    public void SetLiveByMeeting(string meetingId) => Run("UPDATE sessions SET status = 'live' WHERE meeting_id = $meeting", ("$meeting", meetingId));

    /** Start times of slots that have an active booking. */
    public HashSet<string> TakenSlots() => All(
        "SELECT DISTINCT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND b.status <> 'cancelled'",
        r => Text(r, "starts_at")!).ToHashSet();

    public int ActiveBookingCount(string sessionId)
    {
        using var command = Command("SELECT COUNT(*) FROM bookings WHERE session_id = $id AND status <> 'cancelled'", ("$id", sessionId));
        return Convert.ToInt32(command.ExecuteScalar());
    }

    // ---- Bookings ----------------------------------------------------------------------------------------------------

    private static StoredBooking ToBooking(SqliteDataReader r) => new()
    {
        Id = Text(r, "id")!, SessionId = Text(r, "session_id")!, Name = Text(r, "name")!, Email = Text(r, "email")!, Notes = Text(r, "notes")!,
        Status = Text(r, "status")!, PaymentStatus = Text(r, "payment_status")!, Amount = Number(r, "amount"), Currency = Text(r, "currency"),
        PaidAt = Text(r, "paid_at"), CheckoutId = Text(r, "checkout_id"), TokenHash = Text(r, "token_hash")!,
        CreatedAt = Text(r, "created_at")!, UpdatedAt = Text(r, "updated_at")!,
    };

    public StoredBooking? Booking(string id) => One("SELECT * FROM bookings WHERE id = $id", ToBooking, ("$id", id));

    /** The bookings of a session that are not cancelled, in booking order. */
    public List<StoredBooking> ActiveBookings(string sessionId) => All(
        "SELECT * FROM bookings WHERE session_id = $id AND status <> 'cancelled' ORDER BY created_at, rowid", ToBooking, ("$id", sessionId));

    /** Everyone in a waiting room, in the order they arrived. */
    public List<StoredBooking> WaitingBookings() => All("SELECT * FROM bookings WHERE status = 'waiting' ORDER BY updated_at, rowid", ToBooking);

    public void Insert(StoredBooking b) => Run("""
        INSERT INTO bookings (id, session_id, name, email, notes, status, payment_status, amount, currency, paid_at, checkout_id, token_hash, created_at, updated_at)
        VALUES ($id, $session, $name, $email, $notes, $status, $payment, $amount, $currency, $paid, $checkout, $hash, $created, $updated)
        """, ("$id", b.Id), ("$session", b.SessionId), ("$name", b.Name), ("$email", b.Email), ("$notes", b.Notes), ("$status", b.Status),
        ("$payment", b.PaymentStatus), ("$amount", b.Amount), ("$currency", b.Currency), ("$paid", b.PaidAt), ("$checkout", b.CheckoutId),
        ("$hash", b.TokenHash), ("$created", b.CreatedAt), ("$updated", b.UpdatedAt));

    /** Save what changes on a booking: its status, payment and Stripe Checkout Session. */
    public void Save(StoredBooking b) => Run("""
        UPDATE bookings SET status = $status, payment_status = $payment, amount = $amount, currency = $currency, paid_at = $paid,
          checkout_id = $checkout, updated_at = $updated WHERE id = $id
        """, ("$id", b.Id), ("$status", b.Status), ("$payment", b.PaymentStatus), ("$amount", b.Amount), ("$currency", b.Currency),
        ("$paid", b.PaidAt), ("$checkout", b.CheckoutId), ("$updated", b.UpdatedAt));

    // ---- Orders ------------------------------------------------------------------------------------------------------

    private static StoredOrder ToOrder(SqliteDataReader r) => new()
    {
        Id = Text(r, "id")!, ProductId = Text(r, "product_id")!, ProductName = Text(r, "product_name")!, Quantity = Number(r, "quantity") ?? 1,
        Amount = Number(r, "amount") ?? 0, Currency = Text(r, "currency")!, BuyerName = Text(r, "buyer_name")!, BuyerEmail = Text(r, "buyer_email")!,
        Status = Text(r, "status")!, CreatedAt = Text(r, "created_at")!, PaidAt = Text(r, "paid_at"), CheckoutId = Text(r, "checkout_id"),
        TokenHash = Text(r, "token_hash")!,
    };

    public StoredOrder? Order(string id) => One("SELECT * FROM orders WHERE id = $id", ToOrder, ("$id", id));

    public List<StoredOrder> LatestOrders(int count) => All("SELECT * FROM orders ORDER BY created_at DESC, rowid DESC LIMIT $n", ToOrder, ("$n", count));

    public void Insert(StoredOrder o) => Run("""
        INSERT INTO orders (id, product_id, product_name, quantity, amount, currency, buyer_name, buyer_email, status, created_at, paid_at, checkout_id, token_hash)
        VALUES ($id, $product, $productName, $quantity, $amount, $currency, $buyer, $email, $status, $created, $paid, $checkout, $hash)
        """, ("$id", o.Id), ("$product", o.ProductId), ("$productName", o.ProductName), ("$quantity", o.Quantity), ("$amount", o.Amount),
        ("$currency", o.Currency), ("$buyer", o.BuyerName), ("$email", o.BuyerEmail), ("$status", o.Status), ("$created", o.CreatedAt),
        ("$paid", o.PaidAt), ("$checkout", o.CheckoutId), ("$hash", o.TokenHash));

    public void Save(StoredOrder o) => Run("UPDATE orders SET status = $status, paid_at = $paid, checkout_id = $checkout WHERE id = $id",
        ("$id", o.Id), ("$status", o.Status), ("$paid", o.PaidAt), ("$checkout", o.CheckoutId));

    /** Keep the latest orders only. */
    public void TrimOrders(int keep) => Run("DELETE FROM orders WHERE rowid NOT IN (SELECT rowid FROM orders ORDER BY rowid DESC LIMIT $n)", ("$n", keep));

    // ---- Webhook events ----------------------------------------------------------------------------------------------

    private static StoredEvent ToEvent(SqliteDataReader r) => new()
    {
        Id = Text(r, "id")!, Type = Text(r, "type")!, MeetingId = Text(r, "meeting_id")!, ReceivedAt = Text(r, "received_at")!,
        Verified = Number(r, "verified") == 1, Data = Text(r, "data") is { } json ? JsonNode.Parse(json) : null,
    };

    public void Insert(StoredEvent e) => Run("""
        INSERT INTO webhook_events (id, type, meeting_id, received_at, verified, data) VALUES ($id, $type, $meeting, $received, $verified, $data)
        """, ("$id", e.Id), ("$type", e.Type), ("$meeting", e.MeetingId), ("$received", e.ReceivedAt), ("$verified", e.Verified ? 1 : 0),
        ("$data", e.Data?.ToJsonString()));

    /** The latest events, newest first. */
    public List<StoredEvent> LatestEvents(int count) => All("SELECT * FROM webhook_events ORDER BY seq DESC LIMIT $n", ToEvent, ("$n", count));

    public void TrimEvents(int keep) => Run("DELETE FROM webhook_events WHERE seq NOT IN (SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT $n)", ("$n", keep));

    // ---- Settings (key → text) -----------------------------------------------------------------------------------------

    public string? Setting(string key) => One("SELECT value FROM settings WHERE key = $key", r => Text(r, "value")!, ("$key", key));

    /** Set a setting; null removes it. */
    public void SetSetting(string key, string? value)
    {
        if (value is null) Run("DELETE FROM settings WHERE key = $key", ("$key", key));
        else Run("INSERT INTO settings (key, value) VALUES ($key, $value) ON CONFLICT (key) DO UPDATE SET value = excluded.value", ("$key", key), ("$value", value));
    }

    /** The host's choices on the Meeting settings tab (settings "conference"). */
    public HostConferenceChoice? Conference
    {
        get => Setting("conference") is { } json ? JsonSerializer.Deserialize<HostConferenceChoice>(json, KitApi.Json) : null;
        set => SetSetting("conference", value is null ? null : JsonSerializer.Serialize(value, KitApi.Json));
    }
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
    // Never sent to browsers: the Meet Hour meeting.
    public string? MeetingId { get; set; }
    public string? Passcode { get; set; }
    public string? DemoExpiresAt { get; set; }

    public long StartsAtMs => KitTime.Ms(StartsAt);
    public long EndsAtMs => StartsAtMs + DurationMin * 60_000L;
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
    public int? Amount { get; set; }
    public string? Currency { get; set; }
    public string? PaidAt { get; set; }
    public string CreatedAt { get; set; } = "";
    public string UpdatedAt { get; set; } = "";
    public string TokenHash { get; set; } = "";
    // Never sent to browsers: the Stripe Checkout Session.
    public string? CheckoutId { get; set; }

    public bool Active => Status != "cancelled";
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
    // Never sent to browsers:
    public string TokenHash { get; set; } = "";
    public string? CheckoutId { get; set; }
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
    public List<string>? Toolbar { get; set; }
    public JsonObject? Config { get; set; }
    public bool? ThemeColors { get; set; }
    public string? ConfigSource { get; set; }
}
