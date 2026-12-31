// Stripe Checkout for paid bookings and orders (contract/kit-api.md "Payments"), with plain HTTPS: no Stripe SDK needed.
// The kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work). Without a key the kit uses test payments and
// never calls Stripe. Webhooks: STRIPE_WEBHOOK_SECRET checks the Stripe-Signature header.
using System.Globalization;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace MeetHourKit;

public sealed record CheckoutInput(string Name, int Amount, string Currency, int Quantity, string? Email, string Reference,
    IReadOnlyDictionary<string, string> Metadata, string SuccessUrl, string CancelUrl);

public sealed class StripeClient(KitEnv env, IHttpClientFactory http)
{
    public const string HttpClientName = "stripe";

    private async Task<JsonObject> Call(HttpMethod method, string path, IEnumerable<KeyValuePair<string, string>>? form = null)
    {
        using var request = new HttpRequestMessage(method, $"{env.StripeApiBase}/v1/{path}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", env.StripeSecretKey);
        request.Headers.UserAgent.ParseAdd("meethour-starter-kit-aspnet-core/1.1");
        if (form is not null) request.Content = new FormUrlEncodedContent(form);
        int status;
        string text;
        try
        {
            using var response = await http.CreateClient(HttpClientName).SendAsync(request);
            status = (int)response.StatusCode;
            text = await response.Content.ReadAsStringAsync();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            throw new StripeError("Stripe could not be reached. Check the internet connection.");
        }
        var json = JsonX.ParseObject(text);
        if (status is < 200 or > 299 || json is null)
        {
            var message = json.Obj("error").StrOrNull("message") is { Length: > 0 } m ? m : $"Stripe answered HTTP {status}";
            throw new StripeError(message);
        }
        return json;
    }

    /** A Checkout Session (mode payment) for one line item: answers its id and the URL to send the buyer to. */
    public async Task<(string Id, string Url)> CreateCheckout(CheckoutInput o)
    {
        var quantity = Math.Max(1, o.Quantity);
        var form = new List<KeyValuePair<string, string>>
        {
            new("mode", "payment"),
            new("line_items[0][price_data][currency]", o.Currency.ToLowerInvariant()),
            new("line_items[0][price_data][unit_amount]", ((int)Math.Round((double)o.Amount / quantity, MidpointRounding.AwayFromZero)).ToString(CultureInfo.InvariantCulture)),
            new("line_items[0][price_data][product_data][name]", o.Name),
            new("line_items[0][quantity]", quantity.ToString(CultureInfo.InvariantCulture)),
            new("client_reference_id", o.Reference),
            new("success_url", o.SuccessUrl),
            new("cancel_url", o.CancelUrl),
        };
        if (!string.IsNullOrEmpty(o.Email)) form.Add(new("customer_email", o.Email));
        foreach (var (k, v) in o.Metadata) form.Add(new($"metadata[{k}]", v));
        var json = await Call(HttpMethod.Post, "checkout/sessions", form);
        return (json.Str("id"), json.Str("url"));
    }

    /** Has this Checkout Session been paid? (for local development without webhooks) */
    public async Task<bool> CheckoutPaid(string id) =>
        (await Call(HttpMethod.Get, $"checkout/sessions/{Uri.EscapeDataString(id)}")).Str("payment_status") == "paid";

    /** Stripe-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">, within the tolerance, in constant time. */
    public static bool VerifySignature(byte[] rawBody, string? header, string secret, long nowSec, int toleranceSec = 300)
    {
        if (string.IsNullOrEmpty(header) || secret.Length == 0) return false;
        var parts = header.Split(',').Select(p => p.Trim().Split('=', 2)).ToList();
        var tText = parts.FirstOrDefault(p => p[0] == "t") is { Length: 2 } tp ? tp[1] : null;
        var v1 = parts.Where(p => p[0] == "v1").Select(p => p.Length > 1 ? p[1] : "").ToList();
        if (!long.TryParse(tText, NumberStyles.Integer, CultureInfo.InvariantCulture, out var t) || v1.Count == 0 || Math.Abs(nowSec - t) > toleranceSec) return false;
        var expected = Encoding.UTF8.GetBytes(Sign(rawBody, secret, t));
        return v1.Any(sig => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(sig.ToLowerInvariant()), expected));
    }

    public static string Sign(byte[] rawBody, string secret, long t)
    {
        var signed = Encoding.UTF8.GetBytes($"{t.ToString(CultureInfo.InvariantCulture)}.").Concat(rawBody).ToArray();
        return Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), signed)).ToLowerInvariant();
    }

    /** For tests and the README: the header Stripe would send for this body. */
    public static string SignatureHeader(byte[] rawBody, string secret, long t) => $"t={t.ToString(CultureInfo.InvariantCulture)},v1={Sign(rawBody, secret, t)}";
}
