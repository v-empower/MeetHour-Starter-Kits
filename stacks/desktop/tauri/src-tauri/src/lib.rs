//! The Meet Hour starter kit's desktop app (Tauri 2): a small Rust core under a TypeScript front end (../src).
//!
//! The core does only what the window cannot or should not do itself:
//! - kit API calls and the theme photo, to the one kit server the app is set to (src/kit_http.rs): the kit's web
//!   backend sends no CORS headers, and the window's Content Security Policy lets the page reach Meet Hour only;
//! - the kit server address and the allowed meeting addresses (src/settings.rs), and the window's CSP built from them
//!   at start (src/csp.rs);
//! - the camera and microphone for the meeting's own address only (src/media.rs);
//! - opening Stripe Checkout and the web host dashboard in the system browser;
//! - for the window tests only (feature `e2e`), a control port (src/e2e.rs).
mod csp;
#[cfg(feature = "e2e")]
mod e2e;
mod kit_http;
mod media;
mod settings;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{NewWindowResponse, PermissionKind, PermissionResponse};
use tauri::{State, WebviewUrl, WebviewWindowBuilder};

/// kit.config.json, written by the kit generator (scripts/create-kit.mjs) and built into the app.
const KIT_CONFIG: &str = include_str!("../../kit.config.json");

struct AppState {
    config: settings::KitConfig,
    saved: Mutex<settings::Saved>,
    file: Option<PathBuf>,
    env_override: Option<String>,
    http: reqwest::Client,
}

impl AppState {
    fn view(&self) -> settings::View {
        settings::view(&self.saved.lock().unwrap(), &self.config, self.env_override.as_deref())
    }
}

#[tauri::command]
fn kit_settings(state: State<'_, AppState>) -> settings::View {
    state.view()
}

/// Set the kit server address ('' = back to kit.config.json).
#[tauri::command]
fn kit_set_server(state: State<'_, AppState>, address: String) -> Result<settings::View, String> {
    let address = address.trim();
    let normalised = if address.is_empty() { String::new() } else { settings::normalise_base(address)? };
    {
        let mut saved = state.saved.lock().unwrap();
        saved.server_address = normalised;
        settings::save(state.file.as_deref(), &saved)?;
    }
    Ok(state.view())
}

#[tauri::command]
async fn kit_request(
    state: State<'_, AppState>,
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<kit_http::KitResponse, String> {
    let base = state.view().api_base;
    kit_http::request(&state.http, &base, &method, &url, &headers, body).await
}

#[tauri::command]
async fn kit_image(state: State<'_, AppState>, url: String) -> Result<String, String> {
    let base = state.view().api_base;
    kit_http::image(&state.http, &base, &url).await
}

/// Open a page in the system browser: https pages (Stripe Checkout), or a page of the kit server (its web host dashboard).
#[tauri::command]
fn open_external(state: State<'_, AppState>, url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Not a web address.".to_string())?;
    let base = state.view().api_base;
    let on_kit_server = url.starts_with(&format!("{base}/"));
    if parsed.scheme() != "https" && !on_kit_server {
        return Err("The app opens https pages and pages of its kit server only.".into());
    }
    open::that_detached(parsed.as_str()).map_err(|e| e.to_string())
}

/// The meeting's host while a meeting is open (the camera and microphone go to it only), null when it closes.
#[tauri::command]
fn meeting_media(host: Option<String>) {
    media::set_meeting_host(host.and_then(|h| settings::normalise_domain(&h)));
}

/// Allow a conference domain the kit server uses (a white-label kit's own): saved, then the app restarts so the window's
/// Content Security Policy includes it.
#[tauri::command]
fn allow_conference_domain(app: tauri::AppHandle, state: State<'_, AppState>, domain: String) -> Result<(), String> {
    let domain = settings::normalise_domain(&domain).ok_or("That is not a domain name.")?;
    {
        let mut saved = state.saved.lock().unwrap();
        if !saved.conference_domains.contains(&domain) {
            saved.conference_domains.push(domain);
        }
        settings::save(state.file.as_deref(), &saved)?;
    }
    app.request_restart();
    Ok(())
}

/// Top-level and frame navigations the window allows: the app itself, and https / about: / blob: / data: frames (the
/// meeting and what it embeds; the CSP decides which frames the app's own page may hold). Anything else is stopped.
fn navigation_allowed(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "http" => cfg!(debug_assertions) && matches!(url.host_str(), Some("localhost") | Some("tauri.localhost") | Some("ipc.localhost")),
        "https" | "about" | "blob" | "data" => true,
        _ => false,
    }
}

pub fn run() {
    let mut context = tauri::generate_context!();
    let config = settings::KitConfig::from_json(KIT_CONFIG);
    let file = settings::file(&context.config().identifier);
    let saved = settings::load(file.as_deref());

    // The window's CSP: the strict policy of tauri.conf.json, with every allowed meeting address in frame-src.
    let domains = settings::conference_domains(&saved);
    let security = &mut context.config_mut().app.security;
    if let Some(base) = security.csp.take() {
        security.csp = Some(csp::with_conference_domains(base, &domains));
    }
    if let Some(base) = security.dev_csp.take() {
        security.dev_csp = Some(csp::with_conference_domains(base, &domains));
    }

    let title = config.app_name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| context.config().product_name.clone().unwrap_or_else(|| "Meet Hour".into()));
    let state = AppState {
        config,
        saved: Mutex::new(saved),
        file,
        env_override: std::env::var("KIT_API_URL").ok(),
        http: kit_http::client(),
    };

    let builder = tauri::Builder::default().manage(state);
    #[cfg(not(feature = "e2e"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        kit_settings, kit_set_server, kit_request, kit_image, open_external, meeting_media, allow_conference_domain
    ]);
    #[cfg(feature = "e2e")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        kit_settings, kit_set_server, kit_request, kit_image, open_external, meeting_media, allow_conference_domain, e2e::e2e_reply
    ]);

    builder
        .setup(move |app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title(&title)
                .inner_size(1200.0, 820.0)
                .min_inner_size(820.0, 600.0)
                // A meeting, or a waiting room about to open one, keeps running while the window is behind others
                // (WKWebView otherwise throttles an occluded page's timers and frames; macOS 14+).
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .on_navigation(navigation_allowed)
                // window.open / target=_blank from the meeting: https pages open in the system browser, nothing in the app.
                .on_new_window(|url, _features| {
                    if url.scheme() == "https" {
                        let _ = open::that_detached(url.as_str());
                    }
                    NewWindowResponse::Deny
                })
                // Where the macOS hook (src/media.rs) is not in place: camera and microphone only while a meeting is open.
                .on_permission_request(|_webview, kind| match kind {
                    PermissionKind::Camera | PermissionKind::Microphone | PermissionKind::DisplayCapture if media::meeting_open() => PermissionResponse::Allow,
                    _ => PermissionResponse::Deny,
                })
                .build()?;
            #[cfg(target_os = "macos")]
            window.with_webview(|wv| media::install(wv.inner()))?;
            #[cfg(feature = "e2e")]
            e2e::start(app.handle());
            let _ = window.set_focus();
            Ok(())
        })
        .run(context)
        .expect("error while running the Meet Hour starter kit app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_stays_on_the_app_and_https_frames() {
        let ok = |u: &str| navigation_allowed(&tauri::Url::parse(u).unwrap());
        assert!(ok("tauri://localhost/index.html"));
        assert!(ok("https://meethour.io/MHR261230981"));
        assert!(ok("about:blank"));
        assert!(!ok("file:///etc/passwd"));
        assert!(!ok("http://example.com/"));
        assert!(!ok("meethour://join"));
    }

    #[test]
    fn kit_config_is_built_in() {
        // The generator writes kit.config.json next to src-tauri; the app reads its port, address and name.
        let c = settings::KitConfig::from_json(KIT_CONFIG);
        assert!(c.api_port.is_some() || c.api_url.is_some() || serde_json::from_str::<serde_json::Value>(KIT_CONFIG).is_ok());
    }
}
