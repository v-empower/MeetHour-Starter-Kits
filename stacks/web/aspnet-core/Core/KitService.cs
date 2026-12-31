// The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining, payments and orders,
// the silent observer, host dashboard, webhooks. The endpoints in Api/KitApi.cs call these methods; nothing here knows
// about HTTP requests.
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace MeetHourKit;

public sealed record PublicSession(string Id, string Title, string Kind, string StartsAt, int DurationMin, int Capacity, int SeatsLeft, string Status, bool HasMeeting);

public sealed record PublicBooking(
    string Id, string SessionId, string Name, string Email, string Notes, string Status, string PaymentStatus,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Amount,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Currency,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PaidAt,
    string CreatedAt, string UpdatedAt);

public sealed record PublicOrder(string Id, string ProductId, string ProductName, int Quantity, int Amount, string Currency,
    string BuyerName, string BuyerEmail, string Status, string CreatedAt, string? PaidAt);

public sealed record PublicProduct(string Id, string Name, string Description, int Price, string Currency, string ImageUrl);

public sealed record PublicEvent(string Id, string Type, string MeetingId, string ReceivedAt, bool Verified, JsonNode? Data);

/** What the Meet Hour SDKs need to open the meeting (contract: Join). */
public sealed record Join(
    string Domain, string DisplayName, string Role, string ScriptUrl, string ApiBase, JoinConference Conference,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? ObserverVisible,
    string MeetingId, string Jwt, string Passcode, string ApiKey, bool Demo, string ExpiresAt, string JoinUrl);

public sealed record Slot(string StartsAt, bool Available);
public sealed record SlotsAnswer(string Date, string Timezone, List<Slot> Slots);
public sealed record BookingAnswer(PublicBooking Booking, PublicSession Session);
public sealed record NewBookingAnswer(PublicBooking Booking, PublicSession Session, string GuestToken);
public sealed record PayAnswer(PublicBooking Booking, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? CheckoutUrl = null);
public sealed record OrderAnswer(PublicOrder Order, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? OrderToken = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? CheckoutUrl = null);
public sealed record WaitingItem(PublicBooking Booking, PublicSession Session);
public sealed record UpcomingItem(PublicSession Session, List<PublicBooking> Bookings);
public sealed record Overview(List<WaitingItem> Waiting, List<UpcomingItem> Upcoming, List<PublicEvent> Events, List<PublicOrder> Orders, string Mode);
public sealed record SessionsAnswer(List<PublicSession> Sessions);
public sealed record SessionAnswer(PublicSession Session);
public sealed record BookingOnlyAnswer(PublicBooking Booking);
public sealed record JoinAnswer(Join Join);
public sealed record ProductsAnswer(List<PublicProduct> Products);
public sealed record ContactsAnswer(List<HostContact> Contacts);
public sealed record RecordingsAnswer(List<Recording> Recordings);
public sealed record EventAnswer(PublicEvent? Event);

public sealed partial class KitService(Kit kit, KitEnv env, KitStore store, Conference look, MeetHourClient mh, StripeClient stripe, TimeProvider time, IHttpClientFactory http)
{
    public const string SelfClientName = "kit-self";
    public static readonly string[] SampleNames = ["Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka"];
    /** The silent observer's read-only buttons (Meet Hour GHOST_MODE_BUTTONS). */
    public static readonly string[] GhostToolbar = ["closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage", "stageview", "tileview", "videoquality"];

    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]+$")]
    private static partial Regex Email();

    private long Now => time.GetUtcNow().ToUnixTimeMilliseconds();
    private string NowIso => KitTime.Iso(Now);

    private static string FirstName(string name) => name.Split(' ')[0].ToLowerInvariant();

    /** At most n characters (never half of a two-part character). */
    private static string Cut(string s, int n)
    {
        if (s.Length <= n) return s;
        return char.IsHighSurrogate(s[n - 1]) ? s[..(n - 1)] : s[..n];
    }

    public PublicSession PublicSession(StoredSession s, KitDb db)
    {
        var taken = db.Bookings.Count(b => b.SessionId == s.Id && b.Active);
        var status = s.Status == "scheduled" && s.EndsAtMs < Now ? "ended" : s.Status;
        return new(s.Id, s.Title, s.Kind, s.StartsAt, s.DurationMin, s.Capacity, Math.Max(0, s.Capacity - taken), status, !string.IsNullOrEmpty(s.MeetingId));
    }

    public static PublicBooking PublicBooking(StoredBooking b) =>
        new(b.Id, b.SessionId, b.Name, b.Email, b.Notes, b.Status, string.IsNullOrEmpty(b.PaymentStatus) ? "none" : b.PaymentStatus,
            b.Amount, b.Currency, b.PaidAt, b.CreatedAt, b.UpdatedAt);

    public static PublicOrder PublicOrder(StoredOrder o) =>
        new(o.Id, o.ProductId, o.ProductName, o.Quantity, o.Amount, o.Currency, o.BuyerName, o.BuyerEmail, o.Status, o.CreatedAt, o.PaidAt);

    private static PublicEvent PublicEvent(StoredEvent e) => new(e.Id, e.Type, e.MeetingId, e.ReceivedAt, e.Verified, e.Data);

    /** Payment fields of a new booking: unpaid with the price when the use case sells bookings. */
    private void SetBookingPayment(StoredBooking b)
    {
        var p = kit.Payments();
        if (p?.Mode == "booking")
        {
            b.PaymentStatus = "unpaid";
            b.Amount = p.Price ?? 0;
            b.Currency = p.Currency;
        }
        else b.PaymentStatus = "none";
    }

    // ---- Sample data -----------------------------------------------------------------------------------------------

    /** Sample data for demo mode (and the first run of group / webinar kits), relative to now. */
    public void EnsureSeeded()
    {
        if (store.Load().Seeded is not null) return;
        store.Update(d =>
        {
            if (d.Seeded is not null) return;
            var u = kit.UseCase();
            var t = kit.Theme();
            var kind = kit.SessionKind();
            var session = u.Obj("session");
            var now = Now;
            string Start(int minutes) => KitTime.Iso((long)Math.Ceiling((now + minutes * 60_000L) / 300_000.0) * 300_000);
            StoredSession Mk(string title, int minutes) => new()
            {
                Id = KitStore.Id("s"), Title = title, Kind = kind, StartsAt = Start(minutes), DurationMin = session.Int("durationMin"),
                Capacity = session.Int("capacity"), Status = "scheduled", CreatedAt = KitTime.Iso(now),
            };
            StoredBooking Book(StoredSession s, string name, string status)
            {
                var b = new StoredBooking
                {
                    Id = KitStore.Id("b"), SessionId = s.Id, Name = name, Email = $"{FirstName(name)}@example.com", Notes = "", Status = status,
                    CreatedAt = KitTime.Iso(now), UpdatedAt = KitTime.Iso(now), TokenHash = KitStore.Hash(KitStore.Base64Url(RandomNumberGenerator.GetBytes(24))),
                };
                SetBookingPayment(b);
                // Sample bookings of paid use cases are already paid.
                if (b.PaymentStatus == "unpaid") { b.PaymentStatus = "paid"; b.PaidAt = KitTime.Iso(now); }
                return b;
            }
            if (env.Demo)
            {
                if (kind is "group" or "webinar")
                {
                    var title = t.Obj("texts").Str("title") is { Length: > 0 } tt ? tt : u.Str("shortName");
                    var sessions = new[] { Mk(title, 5), Mk(title, 24 * 60), Mk(title, 3 * 24 * 60) };
                    d.Sessions.AddRange(sessions);
                    foreach (var n in SampleNames.Take(3)) d.Bookings.Add(Book(sessions[0], n, "booked"));
                }
                else
                {
                    var visit = Mk(u.Str("shortName"), 0);
                    var later = Mk(u.Str("shortName"), 26 * 60);
                    d.Sessions.AddRange([visit, later]);
                    d.Bookings.Add(Book(visit, SampleNames[0], u.True("admit") ? "waiting" : "booked"));
                    d.Bookings.Add(Book(later, SampleNames[1], "booked"));
                }
            }
            d.Seeded = KitTime.Iso(now);
        });
    }

    // ---- Public endpoints ------------------------------------------------------------------------------------------

    /** Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only. */
    public SlotsAnswer Slots(string? date)
    {
        if (KitTime.Date(date) is null) throw new KitError("invalid_date", "Use a date like 2026-12-30.", 422);
        EnsureSeeded();
        return SlotsOn(store.Load(), date!);
    }

    private SlotsAnswer SlotsOn(KitDb db, string date)
    {
        var day = KitTime.Date(date)!.Value;
        var zone = env.Zone;
        var duration = Math.Max(5, kit.UseCase().Obj("session").Int("durationMin"));
        var taken = db.Sessions.Where(s => s.Kind == "slot" && db.Bookings.Any(b => b.SessionId == s.Id && b.Active)).Select(s => s.StartsAt).ToHashSet();
        var slots = new List<Slot>();
        if (day.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday))
        {
            for (var minutes = 9 * 60; minutes + duration <= 17 * 60; minutes += duration)
            {
                var t = KitTime.Zoned(day, minutes / 60, minutes % 60, zone);
                if (t > Now) slots.Add(new Slot(KitTime.Iso(t), !taken.Contains(KitTime.Iso(t))));
            }
        }
        return new SlotsAnswer(date, env.Timezone, slots);
    }

    /** Upcoming and live classes / webinars, soonest first. */
    public SessionsAnswer Sessions()
    {
        EnsureSeeded();
        var db = store.Load();
        var list = db.Sessions.Where(s => s.Kind is "group" or "webinar" && s.EndsAtMs > Now && s.Status != "ended")
            .OrderBy(s => s.StartsAt, StringComparer.Ordinal).Select(s => PublicSession(s, db)).ToList();
        return new SessionsAnswer(list);
    }

    public async Task<NewBookingAnswer> CreateBooking(JsonObject input)
    {
        EnsureSeeded();
        var u = kit.UseCase();
        var kind = kit.SessionKind();
        var name = Cut(input.Str("name").Trim(), 60);
        var email = input.Str("email").Trim().ToLowerInvariant();
        if (name.Length == 0) throw new KitError("invalid", "Please enter your name.", 422);
        if ((kind != "queue" || email.Length > 0) && !Email().IsMatch(email)) throw new KitError("invalid", "Please enter a valid e-mail address.", 422);
        var guestToken = KitStore.Base64Url(RandomNumberGenerator.GetBytes(32));
        var sessionInfo = u.Obj("session");

        var (booking, session) = store.Update(db =>
        {
            StoredSession session;
            var now = Now;
            if (kind == "slot")
            {
                var ms = KitTime.Parse(input.StrOrNull("startsAt"));
                var startsAt = ms is null ? "" : KitTime.Iso(ms.Value);
                if (ms is null || ms < now || !SlotOffered(db, startsAt)) throw new KitError("invalid_slot", "Please pick one of the free times.", 422);
                var clash = db.Sessions.Any(s => s.Kind == "slot" && s.StartsAt == startsAt && db.Bookings.Any(b => b.SessionId == s.Id && b.Active));
                if (clash) throw new KitError("taken", "Someone just booked this time. Please pick another.", 409);
                session = new StoredSession
                {
                    Id = KitStore.Id("s"), Title = u.Str("shortName"), Kind = kind, StartsAt = startsAt, DurationMin = sessionInfo.Int("durationMin"),
                    Capacity = 1, Status = "scheduled", CreatedAt = KitTime.Iso(now),
                };
                db.Sessions.Add(session);
            }
            else if (kind == "queue")
            {
                session = new StoredSession
                {
                    Id = KitStore.Id("s"), Title = u.Str("shortName"), Kind = kind, StartsAt = KitTime.Iso(now), DurationMin = sessionInfo.Int("durationMin"),
                    Capacity = 1, Status = "scheduled", CreatedAt = KitTime.Iso(now),
                };
                db.Sessions.Add(session);
            }
            else
            {
                var sessionId = input.Str("sessionId");
                session = db.Sessions.FirstOrDefault(s => s.Id == sessionId && s.Kind == kind)!;
                if (session is null || session.EndsAtMs < now) throw new KitError("not_found", "This session is not available any more.", 404);
                var taken = db.Bookings.Count(b => b.SessionId == session.Id && b.Active);
                if (taken >= session.Capacity) throw new KitError("full", u.Obj("copy").Obj("book").StrOrNull("full") ?? "This session is full.", 409);
            }
            var booking = new StoredBooking
            {
                Id = KitStore.Id("b"), SessionId = session.Id, Name = name, Email = email, Notes = Cut(input.Str("notes").Trim(), 500),
                Status = kind == "queue" ? "waiting" : "booked", CreatedAt = KitTime.Iso(now), UpdatedAt = KitTime.Iso(now), TokenHash = KitStore.Hash(guestToken),
            };
            SetBookingPayment(booking);
            db.Bookings.Add(booking);
            return (booking, session);
        });

        if (!env.Demo)
        {
            if (kind == "webinar")
            {
                await EnsureMeeting(session.Id);
                var meetingId = FindSession(session.Id)?.MeetingId;
                if (!string.IsNullOrEmpty(meetingId) && email.Length > 0)
                {
                    // Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
                    try { await mh.AddRegistrant(meetingId, name, email); } catch (MeetHourError) { }
                }
            }
            else if (kind is "slot" or "queue")
            {
                await EnsureMeeting(session.Id);
            }
        }
        var after = store.Load();
        return new NewBookingAnswer(PublicBooking(booking), PublicSession(after.Sessions.First(s => s.Id == session.Id), after), guestToken);
    }

    private bool SlotOffered(KitDb db, string startsAt)
    {
        var local = KitTime.Local(KitTime.Ms(startsAt), env.Zone).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        return SlotsOn(db, local).Slots.Any(s => s.StartsAt == startsAt);
    }

    private StoredSession? FindSession(string id) => store.Load().Sessions.FirstOrDefault(s => s.Id == id);

    private static bool SameHash(string storedHash, string? token) =>
        !string.IsNullOrEmpty(token) && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(storedHash), Encoding.UTF8.GetBytes(KitStore.Hash(token)));

    private static StoredBooking GuestBooking(KitDb db, string bookingId, string? token)
    {
        var b = db.Bookings.FirstOrDefault(x => x.Id == bookingId);
        if (b is null || !SameHash(b.TokenHash, token)) throw new KitError("not_found", "This booking was not found.", 404);
        return b;
    }

    public async Task<BookingAnswer> GetBooking(string bookingId, string? token)
    {
        var db = store.Load();
        var b = GuestBooking(db, bookingId, token);
        // Back from Stripe without a webhook (local development): ask Stripe whether the checkout was paid.
        if (b.PaymentStatus == "unpaid" && !string.IsNullOrEmpty(b.CheckoutId) && env.StripeSecretKey.Length > 0 && await CheckoutPaid(b.CheckoutId))
        {
            MarkPaid(bookingId: b.Id);
            db = store.Load();
            b = GuestBooking(db, bookingId, token);
        }
        return new BookingAnswer(PublicBooking(b), PublicSession(db.Sessions.First(s => s.Id == b.SessionId), db));
    }

    private async Task<bool> CheckoutPaid(string checkoutId)
    {
        try { return await stripe.CheckoutPaid(checkoutId); }
        catch (StripeError) { return false; }
    }

    public BookingOnlyAnswer Checkin(string bookingId, string? token) => store.Update(db =>
    {
        var b = GuestBooking(db, bookingId, token);
        if (b.Status == "booked")
        {
            b.Status = "waiting";
            b.UpdatedAt = NowIso;
        }
        return new BookingOnlyAnswer(PublicBooking(b));
    });

    public async Task<JoinAnswer> JoinBooking(string bookingId, string? token)
    {
        var db = store.Load();
        var b = GuestBooking(db, bookingId, token);
        var s = db.Sessions.First(x => x.Id == b.SessionId);
        var u = kit.UseCase();
        if (b.Status == "cancelled") throw new KitError("cancelled", "This booking was cancelled.", 409);
        if (b.PaymentStatus == "unpaid") throw new KitError("payment_required", u.Obj("copy").Obj("pay").StrOrNull("required") ?? "Please pay to join.", 402);
        if (u.True("admit") && b.Status is not ("admitted" or "joined")) throw new KitError("not_admitted", "Please wait to be let in.", 409);
        if (!u.True("admit") && !env.Demo)
        {
            if (Now < s.StartsAtMs - env.JoinEarlyMinutes * 60_000L)
            {
                throw new KitError("too_early", "It is too early to join.", 409, new Dictionary<string, object?> { ["startsAt"] = s.StartsAt });
            }
            if (Now > s.EndsAtMs) throw new KitError("ended", "This session has ended.", 409);
        }
        var join = await MeetingJoin(s.Id, new Who("guest", b.Name, b.Email, $"guest-{b.Id}"));
        store.Update(d =>
        {
            var x = d.Bookings.First(y => y.Id == b.Id);
            x.Status = "joined";
            x.UpdatedAt = NowIso;
        });
        return new JoinAnswer(join);
    }

    // ---- Payments (contract "Payments") ----------------------------------------------------------------------------

    /** returnUrl when it points back at this kit, else the kit's own page. */
    private string BackTo(JsonNode? returnUrl, string origin, string fallback)
    {
        var baseUrl = env.PublicUrl.Length > 0 ? env.PublicUrl : origin;
        return JsonX.IsString(returnUrl) && returnUrl!.GetValue<string>().StartsWith(baseUrl, StringComparison.Ordinal) ? returnUrl.GetValue<string>() : baseUrl + fallback;
    }

    private void MarkPaid(string? bookingId = null, string? orderId = null) => store.Update(db =>
    {
        var b = bookingId is null ? null : db.Bookings.FirstOrDefault(x => x.Id == bookingId);
        if (b is not null && b.PaymentStatus != "paid")
        {
            b.PaymentStatus = "paid";
            b.PaidAt = NowIso;
            b.UpdatedAt = NowIso;
        }
        var o = orderId is null ? null : db.Orders.FirstOrDefault(x => x.Id == orderId);
        if (o is not null && o.Status != "paid")
        {
            o.Status = "paid";
            o.PaidAt = NowIso;
        }
    });

    /** Pay a booking: test payments mark it paid; with Stripe, a Checkout Session the guest is sent to. */
    public async Task<PayAnswer> Pay(string bookingId, string? token, JsonObject input, string origin)
    {
        var db = store.Load();
        var b = GuestBooking(db, bookingId, token);
        var p = kit.Payments();
        if (p?.Mode != "booking" || b.PaymentStatus is "none" or "") throw new KitError("no_payment", "This booking has nothing to pay.", 409);
        if (b.PaymentStatus == "paid") return new PayAnswer(PublicBooking(b));
        if (p.Provider == "test")
        {
            MarkPaid(bookingId: b.Id);
            return new PayAnswer(PublicBooking(store.Load().Bookings.First(x => x.Id == b.Id)));
        }
        var session = db.Sessions.First(s => s.Id == b.SessionId);
        var page = $"/visit/{b.Id}/waiting?t={Uri.EscapeDataString(token ?? "")}";
        var label = p.Label ?? kit.UseCase().Str("shortName");
        var checkout = await stripe.CreateCheckout(new CheckoutInput(
            Cut($"{label}: {session.Title}", 120), b.Amount ?? p.Price ?? 0, b.Currency ?? p.Currency, 1, b.Email.Length > 0 ? b.Email : null,
            b.Id, new Dictionary<string, string> { ["booking_id"] = b.Id },
            BackTo(input.Get("returnUrl"), origin, $"{page}&paid=1"), BackTo(input.Get("returnUrl"), origin, page)));
        store.Update(d => { d.Bookings.First(x => x.Id == b.Id).CheckoutId = checkout.Id; });
        return new PayAnswer(PublicBooking(store.Load().Bookings.First(x => x.Id == b.Id)), checkout.Url);
    }

    /** The products of a use case that sells (live shopping, fundraising), as the API shows them. */
    public ProductsAnswer Products() => new(
        kit.Products().Select(p => new PublicProduct(
            p.Str("id"), p.Str("name"), p.Str("description"), (int)Math.Round(JsonX.Number(p.Get("price")), MidpointRounding.AwayFromZero),
            (p.Str("currency") is { Length: > 0 } c ? c : "USD").ToUpperInvariant(), p.Str("image"))).ToList());

    public async Task<OrderAnswer> CreateOrder(JsonObject input, string origin)
    {
        var p = kit.Payments();
        var productId = input.Str("productId");
        var product = kit.Products().FirstOrDefault(x => x.Str("id") == productId);
        if (p?.Mode != "products" || product is null) throw new KitError("not_found", "This product is not available.", 404);
        var q = JsonX.Number(input.Get("quantity"));
        var quantity = (int)Math.Max(1, Math.Min(10, Math.Floor(double.IsNaN(q) || q == 0 ? 1 : q)));
        var name = Cut(input.Str("name").Trim(), 60);
        var email = input.Str("email").Trim().ToLowerInvariant();
        if (name.Length == 0) throw new KitError("invalid", "Please enter your name.", 422);
        if (!Email().IsMatch(email)) throw new KitError("invalid", "Please enter a valid e-mail address.", 422);
        var orderToken = KitStore.Base64Url(RandomNumberGenerator.GetBytes(32));
        var price = (int)Math.Round(JsonX.Number(product.Get("price")), MidpointRounding.AwayFromZero);
        var order = new StoredOrder
        {
            Id = KitStore.Id("o"), ProductId = product.Str("id"), ProductName = product.Str("name"), Quantity = quantity, Amount = price * quantity,
            Currency = (product.Str("currency") is { Length: > 0 } c ? c : p.Currency).ToUpperInvariant(), BuyerName = name, BuyerEmail = email,
            Status = "unpaid", CreatedAt = NowIso, PaidAt = null, TokenHash = KitStore.Hash(orderToken),
        };
        store.Update(db =>
        {
            db.Orders.Add(order);
            if (db.Orders.Count > 500) db.Orders.RemoveRange(0, db.Orders.Count - 500);
        });
        if (p.Provider == "test")
        {
            MarkPaid(orderId: order.Id);
            return new OrderAnswer(PublicOrder(FindOrder(order.Id)!), orderToken);
        }
        var checkout = await stripe.CreateCheckout(new CheckoutInput(
            product.Str("name"), order.Amount, order.Currency, quantity, email, order.Id, new Dictionary<string, string> { ["order_id"] = order.Id },
            BackTo(input.Get("returnUrl"), origin, $"/?order={order.Id}&paid=1"), BackTo(input.Get("returnUrl"), origin, "/")));
        store.Update(db => { db.Orders.First(x => x.Id == order.Id).CheckoutId = checkout.Id; });
        return new OrderAnswer(PublicOrder(FindOrder(order.Id)!), orderToken, checkout.Url);
    }

    private StoredOrder? FindOrder(string orderId) => store.Load().Orders.FirstOrDefault(o => o.Id == orderId);

    public async Task<OrderAnswer> GetOrder(string orderId, string? token)
    {
        var o = FindOrder(orderId);
        if (o is null || !SameHash(o.TokenHash, token)) throw new KitError("not_found", "This order was not found.", 404);
        if (o.Status == "unpaid" && !string.IsNullOrEmpty(o.CheckoutId) && env.StripeSecretKey.Length > 0 && await CheckoutPaid(o.CheckoutId))
        {
            MarkPaid(orderId: o.Id);
            o = FindOrder(orderId)!;
        }
        return new OrderAnswer(PublicOrder(o));
    }

    /** Stripe webhook: checkout.session.completed and paid marks the booking or order paid. */
    public object ReceiveStripeWebhook(byte[] raw, string? signature)
    {
        if (!StripeClient.VerifySignature(raw, signature, env.StripeWebhookSecret, Now / 1000)) throw new KitError("bad_signature", "The Stripe signature does not match.", 400);
        JsonNode? ev;
        try { ev = JsonNode.Parse(raw); }
        catch (JsonException) { throw new KitError("invalid", "The webhook body is not JSON.", 400); }
        var s = ev.Obj("data").Obj("object");
        if (ev.Str("type") == "checkout.session.completed" && s.Str("payment_status") == "paid")
        {
            var meta = s.Obj("metadata");
            MarkPaid(bookingId: meta.StrOrNull("booking_id"), orderId: meta.StrOrNull("order_id"));
        }
        return new { received = true };
    }

    // ---- Meetings ----------------------------------------------------------------------------------------------------

    /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
    private async Task EnsureMeeting(string sessionId)
    {
        var s = FindSession(sessionId)!;
        if (!string.IsNullOrEmpty(s.MeetingId)) return;
        var passcode = Cut(PasscodeChars().Replace(KitStore.Base64Url(RandomNumberGenerator.GetBytes(6)), "x"), 8);
        var created = s.Kind == "webinar"
            ? await mh.ScheduleWebinar(s.Title, s.StartsAtMs, s.DurationMin)
            : await mh.ScheduleMeeting(s.Title, s.StartsAtMs, s.DurationMin, passcode, look.Settings().MeetingOptions, ghostOwner: kit.UseCase().True("observer"));
        store.Update(db =>
        {
            var x = db.Sessions.First(y => y.Id == sessionId);
            x.MeetingId = created.MeetingId;
            x.Passcode = created.Passcode.Length > 0 ? created.Passcode : passcode;
        });
    }

    [GeneratedRegex("[^A-Za-z0-9]")]
    private static partial Regex PasscodeChars();

    private sealed record Who(string Role, string Name, string? Email, string UserId);

    /** The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. */
    private async Task<Join> MeetingJoin(string sessionId, Who who)
    {
        var observer = who.Role == "observer";
        var conf = look.Settings();
        if (observer) conf = conf with { Toolbar = [.. GhostToolbar] };
        var ui = Conference.UiConfig(conf);
        var config = Conference.ConfigFor(conf);
        var forJoin = Conference.ForJoin(conf);
        if (observer)
        {
            foreach (var flag in new[] { "invite.enabled", "recording.enabled", "live-streaming.enabled" }) forJoin.FeatureFlags[flag] = false;
        }
        bool? observerVisible = observer ? env.Demo : null;
        var scriptUrl = $"{env.ApiBase}/libs/{env.SdkRelease}/external_api.min.js";
        if (env.Demo)
        {
            // The demo token has no ghost mode: the observer joins as a guest, visibly, with the read-only buttons.
            var demoRole = observer ? "guest" : who.Role;
            var demoName = observer ? $"{who.Name} (observer)" : who.Name;
            var s = FindSession(sessionId)!;
            var valid = !string.IsNullOrEmpty(s.MeetingId) && !string.IsNullOrEmpty(s.DemoExpiresAt) && KitTime.Ms(s.DemoExpiresAt) > Now + 30_000;
            DemoToken t;
            try
            {
                t = await mh.DemoToken(demoRole, demoName, valid ? s.MeetingId : null, false, conf.MeetingOptions, ui, conf.Config);
            }
            catch (MeetHourError e) when (e.CodeText == "unknown_meeting")
            {
                t = await mh.DemoToken(demoRole, demoName, null, false, conf.MeetingOptions, ui, conf.Config);
            }
            store.Update(db =>
            {
                var x = db.Sessions.First(y => y.Id == sessionId);
                x.MeetingId = t.MeetingId;
                x.Passcode = t.Passcode;
                x.DemoExpiresAt = t.ExpiresAt;
            });
            var domain = t.Domain.Length > 0 ? t.Domain : env.Domain;
            return new Join(domain, who.Name, who.Role, scriptUrl, env.ApiBase, forJoin, observerVisible,
                t.MeetingId, t.Jwt, t.Passcode, t.ApiKey ?? "", true, t.ExpiresAt, JoinUrl(domain, t.MeetingId, t.Passcode, t.Jwt));
        }
        await EnsureMeeting(sessionId);
        var session = FindSession(sessionId)!;
        // The observer: a moderator token for the account's own e-mail, which Meet Hour hides (meeting scheduled with ghost_owner).
        var host = who.Role == "host" || observer;
        var email = observer ? env.Username : who.Email;
        var jwt = session.Kind == "webinar"
            ? await mh.WebinarToken(session.MeetingId!, host, who.Name, email, who.UserId)
            : await mh.JoinToken(session.MeetingId!, who.UserId, who.Name, email, host, ui, config);
        return new Join(env.Domain, who.Name, who.Role, scriptUrl, env.ApiBase, forJoin, observerVisible,
            session.MeetingId!, jwt, session.Passcode ?? "", env.ApiKey, false, KitTime.Iso(session.EndsAtMs), JoinUrl(env.Domain, session.MeetingId!, session.Passcode ?? "", jwt));
    }

    /** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
    public static string JoinUrl(string domain, string meetingId, string passcode, string jwt)
    {
        var query = new List<string>();
        if (passcode.Length > 0) query.Add($"pcode={WebUtility.UrlEncode(passcode)}");
        query.Add($"mt={WebUtility.UrlEncode(jwt)}");
        return $"https://{domain}/{Uri.EscapeDataString(meetingId)}?{string.Join('&', query)}";
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    public string HostCookieValue() => KitStore.Hash($"{env.HostCode}:meethour-kit-host");

    /** The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody. */
    public bool HostAllowed(string? code, string? cookie)
    {
        var hostCode = env.HostCode;
        if (hostCode.Length == 0) return false;
        static bool Same(string a, string b) => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));
        return (code is not null && Same(hostCode, code)) || (cookie is not null && Same(HostCookieValue(), cookie));
    }

    public Overview Overview()
    {
        EnsureSeeded();
        var db = store.Load();
        var now = Now;
        var waiting = db.Bookings.Where(b => b.Active && b.Status == "waiting")
            .Select(b => (b, s: db.Sessions.FirstOrDefault(s => s.Id == b.SessionId)))
            .Where(p => p.s is not null && p.s.EndsAtMs > now - 60 * 60_000)
            .Select(p => new WaitingItem(PublicBooking(p.b), PublicSession(p.s!, db))).ToList();
        var upcoming = db.Sessions.Where(s => s.EndsAtMs > now && s.Status != "ended").OrderBy(s => s.StartsAt, StringComparer.Ordinal).Take(20)
            .Select(s => new UpcomingItem(PublicSession(s, db), db.Bookings.Where(b => b.SessionId == s.Id && b.Active).Select(PublicBooking).ToList())).ToList();
        var events = db.Events.TakeLast(20).Reverse().Select(PublicEvent).ToList();
        var orders = db.Orders.TakeLast(20).Reverse().Select(PublicOrder).ToList();
        return new Overview(waiting, upcoming, events, orders, env.Mode);
    }

    public async Task<SessionAnswer> CreateSession(JsonObject input)
    {
        var kind = kit.SessionKind();
        var session = kit.UseCase().Obj("session");
        if (kind is not ("group" or "webinar")) throw new KitError("invalid", "This kit books sessions from free times instead.", 422);
        var title = Cut(input.Str("title").Trim(), 120);
        var ms = KitTime.Parse(input.StrOrNull("startsAt"));
        double Num(string key, int fallback) => JsonX.Number(input.Get(key)) is var n && !double.IsNaN(n) && n != 0 ? n : fallback;
        var durationMin = (int)Math.Max(5, Math.Min(480, Num("durationMin", session.Int("durationMin"))));
        var capacity = (int)Math.Max(1, Math.Min(10000, Num("capacity", session.Int("capacity"))));
        if (title.Length == 0 || ms is null || ms < Now - 60_000) throw new KitError("invalid", "Enter a title and a start time in the future.", 422);
        var s = new StoredSession
        {
            Id = KitStore.Id("s"), Title = title, Kind = kind, StartsAt = KitTime.Iso(ms.Value), DurationMin = durationMin, Capacity = capacity,
            Status = "scheduled", CreatedAt = NowIso,
        };
        store.Update(db => db.Sessions.Add(s));
        if (!env.Demo) await EnsureMeeting(s.Id);
        var db = store.Load();
        return new SessionAnswer(PublicSession(db.Sessions.First(x => x.Id == s.Id), db));
    }

    public BookingOnlyAnswer Admit(string bookingId) => store.Update(db =>
    {
        var b = db.Bookings.FirstOrDefault(x => x.Id == bookingId) ?? throw new KitError("not_found", "This booking was not found.", 404);
        b.Status = "admitted";
        b.UpdatedAt = NowIso;
        return new BookingOnlyAnswer(PublicBooking(b));
    });

    public async Task<JoinAnswer> HostJoin(string sessionId, string? name)
    {
        var s = FindSession(sessionId) ?? throw new KitError("not_found", "This session was not found.", 404);
        var display = Cut(string.IsNullOrEmpty(name) ? kit.UseCase().Str("hostLabel") : name, 60);
        var join = await MeetingJoin(s.Id, new Who("host", display, null, "host"));
        store.Update(db => { db.Sessions.First(x => x.Id == s.Id).Status = "live"; });
        return new JoinAnswer(join);
    }

    /** Silent observer (quality review): watches the session without being shown (contract "Silent observer"). */
    public async Task<JoinAnswer> Observe(string sessionId, string? name)
    {
        if (!kit.UseCase().True("observer")) throw new KitError("not_found", "This kit has no silent observer.", 404);
        var s = FindSession(sessionId) ?? throw new KitError("not_found", "This session was not found.", 404);
        return new JoinAnswer(await MeetingJoin(s.Id, new Who("observer", Cut(string.IsNullOrEmpty(name) ? "Quality reviewer" : name, 60), null, "observer")));
    }

    public async Task<ContactsAnswer> HostContacts()
    {
        if (env.Demo) return new ContactsAnswer(SampleNames.Select((n, i) => new HostContact($"demo-{i + 1}", n, $"{FirstName(n)}@example.com")).ToList());
        return new ContactsAnswer(await mh.Contacts());
    }

    public async Task<RecordingsAnswer> HostRecordings() => new(env.Demo ? [] : await mh.Recordings());

    // ---- Webhooks --------------------------------------------------------------------------------------------------

    /** Record a webhook from Meet Hour after checking its signature (on the raw body). */
    public object ReceiveWebhook(byte[] raw, string? signature)
    {
        if (!MeetHourClient.VerifySignature(raw, signature, env.WebhookSecret)) throw new KitError("bad_signature", "The webhook signature does not match.", 401);
        JsonNode? body;
        try { body = JsonNode.Parse(raw); }
        catch (JsonException) { throw new KitError("invalid", "The webhook body is not JSON.", 422); }
        var data = body.Get("data");
        var meetingId = data.Get("meeting_id") is not null ? data.Str("meeting_id") : data.Str("room");
        var ev = new StoredEvent
        {
            Id = body.Get("event_id") is JsonValue id ? JsonX.AsString(id) : KitStore.Id("e"),
            Type = body.Get("event_type") is JsonValue type ? JsonX.AsString(type) : "unknown",
            MeetingId = meetingId, ReceivedAt = NowIso, Verified = true, Data = data?.DeepClone(),
        };
        store.Update(db =>
        {
            db.Events.Add(ev);
            if (db.Events.Count > 200) db.Events.RemoveRange(0, db.Events.Count - 200);
            if (ev.Type == "join_meeting" && meetingId.Length > 0)
            {
                foreach (var s in db.Sessions.Where(s => s.MeetingId == meetingId)) s.Status = "live";
            }
        });
        return new { ok = true };
    }

    /** A signed sample event, posted to this kit's own receiver (receiverUrl), so the host sees the webhook path work. */
    public async Task<EventAnswer> WebhookTest(string receiverUrl)
    {
        var body = JsonSerializer.SerializeToUtf8Bytes(new
        {
            event_type = "test", event_id = KitStore.Id("e"), timestamp = Now / 1000,
            data = new { meeting_id = "TEST", message = "Webhook test from the kit" },
        });
        using var request = new HttpRequestMessage(HttpMethod.Post, receiverUrl) { Content = new ByteArrayContent(body) };
        request.Content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
        request.Headers.Add("X-Signature", MeetHourClient.Sign(body, env.WebhookSecret));
        bool accepted;
        try
        {
            using var response = await http.CreateClient(SelfClientName).SendAsync(request);
            accepted = response.IsSuccessStatusCode;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            accepted = false;
        }
        if (!accepted) throw new KitError("webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.", 502);
        var last = store.Load().Events.LastOrDefault();
        return new EventAnswer(last is null ? null : PublicEvent(last));
    }
}
