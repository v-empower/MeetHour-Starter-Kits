// The kit API's objects (contract/kit-api.md 1.1), with the same JSON field names.
using System.Text.Json;
using MeetHourKit.Kit;

namespace MeetHourKit.Api;

public static class Modes
{
    public const string Demo = "demo";
    public const string Live = "live";
}

/// <summary>One meeting: a booked slot, a class, a webinar, a queue call.</summary>
public sealed class Session
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string Kind { get; set; } = "slot";
    public string StartsAt { get; set; } = "";
    public int DurationMin { get; set; }
    public int Capacity { get; set; }
    public int SeatsLeft { get; set; }
    public string Status { get; set; } = "scheduled";
    public bool HasMeeting { get; set; }
}

/// <summary>One guest's place in a session.</summary>
public sealed class Booking
{
    public string Id { get; set; } = "";
    public string SessionId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Notes { get; set; } = "";
    /// <summary>booked | waiting | admitted | joined | left | cancelled</summary>
    public string Status { get; set; } = "booked";
    /// <summary>Paid bookings: "unpaid" until paid; "none" for use cases without payments (or absent on 1.0 servers).</summary>
    public string? PaymentStatus { get; set; }
    public int? Amount { get; set; }
    public string? Currency { get; set; }
    public string CreatedAt { get; set; } = "";
    public string UpdatedAt { get; set; } = "";
}

/// <summary>A product a use case sells (live shopping) or a gift (fundraising). Amounts in minor units (cents).</summary>
public sealed class Product
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public int Price { get; set; }
    public string Currency { get; set; } = "USD";
    public string? ImageUrl { get; set; }
}

/// <summary>One purchase of a product.</summary>
public sealed class Order
{
    public string Id { get; set; } = "";
    public string ProductId { get; set; } = "";
    public string ProductName { get; set; } = "";
    public int Quantity { get; set; } = 1;
    public int Amount { get; set; }
    public string Currency { get; set; } = "USD";
    public string BuyerName { get; set; } = "";
    public string BuyerEmail { get; set; } = "";
    /// <summary>unpaid | paid</summary>
    public string Status { get; set; } = "unpaid";
    public string CreatedAt { get; set; } = "";
    public string? PaidAt { get; set; }
}

/// <summary>GET /api/kit/config › payments: how this use case takes payments (null when it takes none).</summary>
public sealed class Payments
{
    /// <summary>stripe | test (null before the kit server has said)</summary>
    public string? Provider { get; set; }
    /// <summary>booking | products | null</summary>
    public string? Mode { get; set; }
    public int? Price { get; set; }
    public string? Currency { get; set; }
    public string? Label { get; set; }
}

public sealed class JoinConference
{
    public List<string>? Toolbar { get; set; }
    public Dictionary<string, JsonElement>? Config { get; set; }
    public Dictionary<string, JsonElement>? FeatureFlags { get; set; }
}

/// <summary>What the Meet Hour SDKs need to join.</summary>
public sealed class Join
{
    public string Domain { get; set; } = "meethour.io";
    public string MeetingId { get; set; } = "";
    public string Jwt { get; set; } = "";
    public string? Passcode { get; set; }
    public string? ApiKey { get; set; }
    public string DisplayName { get; set; } = "";
    /// <summary>host | guest | observer</summary>
    public string Role { get; set; } = "guest";
    public bool Demo { get; set; }
    public string? ExpiresAt { get; set; }
    public string? ScriptUrl { get; set; }
    public string? ApiBase { get; set; }
    public JoinConference? Conference { get; set; }
    public string? JoinUrl { get; set; }
    /// <summary>Observer joins in demo mode: the demo token has no ghost mode, so the observer is visible to the others.</summary>
    public bool? ObserverVisible { get; set; }
}

public sealed class WebhookEvent
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string MeetingId { get; set; } = "";
    public string ReceivedAt { get; set; } = "";
    public bool? Verified { get; set; }
}

public sealed class ConferenceDomain
{
    public string Domain { get; set; } = "meethour.io";
}

/// <summary>GET /api/kit/config: the server decides the theme, the use case and the app name.</summary>
public sealed class ServerConfig
{
    public string Mode { get; set; } = Modes.Demo;
    public string? AppName { get; set; }
    public Theme? Theme { get; set; }
    public UseCase? UseCase { get; set; }
    public ConferenceDomain? Conference { get; set; }
    public string? HostCodeHint { get; set; }
    /// <summary>1.1: absent on 1.0 servers (PaymentsSaid false), null when the use case takes no payments.</summary>
    public Payments? Payments { get; set; }
    /// <summary>Whether the answer had a "payments" field at all (1.1 servers always send it, null or not).</summary>
    public bool PaymentsSaid { get; set; }
}

public sealed class Slot
{
    public string StartsAt { get; set; } = "";
    public bool Available { get; set; }
}

public sealed class SlotsAnswer
{
    public string Date { get; set; } = "";
    public string Timezone { get; set; } = "UTC";
    public List<Slot> Slots { get; set; } = [];
}

public sealed class SessionsAnswer { public List<Session> Sessions { get; set; } = []; }

public sealed class BookingAnswer
{
    public Booking Booking { get; set; } = new();
    public Session Session { get; set; } = new();
}

public sealed class BookedAnswer
{
    public Booking Booking { get; set; } = new();
    public Session Session { get; set; } = new();
    public string GuestToken { get; set; } = "";
}

public sealed class BookingOnly { public Booking Booking { get; set; } = new(); }

public sealed class JoinAnswer { public Join Join { get; set; } = new(); }

public sealed class PayAnswer
{
    public Booking Booking { get; set; } = new();
    /// <summary>Stripe Checkout to open in the browser; null with test payments (paid at once).</summary>
    public string? CheckoutUrl { get; set; }
}

public sealed class ProductsAnswer { public List<Product> Products { get; set; } = []; }

public sealed class OrderPlaced
{
    public Order Order { get; set; } = new();
    /// <summary>The only key to the order (GET /orders/{id}): keep it.</summary>
    public string OrderToken { get; set; } = "";
    public string? CheckoutUrl { get; set; }
}

public sealed class OrderAnswer { public Order Order { get; set; } = new(); }

public sealed class HealthAnswer
{
    public bool Ok { get; set; }
    public string Mode { get; set; } = "";
    public string Theme { get; set; } = "";
    public string UseCase { get; set; } = "";
    public string Version { get; set; } = "";
}

public sealed class OkAnswer { public bool Ok { get; set; } }

public sealed class WaitingEntry
{
    public Booking Booking { get; set; } = new();
    public Session Session { get; set; } = new();
}

public sealed class UpcomingEntry
{
    public Session Session { get; set; } = new();
    public List<Booking> Bookings { get; set; } = [];
}

public sealed class Overview
{
    public List<WaitingEntry> Waiting { get; set; } = [];
    public List<UpcomingEntry> Upcoming { get; set; } = [];
    public List<WebhookEvent> Events { get; set; } = [];
    /// <summary>1.1: the latest orders (use cases that sell); absent on 1.0 servers.</summary>
    public List<Order>? Orders { get; set; }
    public string Mode { get; set; } = Modes.Demo;
}

public sealed class SessionAnswer { public Session Session { get; set; } = new(); }

public sealed class Contact
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
}

public sealed class ContactsAnswer { public List<Contact> Contacts { get; set; } = []; }

public sealed class Recording
{
    public string Name { get; set; } = "";
    public string Date { get; set; } = "";
    public string Duration { get; set; } = "";
    public string MeetingId { get; set; } = "";
}

public sealed class RecordingsAnswer { public List<Recording> Recordings { get; set; } = []; }

public sealed class EventAnswer { public WebhookEvent Event { get; set; } = new(); }

public sealed record BookRequest(string Name, string Email, string? Notes = null, string? StartsAt = null, string? SessionId = null);

public sealed record OrderRequest(string ProductId, int Quantity, string Name, string Email, string? ReturnUrl = null);

public sealed record NewSessionRequest(string Title, string StartsAt, int DurationMin, int Capacity);
