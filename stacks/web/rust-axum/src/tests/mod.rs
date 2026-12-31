//! Test setup: a fresh store and a clean kit environment for every test (demo mode, the stack's own
//! `kit.config.json`: clinic × telehealth), and fake HTTP: Meet Hour, the demo token service and Stripe answer here,
//! nothing leaves the machine. Requests go to the router with tower's `oneshot`. Run the kit generator first
//! (`node scripts/create-kit.mjs --in-place --stack rust-axum`) so `kit/catalog.json`, `kit.config.json` and
//! `static/themes` are in the stack folder.

mod booking;
mod conference;
mod host;
mod live;
mod matrix;
mod observer;
mod pages;
mod payments;
mod themes;
mod webhooks;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, Request};
use base64::Engine;
use serde_json::{Map, Value, json};
use tower::ServiceExt;

use crate::http::{HttpRequest, HttpResponse, Pending, Transport};
use crate::kit::{Kit, Options};
use crate::times::{iso, parse_time};

// ---- Fake HTTP --------------------------------------------------------------------------------------------------

/// A request the kit sent out.
#[derive(Clone)]
pub struct Call {
    pub method: String,
    pub url: String,
    pub json: Value,
    pub form: HashMap<String, String>,
    pub headers: HashMap<String, String>,
}

type Answer = Arc<dyn Fn(&Call) -> Option<(u16, Value)> + Send + Sync>;

/// Stands in for the network: routes are (method, part of the URL) → an answer; later routes win. An answer of `None`
/// is a network failure (not reachable).
#[derive(Default)]
pub struct FakeHttp {
    routes: Mutex<Vec<(String, String, Answer)>>,
    calls: Mutex<Vec<Call>>,
    pub demo: DemoService,
    /// What the fake Stripe says about Checkout Sessions.
    pub paid: AtomicBool,
}

impl FakeHttp {
    pub fn on(&self, method: &str, part: &str, status: u16, data: Value) {
        self.on_fn(method, part, move |_| Some((status, data.clone())));
    }

    pub fn on_fn(
        &self,
        method: &str,
        part: &str,
        answer: impl Fn(&Call) -> Option<(u16, Value)> + Send + Sync + 'static,
    ) {
        self.routes.lock().unwrap().insert(0, (method.into(), part.into(), Arc::new(answer)));
    }

    pub fn drop_route(&self, part: &str) {
        self.routes.lock().unwrap().retain(|(_, p, _)| p != part);
    }

    /// The last call whose URL has this part.
    pub fn sent(&self, part: &str) -> Call {
        self.calls
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find(|c| c.url.contains(part))
            .cloned()
            .unwrap_or_else(|| panic!("nothing sent to {part}"))
    }

    pub fn count(&self, part: &str) -> usize {
        self.calls.lock().unwrap().iter().filter(|c| c.url.contains(part)).count()
    }
}

impl Transport for FakeHttp {
    fn send(&self, request: HttpRequest) -> Pending<'_> {
        let headers: HashMap<String, String> =
            request.headers.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
        let kind = headers.get("Content-Type").cloned().unwrap_or_default();
        let call = Call {
            method: request.method.into(),
            url: request.url.clone(),
            json: if kind.contains("json") {
                serde_json::from_slice(&request.body).unwrap_or(Value::Null)
            } else {
                Value::Null
            },
            form: if kind.contains("form") {
                form_urlencoded::parse(&request.body).into_owned().collect()
            } else {
                HashMap::new()
            },
            headers,
        };
        self.calls.lock().unwrap().push(call.clone());
        let routes: Vec<_> = self.routes.lock().unwrap().clone();
        let found = routes
            .iter()
            .find(|(m, part, _)| *m == call.method && call.url.contains(part.as_str()))
            .map(|(_, _, answer)| answer(&call));
        let result = match found {
            Some(Some((status, data))) => Ok(HttpResponse {
                status,
                body: if data.is_null() { Vec::new() } else { data.to_string().into_bytes() },
            }),
            _ => Err(format!("no fake for {} {}", call.method, call.url)),
        };
        Box::pin(std::future::ready(result))
    }
}

/// A JWT shaped like Meet Hour's (not signed with a real key).
pub fn jwt_for(payload: Value) -> String {
    let enc = |v: &Value| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(v.to_string());
    format!("{}.{}.signature", enc(&json!({ "alg": "HS256", "typ": "JWT" })), enc(&payload))
}

/// `context.user.moderator` of a JWT.
pub fn moderator(jwt: &str) -> Value {
    let part = jwt.split('.').nth(1).unwrap_or_else(|| panic!("not a JWT: {jwt}"));
    let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(part).expect("base64url");
    let claims: Value = serde_json::from_slice(&raw).expect("JSON claims");
    claims["context"]["user"]["moderator"].clone()
}

/// The portal's demo token endpoint, as `scripts/verify/mock-demo-token.mjs` answers: a meeting per demo meeting (kept
/// while valid, shared by host and guests) and a token for the role asked (host → moderator).
#[derive(Default)]
pub struct DemoService {
    pub meetings: Mutex<HashMap<String, i64>>,
}

impl DemoService {
    fn answer(&self, c: &Call) -> (u16, Value) {
        let mut meetings = self.meetings.lock().unwrap();
        let now = crate::times::system_ms();
        let mut room = c.json["meeting_id"].as_str().unwrap_or("").to_string();
        if !room.is_empty() && meetings.get(&room).copied().unwrap_or(0) <= now {
            return (
                404,
                json!({ "success": false, "reason": "unknown_meeting", "message": "This demo meeting has ended." }),
            );
        }
        if room.is_empty() {
            room = format!("KitTest{}", crate::service::random_text(4).replace(['-', '_'], "x"));
        }
        let expires = *meetings.entry(room.clone()).or_insert(now + 10 * 60_000);
        let moderator = c.json["role"] == json!("host");
        let jwt = jwt_for(
            json!({ "context": { "user": { "name": c.json["name"], "moderator": moderator } }, "room": room, "moderator": moderator }),
        );
        (
            200,
            json!({ "success": true, "meeting_id": room, "passcode": "", "domain": "meethour.io", "api_key": null, "jwt": jwt, "expires_at": iso(expires), "starts_at": iso(now) }),
        )
    }
}

// ---- The kit ------------------------------------------------------------------------------------------------------

pub struct T {
    pub kit: Arc<Kit>,
    pub fake: Arc<FakeHttp>,
    app: Router,
    cookies: Mutex<HashMap<String, String>>,
    _dir: tempfile::TempDir,
}

/// The kit in demo mode with an empty store and no network.
pub fn new_kit() -> T {
    let dir = tempfile::tempdir().unwrap();
    let fake = Arc::new(FakeHttp::default());
    let demo = Arc::downgrade(&fake);
    fake.on_fn("POST", "starter-kits/demo/token", move |c| demo.upgrade().map(|f| f.demo.answer(c)));
    let kit = Kit::new(Options {
        root: PathBuf::from(env!("CARGO_MANIFEST_DIR")),
        env: HashMap::new(),
        transport: Some(fake.clone()),
        store_path: Some(dir.path().join("kit-store.json")),
        self_url: None,
    })
    .expect("the kit starts (run node scripts/create-kit.mjs --in-place --stack rust-axum first)");
    let kit = Arc::new(kit);
    T { app: crate::api::router(kit.clone()), kit, fake, cookies: Mutex::new(HashMap::new()), _dir: dir }
}

pub struct Resp {
    pub status: u16,
    pub body: String,
    pub headers: HeaderMap,
}

impl Resp {
    pub fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or(Value::Null)
    }

    pub fn header(&self, name: &str) -> String {
        self.headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
    }
}

impl T {
    pub fn env(&self, pairs: &[(&str, &str)]) {
        for (k, v) in pairs {
            self.kit.set_env(k, v);
        }
    }

    pub fn use_case(&self, key: &str) {
        self.kit.set_env("KIT_USE_CASE", key);
    }

    pub fn theme(&self, key: &str) {
        self.kit.set_env("KIT_THEME", key);
    }

    pub fn at(&self, ms: i64) {
        self.kit.set_now(ms);
    }

    /// A `kit.config.json` of this test's own.
    pub fn config(&self, data: Value) {
        self.kit.set_kit_config(data);
    }

    /// Live mode with a fake Meet Hour account (every call answers like Meet Hour).
    pub fn live(&self, host_code: &str) {
        self.env(&[
            ("MEETHOUR_CLIENT_ID", "cid"),
            ("MEETHOUR_CLIENT_SECRET", "secret"),
            ("MEETHOUR_USERNAME", "owner@example.com"),
            ("MEETHOUR_PASSWORD", "pw"),
            ("MEETHOUR_API_KEY", "key"),
            ("HOST_ACCESS_CODE", host_code),
        ]);
        let token = |c: &Call| {
            Some((
                200,
                json!({ "success": true, "jwt": jwt_for(json!({ "context": { "user": { "moderator": c.json["role"] == json!("moderator") } } })) }),
            ))
        };
        let h = &self.fake;
        h.on("POST", "/oauth/token", 200, json!({ "access_token": "at", "expires_in": 3600 }));
        h.on(
            "POST",
            "/meeting/schedulemeeting",
            200,
            json!({ "success": true, "data": { "meeting_id": "MHR1", "passcode": "pw" } }),
        );
        h.on_fn("POST", "/getjwt", token);
        h.on("POST", "/webinar/schedule", 200, json!({ "success": true, "room": "WEB1" }));
        h.on("POST", "/webinar/registrants/create", 200, json!({ "success": true }));
        h.on_fn("POST", "/webinar/token", token);
        h.on("POST", "/customer/contacts", 200, json!({ "success": true, "contacts": [{ "id": 7, "first_name": "Ada", "last_name": "Lovelace", "email": "ada@example.com" }] }));
        h.on(
            "POST",
            "/customer/videorecordinglist",
            200,
            json!({ "success": true, "meeting_recordings": [{ "recording_name": "Visit", "recording_date": "2026-12-30", "duration": "00:30:00", "meeting_id": "MHR1" }] }),
        );
    }

    /// Stripe Checkout with a test key: sessions are created and read back here.
    pub fn stripe_on(&self) {
        self.env(&[("STRIPE_SECRET_KEY", "sk_test_kit"), ("STRIPE_WEBHOOK_SECRET", "whsec_kit")]);
        self.fake.on(
            "POST",
            "api.stripe.com/v1/checkout/sessions",
            200,
            json!({ "id": "cs_test_1", "url": "https://checkout.stripe.com/c/pay/cs_test_1" }),
        );
        let fake = Arc::downgrade(&self.fake);
        self.fake.on_fn("GET", "api.stripe.com/v1/checkout/sessions/", move |_| {
            let paid = fake.upgrade().is_some_and(|f| f.paid.load(Ordering::Relaxed));
            Some((200, json!({ "id": "cs_test_1", "payment_status": if paid { "paid" } else { "unpaid" } })))
        });
    }

    // ---- Requests ---------------------------------------------------------------------------------------------------

    /// Sends a request to the router, with the cookies kept so far (the host sign-in); headers are (name, value).
    pub async fn send(&self, method: &str, path: &str, body: Vec<u8>, headers: &[(&str, &str)]) -> Resp {
        let mut request = Request::builder()
            .method(method)
            .uri(path)
            .header("host", "localhost")
            .header("content-type", "application/json");
        let cookie =
            self.cookies.lock().unwrap().iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("; ");
        if !cookie.is_empty() && !headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("cookie")) {
            request = request.header("cookie", cookie);
        }
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let response = self.app.clone().oneshot(request.body(Body::from(body)).unwrap()).await.unwrap();
        let status = response.status().as_u16();
        let headers = response.headers().clone();
        for set in headers.get_all("set-cookie").iter().filter_map(|v| v.to_str().ok()) {
            let (pair, attributes) = set.split_once(';').unwrap_or((set, ""));
            if let Some((name, value)) = pair.split_once('=') {
                if attributes.contains("Max-Age=0") {
                    self.cookies.lock().unwrap().remove(name);
                } else {
                    self.cookies.lock().unwrap().insert(name.into(), value.into());
                }
            }
        }
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX).await.unwrap();
        Resp { status, body: String::from_utf8_lossy(&bytes).into_owned(), headers }
    }

    pub async fn get(&self, path: &str) -> Resp {
        self.send("GET", path, Vec::new(), &[]).await
    }

    pub async fn get_with(&self, path: &str, headers: &[(&str, &str)]) -> Resp {
        self.send("GET", path, Vec::new(), headers).await
    }

    pub async fn post(&self, path: &str, body: Value) -> Resp {
        self.send("POST", path, body.to_string().into_bytes(), &[]).await
    }

    pub async fn post_with(&self, path: &str, body: Value, headers: &[(&str, &str)]) -> Resp {
        self.send("POST", path, body.to_string().into_bytes(), headers).await
    }

    // ---- Flows ------------------------------------------------------------------------------------------------------

    pub async fn first_free_slot(&self) -> String {
        for d in 1..=7 {
            let day = iso(self.kit.now_ms() + d * 86_400_000)[..10].to_string();
            let slots = self.get(&format!("/api/kit/slots?date={day}")).await.json();
            if let Some(slot) = slots["slots"].as_array().and_then(|l| l.iter().find(|s| s["available"] == json!(true)))
            {
                return slot["startsAt"].as_str().unwrap().to_string();
            }
        }
        panic!("no free slot this week");
    }

    /// Books the use case's way (a free slot, the first session with seats, or the queue).
    pub async fn book(&self, extra: Value) -> Value {
        let mut body: Map<String, Value> =
            json!({ "name": "Jordan Reyes", "email": "jordan@example.com" }).as_object().cloned().unwrap();
        body.extend(extra.as_object().cloned().unwrap_or_default());
        let flow = self.kit.use_case()["flow"].as_str().unwrap_or("").to_string();
        if flow == "one_to_one" && !body.contains_key("startsAt") {
            body.insert("startsAt".into(), json!(self.first_free_slot().await));
        }
        if (flow == "group" || flow == "webinar") && !body.contains_key("sessionId") {
            let sessions = self.get("/api/kit/sessions").await.json();
            if let Some(s) = sessions["sessions"]
                .as_array()
                .and_then(|l| l.iter().find(|s| s["seatsLeft"].as_i64().unwrap_or(0) > 0))
            {
                body.insert("sessionId".into(), s["id"].clone());
            }
        }
        let r = self.post("/api/kit/bookings", Value::Object(body)).await;
        assert_eq!(r.status, 201, "booking: {}", r.body);
        r.json()
    }

    pub async fn host_login(&self, code: &str) {
        let r = self.post("/api/kit/host/login", json!({ "code": code })).await;
        assert_eq!(r.status, 200, "host login: {}", r.body);
    }

    /// The guest's request with the booking token.
    pub async fn as_guest(&self, method: &str, path: &str, booked: &Value, body: Value) -> Resp {
        let token = booked["guestToken"].as_str().unwrap_or("").to_string();
        self.send(
            method,
            path,
            if method == "GET" { Vec::new() } else { body.to_string().into_bytes() },
            &[("X-Booking-Token", &token)],
        )
        .await
    }
}

pub fn booking_id(r: &Value) -> String {
    r["booking"]["id"].as_str().unwrap_or("").to_string()
}

pub fn session_id(r: &Value) -> String {
    r["session"]["id"].as_str().unwrap_or("").to_string()
}

pub fn ms(value: &str) -> i64 {
    parse_time(value).unwrap_or_else(|| panic!("not a time: {value}"))
}
