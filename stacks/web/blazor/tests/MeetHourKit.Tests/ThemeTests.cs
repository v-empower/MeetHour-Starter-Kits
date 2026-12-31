using System.Text.Json;
using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** Themes, the colour maths (the same tokens as the Next.js kit) and my-brand kits. */
public sealed class ThemeTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    [Fact]
    public void Reads_all_22_dashboard_themes()
    {
        Assert.Equal(22, t.Kit.Catalog.Arr("themes")!.Count);
        Assert.Equal("clinic", t.Kit.Theme().Str("key"));
    }

    [Fact]
    public void Keeps_buttons_and_text_readable_in_every_theme_light_and_dark()
    {
        foreach (var theme in t.Kit.Catalog.Arr("themes")!.OfType<JsonObject>())
        {
            var (light, dark) = ThemeTokens.Tokens(theme);
            Assert.True(ThemeTokens.Contrast(light["--primary"], light["--on-primary"]) >= 4.5, theme.Str("key"));
            Assert.True(ThemeTokens.Contrast(light["--text"], light["--bg"]) >= 7, theme.Str("key"));
            Assert.True(ThemeTokens.Contrast(dark["--text"], dark["--bg"]) >= 7, theme.Str("key"));
            Assert.True(ThemeTokens.Contrast(light["--band-text"], light["--band-bg"]) >= 4.5, theme.Str("key"));
            Assert.True(ThemeTokens.Contrast(light["--link"], light["--bg"]) >= 4.5, theme.Str("key"));
        }
    }

    [Fact]
    public void Computes_the_same_tokens_as_the_nextjs_kit_for_all_22_themes()
    {
        // fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
        var expected = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, Dictionary<string, string>>>>(
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "theme-tokens.json")))!;
        foreach (var theme in t.Kit.Catalog.Arr("themes")!.OfType<JsonObject>())
        {
            var (light, dark) = ThemeTokens.Tokens(theme);
            Assert.Equal(expected[theme.Str("key")]["light"].ToList(), light.ToList());
            Assert.Equal(expected[theme.Str("key")]["dark"].ToList(), dark.ToList());
        }
    }

    [Fact]
    public void Colour_maths()
    {
        Assert.Equal(new[] { 255, 136, 0 }, ThemeTokens.HexToRgb("#f80"));
        Assert.Equal(new[] { 0, 0, 0 }, ThemeTokens.HexToRgb("nothing"));
        Assert.Equal("#808080", ThemeTokens.Mix("#000000", "#ffffff", 0.5));
        Assert.Equal(21.0, ThemeTokens.Contrast("#000000", "#ffffff"), 3);
        Assert.True(ThemeTokens.Contrast(ThemeTokens.ReadableOn("#ffcc00", "#ffffff"), "#ffffff") >= 4.5);
        Assert.Equal("#000000", ThemeTokens.Safe("red;}</style>"));
    }

    [Fact]
    public void Kit_theme_overrides_kit_config_and_unknown_keys_fall_back_to_clinic()
    {
        t.Theme("legal");
        Assert.Equal("legal", t.Kit.Theme().Str("key"));
        t.Theme("no-such-theme");
        Assert.Equal("clinic", t.Kit.Theme().Str("key"));
    }

    [Fact]
    public void Use_case_comes_from_kit_use_case_then_kit_config_then_the_theme_default()
    {
        t.WriteKitConfig(new { theme = "education" });
        Assert.Equal("classroom", t.Kit.UseCase().Str("key"));
        t.WriteKitConfig(new { theme = "education", useCase = "webinar" });
        Assert.Equal("webinar", t.Kit.UseCase().Str("key"));
        t.UseCase("booking");
        Assert.Equal("booking", t.Kit.UseCase().Str("key"));
        t.UseCase("not-a-use-case");
        Assert.Equal("telehealth", t.Kit.UseCase().Str("key"));
    }

    [Fact]
    public void My_brand_from_the_environment_over_the_corporate_theme()
    {
        t.Theme("my-brand");
        t.Set("KIT_BRAND_NAME", "Bright Dental");
        t.Set("KIT_BRAND_PRIMARY", " #0EA5E9 ");
        t.Set("KIT_BRAND_ACCENT", "#f59e0b");
        t.Set("KIT_BRAND_LOGO_URL", "https://example.com/bright.svg");
        var corporate = t.Kit.Catalog.Arr("themes")!.OfType<JsonObject>().First(x => x.Str("key") == "corporate");
        var theme = t.Kit.Theme();
        Assert.Equal("my-brand", theme.Str("key"));
        Assert.Equal("Bright Dental", theme.Str("name"));
        Assert.Equal("Bright Dental", t.Kit.AppName());
        // dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69
        Assert.Equal("""{"primary":"#0ea5e9","primary_hover":"#0ea5e9","dark":"#064a69","accent":"#f59e0b","on_primary":"#ffffff"}""", theme.Obj("colors")!.ToJsonString());
        Assert.Equal("https://example.com/bright.svg", theme.Str("logo"));
        Assert.True(JsonNode.DeepEquals(corporate.Obj("texts"), theme.Obj("texts")));
        Assert.Equal(corporate.Str("photo"), theme.Str("photo"));
        Assert.True(ThemeTokens.Contrast(ThemeTokens.Tokens(theme).Light["--primary"], "#ffffff") >= 4.5);
    }

    [Fact]
    public void My_brand_env_wins_over_kit_config_brand_which_wins_over_corporate()
    {
        t.WriteKitConfig(new
        {
            theme = "my-brand", useCase = "telehealth",
            brand = new { name = "Config Co", logo = "https://example.com/config.png", colors = new { primary = "#111827", accent = "#22c55e", dark = "#030712" }, texts = new { text1 = "From the config", text2 = "" } },
        });
        var corporate = t.Kit.Catalog.Arr("themes")!.OfType<JsonObject>().First(x => x.Str("key") == "corporate");
        var theme = t.Kit.Theme();
        Assert.Equal("Config Co", theme.Str("name"));
        Assert.Equal(new[] { "#111827", "#22c55e", "#030712" }, new[] { theme.Obj("colors").Str("primary"), theme.Obj("colors").Str("accent"), theme.Obj("colors").Str("dark") });
        Assert.Equal(corporate.Obj("colors").Str("primary_hover"), theme.Obj("colors").Str("primary_hover"));
        Assert.Equal("From the config", theme.Obj("texts").Str("text1"));
        Assert.Equal(corporate.Obj("texts").Str("text2"), theme.Obj("texts").Str("text2"));

        // Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
        t.Set("KIT_BRAND_PRIMARY", "#abc");
        t.Set("KIT_BRAND_ACCENT", "#7c3aed");
        t.Set("KIT_BRAND_LOGO_URL", "http://insecure.example.com/l.png");
        theme = t.Kit.Theme();
        Assert.Equal("Config Co", theme.Str("name"));
        Assert.Equal("#111827", theme.Obj("colors").Str("primary"));
        Assert.Equal("#7c3aed", theme.Obj("colors").Str("accent"));
        Assert.Equal("https://example.com/config.png", theme.Str("logo"));

        // A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
        t.Set("KIT_BRAND_PRIMARY", "#7C3AED");
        t.Set("KIT_BRAND_ACCENT", "not-a-colour");
        theme = t.Kit.Theme();
        Assert.Equal("""{"primary":"#7c3aed","primary_hover":"#7c3aed","dark":"#381a6b","accent":"#22c55e","on_primary":"#ffffff"}""", theme.Obj("colors")!.ToJsonString());
        Assert.Equal("Config Co", t.Kit.AppName());
        t.Set("KIT_BRAND_NAME", "Env Co");
        Assert.Equal("Env Co", t.Kit.AppName());
    }

    [Fact]
    public void My_brand_without_any_brand_is_the_corporate_look()
    {
        t.Theme("my-brand");
        var corporate = t.Kit.Catalog.Arr("themes")!.OfType<JsonObject>().First(x => x.Str("key") == "corporate");
        var theme = t.Kit.Theme();
        Assert.Equal("my-brand", theme.Str("key"));
        Assert.Equal(corporate.Str("name"), theme.Str("name"));
        Assert.True(JsonNode.DeepEquals(corporate.Obj("colors"), theme.Obj("colors")));
        Assert.Null(theme.Get("logo"));
    }

    [Fact]
    public void Texts_are_filled_with_the_use_case_words()
    {
        Assert.Equal("Your visit with the clinician", t.Kit.Fill("your {noun} with the {host}"));
        Assert.Equal("Kept {unknown}", Kit.FillWith("kept {unknown}", new Dictionary<string, string>()));
        Assert.Equal("", t.Kit.Fill(null));
    }
}
