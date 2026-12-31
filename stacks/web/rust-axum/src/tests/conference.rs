//! Meeting look and behaviour (contract › Conference UI Settings + Config Settings): the layers and the host's Meeting
//! settings.

use serde_json::json;

use super::*;
use crate::conference::{config_for, ui_config};

#[tokio::test]
async fn the_use_case_preset_with_the_theme_colours() {
    let k = new_kit();
    k.theme("legal");
    let s = k.kit.conference();
    let u = k.kit.use_case();
    let preset = &u["conference"];
    let theme = k.kit.theme();
    let colors = &theme["colors"];
    assert_eq!(json!(s.toolbar), preset["toolbar"]);
    assert_eq!(json!(s.meeting_options), preset["meeting_options"]);
    assert!(s.ui["APP_NAME"] == json!(k.kit.app_name()) && s.ui["ACCENT1_COLOR"] == colors["primary"], "{:?}", s.ui);
    assert!(s.ui["SECONDARY_COLOR"] == colors["dark"] && s.ui["ACCENT2_COLOR"] == colors["accent"], "{:?}", s.ui);
    assert!(!s.ui.contains_key("TOOLBAR_BUTTONS") && s.config_source == "kit" && s.theme_colors);
    let ui = ui_config(&s);
    assert_eq!(ui["applyMeetingSettings"], "true");
    assert_eq!(ui["TOOLBAR_BUTTONS"], preset["toolbar"]);
}

#[tokio::test]
async fn kit_config_layers_over_the_preset() {
    let k = new_kit();
    k.config(json!({ "conference": {
        "account": { "ui": { "TOOLBAR_BUTTONS": ["chat"], "DEFAULT_BACKGROUND": "#000000" }, "config": { "startAudioMuted": 3 } },
        "ui": { "DEFAULT_BACKGROUND": "#111111" }, "config": { "customResolution": "1080" }, "themeColors": false,
    } }));
    let s = k.kit.conference();
    assert!(
        s.toolbar == ["chat"] && s.ui["DEFAULT_BACKGROUND"] == "#111111" && !s.ui.contains_key("ACCENT1_COLOR"),
        "{:?}",
        s.ui
    );
    assert!(s.config["startAudioMuted"] == 3 && s.config["customResolution"] == "1080", "{:?}", s.config);
}

#[tokio::test]
async fn live_mode_uses_the_accounts_config_settings_unless_the_kit_has_its_own() {
    let k = new_kit();
    k.live("letmein");
    assert!(k.kit.conference().config_source == "account" && config_for(&k.kit.conference()).is_none());
    k.config(json!({ "conference": { "config": { "customResolution": "1080" } } }));
    assert!(
        k.kit.conference().config_source == "kit"
            && config_for(&k.kit.conference()).unwrap()["customResolution"] == "1080"
    );
}

#[tokio::test]
async fn the_host_saves_meeting_settings_and_unknown_values_are_dropped() {
    let k = new_kit();
    k.host_login("demo").await;
    let got = k.get("/api/kit/host/conference").await.json();
    assert!(
        got["toolbar"].as_array().unwrap().len() > 40
            && !got["configOptions"].as_array().unwrap().is_empty()
            && got["mode"] == "demo",
        "{got}"
    );
    let u = k.kit.use_case();
    assert_eq!(got["settings"]["toolbar"], u["conference"]["toolbar"]);
    let saved = k
        .post(
            "/api/kit/host/conference",
            json!({
                "toolbar": ["microphone", "camera", "nope", 7, "hangup"], "themeColors": false, "configSource": "nonsense",
                "config": { "prejoinPageEnabled": "true", "startAudioMuted": 9999, "customResolution": "4320", "notAnOption": 1 },
            }),
        )
        .await
        .json()["settings"]
        .clone();
    assert_eq!(saved["toolbar"], json!(["microphone", "camera", "hangup"]));
    assert_eq!(saved["themeColors"], false);
    let config = &saved["config"];
    assert!(config["prejoinPageEnabled"] == true && config.get("notAnOption").is_none(), "{config}");
    let max = k.kit.catalog()["conference"]["configOptions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["key"] == "startAudioMuted")
        .and_then(|o| o["max"].as_i64())
        .unwrap_or(100);
    assert_eq!(config["startAudioMuted"], json!(max));
    assert_eq!(config["customResolution"], u["conference"]["config"]["customResolution"]);
    let reset = k.post("/api/kit/host/conference/reset", json!({})).await.json()["settings"].clone();
    assert_eq!(reset["themeColors"], true);
    assert_eq!(reset["toolbar"], u["conference"]["toolbar"]);
}

#[tokio::test]
async fn the_host_choice_reaches_every_join() {
    let k = new_kit();
    k.use_case("booking");
    k.host_login("demo").await;
    k.post(
        "/api/kit/host/conference",
        json!({ "toolbar": ["microphone", "hangup", "tileview", "invite"], "config": { "prejoinPageEnabled": false } }),
    )
    .await;
    let r = k.book(json!({})).await;
    let j =
        k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await.json()["join"]
            .clone();
    let conf = &j["conference"];
    assert_eq!(conf["toolbar"], json!(["microphone", "hangup", "tileview", "invite"]));
    assert_eq!(conf["config"]["prejoinPageEnabled"], false);
    assert_eq!(
        conf["featureFlags"],
        json!({ "invite.enabled": true, "recording.enabled": false, "live-streaming.enabled": false, "tile-view.enabled": true,
                "video-share.enabled": false, "toolbox.enabled": true, "prejoinpage.enabled": false, "welcomepage.enabled": false })
    );
}

#[tokio::test]
async fn white_label_turns_off_meet_hour_branding() {
    let k = new_kit();
    k.use_case("white-label");
    let s = k.kit.conference();
    assert!(
        s.ui["SHOW_MEET_HOUR_WATERMARK"] == "false"
            && s.ui["SHOW_POWERED_BY"] == "true"
            && s.ui["HIDE_DEEP_LINKING_LOGO"] == "true",
        "{:?}",
        s.ui
    );
    assert!(
        s.config["prejoinPageEnabled"] == false && s.meeting_options.iter().any(|o| o == "ENABLE_EMBEED_MEETING"),
        "{:?}",
        s.config
    );
    assert!(!k.get("/").await.body.contains("Video meetings by"));
    k.use_case("telehealth");
    assert!(k.get("/").await.body.contains("Video meetings by"));
}

#[tokio::test]
async fn the_brand_logo_goes_into_the_meeting() {
    let k = new_kit();
    k.theme("my-brand");
    k.env(&[("KIT_BRAND_NAME", "Acme"), ("KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")]);
    let ui = k.kit.conference().ui;
    assert!(ui["APP_NAME"] == "Acme" && ui["DEFAULT_LOGO_URL"] == "https://cdn.example/logo.png", "{ui:?}");
}
