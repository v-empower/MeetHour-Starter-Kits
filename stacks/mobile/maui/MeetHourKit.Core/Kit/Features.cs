// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Pure functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan, copy.demo); the defaults below only fill
// gaps when the kit server or the bundled catalog is older than 1.1.
using System.Globalization;
using System.Text.RegularExpressions;
using MeetHourKit.Api;

namespace MeetHourKit.Kit;

public sealed record PayCopy(string Title, string Button, string Test, string Paid, string Unpaid, string Required, string Redirect, string Back);
public sealed record ShopCopy(string Title, string Buy, string Quantity, string Ordered, string Orders, string Empty);
public sealed record ObserverCopy(string Button, string Title, string Hint, string Visible);
public sealed record PlanCopy(string Webinar, string Developer);
public sealed record DemoCopy(string Booked, string Scheduled);

public sealed record Price(int Amount, string Currency);

public enum OutcomeKind { Paid, Checkout, Pending }

public sealed record Outcome<T>(OutcomeKind Kind, T Value, string? Url = null);

public static partial class Features
{
    public static readonly PayCopy DefaultPay = new(
        Title: "Payment",
        Button: "Pay {amount}",
        Test: "Test payment: no money is taken.",
        Paid: "Paid",
        Unpaid: "Not paid yet",
        Required: "Please pay to join.",
        Redirect: "Opening the secure payment page…",
        Back: "Back from payment? Refresh to see it.");

    public static readonly ShopCopy DefaultShop = new(
        Title: "Shop", Buy: "Buy", Quantity: "Quantity", Ordered: "Thank you! Your order is paid.", Orders: "Orders", Empty: "No orders yet.");

    public static readonly ObserverCopy DefaultObserver = new(
        Button: "Observe silently", Title: "Observing", Hint: "You watch without being shown.", Visible: "Demo: the observer is visible to others.");

    public static readonly PlanCopy DefaultPlan = new(
        Webinar: "Needs the Meet Hour Webinar plan in live mode", Developer: "Needs the Meet Hour Developer plan in live mode");

    public static readonly DemoCopy DefaultDemo = new(
        Booked: "Demo mode: no Meet Hour account is connected, so nothing is scheduled ahead. The video room is created when the first person joins, and lasts 10 minutes. With your Meet Hour account, booking schedules the meeting on Meet Hour right away.",
        Scheduled: "Scheduled on Meet Hour");

    static string Pick(TextMap? own, string key, string fallback) => own?.Get(key) ?? fallback;

    public static PayCopy PayCopyOf(UseCase u)
    {
        var o = u.Copy?.Pay;
        var d = DefaultPay;
        return new(Pick(o, "title", d.Title), Pick(o, "button", d.Button), Pick(o, "test", d.Test), Pick(o, "paid", d.Paid),
            Pick(o, "unpaid", d.Unpaid), Pick(o, "required", d.Required), Pick(o, "redirect", d.Redirect), Pick(o, "back", d.Back));
    }

    public static ShopCopy ShopCopyOf(UseCase u)
    {
        var o = u.Copy?.Shop;
        var d = DefaultShop;
        return new(Pick(o, "title", d.Title), Pick(o, "buy", d.Buy), Pick(o, "quantity", d.Quantity), Pick(o, "ordered", d.Ordered),
            Pick(o, "orders", d.Orders), Pick(o, "empty", d.Empty));
    }

    public static ObserverCopy ObserverCopyOf(UseCase u)
    {
        var o = u.Copy?.Observer;
        var d = DefaultObserver;
        return new(Pick(o, "button", d.Button), Pick(o, "title", d.Title), Pick(o, "hint", d.Hint), Pick(o, "visible", d.Visible));
    }

    public static PlanCopy PlanCopyOf(UseCase u)
    {
        var o = u.Copy?.Plan;
        return new(Pick(o, "webinar", DefaultPlan.Webinar), Pick(o, "developer", DefaultPlan.Developer));
    }

    public static DemoCopy DemoCopyOf(UseCase u)
    {
        var o = u.Copy?.Demo;
        return new(Pick(o, "booked", DefaultDemo.Booked), Pick(o, "scheduled", DefaultDemo.Scheduled));
    }

    /// <summary>Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join (copy.demo.booked).</summary>
    public static string? DemoBookedNote(UseCase u, string? mode) => mode == Modes.Demo ? DemoCopyOf(u).Booked : null;

    /// <summary>Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard (copy.demo.scheduled).</summary>
    public static string? ScheduledLabel(UseCase u, string? mode, bool hasMeeting) => mode == Modes.Live && hasMeeting ? DemoCopyOf(u).Scheduled : null;

    // ---- What the use case does ------------------------------------------------------------------------------------

    /// <summary>
    /// How this kit takes payments: the kit server's answer (GET /api/kit/config › payments; null = no payments). Before
    /// it answers, or from a 1.0 server without the field (<paramref name="serverSaid"/> false), worked out from the use
    /// case with the provider unknown (null).
    /// </summary>
    public static Payments? ResolvePayments(UseCase u, Payments? fromServer, bool serverSaid)
    {
        if (serverSaid) return fromServer is { Mode: "booking" or "products" } ? fromServer : null;
        var p = u.Payment;
        if (p is not { Mode: "booking" or "products" }) return null;
        return new Payments { Provider = null, Mode = p.Mode, Price = p.Price, Currency = p.Currency, Label = p.Label };
    }

    /// <summary>Live shopping, fundraising: a shop on the home and visit screens, orders on the host dashboard.</summary>
    public static bool SellsProducts(Payments? p) => p?.Mode == "products";
    /// <summary>Paid sessions, marketplace: a booking is paid before joining.</summary>
    public static bool SellsBookings(Payments? p) => p?.Mode == "booking";
    /// <summary>Test payments: nothing is charged, and every screen that takes a payment says so.</summary>
    public static bool IsTestPayments(Payments? p) => p?.Provider == "test";
    /// <summary>Quality review: "Observe silently" on the host's sessions.</summary>
    public static bool HasObserver(UseCase u) => u.Observer == true;
    /// <summary>White-label: no Meet Hour credit line in the app.</summary>
    public static bool IsWhiteLabel(UseCase u) => u.WhiteLabel == true;

    /// <summary>The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it).</summary>
    public static string? PlanBadge(UseCase u) => u.Plan == "webinar" ? PlanCopyOf(u).Webinar : null;

    // ---- Money -------------------------------------------------------------------------------------------------------

    // Currencies without minor units, or with three (Stripe's lists): amounts arrive in the smallest unit.
    static readonly HashSet<string> ZeroDecimal = ["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"];
    static readonly HashSet<string> ThreeDecimal = ["BHD", "JOD", "KWD", "OMR", "TND"];

    // How en-US writes the common currencies; any other ISO code is written before the amount ("KWD 12.345").
    static readonly Dictionary<string, string> Symbols = new()
    {
        ["USD"] = "$", ["EUR"] = "€", ["GBP"] = "£", ["JPY"] = "¥", ["INR"] = "₹", ["CAD"] = "CA$", ["AUD"] = "A$",
        ["NZD"] = "NZ$", ["CNY"] = "CN¥", ["KRW"] = "₩", ["BRL"] = "R$", ["MXN"] = "MX$", ["HKD"] = "HK$", ["ILS"] = "₪",
        ["VND"] = "₫", ["PHP"] = "₱", ["TWD"] = "NT$", ["XAF"] = "FCFA",
    };

    [GeneratedRegex("^[A-Z]{3}$")]
    private static partial Regex IsoCode();

    public static int MinorDigits(string? currency)
    {
        var c = (currency ?? "").ToUpperInvariant();
        return ZeroDecimal.Contains(c) ? 0 : ThreeDecimal.Contains(c) ? 3 : 2;
    }

    /// <summary>2500, "usd" → "$25.00".</summary>
    public static string FormatMoney(int amount, string? currency)
    {
        var code = string.IsNullOrWhiteSpace(currency) ? "USD" : currency!.ToUpperInvariant();
        var digits = MinorDigits(code);
        var value = amount / Math.Pow(10, digits);
        var number = value.ToString($"N{digits}", CultureInfo.GetCultureInfo("en-US"));
        if (Symbols.TryGetValue(code, out var symbol)) return $"{symbol}{number}";
        return IsoCode().IsMatch(code) ? $"{code} {number}" : $"{value.ToString($"F{digits}", CultureInfo.InvariantCulture)} {code}";
    }

    // ---- Paid bookings ---------------------------------------------------------------------------------------------

    public static bool NeedsPayment(Booking? b) => b?.PaymentStatus == "unpaid";
    public static bool IsPaid(Booking? b) => b?.PaymentStatus == "paid";

    /// <summary>What the booking costs: its own amount, else the use case price from the kit server.</summary>
    public static Price? BookingPrice(Booking b, Payments? p)
    {
        if (b.Amount is > 0) return new Price(b.Amount.Value, !string.IsNullOrEmpty(b.Currency) ? b.Currency! : p?.Currency ?? "USD");
        if (p?.Price is > 0) return new Price(p.Price.Value, p.Currency ?? "USD");
        return null;
    }

    /// <summary>"Pay $25.00" from copy.pay.button ("Pay {amount}").</summary>
    public static string PayLabel(PayCopy copy, Price? price)
    {
        var amount = price != null ? FormatMoney(price.Amount, price.Currency) : "";
        return copy.Button.Replace("{amount}", amount).TrimEnd();
    }

    static bool HttpUrl(string? u) =>
        u != null && (u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || u.StartsWith("https://", StringComparison.OrdinalIgnoreCase));

    /// <summary>POST /bookings/{id}/pay → paid at once (test payments, or already paid), Stripe Checkout to open, or still unpaid.</summary>
    public static Outcome<Booking> PayOutcome(PayAnswer r)
    {
        if (r.Booking.PaymentStatus is "paid" or "none") return new(OutcomeKind.Paid, r.Booking);
        if (HttpUrl(r.CheckoutUrl)) return new(OutcomeKind.Checkout, r.Booking, r.CheckoutUrl);
        return new(OutcomeKind.Pending, r.Booking);
    }

    // ---- Shop ------------------------------------------------------------------------------------------------------

    public const int MaxQuantity = 10;
    public static int ClampQuantity(double n) => double.IsNaN(n) ? 1 : (int)Math.Max(1, Math.Min(MaxQuantity, Math.Floor(n)));
    public static int OrderTotal(int price, int quantity) => price * ClampQuantity(quantity);

    /// <summary>POST /orders → paid at once (test payments), Stripe Checkout to open, or unpaid.</summary>
    public static Outcome<Order> OrderOutcome(OrderPlaced r)
    {
        if (r.Order.Status == "paid") return new(OutcomeKind.Paid, r.Order);
        if (HttpUrl(r.CheckoutUrl)) return new(OutcomeKind.Checkout, r.Order, r.CheckoutUrl);
        return new(OutcomeKind.Pending, r.Order);
    }

    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]+$")]
    public static partial Regex Email();

    /// <summary>The buyer's details as the kit API checks them: "" when fine, else what to fix.</summary>
    public static string BuyerProblem(string name, string email)
    {
        if (string.IsNullOrWhiteSpace(name)) return "Please enter your name.";
        if (name.Trim().Length > 60) return "Please use a shorter name (60 characters at most).";
        if (!Email().IsMatch((email ?? "").Trim())) return "Please enter a valid e-mail address.";
        return "";
    }

    /// <summary>Name and e-mail to start the order form with: the booking's, when there is one.</summary>
    public static (string Name, string Email) BuyerPrefill(string? name, string? email) => ((name ?? "").Trim(), (email ?? "").Trim());

    /// <summary>The saved orders that may still change (unpaid), the ones to ask the kit server about again.</summary>
    public static List<T> OrdersToRefresh<T>(IEnumerable<T> orders, Func<T, string> status) => orders.Where(o => status(o) != "paid").ToList();
}
