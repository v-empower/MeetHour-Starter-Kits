using System.Text.Json.Nodes;

namespace MeetHourKit.Tests;

/** Conference UI Settings (ui_config) + Config Settings (config), layered as in contract/kit-api.md. */
public sealed class ConferenceTests : IDisposable
{
    private readonly TestKit t = new();

    public void Dispose() => t.Dispose();

    private List<string> PresetToolbar => t.Kit.UseCase().Obj("conference").Strings("toolbar");

    [Fact]
    public void Starts_from_the_use_case_preset_with_the_theme_colours()
    {
        t.UseCase("classroom");
        var s = t.Look.Settings();
        Assert.Contains("whiteboard", s.Toolbar);
        Assert.Contains("breakout-rooms", s.Toolbar);
        Assert.Contains("ENABLE_BREAKOUT_ROOMS", s.MeetingOptions);
        var ui = Conference.UiConfig(s);
        var colors = t.Kit.Theme().Obj("colors");
        Assert.Equal(colors.Str("primary"), ui.Str("ACCENT1_COLOR"));
        Assert.Equal(colors.Str("dark"), ui.Str("SECONDARY_COLOR"));
        Assert.Equal(colors.Str("accent"), ui.Str("ACCENT2_COLOR"));
        Assert.Equal("solid", ui.Str("THEME_STYLE"));
        Assert.Equal(t.Kit.AppName(), ui.Str("APP_NAME"));
        Assert.Equal(s.Toolbar, JsonX.Strings(ui.Get("TOOLBAR_BUTTONS")));
        Assert.Equal("true", ui.Str("applyMeetingSettings")); // the meeting applies the token's settings (native toolbar)
        var flags = Conference.FeatureFlags(s);
        Assert.True(flags["recording.enabled"]);
        Assert.False(flags.ContainsKey("raise-hand.enabled")); // the mobile meeting ignores it
        Assert.False(flags.ContainsKey("chat.enabled"));
        Assert.False(flags["invite.enabled"]);
        Assert.False(flags["welcomepage.enabled"]);
        Assert.Equal("kit", s.ConfigSource); // demo mode always sends the kit's Config Settings
    }

    [Fact]
    public void Lets_the_host_change_toolbar_colours_and_config_and_keeps_only_known_values()
    {
        var s = t.Look.SaveHostChoice(TestKit.Body(new
        {
            toolbar = new object[] { "microphone", "chat", "not-a-button", 5, "hangup" }, themeColors = false,
            config = new { prejoinPageEnabled = false, customResolution = "9999", startAudioMuted = 500, unknownOption = true },
        }));
        Assert.Equal(new[] { "microphone", "chat", "hangup" }, s.Toolbar);
        Assert.Null(Conference.UiConfig(s).Get("ACCENT1_COLOR"));
        Assert.False(s.Config.True("prejoinPageEnabled"));
        Assert.Equal(100, s.Config.Int("startAudioMuted"));
        Assert.Equal("720", s.Config.Str("customResolution")); // the preset's: 9999 is not a choice
        Assert.Null(s.Config.Get("unknownOption"));
        Assert.False(Conference.FeatureFlags(s)["prejoinpage.enabled"]);
        Assert.Equal(PresetToolbar, t.Look.ResetHostChoice().Toolbar);
        Assert.True(t.Look.Settings().ThemeColors);
    }

    [Fact]
    public void Config_values_are_coerced_like_the_reference_kit()
    {
        var s = t.Look.SaveHostChoice(TestKit.Body(new { config = new { disableEmail = "true", requireDisplayName = "yes", startAudioMuted = "7", customResolution = 1080 }, configSource = "nope" }));
        Assert.True(s.Config.True("disableEmail"));
        Assert.False(s.Config.True("requireDisplayName"));
        Assert.Equal(7, s.Config.Int("startAudioMuted"));
        Assert.Equal("1080", s.Config.Str("customResolution"));
        Assert.Equal("kit", s.ConfigSource);
    }

    [Fact]
    public void Sends_config_only_when_the_kit_uses_its_own_config_settings_in_live_mode()
    {
        t.LiveMode();
        Assert.Equal("account", t.Look.Settings().ConfigSource);
        Assert.Null(Conference.ConfigFor(t.Look.Settings()));
        t.Look.SaveHostChoice(TestKit.Body(new { configSource = "kit" }));
        Assert.True(Conference.ConfigFor(t.Look.Settings())!.True("prejoinPageEnabled"));
    }

    [Fact]
    public void Layers_kit_config_account_settings_then_studio_choices_then_the_host()
    {
        t.LiveMode();
        t.WriteKitConfig(new
        {
            theme = "clinic", useCase = "telehealth",
            conference = new
            {
                account = new { ui = new { ACCENT1_COLOR = "#111111", APP_NAME = "Account name", TOOLBAR_BUTTONS = new[] { "microphone", "camera" } }, config = new { startAudioMuted = 5, disableEmail = false } },
                ui = new { ACCENT1_COLOR = "#222222" },
                config = new { startAudioMuted = 7 },
            },
        });
        var s = t.Look.Settings();
        Assert.Equal("#222222", s.Ui.Str("ACCENT1_COLOR")); // Studio choice over the account snapshot over the theme
        Assert.Equal("Account name", s.Ui.Str("APP_NAME"));
        Assert.Equal(new[] { "microphone", "camera" }, s.Toolbar); // the account's toolbar over the preset
        Assert.Null(s.Ui.Get("TOOLBAR_BUTTONS"));
        Assert.Equal(7, s.Config.Int("startAudioMuted"));
        Assert.False(s.Config.True("disableEmail"));
        Assert.Equal("kit", s.ConfigSource); // kit.config.json sets Config Settings
        t.Look.SaveHostChoice(TestKit.Body(new { toolbar = new[] { "chat" }, config = new { startAudioMuted = 9 }, configSource = "account" }));
        s = t.Look.Settings();
        Assert.Equal(new[] { "chat" }, s.Toolbar);
        Assert.Equal(9, s.Config.Int("startAudioMuted"));
        Assert.Null(Conference.ConfigFor(s));
    }

    [Fact]
    public void Theme_colours_can_be_turned_off_in_kit_config_and_https_logos_are_used()
    {
        t.WriteKitConfig(new { theme = "my-brand", useCase = "telehealth", brand = new { name = "Acme", logo = "https://example.com/l.png" }, conference = new { themeColors = false } });
        var s = t.Look.Settings();
        Assert.False(s.ThemeColors);
        Assert.Null(s.Ui.Get("ACCENT1_COLOR"));
        Assert.Equal("https://example.com/l.png", s.Ui.Str("DEFAULT_LOGO_URL"));
        Assert.Equal("Acme", s.Ui.Str("APP_NAME"));
        t.WriteKitConfig(new { theme = "my-brand", useCase = "telehealth", brand = new { name = "Acme", logo = "http://example.com/l.png" } });
        Assert.Null(t.Look.Settings().Ui.Get("DEFAULT_LOGO_URL"));
    }

    [Fact]
    public void White_label_kits_turn_off_the_meet_hour_branding()
    {
        t.UseCase("white-label");
        var s = t.Look.Settings();
        Assert.Equal("false", s.Ui.Str("SHOW_MEET_HOUR_WATERMARK"));
        Assert.Equal("true", s.Ui.Str("SHOW_POWERED_BY"));
        Assert.Equal("true", s.Ui.Str("HIDE_DEEP_LINKING_LOGO"));
        Assert.False(s.Config.True("prejoinPageEnabled"));
        Assert.Contains("ENABLE_EMBEED_MEETING", s.MeetingOptions);
    }

    [Fact]
    public async Task Conference_endpoints_show_save_and_reset_the_host_choice()
    {
        var host = t.AsHost();
        var r = await host.Get("/api/kit/host/conference");
        Assert.Equal(200, (int)r.StatusCode);
        var body = await TestKit.Json(r);
        Assert.Equal(PresetToolbar, JsonX.Strings(body.Obj("settings").Get("toolbar")));
        Assert.Equal("kit", body.Obj("settings").Str("configSource"));
        Assert.Equal("demo", body.Str("mode"));
        Assert.Equal(t.Kit.Catalog.Obj("conference").Arr("toolbar")!.Count, body.Arr("toolbar")!.Count);
        Assert.NotNull(body.Arr("configOptions"));
        foreach (var key in new[] { "toolbar", "ui", "config", "meetingOptions", "themeColors", "configSource" }) Assert.NotNull(body.Obj("settings").Get(key));

        body = await TestKit.Json(await host.Post("/api/kit/host/conference", new { toolbar = new[] { "chat", "bogus" }, themeColors = false, config = new { customResolution = "1080" } }));
        Assert.Equal(new[] { "chat" }, JsonX.Strings(body.Obj("settings").Get("toolbar")));
        Assert.False(body.Obj("settings").True("themeColors"));
        Assert.Equal("1080", body.Obj("settings").Obj("config").Str("customResolution"));

        body = await TestKit.Json(await host.Post("/api/kit/host/conference/reset"));
        Assert.Equal(PresetToolbar, JsonX.Strings(body.Obj("settings").Get("toolbar")));
        Assert.True(body.Obj("settings").True("themeColors"));
    }
}
