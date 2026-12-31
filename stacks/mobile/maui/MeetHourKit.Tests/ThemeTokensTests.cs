// Theme tokens: the same colour maths as the web kit and the React Native app, and every text readable in light and
// dark for all 22 dashboard themes.
using MeetHourKit.Kit;
using static MeetHourKit.Kit.ThemeTokens;

namespace MeetHourKit.Tests;

public class ThemeTokensTests
{
    [Fact]
    public void Reads_and_writes_hex_colours()
    {
        Assert.Equal((15, 118, 110), HexToRgb("#0f766e"));
        Assert.Equal((255, 255, 255), HexToRgb("#fff"));
        Assert.Equal((0, 0, 0), HexToRgb("nope"));
        Assert.Equal("#0f766e", RgbToHex(15, 118, 110));
        Assert.Equal("#ff0080", RgbToHex(300, -4, 127.6));
    }

    [Fact]
    public void Mixes_and_measures_contrast_like_WCAG()
    {
        Assert.Equal("#808080", Mix("#000000", "#ffffff", 0.5));
        Assert.Equal(21, Contrast("#000000", "#ffffff"), 1);
        Assert.Equal(1, Contrast("#777777", "#777777"), 5);
    }

    [Fact]
    public void Darkens_until_text_is_readable_lightens_until_it_stands_out_on_dark()
    {
        Assert.True(Contrast(ReadableOn("#fde047", "#ffffff"), "#ffffff") >= 4.5);
        Assert.True(Contrast(LiftOn("#1e3a8a", "#0b1020"), "#0b1020") >= 4.5);
    }

    [Fact]
    public void Matches_the_react_native_tokens_for_the_clinic_palette()
    {
        // Values from the React Native app's tokens() for the same colours (src/theme.ts).
        var theme = new Theme { Colors = new ThemeColors { Primary = "#000000", PrimaryHover = "#000000", Dark = "#000000", Accent = "#ffffff" } };
        var t = For(theme);
        Assert.Equal("#000000", t.Light.Primary);
        Assert.Equal("#f0f0f0", t.Light.Surface);
        Assert.Equal("#000000", t.Dark.Bg);
        Assert.Equal("#141414", t.Dark.Card);
        Assert.Equal("#ffffff", t.Light.Kicker);
    }

    public static IEnumerable<object[]> Themes() =>
        TestCatalog.Value.Themes.SelectMany(t => new[] { new object[] { t.Key, Scheme.Light }, [t.Key, Scheme.Dark] });

    static readonly (string What, Func<Tokens, string> Fg, Func<Tokens, string> Bg, double Ratio)[] Pairs =
    [
        ("button text", t => t.OnPrimary, t => t.Primary, 4.5),
        ("button text (pressed)", t => t.OnPrimary, t => t.PrimaryHover, 4.5),
        ("body text", t => t.Text, t => t.Bg, 7),
        ("body text on cards", t => t.Text, t => t.Card, 7),
        ("muted text", t => t.Muted, t => t.Bg, 4.5),
        ("muted text on cards", t => t.Muted, t => t.Card, 4.5),
        ("muted text on the surface band", t => t.Muted, t => t.Surface, 4.5),
        ("links", t => t.Link, t => t.Card, 4.5),
        ("links on soft tints (icons)", t => t.Link, t => t.PrimarySoft, 3),
        ("band text", t => t.BandText, t => t.BandBg, 4.5),
        ("band muted text", t => t.BandMuted, t => t.BandBg, 4.5),
        ("error text", t => t.DangerText, t => t.DangerSurface, 4.5),
        ("waiting badge", t => t.WaitText, t => t.WaitBg, 4.5),
        ("live badge", t => t.LiveText, t => t.LiveBg, 4.5),
    ];

    [Theory]
    [MemberData(nameof(Themes))]
    public void Keeps_every_text_readable(string key, Scheme scheme)
    {
        var tk = For(TestCatalog.Value.Themes.Single(t => t.Key == key)).For(scheme);
        foreach (var (what, fg, bg, ratio) in Pairs)
        {
            var value = Contrast(fg(tk), bg(tk));
            Assert.True(value >= ratio, $"{key} {scheme}: {what} {fg(tk)} on {bg(tk)} is {value:F2}:1, needs {ratio}:1");
        }
    }

    [Fact]
    public void Has_the_22_themes_dark_mode_has_a_dark_background_and_the_same_buttons()
    {
        Assert.Equal(22, TestCatalog.Value.Themes.Count);
        foreach (var t in TestCatalog.Value.Themes)
        {
            var set = For(t);
            Assert.Equal("#ffffff", set.Light.Bg);
            Assert.True(Contrast(set.Dark.Bg, "#000000") < 2.5);
            Assert.Equal(set.Light.Primary, set.Dark.Primary);
            Assert.Equal(26, set.Light.All().Count);
        }
    }

    [Fact]
    public void Gives_the_banner_a_readable_fallback_gradient()
    {
        foreach (var t in TestCatalog.Value.Themes)
        {
            var (from, _, to) = HeroGradient(t);
            Assert.True(Contrast("#ffffff", from) >= 7);
            Assert.True(Contrast("#ffffff", to) >= 4.5);
        }
    }
}
