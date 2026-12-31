//! The window's Content Security Policy. tauri.conf.json holds the strict base: the app's own files, the Meet Hour
//! External API script and API (https://api.meethour.io), and meeting frames from https://meethour.io. At start the
//! app adds the other conference domains it allows (src/settings.rs) to `frame-src`, so a white-label kit's meeting
//! on its own domain can open too. The kit server is not in the policy: the page never calls it; the Rust core does
//! (src/kit_http.rs).
use std::collections::HashMap;
use tauri::utils::config::{Csp, CspDirectiveSources};

/// The policy with `https://<domain>` in `frame-src` for each conference domain (base sources kept, no duplicates).
pub fn with_conference_domains(base: Csp, domains: &[String]) -> Csp {
    let mut map: HashMap<String, CspDirectiveSources> = base.into();
    let mut frames: Vec<String> = map.remove("frame-src").map(Vec::from).unwrap_or_default();
    frames.retain(|s| !s.is_empty());
    for domain in domains {
        let source = format!("https://{domain}");
        if !frames.contains(&source) {
            frames.push(source);
        }
    }
    map.insert("frame-src".to_string(), CspDirectiveSources::List(frames));
    Csp::DirectiveMap(map)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> Csp {
        Csp::Policy("default-src 'self'; script-src 'self' https://api.meethour.io; frame-src https://meethour.io; connect-src ipc: http://ipc.localhost https://api.meethour.io".into())
    }

    fn directive(csp: &Csp, name: &str) -> Vec<String> {
        let map: HashMap<String, CspDirectiveSources> = csp.clone().into();
        map.get(name).map(|s| Vec::from(s.clone()).into_iter().filter(|x| !x.is_empty()).collect()).unwrap_or_default()
    }

    #[test]
    fn adds_each_conference_domain_to_frame_src_once() {
        let csp = with_conference_domains(policy(), &["meethour.io".into(), "video.example.com".into()]);
        assert_eq!(directive(&csp, "frame-src"), vec!["https://meethour.io", "https://video.example.com"]);
    }

    #[test]
    fn keeps_everything_else_strict() {
        let csp = with_conference_domains(policy(), &["video.example.com".into()]);
        assert_eq!(directive(&csp, "default-src"), vec!["'self'"]);
        assert_eq!(directive(&csp, "script-src"), vec!["'self'", "https://api.meethour.io"]);
        assert_eq!(directive(&csp, "connect-src"), vec!["ipc:", "http://ipc.localhost", "https://api.meethour.io"]);
        let text = csp.to_string();
        assert!(!text.contains("unsafe-inline") && !text.contains("unsafe-eval") && !text.contains("localhost:"), "{text}");
    }

    #[test]
    fn the_shipped_policy_is_strict() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp: Csp = serde_json::from_value(config["app"]["security"]["csp"].clone()).unwrap();
        let text = csp.to_string();
        for bad in ["unsafe-inline", "unsafe-eval", "http://localhost", "*"] {
            assert!(!text.contains(bad), "the CSP must not contain {bad}: {text}");
        }
        assert_eq!(directive(&csp, "frame-src"), vec!["https://meethour.io"]);
        assert_eq!(directive(&csp, "object-src"), vec!["'none'"]);
    }
}
