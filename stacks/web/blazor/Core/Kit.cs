// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts).
using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace MeetHourKit;

public sealed partial class Kit(KitEnv env, string catalogPath, string configPath)
{
    private JsonObject? catalog;
    private JsonObject? config;

    /** kit/catalog.json. The objects it hands out are shared: copy (Clone) before changing one. */
    public JsonObject Catalog => catalog ??= LoadCatalog();

    /** kit.config.json: theme, useCase, appName, brand (my-brand kits), products, conference (Studio choices). */
    public JsonObject Config => config ??= File.Exists(configPath) ? JsonX.ParseObject(File.ReadAllText(configPath)) ?? new JsonObject() : new JsonObject();

    /** Read the files again (tests, or after kit.config.json changed). */
    public void Reload() => catalog = config = null;

    private JsonObject LoadCatalog()
    {
        if (!File.Exists(catalogPath))
        {
            throw new FileNotFoundException($"The theme catalog is missing ({catalogPath}). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack blazor");
        }
        return JsonX.ParseObject(File.ReadAllText(catalogPath)) ?? throw new InvalidDataException($"{catalogPath} is not a JSON object.");
    }

    private static string Or(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";

    /** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
    public JsonObject Theme()
    {
        var themes = Catalog.Arr("themes") ?? new JsonArray();
        JsonObject? Find(string key) => themes.OfType<JsonObject>().FirstOrDefault(t => t.Str("key") == key);
        var key = Or(env.Theme, Config.Str("theme"), "clinic");
        if (key == "my-brand") return BrandTheme(Find("corporate") ?? (JsonObject)themes[0]!);
        return Find(key) ?? Find("clinic")!;
    }

    /**
     * "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
     * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets all
     * the colours: primary_hover is the same colour and dark is it 55% of the way to black.
     */
    private JsonObject BrandTheme(JsonObject baseTheme)
    {
        var brand = Config.Obj("brand") ?? new JsonObject();
        var brandColors = brand.Obj("colors");
        var envPrimary = Hex(env.BrandPrimary);
        var accent = Hex(env.BrandAccent) ?? brandColors.StrOrNull("accent") ?? baseTheme.Obj("colors").Str("accent");
        JsonObject colors;
        if (envPrimary is not null)
        {
            colors = new JsonObject { ["primary"] = envPrimary, ["primary_hover"] = envPrimary, ["dark"] = MixDark(envPrimary), ["accent"] = accent, ["on_primary"] = "#ffffff" };
        }
        else
        {
            colors = (baseTheme.Obj("colors") ?? new JsonObject()).Clone().Assign(brandColors);
            colors["accent"] = accent;
        }
        var theme = baseTheme.Clone().Assign(brand);
        theme["key"] = "my-brand";
        theme["name"] = Or(env.BrandName, brand.Str("name"), baseTheme.Str("name"));
        theme["colors"] = colors;
        theme["logo"] = env.BrandLogoUrl.StartsWith("https://", StringComparison.Ordinal) ? env.BrandLogoUrl : brand.Get("logo")?.DeepClone();
        var texts = (baseTheme.Obj("texts") ?? new JsonObject()).Clone();
        foreach (var (k, v) in brand.Obj("texts") ?? new JsonObject())
        {
            var empty = v is null || (v is JsonArray a && a.Count == 0) || (JsonX.IsString(v) && v.GetValue<string>().Length == 0);
            if (!empty) texts[k] = v!.DeepClone();
        }
        theme["texts"] = texts;
        return theme;
    }

    [GeneratedRegex("^#[0-9a-f]{6}$", RegexOptions.IgnoreCase)]
    private static partial Regex HexColor();

    /** #aabbcc (lower case), or null for anything else. */
    private static string? Hex(string value) => HexColor().IsMatch(value.Trim()) ? value.Trim().ToLowerInvariant() : null;

    /** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
    public static string MixDark(string hex)
    {
        var n = int.Parse(hex[1..7], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        int[] c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        return "#" + string.Concat(c.Select(v => ((int)Math.Floor(v * 0.45 + 0.5)).ToString("x2", CultureInfo.InvariantCulture)));
    }

    public JsonObject UseCase()
    {
        var useCases = Catalog.Obj("useCases") ?? new JsonObject();
        var key = Or(env.UseCase, Config.Str("useCase"), Theme().Str("defaultUseCase"), "telehealth");
        return useCases.Obj(key) ?? useCases.Obj("telehealth")!;
    }

    public string AppName()
    {
        var mine = Or(env.Theme, Config.Str("theme")) == "my-brand";
        return Or(env.AppName, Config.Str("appName"), mine ? Or(env.BrandName, Config.Obj("brand").Str("name")) : "", Theme().Str("name"));
    }

    /** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
    public Dictionary<string, string> Vars()
    {
        var u = UseCase();
        var session = u.Obj("session");
        return new()
        {
            ["noun"] = session.Str("noun"),
            ["nounPlural"] = session.Str("nounPlural"),
            ["host"] = u.Str("hostLabel").ToLowerInvariant(),
            ["guest"] = u.Str("guestLabel").ToLowerInvariant(),
        };
    }

    /** Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter. */
    public string Fill(string? text, IReadOnlyDictionary<string, string>? extra = null)
    {
        var vars = Vars();
        foreach (var (k, v) in extra ?? new Dictionary<string, string>()) vars[k] = v;
        return FillWith(text, vars);
    }

    [GeneratedRegex(@"\{([A-Za-z0-9_]+)\}")]
    private static partial Regex Placeholder();

    public static string FillWith(string? text, IReadOnlyDictionary<string, string> vars)
    {
        var filled = Placeholder().Replace(text ?? "", m => vars.TryGetValue(m.Groups[1].Value, out var v) ? v : m.Value);
        return filled.Length == 0 ? filled : char.ToUpperInvariant(filled[0]) + filled[1..];
    }

    /** Which session kind the use case's flow books. */
    public string SessionKind() => UseCase().Str("flow") switch
    {
        "queue" => "queue",
        "group" => "group",
        "webinar" => "webinar",
        _ => "slot",
    };

    /**
     * The products of a use case that sells (kit.config.json "products" replaces the catalog's list), in the API's shape
     * { id, name, description, price, currency, imageUrl }. Products without an id or a price are left out; a picture
     * must be https:// or a path on the kit.
     */
    public List<Product> Products()
    {
        var u = UseCase();
        if (u.Obj("payment").Str("mode") != "products") return [];
        var list = Config.Arr("products") ?? u.Arr("products") ?? new JsonArray();
        var products = new List<Product>();
        foreach (var p in list.OfType<JsonObject>())
        {
            var id = p.Str("id").Trim();
            var price = JsonX.Number(p.Get("price"));
            if (id.Length == 0 || double.IsNaN(price) || price < 1) continue;
            var currency = p.Str("currency").ToUpperInvariant();
            var image = p.Get("imageUrl") is not null ? p.Str("imageUrl") : p.Str("image");
            products.Add(new Product(
                Cut(id, 64), Cut(p.Str("name") is { Length: > 0 } n ? n : id, 120), Cut(p.Str("description"), 300), (int)Math.Floor(price),
                CurrencyCode().IsMatch(currency) ? currency : "USD",
                image.StartsWith("https://", StringComparison.Ordinal) || image.StartsWith('/') ? image : ""));
        }
        return products;
    }

    [GeneratedRegex("^[A-Z]{3}$")]
    private static partial Regex CurrencyCode();

    private static string Cut(string s, int n) => s.Length <= n ? s : s[..n];

    /** Paid bookings: a new booking is unpaid (with the price) until the guest pays. */
    public bool PaidBookings() => Payments() is { Mode: "booking", Price: > 0 };

    /**
     * What this use case takes payments for, and how: Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise test
     * payments (marked paid at once, nothing charged). null when the use case takes no payments.
     */
    public Payments? Payments()
    {
        var p = UseCase().Obj("payment");
        if (p is null) return null;
        var mode = p.Str("mode");
        var envPrice = double.TryParse(env.Price, NumberStyles.Float, CultureInfo.InvariantCulture, out var ep) ? ep : 0;
        int? price = mode == "booking" ? (envPrice > 0 ? (int)Math.Round(envPrice, MidpointRounding.AwayFromZero) : p.Int("price")) : null;
        var currency = Or(env.Currency, p.Str("currency"), Products().FirstOrDefault()?.Currency, "USD").ToUpperInvariant();
        return new Payments(env.StripeSecretKey.Length > 0 ? "stripe" : "test", mode, price, currency, p.StrOrNull("label"));
    }
}

/** GET /api/kit/config "payments": { provider, mode, price, currency, label }. */
public sealed record Payments(string Provider, string Mode, int? Price, string Currency, string? Label);

/** A product over the API: { id, name, description, price, currency, imageUrl } (price in minor units). */
public sealed record Product(string Id, string Name, string Description, int Price, string Currency, string ImageUrl);
