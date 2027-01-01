package io.meethour.starterkit.kit;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

/**
 * How this kit's meetings look and behave, in Meet Hour's own terms:
 *  - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
 *    Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
 *  - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
 *    Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
 *    account's saved Config Settings for that token. With "account" the account's Config Settings apply.
 *  - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
 * Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
 * → the host dashboard's Meeting settings (saved in the store).
 */
@Component
public class Conference {

    private static final Pattern HEX = Pattern.compile("^#[0-9a-fA-F]{6}$");

    /** The silent observer's read-only toolbar (contract › Silent observer). */
    public static final List<String> GHOST_TOOLBAR = List.of("closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage",
            "stageview", "tileview", "videoquality");

    public record Settings(List<String> toolbar, Map<String, Object> ui, Map<String, Object> config, List<String> meetingOptions, boolean themeColors,
            String configSource) {}

    private final Kit kit;
    private final Store store;

    public Conference(Kit kit, Store store) {
        this.kit = kit;
        this.store = store;
    }

    /** The theme's colours as Conference UI Settings. */
    public Map<String, Object> themeUi() {
        Map<String, Object> c = Json.map(kit.theme().get("colors"));
        Map<String, Object> out = Json.of("THEME_STYLE", "solid");
        if (hex(c.get("primary"))) {
            out.put("BRAND_WATERMARK_BACKGROUND", c.get("primary"));
            out.put("ACCENT1_COLOR", c.get("primary"));
        }
        if (hex(c.get("dark"))) {
            out.put("SECONDARY_COLOR", c.get("dark"));
        }
        if (hex(c.get("accent"))) {
            out.put("ACCENT2_COLOR", c.get("accent"));
        }
        return out;
    }

    private static boolean hex(Object v) {
        return v instanceof String s && HEX.matcher(s).matches();
    }

    /** The host's saved choice (Meeting settings tab), or {}. */
    private Map<String, Object> hostChoice() {
        return Json.map(store.load().settings.get("conference"));
    }

    /** The effective settings for the next join. */
    public Settings settings() {
        Map<String, Object> preset = Json.map(kit.useCase().get("conference"));
        Map<String, Object> kitConf = Json.map(kit.config().get("conference"));
        Map<String, Object> account = Json.map(kitConf.get("account"));
        Map<String, Object> kitUi = Json.mapOrNull(kitConf.get("ui"));
        Map<String, Object> accountUi = Json.mapOrNull(account.get("ui"));
        Map<String, Object> host = hostChoice();

        Object themeColorsChoice = host.get("themeColors") != null ? host.get("themeColors") : kitConf.get("themeColors");
        boolean themeColors = themeColorsChoice == null || Json.truthy(themeColorsChoice);
        Map<String, Object> ui = new LinkedHashMap<>(Json.map(preset.get("ui")));
        String appName = kit.appName();
        ui.put("APP_NAME", appName.codePointCount(0, appName.length()) > 60 ? appName.substring(0, appName.offsetByCodePoints(0, 60)) : appName);
        if (themeColors) {
            ui.putAll(themeUi());
        }
        if (kit.theme().get("logo") instanceof String logo && logo.startsWith("https://")) {
            ui.put("DEFAULT_LOGO_URL", logo);
        }
        if (accountUi != null) {
            ui.putAll(accountUi);
        }
        if (kitUi != null) {
            ui.putAll(kitUi);
        }

        List<String> toolbar = Json.strings(host.get("toolbar"));
        if (toolbar == null) {
            toolbar = Json.strings(kitUi == null ? null : kitUi.get("TOOLBAR_BUTTONS"));
        }
        if (toolbar == null) {
            toolbar = Json.strings(accountUi == null ? null : accountUi.get("TOOLBAR_BUTTONS"));
        }
        if (toolbar == null) {
            toolbar = Json.strings(preset.get("toolbar"));
        }
        ui.remove("TOOLBAR_BUTTONS");

        Map<String, Object> config = new LinkedHashMap<>(Json.map(preset.get("config")));
        config.putAll(Json.map(account.get("config")));
        config.putAll(Json.map(kitConf.get("config")));
        config.putAll(Json.map(host.get("config")));

        // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
        // when kit.config.json sets any, else the account's saved Config Settings).
        String configSource;
        if (kit.demo()) {
            configSource = "kit";
        } else if (host.get("configSource") instanceof String s) {
            configSource = s;
        } else {
            configSource = kitConf.get("config") != null || account.get("config") != null ? "kit" : "account";
        }
        List<String> meetingOptions = Json.strings(preset.get("meeting_options"));
        return new Settings(valid(toolbar == null ? List.of() : toolbar), ui, config, meetingOptions == null ? List.of() : meetingOptions, themeColors, configSource);
    }

    /** Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order. */
    private List<String> valid(List<String> toolbar) {
        Set<String> known = new HashSet<>();
        for (Object t : Json.list(Json.map(kit.catalog().get("conference")).get("toolbar"))) {
            known.add(Json.str(Json.map(t).get("value")));
        }
        return new ArrayList<>(toolbar.stream().filter(known::contains).toList());
    }

    /**
     * ui_config for Generate JWT / the demo token. applyMeetingSettings "true": the meeting applies the token's settings
     * (TOOLBAR_BUTTONS among them); native apps read their toolbar only from the token, and only with it.
     */
    public Map<String, Object> uiConfig(Settings s) {
        Map<String, Object> out = new LinkedHashMap<>(s.ui());
        out.put("applyMeetingSettings", "true");
        out.put("TOOLBAR_BUTTONS", s.toolbar());
        return out;
    }

    /** config for Generate JWT / the demo token, or null to keep the account's Config Settings. */
    public Map<String, Object> configFor(Settings s) {
        return s.configSource().equals("kit") && !s.config().isEmpty() ? s.config() : null;
    }

    /**
     * Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
     * raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
     * token's TOOLBAR_BUTTONS instead).
     */
    public Map<String, Object> featureFlags(Settings s) {
        List<String> t = s.toolbar();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("invite.enabled", t.contains("invite"));
        out.put("recording.enabled", t.contains("recording"));
        out.put("live-streaming.enabled", t.contains("livestreaming"));
        out.put("tile-view.enabled", t.contains("tileview"));
        out.put("video-share.enabled", t.contains("sharedvideo"));
        out.put("toolbox.enabled", !t.isEmpty());
        out.put("prejoinpage.enabled", !Boolean.FALSE.equals(s.config().get("prejoinPageEnabled")));
        out.put("welcomepage.enabled", false);
        return out;
    }

    /** What the SDKs and the mobile apps get with a join. */
    public Map<String, Object> forJoin(Settings s) {
        return Json.of("toolbar", s.toolbar(), "config", s.config(), "featureFlags", featureFlags(s));
    }

    /** The same settings with the silent observer's read-only toolbar. */
    public Settings observer(Settings s) {
        return new Settings(GHOST_TOOLBAR, s.ui(), s.config(), s.meetingOptions(), s.themeColors(), s.configSource());
    }

    /** Save the host's Meeting settings; unknown buttons, options and values are dropped. */
    public Settings saveHostChoice(Map<String, Object> input) {
        Map<String, Object> clean = new LinkedHashMap<>();
        if (input.get("toolbar") instanceof List<?> list) {
            List<String> values = new ArrayList<>();
            for (Object v : list) {
                values.add(Json.str(v));
            }
            clean.put("toolbar", valid(values));
        }
        if (input.get("themeColors") instanceof Boolean b) {
            clean.put("themeColors", b);
        }
        if ("kit".equals(input.get("configSource")) || "account".equals(input.get("configSource"))) {
            clean.put("configSource", input.get("configSource"));
        }
        if (input.get("config") instanceof Map<?, ?>) {
            Map<String, Object> given = Json.map(input.get("config"));
            Map<String, Object> config = new LinkedHashMap<>();
            for (Object item : Json.list(Json.map(kit.catalog().get("conference")).get("configOptions"))) {
                Map<String, Object> o = Json.map(item);
                String key = Json.str(o.get("key"));
                if (!given.containsKey(key)) {
                    continue;
                }
                Object v = given.get(key);
                switch (Json.str(o.get("kind"))) {
                    case "bool" -> config.put(key, Boolean.TRUE.equals(v) || "true".equals(v));
                    case "int" -> {
                        Double n = Json.number(v);
                        double min = Json.number(o.get("min")) != null ? Json.number(o.get("min")) : 0;
                        double max = Json.number(o.get("max")) != null ? Json.number(o.get("max")) : 100;
                        config.put(key, (int) Math.max(min, Math.min(max, n == null || n.isNaN() ? 0 : n)));
                    }
                    case "enum" -> {
                        List<String> values = Json.strings(o.get("values"));
                        if (values != null && v != null && !(v instanceof Map<?, ?>) && !(v instanceof List<?>) && values.contains(Json.str(v))) {
                            config.put(key, Json.str(v));
                        }
                    }
                    default -> { }
                }
            }
            clean.put("config", config);
        }
        store.change(db -> db.settings.put("conference", clean));
        return settings();
    }

    /** Back to the use case preset (and kit.config.json). */
    public Settings resetHostChoice() {
        store.change(db -> db.settings.remove("conference"));
        return settings();
    }
}
