//! Kit API calls for the window. The kit's web backend sends no CORS headers (its pages and the mobile apps don't need
//! them) and the window's Content Security Policy lets the page reach Meet Hour only, so the front end's kit API client
//! sends its requests here. Only the kit server the app is set to is ever called, only under /api/kit/, with only the
//! kit API's own headers; the theme photo comes the same way, as a data: URL.
use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::time::Duration;

/// The headers the kit API uses; anything else the page sends is dropped.
pub const HEADERS: [&str; 5] = ["accept", "content-type", "x-booking-token", "x-order-token", "x-host-code"];
/// Larger answers are refused (a kit API answer is a few kilobytes; a theme photo a few hundred).
pub const MAX_BODY: usize = 10 * 1024 * 1024;

#[derive(Debug, Serialize, PartialEq)]
pub struct KitResponse {
    pub status: u16,
    pub body: String,
}

/// The URL is the kit server's kit API (`<base>/api/kit/...`), with no way out of it.
pub fn check_api_url(base: &str, url: &str) -> Result<(), String> {
    let rest = url.strip_prefix(base).ok_or_else(|| format!("The app talks to its kit server ({base}) only."))?;
    if !rest.starts_with("/api/kit/") {
        return Err("The app calls the kit API (/api/kit/...) only.".into());
    }
    let path = rest.split(['?', '#']).next().unwrap_or("");
    if path.split('/').any(|seg| seg == ".." || seg == ".") || path.contains('\\') || path.contains("%2e") || path.contains("%2E") {
        return Err("That kit API address is not allowed.".into());
    }
    Ok(())
}

/// The URL is a file of the kit server (`<base>/...`), for images such as the theme photo.
pub fn check_asset_url(base: &str, url: &str) -> Result<(), String> {
    let rest = url.strip_prefix(base).ok_or_else(|| format!("The app loads images from its kit server ({base}) only."))?;
    if !rest.starts_with('/') || rest.split('/').any(|seg| seg == "..") {
        return Err("That image address is not allowed.".into());
    }
    Ok(())
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("MeetHourStarterKit-Tauri/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("HTTP client")
}

fn describe(e: &reqwest::Error) -> String {
    if e.is_timeout() { "timeout".into() } else { format!("network: {e}") }
}

/// GET / POST a kit API URL; answers the status and the body (errors are the front end's to read, as on the web).
pub async fn request(
    http: &reqwest::Client,
    base: &str,
    method: &str,
    url: &str,
    headers: &HashMap<String, String>,
    body: Option<String>,
) -> Result<KitResponse, String> {
    check_api_url(base, url)?;
    let method = match method.to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        other => return Err(format!("The kit API takes GET and POST, not {other}.")),
    };
    let mut req = http.request(method, url);
    for (name, value) in headers {
        let lower = name.to_ascii_lowercase();
        if HEADERS.contains(&lower.as_str()) && !value.contains(['\r', '\n']) {
            req = req.header(lower, value);
        }
    }
    if let Some(body) = body {
        req = req.body(body);
    }
    let res = req.send().await.map_err(|e| describe(&e))?;
    let status = res.status().as_u16();
    if res.content_length().is_some_and(|n| n as usize > MAX_BODY) {
        return Err("The kit server's answer is too large.".into());
    }
    let bytes = res.bytes().await.map_err(|e| describe(&e))?;
    if bytes.len() > MAX_BODY {
        return Err("The kit server's answer is too large.".into());
    }
    Ok(KitResponse { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

/// An image of the kit server as a data: URL (images only).
pub async fn image(http: &reqwest::Client, base: &str, url: &str) -> Result<String, String> {
    check_asset_url(base, url)?;
    let res = http.get(url).send().await.map_err(|e| describe(&e))?;
    if !res.status().is_success() {
        return Err(format!("The image answered {}.", res.status().as_u16()));
    }
    let mime = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if !matches!(mime.as_str(), "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/avif") {
        return Err("That address is not an image.".into());
    }
    let bytes = res.bytes().await.map_err(|e| describe(&e))?;
    if bytes.len() > MAX_BODY {
        return Err("The image is too large.".into());
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "http://localhost:4030";

    #[test]
    fn only_the_kit_api_of_the_kit_server() {
        assert!(check_api_url(BASE, "http://localhost:4030/api/kit/config").is_ok());
        assert!(check_api_url(BASE, "http://localhost:4030/api/kit/slots?date=2027-01-04").is_ok());
        assert!(check_api_url(BASE, "http://localhost:4030/api/kit/bookings/b_1/join").is_ok());
        assert!(check_api_url(BASE, "http://localhost:40301/api/kit/config").is_err());
        assert!(check_api_url(BASE, "http://localhost:4030.evil.test/api/kit/config").is_err());
        assert!(check_api_url(BASE, "https://example.com/api/kit/config").is_err());
        assert!(check_api_url(BASE, "http://localhost:4030/host").is_err());
        assert!(check_api_url(BASE, "http://localhost:4030/api/kit/../../admin").is_err());
        assert!(check_api_url(BASE, "http://localhost:4030/api/kit/%2e%2e/admin").is_err());
        assert!(check_api_url(BASE, "http://localhost:4030/api/webhooks/meethour").is_err());
    }

    #[test]
    fn images_from_the_kit_server_only() {
        assert!(check_asset_url(BASE, "http://localhost:4030/themes/clinic.jpg").is_ok());
        assert!(check_asset_url(BASE, "http://localhost:4030.evil.test/themes/clinic.jpg").is_err());
        assert!(check_asset_url(BASE, "https://images.example.com/x.jpg").is_err());
        assert!(check_asset_url(BASE, "http://localhost:4030/../x.jpg").is_err());
    }

    #[test]
    fn requests_go_out_with_the_kit_headers_only() {
        // A one-shot HTTP server on a free port answers what it received.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            use std::io::{Read, Write};
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = vec![0u8; 8192];
            let n = stream.read(&mut buf).unwrap();
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            let body = r#"{"error":"payment_required","message":"Please pay to join."}"#;
            write!(stream, "HTTP/1.1 402 Payment Required\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
            request
        });
        let rt = tauri::async_runtime::block_on(async {
            let headers = HashMap::from([
                ("Content-Type".to_string(), "application/json".to_string()),
                ("X-Booking-Token".to_string(), "tok".to_string()),
                ("Cookie".to_string(), "steal=1".to_string()),
            ]);
            request(&client(), &base, "POST", &format!("{base}/api/kit/bookings/b_1/join"), &headers, Some("{}".into())).await
        });
        let sent = server.join().unwrap().to_ascii_lowercase();
        let answer = rt.unwrap();
        assert_eq!(answer.status, 402);
        assert!(answer.body.contains("payment_required"));
        assert!(sent.starts_with("post /api/kit/bookings/b_1/join"));
        assert!(sent.contains("x-booking-token: tok"));
        assert!(!sent.contains("cookie"));
    }

    #[test]
    fn an_unreachable_server_is_a_network_error() {
        let base = "http://127.0.0.1:9";
        let err = tauri::async_runtime::block_on(request(&client(), base, "GET", "http://127.0.0.1:9/api/kit/config", &HashMap::new(), None)).unwrap_err();
        assert!(err.starts_with("network") || err == "timeout", "{err}");
        assert!(tauri::async_runtime::block_on(request(&client(), base, "DELETE", "http://127.0.0.1:9/api/kit/config", &HashMap::new(), None)).is_err());
    }
}
