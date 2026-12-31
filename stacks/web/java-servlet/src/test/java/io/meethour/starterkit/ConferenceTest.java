package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Json;

import org.junit.jupiter.api.Test;

/** Conference UI Settings (ui_config) + Config Settings (config), layered as in contract/kit-api.md. */
class ConferenceTest extends KitTestBase {

    @Test
    void starts_from_the_use_case_preset_with_the_theme_colours() {
        useCase("classroom");
        Conference.Settings s = look.settings();
        assertThat(s.toolbar()).contains("whiteboard", "breakout-rooms");
        assertThat(s.meetingOptions()).contains("ENABLE_BREAKOUT_ROOMS");
        Map<String, Object> ui = look.uiConfig(s);
        Map<String, Object> colors = map(kit.theme().get("colors"));
        assertThat(ui.get("ACCENT1_COLOR")).isEqualTo(colors.get("primary"));
        assertThat(ui.get("SECONDARY_COLOR")).isEqualTo(colors.get("dark"));
        assertThat(ui.get("ACCENT2_COLOR")).isEqualTo(colors.get("accent"));
        assertThat(ui.get("THEME_STYLE")).isEqualTo("solid");
        assertThat(ui.get("APP_NAME")).isEqualTo(kit.appName());
        assertThat(ui.get("TOOLBAR_BUTTONS")).isEqualTo(s.toolbar());
        assertThat(ui.get("applyMeetingSettings")).isEqualTo("true"); // the meeting (and the mobile SDKs) apply the token's settings
        Map<String, Object> flags = look.featureFlags(s);
        assertThat(flags.get("invite.enabled")).isEqualTo(false);
        assertThat(flags.get("welcomepage.enabled")).isEqualTo(false);
        assertThat(flags).containsOnlyKeys("invite.enabled", "recording.enabled", "live-streaming.enabled", "tile-view.enabled", "video-share.enabled",
                "toolbox.enabled", "prejoinpage.enabled", "welcomepage.enabled"); // no flags the mobile SDKs ignore
        assertThat(s.configSource()).isEqualTo("kit"); // demo mode always sends the kit's Config Settings
    }

    @Test
    void lets_the_host_change_toolbar_colours_and_config_and_keeps_only_known_values() {
        Conference.Settings s = look.saveHostChoice(Json.of(
                "toolbar", List.of("microphone", "chat", "not-a-button", "hangup"), "themeColors", false,
                "config", Json.of("prejoinPageEnabled", false, "customResolution", "9999", "startAudioMuted", 500, "unknownOption", true)));
        assertThat(s.toolbar()).containsExactly("microphone", "chat", "hangup");
        assertThat(look.uiConfig(s)).doesNotContainKey("ACCENT1_COLOR");
        assertThat(s.config().get("prejoinPageEnabled")).isEqualTo(false);
        assertThat(s.config().get("startAudioMuted")).isEqualTo(100);
        assertThat(s.config().get("customResolution")).isEqualTo("720"); // 9999 is not a choice: the preset stays
        assertThat(s.config()).doesNotContainKey("unknownOption");
        assertThat(look.featureFlags(s).get("prejoinpage.enabled")).isEqualTo(false);
        assertThat(look.resetHostChoice().toolbar()).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
    }

    @Test
    void sends_config_only_when_the_kit_uses_its_own_config_settings_in_live_mode() {
        liveMode();
        assertThat(look.settings().configSource()).isEqualTo("account");
        assertThat(look.configFor(look.settings())).isNull();
        look.saveHostChoice(Json.of("configSource", "kit"));
        assertThat(look.configFor(look.settings()).get("prejoinPageEnabled")).isEqualTo(true);
    }

    @Test
    void layers_kit_config_account_settings_then_studio_choices_then_the_host() throws IOException {
        liveMode();
        writeKitConfig(Json.of("theme", "clinic", "useCase", "telehealth", "conference", Json.of(
                "account", Json.of("ui", Json.of("ACCENT1_COLOR", "#111111", "APP_NAME", "Account name", "TOOLBAR_BUTTONS", List.of("microphone", "camera")),
                        "config", Json.of("startAudioMuted", 5, "disableEmail", false)),
                "ui", Json.of("ACCENT1_COLOR", "#222222"),
                "config", Json.of("startAudioMuted", 7))));
        Conference.Settings s = look.settings();
        assertThat(s.ui().get("ACCENT1_COLOR")).isEqualTo("#222222"); // Studio choice over the account snapshot over the theme
        assertThat(s.ui().get("APP_NAME")).isEqualTo("Account name");
        assertThat(s.toolbar()).containsExactly("microphone", "camera"); // the account's toolbar over the preset
        assertThat(s.ui()).doesNotContainKey("TOOLBAR_BUTTONS");
        assertThat(s.config().get("startAudioMuted")).isEqualTo(7);
        assertThat(s.config().get("disableEmail")).isEqualTo(false);
        assertThat(s.configSource()).isEqualTo("kit"); // kit.config.json sets Config Settings
        look.saveHostChoice(Json.of("toolbar", List.of("chat"), "config", Json.of("startAudioMuted", 9), "configSource", "account"));
        s = look.settings();
        assertThat(s.toolbar()).containsExactly("chat");
        assertThat(s.config().get("startAudioMuted")).isEqualTo(9);
        assertThat(look.configFor(s)).isNull();
    }

    @Test
    void theme_colours_can_be_turned_off_in_kit_config_and_https_logos_are_used() throws IOException {
        writeKitConfig(Json.of("theme", "my-brand", "useCase", "telehealth", "brand", Json.of("name", "Acme", "logo", "https://example.com/l.png"),
                "conference", Json.of("themeColors", false)));
        Conference.Settings s = look.settings();
        assertThat(s.themeColors()).isFalse();
        assertThat(s.ui()).doesNotContainKey("ACCENT1_COLOR");
        assertThat(s.ui().get("DEFAULT_LOGO_URL")).isEqualTo("https://example.com/l.png");
        writeKitConfig(Json.of("theme", "my-brand", "useCase", "telehealth", "brand", Json.of("name", "Acme", "logo", "http://example.com/l.png")));
        assertThat(look.settings().ui()).doesNotContainKey("DEFAULT_LOGO_URL");
    }

    @Test
    void white_label_preset_removes_meet_hour_branding() {
        useCase("white-label");
        Conference.Settings s = look.settings();
        assertThat(s.ui()).containsEntry("SHOW_MEET_HOUR_WATERMARK", "false").containsEntry("SHOW_POWERED_BY", "true")
                .containsEntry("HIDE_DEEP_LINKING_LOGO", "true").containsEntry("disablePrejoinFooter", "true");
        assertThat(s.config().get("prejoinPageEnabled")).isEqualTo(false);
        assertThat(s.meetingOptions()).contains("ENABLE_EMBEED_MEETING");
        assertThat(s.ui().get("APP_NAME")).isEqualTo(kit.appName());
    }

    @Test
    void conference_endpoints_show_save_and_reset_the_host_choice() {
        Res r = get("/api/kit/host/conference", host());
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.at("settings.toolbar")).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
        assertThat(r.at("settings.configSource")).isEqualTo("kit");
        assertThat(r.at("mode")).isEqualTo("demo");
        assertThat(list(r.at("toolbar"))).hasSize(list(map(kit.catalog().get("conference")).get("toolbar")).size());
        assertThat(map(r.at("settings"))).containsOnlyKeys("toolbar", "ui", "config", "meetingOptions", "themeColors", "configSource");
        assertThat(map(list(r.at("toolbar")).get(0))).containsKeys("value", "label");
        assertThat(map(list(r.at("configOptions")).get(0))).containsKeys("key", "kind", "label");

        Res saved = post("/api/kit/host/conference", Json.of("toolbar", List.of("chat", "bogus"), "themeColors", false, "config", Json.of("customResolution", "1080")), host());
        assertThat(saved.at("settings.toolbar")).isEqualTo(List.of("chat"));
        assertThat(saved.at("settings.themeColors")).isEqualTo(false);
        assertThat(saved.at("settings.config.customResolution")).isEqualTo("1080");
        Res reset = post("/api/kit/host/conference/reset", Map.of(), host());
        assertThat(reset.at("settings.toolbar")).isEqualTo(map(kit.useCase().get("conference")).get("toolbar"));
        assertThat(reset.at("settings.themeColors")).isEqualTo(true);
    }
}
