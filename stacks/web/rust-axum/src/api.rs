//! The kit API (`contract/kit-api.md`, 1.1) under `/api/kit`, the Meet Hour and Stripe webhook receivers, and the
//! router for the whole site. The web pages and the mobile app both call the API. JSON in and out, never cached;
//! errors are `{ error, message }`. The logic is in `service.rs`.
//!
//! The host signs in with the host code: `POST /api/kit/host/login` sets the `kit_host` cookie (web), or every request
//! sends `X-Host-Code` (mobile). The host cookie needs no CSRF token: it is `SameSite=Lax` (other sites cannot send it
//! with a POST), and a change signed by the cookie must also come from the kit's own origin when the browser says where
//! it comes from (`Origin`).

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Body;
use axum::extract::{ConnectInfo, Path, Request, State};
use axum::http::{HeaderMap, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde_json::{Map, Value, json};

use crate::config::{s, text_of};
use crate::error::{Error, Result};
use crate::kit::Kit;
use crate::pages;

const HOST_COOKIE: &str = "kit_host";
const HOST_COOKIE_MAX_AGE: u32 = 12 * 60 * 60;
/// JSON bodies and webhooks are small.
const MAX_BODY: usize = 1 << 20;

type S = State<Arc<Kit>>;

/// The whole site: pages, static files, the kit API and the webhook receivers.
pub fn router(kit: Arc<Kit>) -> Router {
    let host = Router::new()
        .route("/api/kit/host/overview", get(async |State(k): S| k.reply(200, k.overview())))
        .route("/api/kit/host/sessions", post(async |State(k): S, body: Body| k.reply(201, k.create_session(&read_json(body).await).await)))
        .route("/api/kit/host/bookings/{id}/admit", post(async |State(k): S, Path(id): Path<String>| k.reply(200, k.admit(&id))))
        .route(
            "/api/kit/host/sessions/{id}/join",
            post(async |State(k): S, Path(id): Path<String>, body: Body| {
                let data = read_json(body).await;
                k.reply(200, k.host_join(&id, data.get("name").unwrap_or(&Value::Null)).await)
            }),
        )
        .route(
            "/api/kit/host/sessions/{id}/observe",
            post(async |State(k): S, Path(id): Path<String>, body: Body| {
                let data = read_json(body).await;
                k.reply(200, k.host_observe(&id, data.get("name").unwrap_or(&Value::Null)).await)
            }),
        )
        .route("/api/kit/host/contacts", get(async |State(k): S| k.reply(200, k.host_contacts().await)))
        .route("/api/kit/host/recordings", get(async |State(k): S| k.reply(200, k.host_recordings().await)))
        .route("/api/kit/host/webhook-test", post(async |State(k): S| k.reply(200, k.webhook_test().await)))
        .route(
            "/api/kit/host/conference",
            get(async |State(k): S| {
                let c = &k.catalog()["conference"];
                let answer = json!({ "settings": k.conference(), "toolbar": c["toolbar"], "configOptions": c["configOptions"], "mode": k.mode() });
                k.reply(200, Ok(answer))
            })
            .post(async |State(k): S, body: Body| {
                let data = read_json(body).await;
                k.reply(200, k.save_host_choice(&data).map(|settings| json!({ "settings": settings })))
            }),
        )
        .route("/api/kit/host/conference/reset", post(async |State(k): S| k.reply(200, k.reset_host_choice().map(|settings| json!({ "settings": settings })))))
        .route_layer(middleware::from_fn_with_state(kit.clone(), require_host));

    Router::new()
        // Pages (pages.rs) and files.
        .route("/", get(pages::home))
        .route("/book", get(pages::book))
        .route("/visit/{id}/waiting", get(pages::waiting))
        .route("/visit/{id}", get(pages::visit))
        .route("/host", get(pages::host))
        .route("/host/session/{id}", get(pages::host_session))
        .route("/host/session/{id}/observe", get(pages::observe))
        .route("/css/{file}", get(pages::static_file))
        .route("/js/{file}", get(pages::static_file))
        .route("/favicon.ico", get(pages::static_file))
        .route("/robots.txt", get(pages::static_file))
        .route("/themes/{file}", get(pages::theme_photo))
        // Public kit API.
        .route("/api/kit/health", get(health))
        .route("/api/kit/config", get(config))
        .route("/api/kit/slots", get(async |State(k): S, uri: Uri| k.reply(200, k.slots(&query(&uri, "date")))))
        .route("/api/kit/sessions", get(async |State(k): S| k.reply(200, k.sessions())))
        .route(
            "/api/kit/bookings",
            post(async |State(k): S, body: Body| k.reply(201, k.create_booking(&read_json(body).await).await)),
        )
        .route(
            "/api/kit/bookings/{id}",
            get(async |State(k): S, Path(id): Path<String>, headers: HeaderMap, uri: Uri| {
                k.reply(200, k.get_booking(&id, &booking_token(&headers, &uri)).await)
            }),
        )
        .route(
            "/api/kit/bookings/{id}/checkin",
            post(async |State(k): S, Path(id): Path<String>, headers: HeaderMap, uri: Uri| {
                k.reply(200, k.checkin(&id, &booking_token(&headers, &uri)))
            }),
        )
        .route(
            "/api/kit/bookings/{id}/join",
            post(async |State(k): S, Path(id): Path<String>, headers: HeaderMap, uri: Uri| {
                k.reply(200, k.join(&id, &booking_token(&headers, &uri)).await)
            }),
        )
        .route("/api/kit/bookings/{id}/pay", post(pay))
        .route(
            "/api/kit/products",
            get(async |State(k): S, headers: HeaderMap| k.reply(200, Ok(k.products_for(&origin(&k, &headers))))),
        )
        .route(
            "/api/kit/orders",
            post(async |State(k): S, headers: HeaderMap, body: Body| {
                let data = read_json(body).await;
                k.reply(201, k.create_order(&data, &origin(&k, &headers)).await)
            }),
        )
        .route(
            "/api/kit/orders/{id}",
            get(async |State(k): S, Path(id): Path<String>, headers: HeaderMap| {
                k.reply(200, k.get_order(&id, header_text(&headers, "x-order-token")).await)
            }),
        )
        // Host sign-in, and the host routes (the host code first).
        .route("/api/kit/host/login", post(host_login))
        .route("/api/kit/host/logout", post(host_logout))
        .merge(host)
        // Webhooks. Meet Hour (Developers › Webhooks: join_meeting, exit_meeting, save_meeting_recording): X-Signature,
        // HMAC-SHA256 of the raw body, is checked before anything is stored. Stripe (checkout.session.completed):
        // Stripe-Signature is checked before anything changes; a bad one answers 400.
        .route(
            "/api/webhooks/meethour",
            post(async |State(k): S, headers: HeaderMap, body: Body| match read_raw(body).await {
                Ok(raw) => k.reply(200, k.receive_webhook(&raw, header_text(&headers, "x-signature"))),
                Err(e) => k.reply(200, Err(e)),
            }),
        )
        .route(
            "/api/webhooks/stripe",
            post(async |State(k): S, headers: HeaderMap, body: Body| match read_raw(body).await {
                Ok(raw) => k.reply(200, k.receive_stripe_webhook(&raw, header_text(&headers, "stripe-signature"))),
                Err(e) => k.reply(200, Err(e)),
            }),
        )
        // Anything else: JSON under /api (unknown host routes need the host sign-in first, like the known ones), the
        // themed 404 page elsewhere; a known path with another method too.
        .fallback(fallback)
        .method_not_allowed_fallback(fallback)
        .with_state(kit)
}

// ---- JSON in and out ----------------------------------------------------------------------------------------------

fn json_response(status: u16, body: &Value) -> Response {
    let status = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    (status, [(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "no-store")], body.to_string())
        .into_response()
}

impl Kit {
    /// A kit API answer: the status and JSON, or the error's.
    pub fn reply(&self, status: u16, result: Result<Value>) -> Response {
        match result {
            Ok(body) => json_response(status, &body),
            Err(e) => {
                let (status, body) = self.error_answer(e);
                json_response(status, &body)
            }
        }
    }

    /// An error as the kit API's status and JSON:
    /// - the kit's own and Stripe errors as they are;
    /// - Meet Hour errors: 503 `demo_unavailable` in demo mode (the pages then explain how to use your own account),
    ///   402 `plan_required` when the account's plan lacks the feature (Meet Hour code 1181), else 502 `meethour`;
    /// - anything else: 500, logged.
    pub fn error_answer(&self, e: Error) -> (u16, Value) {
        let plan_missing = e.plan_missing();
        match e {
            Error::Kit { status, code, message, extra } => {
                let mut body = Map::new();
                body.insert("error".into(), json!(code));
                body.insert("message".into(), json!(message));
                body.extend(extra);
                (status, Value::Object(body))
            }
            Error::Stripe { status, code, message } => (status, json!({ "error": code, "message": message })),
            Error::MeetHour { message, status, reason } => {
                if self.demo() {
                    return (503, json!({ "error": "demo_unavailable", "message": message, "code": reason }));
                }
                if plan_missing {
                    let plan = crate::config::first_text(&[&self.use_case()["plan"], &json!("developer")]);
                    let name: String = plan
                        .chars()
                        .take(1)
                        .flat_map(char::to_uppercase)
                        .chain(plan.chars().skip(1).flat_map(char::to_lowercase))
                        .collect();
                    return (
                        402,
                        json!({ "error": "plan_required", "plan": plan, "message": format!("This needs the Meet Hour {name} plan.") }),
                    );
                }
                // One log line instead of a backtrace: these are answers from Meet Hour, not bugs in the kit.
                eprintln!("Meet Hour: {message} (status {status}, code {reason})");
                (502, json!({ "error": "meethour", "message": message, "code": reason }))
            }
            Error::TooLarge => (413, json!({ "error": "too_large", "message": "The request is too large." })),
            Error::Internal(what) => {
                eprintln!("Kit error: {what}");
                (500, json!({ "error": "server", "message": "Something went wrong. Please try again." }))
            }
        }
    }
}

async fn read_raw(body: Body) -> Result<Vec<u8>> {
    axum::body::to_bytes(body, MAX_BODY).await.map(|b| b.to_vec()).map_err(|_| Error::TooLarge)
}

/// The JSON body as an object; anything that is not a JSON object counts as `{}`.
async fn read_json(body: Body) -> Map<String, Value> {
    match read_raw(body).await.ok().and_then(|raw| serde_json::from_slice::<Value>(&raw).ok()) {
        Some(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

fn header_text<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("")
}

/// A query string value.
pub fn query(uri: &Uri, key: &str) -> String {
    form_urlencoded::parse(uri.query().unwrap_or("").as_bytes())
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
}

fn booking_token(headers: &HeaderMap, uri: &Uri) -> String {
    let given = header_text(headers, "x-booking-token");
    if given.is_empty() { query(uri, "token") } else { given.to_string() }
}

/// `KIT_PUBLIC_URL`, else the address the request came in on (absolute links: the theme photo, Stripe's way back).
pub fn origin(k: &Kit, headers: &HeaderMap) -> String {
    let public = k.public_url();
    if public.is_empty() { format!("http://{}", header_text(headers, "host")) } else { public }
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v)
}

/// The host of an address (`https://kit.example.com:8443/x` → `kit.example.com:8443`), lower case.
fn host_of(url: &str) -> String {
    let rest = url.split_once("://").map_or(url, |(_, r)| r);
    rest.split(['/', '?', '#']).next().unwrap_or("").to_ascii_lowercase()
}

impl Kit {
    /// A browser's `Origin` (sent with every POST) must be the kit's own address; no `Origin` = not a browser page.
    fn same_origin(&self, headers: &HeaderMap) -> bool {
        let sent = header_text(headers, "origin");
        if sent.is_empty() {
            return true;
        }
        let host = host_of(sent);
        let public = self.public_url();
        host == header_text(headers, "host").to_ascii_lowercase() || (!public.is_empty() && host == host_of(&public))
    }

    /// The `kit_host` cookie (web) or `X-Host-Code` (mobile).
    pub fn is_host(&self, method: &Method, headers: &HeaderMap) -> bool {
        if self.host_code_ok(header_text(headers, "x-host-code")) {
            return true;
        }
        match cookie(headers, HOST_COOKIE) {
            Some(value) if self.host_cookie_ok(value) => {
                *method == Method::GET || *method == Method::HEAD || self.same_origin(headers)
            }
            _ => false,
        }
    }
}

fn host_auth() -> Error {
    Error::kit(401, "host_auth", "Sign in with the host code.")
}

/// Guards the host routes: else `401 host_auth`.
async fn require_host(State(k): S, request: Request, next: Next) -> Response {
    if k.is_host(request.method(), request.headers()) {
        next.run(request).await
    } else {
        k.reply(401, Err(host_auth()))
    }
}

async fn fallback(State(k): S, request: Request) -> Response {
    let path = request.uri().path();
    if path.starts_with("/api/") {
        if path.starts_with("/api/kit/host/") && !k.is_host(request.method(), request.headers()) {
            return k.reply(401, Err(host_auth()));
        }
        return k.reply(404, Err(Error::not_found("No such kit API route.")));
    }
    pages::not_found(&k)
}

// ---- Public ---------------------------------------------------------------------------------------------------------

async fn health(State(k): S) -> Response {
    let answer = json!({ "ok": true, "mode": k.mode(), "theme": k.theme()["key"], "useCase": k.use_case()["key"], "version": k.catalog()["version"] });
    k.reply(200, Ok(answer))
}

async fn config(State(k): S, headers: HeaderMap) -> Response {
    let mut theme = k.theme();
    let photo = s(&theme["photo"]).to_string();
    theme["photoUrl"] = json!(if photo.starts_with("http://") || photo.starts_with("https://") {
        photo
    } else {
        format!("{}/{}", origin(&k, &headers), photo.trim_start_matches('/'))
    });
    // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
    let brand = if theme["key"] == json!("my-brand") {
        json!({ "name": theme["name"], "logo": theme["logo"], "colors": theme["colors"] })
    } else {
        Value::Null
    };
    let hint = if k.demo() { json!(k.host_code()) } else { Value::Null };
    let answer = json!({
        "mode": k.mode(),
        "appName": k.app_name(),
        "theme": theme,
        "useCase": k.use_case(),
        "brand": brand,
        "conference": { "domain": k.domain() },
        "hostCodeHint": hint,
        "timezone": k.timezone(),
        // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
        "payments": k.payment(),
    });
    k.reply(200, Ok(answer))
}

async fn pay(State(k): S, Path(id): Path<String>, headers: HeaderMap, uri: Uri, body: Body) -> Response {
    let data = read_json(body).await;
    let return_url = data.get("returnUrl").unwrap_or(&Value::Null);
    k.reply(200, k.pay(&id, &booking_token(&headers, &uri), return_url, &origin(&k, &headers)).await)
}

// ---- Host sign-in -----------------------------------------------------------------------------------------------------

impl Kit {
    /// Host sign-in tries: 30 a minute per address (per server process), like the other kit stacks.
    fn allow_try(&self, key: &str) -> bool {
        let mut tries = self.tries.lock().unwrap();
        let now = Instant::now();
        let recent = tries.entry(key.into()).or_default();
        recent.retain(|at| now.duration_since(*at) < Duration::from_secs(60));
        if recent.len() >= 30 {
            return false;
        }
        recent.push(now);
        true
    }
}

async fn host_login(State(k): S, request: Request) -> Response {
    let ip =
        request.extensions().get::<ConnectInfo<SocketAddr>>().map_or_else(|| "local".into(), |c| c.0.ip().to_string());
    let https = k.public_url().starts_with("https://");
    let body = read_json(request.into_body()).await;
    if !k.allow_try(&ip) {
        return k.reply(429, Err(Error::kit(429, "too_many", "Too many tries. Please wait a minute and try again.")));
    }
    if !k.host_code_ok(&text_of(body.get("code").unwrap_or(&Value::Null))) {
        return k.reply(401, Err(Error::kit(401, "host_auth", "That host code is not right.")));
    }
    // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure when the
    // kit runs on HTTPS (KIT_PUBLIC_URL).
    let secure = if https { "; Secure" } else { "" };
    let cookie = format!(
        "{HOST_COOKIE}={}; Max-Age={HOST_COOKIE_MAX_AGE}; Path=/; HttpOnly; SameSite=Lax{secure}",
        k.host_cookie_value()
    );
    let mut response = k.reply(200, Ok(json!({ "ok": true })));
    response.headers_mut().insert(header::SET_COOKIE, cookie.parse().expect("a valid cookie"));
    response
}

async fn host_logout(State(k): S) -> Response {
    let mut response = k.reply(200, Ok(json!({ "ok": true })));
    let cookie = format!("{HOST_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax");
    response.headers_mut().insert(header::SET_COOKIE, cookie.parse().expect("a valid cookie"));
    response
}
