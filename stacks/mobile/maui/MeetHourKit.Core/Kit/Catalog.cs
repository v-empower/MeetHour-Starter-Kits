// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// bundled into the app. The kit server's GET /api/kit/config replaces them as soon as it answers, so the app always
// follows the backend's theme and use case (KIT_THEME / KIT_USE_CASE included).
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MeetHourKit.Kit;

public sealed class ThemeColors
{
    public string Primary { get; set; } = "#0f766e";
    [JsonPropertyName("primary_hover")] public string PrimaryHover { get; set; } = "";
    public string Dark { get; set; } = "#0b1f4d";
    public string Accent { get; set; } = "#f59e0b";
    [JsonPropertyName("on_primary")] public string? OnPrimary { get; set; }
}

public sealed class ThemeTexts
{
    public string Title { get; set; } = "";
    public string Text1 { get; set; } = "";
    public string Text2 { get; set; } = "";
    [JsonPropertyName("features_title")] public string FeaturesTitle { get; set; } = "";
    [JsonPropertyName("features_text")] public string FeaturesText { get; set; } = "";
    [JsonPropertyName("video_title")] public string VideoTitle { get; set; } = "";
    [JsonPropertyName("video_text")] public string VideoText { get; set; } = "";
    public List<List<string>> Features { get; set; } = [];
    public List<List<string>> Videofeatures { get; set; } = [];
}

public sealed class Theme
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Group { get; set; }
    public string Summary { get; set; } = "";
    public string Tagline { get; set; } = "";
    public string Icon { get; set; } = "video";
    public ThemeColors Colors { get; set; } = new();
    public string Photo { get; set; } = "";
    public string? PhotoUrl { get; set; }
    public string? DefaultUseCase { get; set; }
    public string? Logo { get; set; }
    public ThemeTexts Texts { get; set; } = new();
    public List<string> FeatureIcons { get; set; } = [];
    public List<string> VideoFeatureIcons { get; set; } = [];

    public Theme Clone() => JsonSerializer.Deserialize<Theme>(JsonSerializer.Serialize(this, KitJson.Options), KitJson.Options)!;
}

/// <summary>A block of texts ({ "title": "...", "tips": ["...", "..."] }): strings by key, plus the lists (waiting tips).</summary>
[JsonConverter(typeof(TextMapConverter))]
public sealed class TextMap
{
    public Dictionary<string, string> Values { get; } = new();
    public Dictionary<string, List<string>> Lists { get; } = new();

    /// <summary>The text for a key, or null when the catalog has none (or an empty one).</summary>
    public string? Get(string key) => Values.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v) ? v : null;

    public List<string> List(string key) => Lists.TryGetValue(key, out var v) ? v : [];

    public static TextMap Of(params (string Key, string Value)[] values)
    {
        var map = new TextMap();
        foreach (var (k, v) in values) map.Values[k] = v;
        return map;
    }
}

public sealed class TextMapConverter : JsonConverter<TextMap>
{
    public override TextMap Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var map = new TextMap();
        using var doc = JsonDocument.ParseValue(ref reader);
        if (doc.RootElement.ValueKind != JsonValueKind.Object) return map;
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            if (p.Value.ValueKind == JsonValueKind.String) map.Values[p.Name] = p.Value.GetString() ?? "";
            else if (p.Value.ValueKind == JsonValueKind.Array)
                map.Lists[p.Name] = p.Value.EnumerateArray().Where(e => e.ValueKind == JsonValueKind.String).Select(e => e.GetString() ?? "").ToList();
        }
        return map;
    }

    public override void Write(Utf8JsonWriter writer, TextMap value, JsonSerializerOptions options)
    {
        writer.WriteStartObject();
        foreach (var (k, v) in value.Values) writer.WriteString(k, v);
        foreach (var (k, list) in value.Lists)
        {
            writer.WriteStartArray(k);
            foreach (var s in list) writer.WriteStringValue(s);
            writer.WriteEndArray();
        }
        writer.WriteEndObject();
    }
}

public sealed class Copy
{
    public string Cta { get; set; } = "";
    public List<List<string>> Steps { get; set; } = [];
    public TextMap Book { get; set; } = new();
    public TextMap Waiting { get; set; } = new();
    public TextMap Visit { get; set; } = new();
    public TextMap Host { get; set; } = new();
    // 1.1 (use case features); older catalogs lack them, Features fills the gaps.
    public TextMap? Pay { get; set; }
    public TextMap? Shop { get; set; }
    public TextMap? Observer { get; set; }
    public TextMap? Plan { get; set; }
    /// <summary>Demo-mode texts: what a booking means without a Meet Hour account, "Scheduled on Meet Hour" in live mode.</summary>
    public TextMap? Demo { get; set; }
}

/// <summary>What a use case takes payments for (contract "Payments"). Amounts in minor units (cents).</summary>
public sealed class Payment
{
    public string Mode { get; set; } = "";
    public int? Price { get; set; }
    public string? Currency { get; set; }
    public string? Label { get; set; }
}

/// <summary>A product in the catalog (the API answers imageUrl instead of image).</summary>
public sealed class CatalogProduct
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public int Price { get; set; }
    public string Currency { get; set; } = "USD";
    public string? Image { get; set; }
}

public sealed class SessionInfo
{
    public string Noun { get; set; } = "session";
    public string NounPlural { get; set; } = "sessions";
    public int DurationMin { get; set; } = 30;
    public int Capacity { get; set; } = 1;
}

public sealed class ConferencePreset
{
    public List<string> Toolbar { get; set; } = [];
    public Dictionary<string, JsonElement> Ui { get; set; } = new();
    public Dictionary<string, JsonElement> Config { get; set; } = new();
    [JsonPropertyName("meeting_options")] public List<string> MeetingOptions { get; set; } = [];
}

public static class Flows
{
    public const string OneToOne = "one_to_one";
    public const string Queue = "queue";
    public const string Group = "group";
    public const string Webinar = "webinar";
}

public sealed class UseCase
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public string ShortName { get; set; } = "";
    public string Summary { get; set; } = "";
    public string? Status { get; set; }
    public string? Plan { get; set; }
    public string Flow { get; set; } = Flows.OneToOne;
    public string HostLabel { get; set; } = "Host";
    public string GuestLabel { get; set; } = "Guest";
    public List<string> Pages { get; set; } = [];
    public bool Admit { get; set; }
    public Copy Copy { get; set; } = new();
    public SessionInfo Session { get; set; } = new();
    public ConferencePreset? Conference { get; set; }
    // Use case features (contract/kit-api.md "Use case features").
    public Payment? Payment { get; set; }
    public List<CatalogProduct>? Products { get; set; }
    public bool? Observer { get; set; }
    public bool? WhiteLabel { get; set; }
}

public sealed class ToolbarButton
{
    public string Value { get; set; } = "";
    public string Label { get; set; } = "";
}

public sealed class CatalogConference
{
    public List<ToolbarButton> Toolbar { get; set; } = [];
}

public sealed class Catalog
{
    public string Version { get; set; } = "";
    public List<Theme> Themes { get; set; } = [];
    public Dictionary<string, UseCase> UseCases { get; set; } = new();
    public CatalogConference Conference { get; set; } = new();

    public static Catalog Parse(string json) => JsonSerializer.Deserialize<Catalog>(json, KitJson.Options) ?? new Catalog();
}

/// <summary>"My brand" kits: name, logo, texts and colours over the corporate theme (colours may be just primary and accent).</summary>
public sealed class Brand
{
    public string? Name { get; set; }
    public string? Logo { get; set; }
    public string? Photo { get; set; }
    public string? Summary { get; set; }
    public string? Tagline { get; set; }
    public Dictionary<string, string?>? Colors { get; set; }
    public Dictionary<string, JsonElement>? Texts { get; set; }
}

public sealed class KitConfig
{
    public string? Theme { get; set; }
    public string? UseCase { get; set; }
    public string? AppName { get; set; }
    /// <summary>The kit server for phones (your computer's address, or your deployed web app).</summary>
    public string? ApiUrl { get; set; }
    /// <summary>The web stack's port (written by the kit generator), used when apiUrl is empty.</summary>
    public int? ApiPort { get; set; }
    public Brand? Brand { get; set; }

    public static KitConfig Parse(string json) => JsonSerializer.Deserialize<KitConfig>(json, KitJson.Options) ?? new KitConfig();
}

public sealed record KitInfo(Theme Theme, UseCase UseCase, string AppName);

public static class KitJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };
}

public static class KitResolver
{
    /// <summary>The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.</summary>
    public static Theme ResolveTheme(Catalog catalog, KitConfig config)
    {
        var key = string.IsNullOrWhiteSpace(config.Theme) ? "clinic" : config.Theme!;
        if (key == "my-brand" && config.Brand is { } brand)
        {
            var baseTheme = (catalog.Themes.FirstOrDefault(t => t.Key == "corporate") ?? catalog.Themes[0]).Clone();
            baseTheme.Key = "my-brand";
            if (!string.IsNullOrWhiteSpace(brand.Name)) baseTheme.Name = brand.Name!;
            if (!string.IsNullOrWhiteSpace(brand.Logo)) baseTheme.Logo = brand.Logo;
            if (!string.IsNullOrWhiteSpace(brand.Photo)) baseTheme.Photo = brand.Photo!;
            if (!string.IsNullOrWhiteSpace(brand.Summary)) baseTheme.Summary = brand.Summary!;
            if (!string.IsNullOrWhiteSpace(brand.Tagline)) baseTheme.Tagline = brand.Tagline!;
            // Like the kit server: the brand's colours over the corporate palette (a brand may give only primary and accent).
            foreach (var (k, v) in brand.Colors ?? new())
            {
                if (string.IsNullOrWhiteSpace(v)) continue;
                switch (k)
                {
                    case "primary": baseTheme.Colors.Primary = v!; break;
                    case "primary_hover": baseTheme.Colors.PrimaryHover = v!; break;
                    case "dark": baseTheme.Colors.Dark = v!; break;
                    case "accent": baseTheme.Colors.Accent = v!; break;
                    case "on_primary": baseTheme.Colors.OnPrimary = v; break;
                }
            }
            foreach (var (k, v) in brand.Texts ?? new())
            {
                if (v.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(v.GetString())) continue;
                var s = v.GetString()!;
                switch (k)
                {
                    case "title": baseTheme.Texts.Title = s; break;
                    case "text1": baseTheme.Texts.Text1 = s; break;
                    case "text2": baseTheme.Texts.Text2 = s; break;
                    case "features_title": baseTheme.Texts.FeaturesTitle = s; break;
                    case "features_text": baseTheme.Texts.FeaturesText = s; break;
                    case "video_title": baseTheme.Texts.VideoTitle = s; break;
                    case "video_text": baseTheme.Texts.VideoText = s; break;
                }
            }
            return baseTheme;
        }
        return catalog.Themes.FirstOrDefault(t => t.Key == key)
            ?? catalog.Themes.FirstOrDefault(t => t.Key == "clinic")
            ?? catalog.Themes[0];
    }

    public static UseCase ResolveUseCase(Catalog catalog, KitConfig config, Theme theme)
    {
        var key = !string.IsNullOrWhiteSpace(config.UseCase) ? config.UseCase! : theme.DefaultUseCase ?? "telehealth";
        return catalog.UseCases.TryGetValue(key, out var u) ? u : catalog.UseCases["telehealth"];
    }

    public static string ResolveAppName(KitConfig config, Theme theme)
    {
        if (!string.IsNullOrWhiteSpace(config.AppName)) return config.AppName!;
        if (config.Theme == "my-brand" && !string.IsNullOrWhiteSpace(config.Brand?.Name)) return config.Brand!.Name!;
        return theme.Name;
    }

    public static KitInfo ResolveKit(Catalog catalog, KitConfig config)
    {
        var theme = ResolveTheme(catalog, config);
        return new KitInfo(theme, ResolveUseCase(catalog, config, theme), ResolveAppName(config, theme));
    }

    /// <summary>The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.</summary>
    public static Dictionary<string, string> Vars(UseCase u) => new()
    {
        ["noun"] = u.Session.Noun,
        ["nounPlural"] = u.Session.NounPlural,
        ["host"] = u.HostLabel.ToLowerInvariant(),
        ["guest"] = u.GuestLabel.ToLowerInvariant(),
    };

    /// <summary>A fill bound to a use case: fill("Book a {noun}") → "Book a visit".</summary>
    public static Func<string?, IReadOnlyDictionary<string, string>?, string> MakeFill(UseCase u)
    {
        var baseVars = Vars(u);
        return (text, extra) =>
        {
            var all = new Dictionary<string, string>(baseVars);
            if (extra != null) foreach (var (k, v) in extra) all[k] = v;
            return Fill.With(text, all);
        };
    }

    /// <summary>Where "Book" leads: the booking screen, or the host screen for kits without public booking.</summary>
    public static bool HasBooking(UseCase u) => u.Flow == Flows.Queue || u.Pages.Contains("book");

    /// <summary>The theme photo: served by the kit's web app (&lt;api&gt;/themes/&lt;key&gt;.jpg), or a full URL from a my-brand kit.</summary>
    public static string? PhotoUrl(Theme theme, string apiBase)
    {
        var photo = theme.Photo ?? "";
        if (photo.Length == 0) return null;
        if (photo.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || photo.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return photo;
        return $"{apiBase.TrimEnd('/')}/{photo.TrimStart('/')}";
    }

    /// <summary>
    /// The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or null when the answer is
    /// not a usable kit (an older or different server). The server's answer wins over the bundled copy.
    /// </summary>
    public static KitInfo? KitFromServer(Theme? theme, UseCase? useCase, string? appName)
    {
        if (theme == null || string.IsNullOrWhiteSpace(theme.Colors?.Primary) || theme.Texts == null || string.IsNullOrWhiteSpace(theme.Key)) return null;
        if (useCase == null || useCase.Copy == null || string.IsNullOrWhiteSpace(useCase.Flow) || useCase.Session == null) return null;
        var name = !string.IsNullOrWhiteSpace(appName) ? appName! : !string.IsNullOrWhiteSpace(theme.Name) ? theme.Name : "Meet Hour";
        return new KitInfo(theme, useCase, name);
    }
}
