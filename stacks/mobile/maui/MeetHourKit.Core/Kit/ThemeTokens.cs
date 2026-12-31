// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the React Native app (src/theme.ts), so the app and the web pages look alike. The app puts them into its resources
// (Services/ThemeResources.cs) and every style reads them from there.
using System.Globalization;

namespace MeetHourKit.Kit;

public enum Scheme { Light, Dark }

public sealed record Tokens
{
    // The web kit's CSS variables (--primary, --on-primary ...).
    public required string Primary { get; init; }
    public required string PrimaryHover { get; init; }
    public required string OnPrimary { get; init; }
    public required string Accent { get; init; }
    public required string BrandDark { get; init; }
    public required string Link { get; init; }
    public required string Bg { get; init; }
    public required string Surface { get; init; }
    public required string Card { get; init; }
    public required string Text { get; init; }
    public required string Muted { get; init; }
    public required string Border { get; init; }
    public required string BandBg { get; init; }
    public required string BandText { get; init; }
    public required string BandMuted { get; init; }
    // What the web kit writes inline with color-mix(): soft tints, the hero kicker, alert and badge colours.
    public required string PrimarySoft { get; init; }
    public required string Kicker { get; init; }
    public required string Danger { get; init; }
    public required string DangerSurface { get; init; }
    public required string DangerText { get; init; }
    public required string WaitBg { get; init; }
    public required string WaitText { get; init; }
    public required string WaitBorder { get; init; }
    public required string LiveBg { get; init; }
    public required string LiveText { get; init; }
    public required string LiveBorder { get; init; }

    /// <summary>Every token by name (the resource keys the app's styles use).</summary>
    public IReadOnlyDictionary<string, string> All() => new Dictionary<string, string>
    {
        [nameof(Primary)] = Primary, [nameof(PrimaryHover)] = PrimaryHover, [nameof(OnPrimary)] = OnPrimary,
        [nameof(Accent)] = Accent, [nameof(BrandDark)] = BrandDark, [nameof(Link)] = Link, [nameof(Bg)] = Bg,
        [nameof(Surface)] = Surface, [nameof(Card)] = Card, [nameof(Text)] = Text, [nameof(Muted)] = Muted,
        [nameof(Border)] = Border, [nameof(BandBg)] = BandBg, [nameof(BandText)] = BandText, [nameof(BandMuted)] = BandMuted,
        [nameof(PrimarySoft)] = PrimarySoft, [nameof(Kicker)] = Kicker, [nameof(Danger)] = Danger,
        [nameof(DangerSurface)] = DangerSurface, [nameof(DangerText)] = DangerText, [nameof(WaitBg)] = WaitBg,
        [nameof(WaitText)] = WaitText, [nameof(WaitBorder)] = WaitBorder, [nameof(LiveBg)] = LiveBg,
        [nameof(LiveText)] = LiveText, [nameof(LiveBorder)] = LiveBorder,
    };
}

public sealed record ThemeTokenSet(Tokens Light, Tokens Dark)
{
    public Tokens For(Scheme scheme) => scheme == Scheme.Dark ? Dark : Light;
}

public static class ThemeTokens
{
    public static (int R, int G, int B) HexToRgb(string? hex)
    {
        var h = (hex ?? "").Replace("#", "").Trim();
        if (h.Length == 3) h = string.Concat(h.Select(c => $"{c}{c}"));
        if (h.Length < 6 || !int.TryParse(h[..6], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var n)) return (0, 0, 0);
        return ((n >> 16) & 255, (n >> 8) & 255, n & 255);
    }

    static int Clamp(double v) => (int)Math.Max(0, Math.Min(255, Math.Round(v, MidpointRounding.AwayFromZero)));

    public static string RgbToHex(double r, double g, double b) =>
        $"#{Clamp(r):x2}{Clamp(g):x2}{Clamp(b):x2}";

    /// <summary>Mix colour a with b; amount 0 = a, 1 = b.</summary>
    public static string Mix(string a, string b, double amount)
    {
        var x = HexToRgb(a);
        var y = HexToRgb(b);
        return RgbToHex(x.R + (y.R - x.R) * amount, x.G + (y.G - x.G) * amount, x.B + (y.B - x.B) * amount);
    }

    /// <summary>WCAG relative luminance.</summary>
    public static double Luminance(string hex)
    {
        var (r, g, b) = HexToRgb(hex);
        static double C(int v)
        {
            var s = v / 255.0;
            return s <= 0.03928 ? s / 12.92 : Math.Pow((s + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * C(r) + 0.7152 * C(g) + 0.0722 * C(b);
    }

    public static double Contrast(string a, string b)
    {
        var l1 = Luminance(a);
        var l2 = Luminance(b);
        return (Math.Max(l1, l2) + 0.05) / (Math.Min(l1, l2) + 0.05);
    }

    /// <summary>Darken (towards black) until text on the colour reaches the contrast ratio.</summary>
    public static string ReadableOn(string color, string text, double ratio = 4.5)
    {
        var c = color;
        for (var i = 0; i < 20 && Contrast(c, text) < ratio; i++) c = Mix(c, "#000000", 0.08);
        return c;
    }

    /// <summary>Lighten (towards white) until the colour reaches the contrast ratio on a dark background.</summary>
    public static string LiftOn(string color, string background, double ratio = 4.5)
    {
        var c = color;
        for (var i = 0; i < 20 && Contrast(c, background) < ratio; i++) c = Mix(c, "#ffffff", 0.1);
        return c;
    }

    public static ThemeTokenSet For(Theme theme)
    {
        var colors = theme.Colors;
        var primary = colors.Primary;
        var hover = string.IsNullOrWhiteSpace(colors.PrimaryHover) ? primary : colors.PrimaryHover;
        var dark = colors.Dark;
        var accent = colors.Accent;
        const string onPrimary = "#ffffff";
        var button = ReadableOn(primary, onPrimary, 4.5);
        const string danger = "#dc2626";
        var light = new Tokens
        {
            Primary = button,
            PrimaryHover = ReadableOn(hover, onPrimary, 4.5),
            OnPrimary = onPrimary,
            Accent = accent,
            BrandDark = dark,
            Link = ReadableOn(primary, "#ffffff", 4.5),
            Bg = "#ffffff",
            Surface = Mix(primary, "#ffffff", 0.94),
            Card = "#ffffff",
            Text = "#0f172a",
            Muted = "#475569",
            Border = Mix(primary, "#e2e8f0", 0.8),
            BandBg = ReadableOn(dark, "#ffffff", 7),
            BandText = "#ffffff",
            BandMuted = Mix(primary, "#ffffff", 0.82),
            PrimarySoft = Mix("#ffffff", button, 0.12),
            Kicker = Mix("#ffffff", accent, 0.7),
            Danger = danger,
            DangerSurface = Mix("#ffffff", danger, 0.1),
            DangerText = "#991b1b",
            WaitBg = "#fef3c7", WaitText = "#78350f", WaitBorder = "#fcd34d",
            LiveBg = "#dcfce7", LiveText = "#14532d", LiveBorder = "#86efac",
        };
        var darkBg = Mix(dark, "#000000", 0.55);
        var darkCard = Mix(darkBg, "#ffffff", 0.08);
        var darkTokens = light with
        {
            // Same as the web; LiftOn only steps in for a palette whose light primary would be too dim on the dark card.
            Link = LiftOn(Mix(primary, "#ffffff", 0.45), darkCard, 4.5),
            Bg = darkBg,
            Surface = Mix(darkBg, "#ffffff", 0.05),
            Card = darkCard,
            Text = "#e5e7eb",
            Muted = "#a3adbb",
            Border = Mix(darkBg, "#ffffff", 0.16),
            BandBg = Mix(darkBg, "#ffffff", 0.04),
            BandMuted = "#cbd5e1",
            PrimarySoft = Mix(darkCard, button, 0.25),
            DangerSurface = Mix(darkCard, danger, 0.18),
            DangerText = "#fecaca",
        };
        return new ThemeTokenSet(light, darkTokens);
    }

    /// <summary>The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary.</summary>
    public static (string From, string Middle, string To) HeroGradient(Theme theme)
    {
        var c = theme.Colors;
        return (ReadableOn(c.Dark, "#ffffff", 7), Mix(c.Dark, c.Primary, 0.55), ReadableOn(c.Primary, "#ffffff", 4.5));
    }
}
