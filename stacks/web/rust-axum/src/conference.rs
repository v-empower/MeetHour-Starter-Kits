//! How this kit's meetings look and behave, in Meet Hour's own terms:
//! - `ui`: Conference UI Settings (Dashboard › Conference UI Settings): `TOOLBAR_BUTTONS`, colours, logo, tours ...
//!   Sent as `ui_config` with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
//! - `config`: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
//!   Sent as `config` only when the kit uses its own (`configSource: "kit"`): Meet Hour then uses it instead of the
//!   account's saved Config Settings for that token. With `"account"` the account's Config Settings apply.
//! - `meetingOptions`: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
//!
//! Layers, last wins: use case preset → theme colours → `kit.config.json` conference (account snapshot, then ui/config)
//! → the host dashboard's Meeting settings (kept in the store's settings).

use std::collections::BTreeMap;

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::config::{cut, fields, number, s, string_list, text_of, truthy};
use crate::error::Result;
use crate::kit::Kit;

/// The silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat or sharing.
pub const GHOST_TOOLBAR: [&str; 9] = [
    "closedcaptions",
    "filmstrip",
    "fullscreen",
    "hangup",
    "horizontalstrip",
    "stage",
    "stageview",
    "tileview",
    "videoquality",
];

/// The effective settings for the next join (`GET /api/kit/host/conference` › `settings`).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conference {
    pub toolbar: Vec<String>,
    pub ui: Map<String, Value>,
    pub config: Map<String, Value>,
    pub meeting_options: Vec<String>,
    pub theme_colors: bool,
    pub config_source: String,
}

/// What the SDKs and the mobile apps get with a join.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinConference {
    pub toolbar: Vec<String>,
    pub config: Map<String, Value>,
    pub feature_flags: BTreeMap<&'static str, bool>,
}

/// Later layers win.
pub fn merge(layers: &[&Value]) -> Map<String, Value> {
    let mut out = Map::new();
    for layer in layers {
        out.extend(fields(layer));
    }
    out
}

fn hex6(v: &str) -> bool {
    v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit())
}

impl Kit {
    /// The theme's colours as Conference UI Settings.
    fn theme_ui(&self) -> Value {
        let theme = self.theme();
        let c = &theme["colors"];
        let mut out = json!({ "THEME_STYLE": "solid" });
        if hex6(s(&c["primary"])) {
            out["BRAND_WATERMARK_BACKGROUND"] = c["primary"].clone();
            out["ACCENT1_COLOR"] = c["primary"].clone();
        }
        if hex6(s(&c["dark"])) {
            out["SECONDARY_COLOR"] = c["dark"].clone();
        }
        if hex6(s(&c["accent"])) {
            out["ACCENT2_COLOR"] = c["accent"].clone();
        }
        out
    }

    /// The effective settings: the layers above, last wins.
    pub fn conference(&self) -> Conference {
        let u = self.use_case();
        let preset = &u["conference"];
        let config = self.kit_config();
        let own = &config["conference"];
        let account = &own["account"];
        let host = self.store.read(|d| d.settings.get("conference").cloned()).unwrap_or(Value::Null);

        let theme_colors =
            [&host["themeColors"], &own["themeColors"]].into_iter().find(|v| !v.is_null()).is_none_or(truthy);
        let mut ui = merge(&[&preset["ui"], &json!({ "APP_NAME": cut(&self.app_name(), 60) })]);
        if theme_colors {
            ui.extend(fields(&self.theme_ui()));
        }
        let logo = self.theme()["logo"].clone();
        if s(&logo).starts_with("https://") {
            ui.insert("DEFAULT_LOGO_URL".into(), logo);
        }
        ui.extend(fields(&account["ui"]));
        ui.extend(fields(&own["ui"]));

        let mut toolbar = string_list(&preset["toolbar"]);
        if let Some(chosen) = [&host["toolbar"], &own["ui"]["TOOLBAR_BUTTONS"], &account["ui"]["TOOLBAR_BUTTONS"]]
            .into_iter()
            .find(|v| v.is_array())
        {
            toolbar = string_list(chosen);
        }
        ui.remove("TOOLBAR_BUTTONS");

        let settings = merge(&[&preset["config"], &account["config"], &own["config"], &host["config"]]);

        // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the
        // kit's when kit.config.json sets any, else the account's saved Config Settings).
        let mut source = "kit".to_string();
        if !self.demo() {
            source = s(&host["configSource"]).to_string();
            if source.is_empty() {
                source = if own["config"].is_null() && account["config"].is_null() { "account" } else { "kit" }.into();
            }
        }
        Conference {
            toolbar: self.known_buttons(&toolbar),
            ui,
            config: settings,
            meeting_options: string_list(&preset["meeting_options"]),
            theme_colors,
            config_source: source,
        }
    }

    /// Only toolbar buttons Meet Hour knows (`kit/catalog.json` › `conference.toolbar`), in the given order.
    pub fn known_buttons(&self, toolbar: &[String]) -> Vec<String> {
        let known: Vec<&str> = self.catalog()["conference"]["toolbar"]
            .as_array()
            .map(|l| l.iter().map(|t| s(&t["value"])).collect())
            .unwrap_or_default();
        toolbar.iter().filter(|b| known.contains(&b.as_str())).cloned().collect()
    }

    /// Keeps the host's Meeting settings; unknown buttons, options and values are dropped.
    pub fn save_host_choice(&self, data: &Map<String, Value>) -> Result<Conference> {
        let mut clean = Map::new();
        if let Some(Value::Array(_)) = data.get("toolbar") {
            clean.insert("toolbar".into(), json!(self.known_buttons(&string_list(&data["toolbar"]))));
        }
        if let Some(Value::Bool(b)) = data.get("themeColors") {
            clean.insert("themeColors".into(), json!(b));
        }
        if let Some(source @ ("kit" | "account")) = data.get("configSource").and_then(Value::as_str) {
            clean.insert("configSource".into(), json!(source));
        }
        if let Some(Value::Object(given)) = data.get("config") {
            let mut config = Map::new();
            for option in
                self.catalog()["conference"]["configOptions"].as_array().map(Vec::as_slice).unwrap_or_default()
            {
                let key = s(&option["key"]);
                let Some(v) = given.get(key) else { continue };
                match s(&option["kind"]) {
                    "bool" => {
                        config.insert(key.into(), json!(*v == json!(true) || *v == json!("true")));
                    }
                    "int" => {
                        let (lo, hi) = (number(&option["min"]).unwrap_or(0.0), number(&option["max"]).unwrap_or(100.0));
                        let n = if v.is_boolean() { 0.0 } else { number(v).unwrap_or(0.0) };
                        config.insert(key.into(), json!(n.min(hi).max(lo) as i64));
                    }
                    "enum" => {
                        let t = text_of(v);
                        if !v.is_boolean() && !t.is_empty() && string_list(&option["values"]).contains(&t) {
                            config.insert(key.into(), json!(t));
                        }
                    }
                    _ => {}
                }
            }
            clean.insert("config".into(), Value::Object(config));
        }
        self.store.write(|d| {
            d.settings.insert("conference".into(), Value::Object(clean));
            Ok(())
        })?;
        Ok(self.conference())
    }

    /// Back to the use case preset (and `kit.config.json`).
    pub fn reset_host_choice(&self) -> Result<Conference> {
        self.store.write(|d| {
            d.settings.remove("conference");
            Ok(())
        })?;
        Ok(self.conference())
    }
}

/// The settings for the silent observer: the ghost toolbar (sent as `ui_config.TOOLBAR_BUTTONS` too).
pub fn for_observer(mut c: Conference) -> Conference {
    c.toolbar = GHOST_TOOLBAR.iter().map(|b| b.to_string()).collect();
    c
}

/// `ui_config` for Generate JWT, the observer's token and the demo token. `applyMeetingSettings: "true"`: the meeting
/// applies the token's settings (`TOOLBAR_BUTTONS` among them); native apps take their toolbar only from the token,
/// and only with it.
pub fn ui_config(c: &Conference) -> Map<String, Value> {
    let mut ui = c.ui.clone();
    ui.insert("applyMeetingSettings".into(), json!("true"));
    ui.insert("TOOLBAR_BUTTONS".into(), json!(c.toolbar));
    ui
}

/// `config` for Generate JWT, or `None` to keep the account's Config Settings.
pub fn config_for(c: &Conference) -> Option<Map<String, Value>> {
    (c.config_source == "kit" && !c.config.is_empty()).then(|| c.config.clone())
}

/// Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
/// raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
/// token's `ui_config.TOOLBAR_BUTTONS` instead).
pub fn feature_flags(c: &Conference) -> BTreeMap<&'static str, bool> {
    let has = |b: &str| c.toolbar.iter().any(|t| t == b);
    BTreeMap::from([
        ("invite.enabled", has("invite")),
        ("recording.enabled", has("recording")),
        ("live-streaming.enabled", has("livestreaming")),
        ("tile-view.enabled", has("tileview")),
        ("video-share.enabled", has("sharedvideo")),
        ("toolbox.enabled", !c.toolbar.is_empty()),
        ("prejoinpage.enabled", c.config.get("prejoinPageEnabled") != Some(&json!(false))),
        ("welcomepage.enabled", false),
    ])
}

pub fn for_join(c: &Conference) -> JoinConference {
    JoinConference { toolbar: c.toolbar.clone(), config: c.config.clone(), feature_flags: feature_flags(c) }
}
