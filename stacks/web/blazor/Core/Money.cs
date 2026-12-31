// Amounts in minor units (cents) as text for the pages ("$32.00", "€18.00", "¥500", "12.00 CHF"): the shop's prices,
// the payment step, the Orders tab. The browser scripts format the amounts they show with Intl.NumberFormat.
using System.Globalization;

namespace MeetHourKit;

public static class Money
{
    /** Currencies without minor units (Stripe's zero-decimal currencies). */
    private static readonly HashSet<string> ZeroDecimal = ["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"];

    private static readonly Dictionary<string, string> Symbols = new()
    {
        ["USD"] = "$", ["EUR"] = "€", ["GBP"] = "£", ["INR"] = "₹", ["JPY"] = "¥", ["AUD"] = "A$", ["CAD"] = "CA$", ["NZD"] = "NZ$",
        ["SGD"] = "S$", ["HKD"] = "HK$", ["BRL"] = "R$", ["MXN"] = "MX$",
    };

    public static string Format(int amount, string? currency)
    {
        var c = (currency ?? "USD").ToUpperInvariant();
        var zero = ZeroDecimal.Contains(c);
        var n = zero ? amount.ToString("N0", CultureInfo.InvariantCulture) : (amount / 100m).ToString("N2", CultureInfo.InvariantCulture);
        return Symbols.TryGetValue(c, out var symbol) ? symbol + n : $"{n} {c}";
    }
}
