// How this kit's meetings look and behave, in Meet Hour's own terms:
//  - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
//    Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
//  - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
//    Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
//    account's saved Config Settings for that token. With "account" the account's Config Settings apply.
//  - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
// Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
// → the host dashboard's Meeting settings (saved in the store).
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace MeetHourKit;

public sealed record ConferenceSettings(List<string> Toolbar, JsonObject Ui, JsonObject Config, List<string> MeetingOptions, bool ThemeColors, string ConfigSource);

/** What the SDKs and the mobile apps get with a join: { toolbar, config, featureFlags }. */
public sealed record JoinConference(List<string> Toolbar, JsonObject Config, Dictionary<string, bool> FeatureFlags);

public sealed partial class Conference(Kit kit, KitEnv env, KitStore store)
{
    [GeneratedRegex("^#[0-9a-f]{6}$", RegexOptions.IgnoreCase)]
    private static partial Regex Hex();

    /** The theme's colours as Conference UI Settings. */
    public JsonObject ThemeUi()
    {
        var c = kit.Theme().Obj("colors");
        var ui = new JsonObject { ["THEME_STYLE"] = "solid" };
        if (Hex().IsMatch(c.Str("primary")))
        {
            ui["BRAND_WATERMARK_BACKGROUND"] = c.Str("primary");
            ui["ACCENT1_COLOR"] = c.Str("primary");
        }
        if (Hex().IsMatch(c.Str("dark"))) ui["SECONDARY_COLOR"] = c.Str("dark");
        if (Hex().IsMatch(c.Str("accent"))) ui["ACCENT2_COLOR"] = c.Str("accent");
        return ui;
    }

    /** The effective settings for the next join. */
    public ConferenceSettings Settings()
    {
        var preset = kit.UseCase().Obj("conference");
        var kitConf = kit.Config.Obj("conference");
        var account = kitConf.Obj("account");
        var host = store.Load().Settings?.Conference ?? new HostConferenceChoice();

        var themeColors = host.ThemeColors ?? kitConf.BoolOrNull("themeColors") ?? true;
        var appName = kit.AppName();
        var ui = (preset.Obj("ui") ?? new JsonObject()).Clone();
        ui["APP_NAME"] = appName.Length > 60 ? appName[..60] : appName;
        if (themeColors) ui.Assign(ThemeUi());
        var logo = kit.Theme().StrOrNull("logo");
        if (logo is not null && logo.StartsWith("https://", StringComparison.Ordinal)) ui["DEFAULT_LOGO_URL"] = logo;
        ui.Assign(account.Obj("ui")).Assign(kitConf.Obj("ui"));

        var toolbar = host.Toolbar
            ?? (kitConf.Obj("ui").Arr("TOOLBAR_BUTTONS") is JsonArray k ? JsonX.Strings(k) : null)
            ?? (account.Obj("ui").Arr("TOOLBAR_BUTTONS") is JsonArray a ? JsonX.Strings(a) : null)
            ?? preset.Strings("toolbar");
        ui.Remove("TOOLBAR_BUTTONS");

        var config = (preset.Obj("config") ?? new JsonObject()).Clone().Assign(account.Obj("config")).Assign(kitConf.Obj("config")).Assign(host.Config);

        // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
        // when kit.config.json sets any, else the account's saved Config Settings).
        var configSource = env.Demo ? "kit"
            : host.ConfigSource ?? (kitConf.Get("config") is not null || account.Get("config") is not null ? "kit" : "account");

        return new ConferenceSettings(Valid(toolbar), ui, config, preset.Strings("meeting_options"), themeColors, configSource);
    }

    /** Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order. */
    private List<string> Valid(IEnumerable<string> toolbar)
    {
        var known = (kit.Catalog.Obj("conference").Arr("toolbar") ?? new JsonArray()).Select(t => t.Str("value")).ToHashSet();
        return toolbar.Where(known.Contains).ToList();
    }

    /**
     * ui_config for Generate JWT / the demo token. applyMeetingSettings "true": the meeting applies the token's settings
     * (TOOLBAR_BUTTONS among them); native apps read their toolbar only from the token, and only with it.
     */
    public static JsonObject UiConfig(ConferenceSettings s)
    {
        var ui = s.Ui.Clone();
        ui["applyMeetingSettings"] = "true";
        ui["TOOLBAR_BUTTONS"] = new JsonArray(s.Toolbar.Select(t => (JsonNode)t).ToArray());
        return ui;
    }

    /** config for Generate JWT / the demo token, or null to keep the account's Config Settings. */
    public static JsonObject? ConfigFor(ConferenceSettings s) => s.ConfigSource == "kit" && s.Config.Count > 0 ? s.Config.Clone() : null;

    /**
     * Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
     * raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
     * token's TOOLBAR_BUTTONS instead).
     */
    public static Dictionary<string, bool> FeatureFlags(ConferenceSettings s)
    {
        bool Has(string v) => s.Toolbar.Contains(v);
        return new()
        {
            ["invite.enabled"] = Has("invite"),
            ["recording.enabled"] = Has("recording"),
            ["live-streaming.enabled"] = Has("livestreaming"),
            ["tile-view.enabled"] = Has("tileview"),
            ["video-share.enabled"] = Has("sharedvideo"),
            ["toolbox.enabled"] = s.Toolbar.Count > 0,
            ["prejoinpage.enabled"] = s.Config.Get("prejoinPageEnabled")?.GetValueKind() != JsonValueKind.False,
            ["welcomepage.enabled"] = false,
        };
    }

    public static JoinConference ForJoin(ConferenceSettings s) => new(s.Toolbar, s.Config.Clone(), FeatureFlags(s));

    /** Save the host's Meeting settings; unknown buttons, options and values are dropped. */
    public ConferenceSettings SaveHostChoice(JsonObject input)
    {
        var clean = new HostConferenceChoice();
        if (input.Get("toolbar") is JsonArray toolbar) clean.Toolbar = Valid(toolbar.Select(JsonX.AsString));
        if (input.BoolOrNull("themeColors") is bool colors) clean.ThemeColors = colors;
        if (input.Str("configSource") is "kit" or "account" && JsonX.IsString(input.Get("configSource"))) clean.ConfigSource = input.Str("configSource");
        if (input.Get("config") is JsonObject given)
        {
            clean.Config = new JsonObject();
            foreach (var o in (kit.Catalog.Obj("conference").Arr("configOptions") ?? new JsonArray()).OfType<JsonObject>())
            {
                var key = o.Str("key");
                if (!given.TryGetPropertyValue(key, out var v)) continue;
                switch (o.Str("kind"))
                {
                    case "bool":
                        clean.Config[key] = v?.GetValueKind() == JsonValueKind.True || (JsonX.IsString(v) && v!.GetValue<string>() == "true");
                        break;
                    case "int":
                        var n = JsonX.Number(v);
                        if (double.IsNaN(n)) n = 0;
                        clean.Config[key] = (int)Math.Max(o.Int("min", 0), Math.Min(o.Int("max", 100), n));
                        break;
                    case "enum":
                        var text = JsonX.AsString(v);
                        if (v is JsonValue && o.Strings("values").Contains(text)) clean.Config[key] = text;
                        break;
                }
            }
        }
        store.Update(db => { (db.Settings ??= new KitSettings()).Conference = clean; });
        return Settings();
    }

    /** Back to the use case preset (and kit.config.json). */
    public ConferenceSettings ResetHostChoice()
    {
        store.Update(db => { if (db.Settings is not null) db.Settings.Conference = null; });
        return Settings();
    }
}
