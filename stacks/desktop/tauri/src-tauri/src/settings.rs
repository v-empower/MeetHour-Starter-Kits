//! Where the kit server is, and which meeting addresses the window allows.
//!
//! - The kit server: the address set in the app's Settings, else kit.config.json `apiUrl`, else this computer on
//!   kit.config.json `apiPort` (the web stack's port, written by the kit generator). `KIT_API_URL` in the environment
//!   overrides all three for one run (development, the window tests).
//! - Meeting addresses: meethour.io, plus any conference domain the kit server named and the person allowed (a
//!   white-label kit's own domain). The window's Content Security Policy is built from them at start (src/csp.rs).
//!
//! Saved in `settings.json` in the app's configuration folder (macOS: ~/Library/Application Support/<identifier>).
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The meeting address every kit can use: the Meet Hour conference (and the demo meetings).
pub const MEET_HOUR_CONFERENCE: &str = "meethour.io";

/// What kit.config.json says (written by the kit generator; the theme and use case are the front end's business).
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KitConfig {
    pub api_url: Option<String>,
    pub api_port: Option<u16>,
    pub app_name: Option<String>,
}

impl KitConfig {
    pub fn from_json(text: &str) -> Self {
        serde_json::from_str(text).unwrap_or_default()
    }
}

/// What the app keeps in settings.json.
#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Saved {
    /// The address set in Settings ('' = kit.config.json).
    pub server_address: String,
    /// Conference domains allowed besides meethour.io.
    pub conference_domains: Vec<String>,
}

/// What the front end gets from `kit_settings`.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub api_base: String,
    pub server_address: String,
    pub default_api_base: String,
    pub conference_domains: Vec<String>,
    pub app_name: String,
}

/// `http://localhost:4030`, `https://kit.example.com/app`: an http(s) address without credentials, query or fragment,
/// without a trailing slash; `http://` is added when no scheme is given. Anything else is refused.
pub fn normalise_base(input: &str) -> Result<String, String> {
    let trimmed = input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Enter the kit server's address.".into());
    }
    let with_scheme = if trimmed.contains("://") { trimmed.to_string() } else { format!("http://{trimmed}") };
    let url = tauri::Url::parse(&with_scheme).map_err(|_| format!("\"{}\" is not a web address.", input.trim()))?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("The kit server's address starts with http:// or https://.".into());
    }
    if url.host_str().unwrap_or("").is_empty() || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
        return Err(format!("\"{}\" is not a kit server address (scheme, host, port and path only).", input.trim()));
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

/// kit.config.json `apiUrl`, else http://localhost:<apiPort> (3000 when the kit has no port).
pub fn default_base(config: &KitConfig) -> String {
    if let Some(url) = config.api_url.as_deref().filter(|u| !u.trim().is_empty()) {
        if let Ok(base) = normalise_base(url) {
            return base;
        }
    }
    format!("http://localhost:{}", config.api_port.filter(|p| *p > 0).unwrap_or(3000))
}

/// The kit server in effect: the environment override, the saved address, or kit.config.json.
pub fn api_base(saved: &Saved, config: &KitConfig, env_override: Option<&str>) -> String {
    if let Some(base) = env_override.filter(|v| !v.trim().is_empty()).and_then(|v| normalise_base(v).ok()) {
        return base;
    }
    if !saved.server_address.trim().is_empty() {
        if let Ok(base) = normalise_base(&saved.server_address) {
            return base;
        }
    }
    default_base(config)
}

/// A conference domain as a bare host name ("video.example.com"), or None when it is not one.
pub fn normalise_domain(input: &str) -> Option<String> {
    let host = input.trim().trim_start_matches("https://").trim_start_matches("http://");
    let host = host.split(['/', '?', '#']).next().unwrap_or("").to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').collect();
    let ok = labels.len() >= 2
        && host.len() <= 253
        && labels.iter().all(|l| !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    ok.then_some(host)
}

/// meethour.io first, then the allowed ones (no duplicates, nothing malformed).
pub fn conference_domains(saved: &Saved) -> Vec<String> {
    let mut out = vec![MEET_HOUR_CONFERENCE.to_string()];
    for d in saved.conference_domains.iter().filter_map(|d| normalise_domain(d)) {
        if !out.contains(&d) {
            out.push(d);
        }
    }
    out
}

pub fn view(saved: &Saved, config: &KitConfig, env_override: Option<&str>) -> View {
    View {
        api_base: api_base(saved, config, env_override),
        server_address: saved.server_address.clone(),
        default_api_base: default_base(config),
        conference_domains: conference_domains(saved),
        app_name: config.app_name.clone().unwrap_or_default(),
    }
}

/// settings.json in the app's configuration folder.
pub fn file(identifier: &str) -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join(identifier).join("settings.json"))
}

pub fn load(path: Option<&Path>) -> Saved {
    path.and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(path: Option<&Path>, saved: &Saved) -> Result<(), String> {
    let path = path.ok_or("This computer has no configuration folder for the app.")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bases_are_normalised() {
        assert_eq!(normalise_base("localhost:4030/").unwrap(), "http://localhost:4030");
        assert_eq!(normalise_base(" https://kit.example.com/app/ ").unwrap(), "https://kit.example.com/app");
        assert_eq!(normalise_base("http://192.168.1.20:3000").unwrap(), "http://192.168.1.20:3000");
        assert!(normalise_base("").is_err());
        assert!(normalise_base("ftp://kit.example.com").is_err());
        assert!(normalise_base("file:///etc/passwd").is_err());
        assert!(normalise_base("http://user:pw@kit.example.com").is_err());
        assert!(normalise_base("http://kit.example.com/?x=1").is_err());
    }

    #[test]
    fn the_server_comes_from_the_environment_then_settings_then_kit_config() {
        let config = KitConfig { api_url: None, api_port: Some(4030), app_name: None };
        let none = Saved::default();
        assert_eq!(api_base(&none, &config, None), "http://localhost:4030");
        assert_eq!(api_base(&none, &KitConfig::default(), None), "http://localhost:3000");
        let with_url = KitConfig { api_url: Some("http://10.0.0.5:8000/".into()), ..config.clone() };
        assert_eq!(api_base(&none, &with_url, None), "http://10.0.0.5:8000");
        let saved = Saved { server_address: "kit.example.com".into(), ..Saved::default() };
        assert_eq!(api_base(&saved, &with_url, None), "http://kit.example.com");
        assert_eq!(api_base(&saved, &with_url, Some("http://localhost:5033")), "http://localhost:5033");
        assert_eq!(api_base(&saved, &with_url, Some("  ")), "http://kit.example.com");
    }

    #[test]
    fn conference_domains_start_with_meet_hour() {
        let saved = Saved { conference_domains: vec!["https://Video.Example.com/".into(), "meethour.io".into(), "bad domain".into(), "x".into()], ..Saved::default() };
        assert_eq!(conference_domains(&saved), vec!["meethour.io", "video.example.com"]);
        assert_eq!(normalise_domain("meethour.io"), Some("meethour.io".into()));
        assert_eq!(normalise_domain("-bad.example.com"), None);
        assert_eq!(normalise_domain("javascript:alert(1)"), None);
    }

    #[test]
    fn kit_config_reads_what_the_generator_writes() {
        let c = KitConfig::from_json(r#"{"theme":"clinic","useCase":"telehealth","stacks":{"web":"nextjs","mobile":"tauri"},"apiPort":3000,"appName":"Clinic"}"#);
        assert_eq!(c.api_port, Some(3000));
        assert_eq!(c.app_name.as_deref(), Some("Clinic"));
        assert_eq!(KitConfig::from_json("not json").api_port, None);
    }

    #[test]
    fn settings_round_trip() {
        let dir = std::env::temp_dir().join(format!("kit-settings-test-{}", std::process::id()));
        let path = dir.join("settings.json");
        let saved = Saved { server_address: "http://localhost:4030".into(), conference_domains: vec!["video.example.com".into()] };
        save(Some(&path), &saved).unwrap();
        assert_eq!(load(Some(&path)), saved);
        assert_eq!(load(Some(&dir.join("missing.json"))), Saved::default());
        let _ = std::fs::remove_dir_all(dir);
    }
}
