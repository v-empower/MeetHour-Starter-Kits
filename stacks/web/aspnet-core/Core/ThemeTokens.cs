// Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by Pages/Shared/_Layout.cshtml.
// The same colour maths as the other kit stacks (Next.js lib/theme.ts, the mobile apps), so web and mobile look alike.
using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace MeetHourKit;

public static partial class ThemeTokens
{
    public static int[] HexToRgb(string? hex)
    {
        var h = (hex ?? "");
        var hash = h.IndexOf('#');
        if (hash >= 0) h = h.Remove(hash, 1);
        h = h.Trim();
        if (h.Length == 3) h = string.Concat(h.Select(c => $"{c}{c}"));
        // Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
        var digits = LeadingHex().Match(h.Length > 6 ? h[..6] : h);
        if (!digits.Success) return [0, 0, 0];
        var n = int.Parse(digits.Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    [GeneratedRegex("^[0-9a-f]+", RegexOptions.IgnoreCase)]
    private static partial Regex LeadingHex();

    public static string RgbToHex(IEnumerable<double> rgb) =>
        "#" + string.Concat(rgb.Select(v => ((int)Math.Max(0, Math.Min(255, Math.Floor(v + 0.5)))).ToString("x2", CultureInfo.InvariantCulture)));

    /** Mix colour a with b; amount 0 = a, 1 = b. */
    public static string Mix(string a, string b, double amount)
    {
        var x = HexToRgb(a);
        var y = HexToRgb(b);
        return RgbToHex(Enumerable.Range(0, 3).Select(i => x[i] + (y[i] - x[i]) * amount));
    }

    /** WCAG relative luminance. */
    public static double Luminance(string hex)
    {
        var c = HexToRgb(hex).Select(v =>
        {
            var s = v / 255.0;
            return s <= 0.03928 ? s / 12.92 : Math.Pow((s + 0.055) / 1.055, 2.4);
        }).ToArray();
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }

    public static double Contrast(string a, string b)
    {
        var l1 = Luminance(a);
        var l2 = Luminance(b);
        return (Math.Max(l1, l2) + 0.05) / (Math.Min(l1, l2) + 0.05);
    }

    /** Darken (towards black) until text on the colour reaches the contrast ratio. */
    public static string ReadableOn(string color, string text, double ratio = 4.5)
    {
        var c = color;
        for (var i = 0; i < 20 && Contrast(c, text) < ratio; i++) c = Mix(c, "#000000", 0.08);
        return c;
    }

    /** A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element). */
    public static string Safe(string? color) => SafeHex().IsMatch(color ?? "") ? color! : RgbToHex(HexToRgb(color).Select(v => (double)v));

    [GeneratedRegex("^#[0-9a-f]{3,8}$", RegexOptions.IgnoreCase)]
    private static partial Regex SafeHex();

    public static (Dictionary<string, string> Light, Dictionary<string, string> Dark) Tokens(JsonObject theme)
    {
        var colors = theme.Obj("colors");
        var primary = colors.Str("primary");
        var dark = colors.Str("dark");
        const string onPrimary = "#ffffff";
        var light = new Dictionary<string, string>
        {
            ["--primary"] = ReadableOn(primary, onPrimary, 4.5),
            ["--primary-hover"] = ReadableOn(colors.Str("primary_hover"), onPrimary, 4.5),
            ["--on-primary"] = onPrimary,
            ["--accent"] = Safe(colors.Str("accent")),
            ["--brand-dark"] = Safe(dark),
            ["--link"] = ReadableOn(primary, "#ffffff", 4.5),
            ["--bg"] = "#ffffff",
            ["--surface"] = Mix(primary, "#ffffff", 0.94),
            ["--card"] = "#ffffff",
            ["--text"] = "#0f172a",
            ["--muted"] = "#475569",
            ["--border"] = Mix(primary, "#e2e8f0", 0.8),
            ["--band-bg"] = ReadableOn(dark, "#ffffff", 7),
            ["--band-text"] = "#ffffff",
            ["--band-muted"] = Mix(primary, "#ffffff", 0.82),
        };
        var darkBg = Mix(dark, "#000000", 0.55);
        var darkTokens = new Dictionary<string, string>(light)
        {
            ["--link"] = Mix(primary, "#ffffff", 0.45),
            ["--bg"] = darkBg,
            ["--surface"] = Mix(darkBg, "#ffffff", 0.05),
            ["--card"] = Mix(darkBg, "#ffffff", 0.08),
            ["--text"] = "#e5e7eb",
            ["--muted"] = "#a3adbb",
            ["--border"] = Mix(darkBg, "#ffffff", 0.16),
            ["--band-bg"] = Mix(darkBg, "#ffffff", 0.04),
            ["--band-muted"] = "#cbd5e1",
        };
        return (light, darkTokens);
    }

    public static string CssVars(IEnumerable<KeyValuePair<string, string>> tokens) => string.Join(";", tokens.Select(t => $"{t.Key}:{t.Value}"));

    /** The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme on <html>) over both. */
    public static string Css(JsonObject theme)
    {
        var (light, dark) = Tokens(theme);
        var l = CssVars(light);
        var d = CssVars(dark);
        return $":root{{{l};color-scheme:light}}\n"
            + $"@media (prefers-color-scheme: dark){{:root:not([data-scheme=\"light\"]){{{d};color-scheme:dark}}}}\n"
            + $":root[data-scheme=\"dark\"]{{{d};color-scheme:dark}}";
    }
}
