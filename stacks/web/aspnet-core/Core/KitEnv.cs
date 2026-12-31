// The kit's settings (contract/kit-api.md › Environment), read from the configuration: environment variables (docker
// compose passes the kit folder's .env), or the kit folder's .env one level up when running without Docker (DotEnv).
// Empty values fall back to the defaults below.
namespace MeetHourKit;

public sealed class KitEnv(IConfiguration config)
{
    private string V(string key) => (config[key] ?? "").Trim();

    private static string Or(params string[] values) => values.FirstOrDefault(v => v.Length > 0) ?? "";

    // All four set: live mode (meetings on that Meet Hour account). Any empty: demo mode.
    public string ClientId => V("MEETHOUR_CLIENT_ID");
    public string ClientSecret => V("MEETHOUR_CLIENT_SECRET");
    public string Username => V("MEETHOUR_USERNAME");
    public string Password => V("MEETHOUR_PASSWORD");

    public string Mode => ClientId.Length > 0 && ClientSecret.Length > 0 && Username.Length > 0 && Password.Length > 0 ? "live" : "demo";
    public bool Demo => Mode == "demo";

    public string ApiKey => V("MEETHOUR_API_KEY");
    public string WebhookSecret => Or(V("MEETHOUR_WEBHOOK_SECRET"), Demo ? "demo-secret" : "");
    // Defaults from the Meet Hour .NET SDK's ApiConstants (https://api.meethour.io, meethour.io, v2.4.6).
    public string ApiBase => Or(V("MEETHOUR_API_BASE"), ApiConstants.BASE_URL).TrimEnd('/');
    public string Domain => Or(V("MEETHOUR_CONFERENCE_DOMAIN"), new Uri(ApiConstants.CONFERENCE_URL).Host);
    public string SdkRelease => Or(V("MEETHOUR_SDK_RELEASE"), ApiConstants.API_RELEASE);
    public string DemoUrl => Or(V("MEETHOUR_DEMO_TOKEN_URL"), "https://api.meethour.io/api/v1.2/starter-kits/demo/token");

    /** Code the host types to open the host dashboard ("demo" in demo mode when empty; required in live mode). */
    public string HostCode => Or(V("HOST_ACCESS_CODE"), Demo ? "demo" : "");

    /** KIT_TIMEZONE when it is a known time zone, else UTC. Bookable times and the join window are in it. */
    public string Timezone => TimeZoneInfo.TryFindSystemTimeZoneById(Or(V("KIT_TIMEZONE"), "UTC"), out _) ? Or(V("KIT_TIMEZONE"), "UTC") : "UTC";
    public TimeZoneInfo Zone => TimeZoneInfo.TryFindSystemTimeZoneById(Timezone, out var tz) ? tz : TimeZoneInfo.Utc;

    public int JoinEarlyMinutes => int.TryParse(V("KIT_JOIN_EARLY_MINUTES"), out var m) ? m : 10;

    /** The kit's public address without the trailing slash; empty = the address of the request. */
    public string PublicUrl => V("KIT_PUBLIC_URL").TrimEnd('/');

    // kit.config.json overrides: any of the 22 themes (or "my-brand") and any use case of kit/catalog.json.
    public string Theme => V("KIT_THEME");
    public string UseCase => V("KIT_USE_CASE");
    public string AppName => V("KIT_APP_NAME");
    public string BrandName => V("KIT_BRAND_NAME");
    public string BrandPrimary => V("KIT_BRAND_PRIMARY");
    public string BrandAccent => V("KIT_BRAND_ACCENT");
    public string BrandLogoUrl => V("KIT_BRAND_LOGO_URL");

    // Payments: Stripe Checkout when STRIPE_SECRET_KEY is set, test payments when it is empty.
    public string StripeSecretKey => V("STRIPE_SECRET_KEY");
    public string StripeWebhookSecret => V("STRIPE_WEBHOOK_SECRET");
    public string StripeApiBase => Or(V("STRIPE_API_BASE"), "https://api.stripe.com").TrimEnd('/');
    public string Price => V("KIT_PRICE");
    public string Currency => V("KIT_CURRENCY");

    /** Where the JSON store lives (default: data/kit-store.json in the app folder). */
    public string StorePath => V("KIT_STORE_PATH");
}
