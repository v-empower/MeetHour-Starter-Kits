//! The kit server's Meet Hour API v1.2 client: access token, schedule meeting, join tokens (Generate JWT) for app
//! users, webinars, contacts, recordings, the demo token and the webhook signature. Plain HTTPS with reqwest, so every
//! request body is exactly the one in `contract/kit-api.md`.
//!
//! API reference: <https://portal.meethour.io/docs/api>
//! SDK catalogue: <https://github.com/v-empower/MeetHour-Web-MobileSDKs>

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Datelike, Timelike};
use chrono_tz::Tz;
use hmac::{Hmac, Mac};
use serde::Serialize;
use serde_json::{Map, Value, json};
use sha2::Sha256;
use subtle::ConstantTimeEq;

use crate::error::{Error, Result};
use crate::http::{HttpRequest, Transport};

pub const USER_AGENT: &str = "meethour-starter-kit-rust/1.1";

/// The Schedule Meeting options demo meetings accept.
pub const DEMO_OPTIONS: [&str; 7] = [
    "ALLOW_GUEST",
    "ENABLE_LOBBY",
    "WHITE_BOARD",
    "LIVEPAD",
    "ENABLE_BREAKOUT_ROOMS",
    "DISABLE_SCREEN_SHARING_FOR_GUEST",
    "MUTE_PARTICIPANTS",
];

/// The Meet Hour account that owns the meetings (`.env`: `MEETHOUR_CLIENT_ID`, `MEETHOUR_CLIENT_SECRET`,
/// `MEETHOUR_USERNAME`, `MEETHOUR_PASSWORD`) and the API address (`MEETHOUR_API_BASE`).
#[derive(Clone, Default)]
pub struct Account {
    pub api_base: String,
    pub client_id: String,
    pub client_secret: String,
    pub username: String,
    pub password: String,
}

/// What `schedule_meeting` needs. `start` is the wall-clock time in the kit's time zone.
pub struct Meeting<'a> {
    pub title: &'a str,
    pub start: DateTime<Tz>,
    pub timezone: &'a str,
    pub duration_min: i64,
    pub passcode: &'a str,
    pub options: &'a [String],
    /// Silent observer use cases: a token issued for the owner's own e-mail joins in Ghost mode.
    pub ghost_owner: bool,
}

/// An app user: the kit's own id for them, their name and e-mail, and the role the kit server decided.
pub struct Person<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub email: &'a str,
    pub host: bool,
}

/// Asks the portal's demo service (`MEETHOUR_DEMO_TOKEN_URL`) for a token: role `host` or `guest`, and the demo
/// meeting to join when one is running for the session.
pub struct DemoRequest<'a> {
    pub role: &'a str,
    pub name: &'a str,
    pub meeting_id: &'a str,
    pub options: &'a [String],
    pub ui: &'a Map<String, Value>,
    pub config: &'a Map<String, Value>,
}

/// The demo service's answer: a token for a short test meeting on `domain`.
#[derive(Default)]
pub struct DemoToken {
    pub meeting_id: String,
    pub passcode: String,
    pub jwt: String,
    pub domain: String,
    pub api_key: String,
    pub expires_at: String,
}

#[derive(Serialize)]
pub struct Contact {
    pub id: String,
    pub name: String,
    pub email: String,
}

#[derive(Serialize)]
pub struct Recording {
    pub name: String,
    pub date: String,
    pub duration: String,
    #[serde(rename = "meetingId")]
    pub meeting_id: String,
}

/// Calls Meet Hour. The access token is kept until a minute before it expires.
pub struct MeetHour {
    http: Arc<dyn Transport>,
    token: Mutex<Option<(String, String, Instant)>>, // (account, token, expires)
}

fn unreachable(message: &str) -> Error {
    Error::MeetHour { message: message.into(), status: 503, reason: json!("unreachable") }
}

impl MeetHour {
    pub fn new(http: Arc<dyn Transport>) -> Self {
        MeetHour { http, token: Mutex::new(None) }
    }

    async fn send(&self, url: &str, body: &Value, bearer: Option<&str>) -> Result<(u16, Option<Value>)> {
        let mut headers = vec![
            ("Content-Type", "application/json".into()),
            ("Accept", "application/json".into()),
            ("User-Agent", USER_AGENT.into()),
        ];
        if let Some(token) = bearer {
            headers.push(("Authorization", format!("Bearer {token}")));
        }
        let request = HttpRequest { method: "POST", url: url.into(), headers, body: serde_json::to_vec(body)? };
        let response = self.http.send(request).await.map_err(|_| {
            unreachable("Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.")
        })?;
        let data = serde_json::from_slice::<Value>(&response.body).ok().filter(Value::is_object);
        Ok((response.status, data))
    }

    /// Calls the Meet Hour API with the account's access token.
    async fn post(&self, a: &Account, path: &str, body: Value) -> Result<Value> {
        let token = self.access_token(a).await?;
        self.post_as(a, path, body, Some(&token)).await
    }

    /// Calls the Meet Hour API (without a token: the token request itself); Meet Hour's own errors become
    /// `Error::MeetHour`.
    async fn post_as(&self, a: &Account, path: &str, body: Value, bearer: Option<&str>) -> Result<Value> {
        let url = format!("{}/{}", a.api_base.trim_end_matches('/'), path.trim_start_matches('/'));
        let (status, data) = self.send(&url, &body, bearer).await?;
        let Some(data) = data else {
            return Err(Error::MeetHour {
                message: format!("Meet Hour answered HTTP {status} without JSON"),
                status: 502,
                reason: Value::Null,
            });
        };
        if !(200..300).contains(&status) || data["success"] == json!(false) {
            let message = data["message"]
                .as_str()
                .filter(|m| !m.is_empty())
                .map_or_else(|| format!("Meet Hour answered HTTP {status}"), String::from);
            let status = if status < 400 { 502 } else { status };
            return Err(Error::MeetHour { message, status, reason: data["code"].clone() });
        }
        Ok(data)
    }

    /// The OAuth password grant with the account in `.env`.
    pub async fn access_token(&self, a: &Account) -> Result<String> {
        let key = format!("{}\n{}\n{}", a.api_base, a.client_id, a.username);
        let cached = self
            .token
            .lock()
            .unwrap()
            .as_ref()
            .filter(|(k, _, expires)| *k == key && Instant::now() < *expires)
            .map(|(_, token, _)| token.clone());
        if let Some(token) = cached {
            return Ok(token);
        }
        let body = json!({
            "grant_type": "password", "client_id": a.client_id, "client_secret": a.client_secret,
            "username": a.username, "password": a.password, "scope": "",
        });
        let data = self.post_as(a, "oauth/token", body, None).await?;
        let token = text(&data["access_token"]);
        if token.is_empty() {
            return Err(Error::MeetHour {
                message: "No access token in the Meet Hour answer".into(),
                status: 502,
                reason: Value::Null,
            });
        }
        let ttl = data["expires_in"].as_f64().filter(|n| *n > 0.0).map_or(3600, |n| n as u64);
        let expires = Instant::now() + Duration::from_secs(ttl.saturating_sub(60).max(1));
        *self.token.lock().unwrap() = Some((key, token.clone(), expires));
        Ok(token)
    }

    /// Schedules a meeting on the account with no attendees (nobody is added to the account's contacts). Answers the
    /// meeting id and passcode.
    pub async fn schedule_meeting(&self, a: &Account, m: &Meeting<'_>) -> Result<(String, String)> {
        let (date, clock, meridiem) = schedule_parts(&m.start);
        let options: Vec<String> = if m.options.is_empty() { vec!["ALLOW_GUEST".into()] } else { m.options.to_vec() };
        let mut body = json!({
            "meeting_name": m.title, "agenda": m.title, "passcode": m.passcode,
            "meeting_date": date, "meeting_time": clock, "meeting_meridiem": meridiem, "timezone": m.timezone,
            "duration_hr": m.duration_min / 60, "duration_min": m.duration_min % 60,
            "options": options, "is_show_portal": 0, "send_calendar_invite": 0,
        });
        if m.ghost_owner {
            body["ghost_owner"] = json!(1);
        }
        let data = self.post(a, "api/v1.2/meeting/schedulemeeting", body).await?;
        let meeting = &data["data"];
        let passcode = Some(text(&meeting["passcode"])).filter(|p| !p.is_empty()).unwrap_or_else(|| m.passcode.into());
        Ok((text(&meeting["meeting_id"]), passcode))
    }

    /// Generate JWT for an app user (no Meet Hour contact needed), requested with the meeting owner's access token,
    /// which is what lets Meet Hour make an app user a moderator. It carries the kit's Conference UI Settings
    /// (`ui_config`) and, when the kit uses its own, Config Settings (`config`).
    pub async fn join_token(
        &self,
        a: &Account,
        meeting_id: &str,
        p: &Person<'_>,
        ui: &Map<String, Value>,
        config: Option<&Map<String, Value>>,
    ) -> Result<String> {
        let (is_host, role) = if p.host { (1, "moderator") } else { (0, "participant") };
        let mut body = json!({
            "meeting_id": meeting_id, "app_user_id": p.id, "app_user_name": p.name, "app_user_email": p.email,
            "is_host": is_host, "role": role,
        });
        if !ui.is_empty() {
            body["ui_config"] = Value::Object(ui.clone());
        }
        if let Some(config) = config.filter(|c| !c.is_empty()) {
            body["config"] = Value::Object(config.clone());
        }
        let data = self.post(a, "api/v1.2/getjwt", body).await?;
        Ok(text(&data["jwt"]))
    }

    /// The silent observer's token: app user `observer` with the meeting owner's own e-mail (`MEETHOUR_USERNAME`) as
    /// moderator. On a meeting scheduled with `ghost_owner`, Meet Hour marks this token `GHOST_MODE` (the observer is not
    /// shown); `ui_config` carries the read-only ghost toolbar.
    pub async fn observer_token(
        &self,
        a: &Account,
        meeting_id: &str,
        name: &str,
        ui: &Map<String, Value>,
        config: Option<&Map<String, Value>>,
    ) -> Result<String> {
        let mut body = json!({
            "meeting_id": meeting_id, "app_user_id": "observer", "app_user_name": name, "app_user_email": a.username,
            "is_host": 1, "role": "moderator", "ui_config": ui,
        });
        if let Some(config) = config.filter(|c| !c.is_empty()) {
            body["config"] = Value::Object(config.clone());
        }
        let data = self.post(a, "api/v1.2/getjwt", body).await?;
        Ok(text(&data["jwt"]))
    }

    /// Schedules a webinar; start and end are wall-clock times in the kit's time zone. Answers the webinar's room.
    pub async fn schedule_webinar(
        &self,
        a: &Account,
        title: &str,
        start: &DateTime<Tz>,
        end: &DateTime<Tz>,
        tz: &str,
    ) -> Result<String> {
        let layout = "%Y-%m-%d %H:%M";
        let body = json!({
            "title": title, "topic": title, "startAt": start.format(layout).to_string(), "endAt": end.format(layout).to_string(), "timezone": tz,
        });
        let data = self.post(a, "api/v1.2/webinar/schedule", body).await?;
        let room = text(&data["room"]);
        Ok(if room.is_empty() { text(&data["meeting"]["meeting_id"]) } else { room })
    }

    /// Registers a person for a webinar (Meet Hour's reminder e-mails).
    pub async fn add_registrant(&self, a: &Account, meeting_id: &str, name: &str, email: &str) -> Result<()> {
        let (first, last) = name.split_once(' ').unwrap_or((name, ""));
        let body = json!({ "meeting_id": meeting_id, "first_name": first, "last_name": last, "email": email });
        self.post(a, "api/v1.2/webinar/registrants/create", body).await.map(|_| ())
    }

    /// A webinar role token: moderator for the host, visitor for everyone else. `email` may be empty (left out).
    pub async fn webinar_token(
        &self,
        a: &Account,
        room: &str,
        host: bool,
        name: &str,
        email: &str,
        user_id: &str,
    ) -> Result<String> {
        let role = if host { "moderator" } else { "visitor" };
        let mut body = json!({ "room": room, "role": role, "name": name, "user_id": user_id });
        if !email.is_empty() {
            body["email"] = json!(email);
        }
        let data = self.post(a, "api/v1.2/webinar/token", body).await?;
        Ok(text(&data["jwt"]))
    }

    pub async fn contacts(&self, a: &Account) -> Result<Vec<Contact>> {
        let data = self.post(a, "api/v1.2/customer/contacts", json!({ "limit": 50, "page": 1 })).await?;
        let found = data["contacts"].as_array().map(Vec::as_slice).unwrap_or_default();
        Ok(found
            .iter()
            .filter(|c| c.is_object())
            .map(|c| {
                let name = [text(&c["first_name"]), text(&c["last_name"])]
                    .into_iter()
                    .filter(|n| !n.is_empty())
                    .collect::<Vec<_>>()
                    .join(" ");
                Contact { id: text(&c["id"]), name, email: text(&c["email"]) }
            })
            .collect())
    }

    pub async fn recordings(&self, a: &Account) -> Result<Vec<Recording>> {
        let data = self.post(a, "api/v1.2/customer/videorecordinglist", json!({ "limit": 20, "page": 1 })).await?;
        // The list comes under a key ending in "recordings" (meeting_recordings, ...).
        let mut keys: Vec<&String> = data.as_object().map(|o| o.keys().collect()).unwrap_or_default();
        keys.sort();
        let mut out = Vec::new();
        for key in keys.into_iter().filter(|k| k.ends_with("recordings")) {
            for r in data[key].as_array().map(Vec::as_slice).unwrap_or_default().iter().filter(|r| r.is_object()) {
                let name = [text(&r["recording_name"]), text(&r["name"])]
                    .into_iter()
                    .find(|n| !n.is_empty())
                    .unwrap_or_else(|| "Recording".into());
                out.push(Recording {
                    name,
                    date: text(&r["recording_date"]),
                    duration: text(&r["duration"]),
                    meeting_id: text(&r["meeting_id"]),
                });
            }
        }
        Ok(out)
    }

    /// Demo mode joins a 10-minute test meeting from the Meet Hour portal (no keys needed).
    pub async fn demo_token(&self, url: &str, r: &DemoRequest<'_>) -> Result<DemoToken> {
        let options: Vec<&String> = r.options.iter().filter(|o| DEMO_OPTIONS.contains(&o.as_str())).collect();
        let mut body = json!({ "role": r.role, "name": r.name, "lobby": false, "ui_config": r.ui, "config": r.config, "options": options });
        if !r.meeting_id.is_empty() {
            body["meeting_id"] = json!(r.meeting_id);
        }
        let (status, data) = self.send(url, &body, None).await?;
        let ok = (200..300).contains(&status) && data.as_ref().is_some_and(|d| d["success"] == json!(true));
        let data = data.unwrap_or_default();
        if !ok {
            // The portal's own words when it gives a reason (demo off, meeting ended); otherwise a plain sentence.
            let given = data.get("reason").cloned();
            let reason = given
                .clone()
                .unwrap_or_else(|| json!(if status == 404 && data.is_null() { "unavailable" } else { "failed" }));
            let message = data["message"]
                .as_str()
                .filter(|m| given.is_some() && !m.is_empty())
                .unwrap_or("Demo meetings are not available right now.");
            let code = if status == 404 && reason == json!("unknown_meeting") { 404 } else { 503 };
            return Err(Error::MeetHour { message: message.into(), status: code, reason });
        }
        Ok(DemoToken {
            meeting_id: text(&data["meeting_id"]),
            passcode: text(&data["passcode"]),
            jwt: text(&data["jwt"]),
            domain: text(&data["domain"]),
            api_key: text(&data["api_key"]),
            expires_at: text(&data["expires_at"]),
        })
    }
}

/// The date parts Meet Hour's schedule API takes (`dd-mm-yyyy`, `hh:mm`, `AM|PM`) for a wall-clock time.
pub fn schedule_parts(t: &DateTime<Tz>) -> (String, String, String) {
    let hour = match t.hour() % 12 {
        0 => 12,
        h => h,
    };
    let meridiem = if t.hour() >= 12 { "PM" } else { "AM" };
    (
        format!("{:02}-{:02}-{:04}", t.day(), t.month(), t.year()),
        format!("{:02}:{:02}", hour, t.minute()),
        meridiem.into(),
    )
}

/// A webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret.
pub fn sign(body: &[u8], secret: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC takes any key");
    mac.update(body);
    hex(&mac.finalize().into_bytes())
}

/// Checks `X-Signature` in constant time; no secret or no signature never matches.
pub fn verify_signature(body: &[u8], signature: &str, secret: &str) -> bool {
    let signature = signature.trim().to_ascii_lowercase();
    !signature.is_empty() && !secret.is_empty() && bool::from(sign(body, secret).as_bytes().ct_eq(signature.as_bytes()))
}

/// This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token.
pub fn join_url(domain: &str, meeting_id: &str, passcode: &str, jwt: &str) -> String {
    let escape = |s: &str| form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>();
    let mut query = format!("mt={}", escape(jwt));
    if !passcode.is_empty() {
        query = format!("pcode={}&{query}", escape(passcode));
    }
    format!("https://{domain}/{}?{query}", escape(meeting_id).replace('+', "%20"))
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A JSON value as text: strings as they are, numbers without a trailing ".0", nothing for null.
pub fn text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => match (n.as_i64(), n.as_f64()) {
            (Some(i), _) => i.to_string(),
            (None, Some(f)) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{f:.0}"),
            _ => n.to_string(),
        },
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signatures() {
        let body = br#"{"event_type":"test"}"#;
        let signature = sign(body, "s3cret");
        assert_eq!(signature.len(), 64);
        assert!(verify_signature(body, &signature, "s3cret"));
        assert!(verify_signature(body, &signature.to_uppercase(), "s3cret"));
        assert!(!verify_signature(body, &signature, "other"));
        assert!(!verify_signature(body, "", "s3cret"));
        assert!(!verify_signature(body, &signature, ""));
        assert!(!verify_signature(b"{}", &signature, "s3cret"));
    }

    #[test]
    fn join_urls_and_texts() {
        assert_eq!(join_url("meethour.io", "MHR1", "pw", "a.b.c"), "https://meethour.io/MHR1?pcode=pw&mt=a.b.c");
        assert_eq!(join_url("meethour.io", "MHR1", "", "a.b.c"), "https://meethour.io/MHR1?mt=a.b.c");
        assert_eq!(text(&json!(7)), "7");
        assert_eq!(text(&json!(7.0)), "7");
        assert_eq!(text(&json!("x")), "x");
        assert_eq!(text(&Value::Null), "");
    }
}
