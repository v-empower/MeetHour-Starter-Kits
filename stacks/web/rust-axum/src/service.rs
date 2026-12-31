//! The kit API's logic (`contract/kit-api.md`): slots, sessions, bookings, waiting room, joining, payments (paid
//! bookings, products and orders), the silent observer, the host dashboard and webhooks. The routes in `api.rs` call
//! these methods; nothing here reads an HTTP request.

use base64::Engine;
use serde::Serialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::conference::{JoinConference, config_for, for_join, for_observer, ui_config};
use crate::config::{
    Payment, admits, capacity_of, copy_text, cut, duration_of, first_of, first_text, number, s, session_kind, text_of,
};
use crate::error::{Error, Result};
use crate::kit::Kit;
use crate::meethour::{self, Contact, DemoRequest, Meeting, Person, Recording, hex};
use crate::store::{BookingRow, Data, EventRow, OrderRow, SessionRow};
use crate::stripe::{self, Checkout};
use crate::times::{iso, local, ms_of, parse_value, valid_date, weekend, zoned};

const SAMPLE_NAMES: [&str; 6] =
    ["Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka"];

// ---- What browsers and apps see (contract › Objects) ------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub starts_at: String,
    pub duration_min: i64,
    pub capacity: i64,
    pub seats_left: i64,
    pub status: String,
    pub has_meeting: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Booking {
    pub id: String,
    pub session_id: String,
    pub name: String,
    pub email: String,
    pub notes: String,
    pub status: String,
    pub payment_status: String,
    pub amount: Option<i64>,
    pub currency: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Order {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub quantity: i64,
    pub amount: i64,
    pub currency: String,
    pub buyer_name: String,
    pub buyer_email: String,
    pub status: String,
    pub created_at: String,
    pub paid_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookEvent {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub meeting_id: String,
    pub received_at: String,
    pub verified: bool,
    pub data: Value,
}

/// What the Meet Hour SDKs need.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Join {
    pub domain: String,
    pub meeting_id: String,
    pub jwt: String,
    pub passcode: String,
    pub api_key: String,
    pub display_name: String,
    pub role: String,
    pub demo: bool,
    pub expires_at: String,
    pub script_url: String,
    pub api_base: String,
    pub conference: JoinConference,
    pub join_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub observer_visible: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub starts_at: String,
    pub available: bool,
}

fn ends_at_ms(s: &SessionRow) -> i64 {
    ms_of(&s.starts_at) + s.duration_min * 60_000
}

fn booking_public(b: &BookingRow) -> Booking {
    let payment_status = if b.payment_status.is_empty() { "none".to_string() } else { b.payment_status.clone() };
    // Bookings of use cases without payments have no amount or currency (null).
    let paid_use_case = payment_status != "none";
    Booking {
        id: b.id.clone(),
        session_id: b.session_id.clone(),
        name: b.name.clone(),
        email: b.email.clone(),
        notes: b.notes.clone(),
        status: b.status.clone(),
        amount: if paid_use_case { Some(b.amount.unwrap_or(0)) } else { None },
        currency: if paid_use_case { b.currency.clone() } else { None },
        payment_status,
        created_at: b.created_at.clone(),
        updated_at: b.updated_at.clone(),
    }
}

fn order_public(o: &OrderRow) -> Order {
    Order {
        id: o.id.clone(),
        product_id: o.product_id.clone(),
        product_name: o.product_name.clone(),
        quantity: o.quantity,
        amount: o.amount,
        currency: o.currency.clone(),
        buyer_name: o.buyer_name.clone(),
        buyer_email: o.buyer_email.clone(),
        status: o.status.clone(),
        created_at: o.created_at.clone(),
        paid_at: o.paid_at.clone(),
    }
}

fn event_public(e: &EventRow) -> WebhookEvent {
    WebhookEvent {
        id: e.event_id.clone(),
        kind: e.kind.clone(),
        meeting_id: e.meeting_id.clone(),
        received_at: e.received_at.clone(),
        verified: e.verified,
        data: e.data.clone().unwrap_or(Value::Null),
    }
}

// ---- Helpers ----------------------------------------------------------------------------------------------------

/// A random secret, url-safe base64 of `bytes` random bytes.
pub fn random_text(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).expect("the system has randomness");
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buf)
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}_{}", random_text(6))
}

pub fn sha256_hex(text: &str) -> String {
    hex(&Sha256::digest(text.as_bytes()))
}

/// Compares secrets in constant time.
pub fn same(a: &str, b: &str) -> bool {
    bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

fn sample_email(name: &str) -> String {
    format!("{}@example.com", name.split(' ').next().unwrap_or(name).to_lowercase())
}

fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else { return false };
    let plain = |t: &str| !t.is_empty() && !t.contains('@') && !t.chars().any(char::is_whitespace);
    plain(local) && plain(domain) && domain.rsplit_once('.').is_some_and(|(name, tld)| plain(name) && plain(tld))
}

/// A quantity of 1-10 (1 when not given); `None` for anything else (2.5, "two", true).
fn quantity(v: Option<&Value>) -> Option<i64> {
    let text = match v {
        None | Some(Value::Null) => return Some(1),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::String(t)) => t.trim().to_string(),
        _ => return None,
    };
    let digits = text.strip_prefix(['+', '-']).unwrap_or(&text);
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse::<i64>().ok().filter(|n| (1..=10).contains(n))
}

/// A JSON value as text when it is one (true/false, a number, a string); "" otherwise.
fn scalar(v: &Value) -> String {
    match v {
        Value::Bool(b) => b.to_string(),
        Value::String(_) | Value::Number(_) => text_of(v),
        _ => String::new(),
    }
}

fn new_session(title: &str, kind: &str, starts_at: String, duration_min: i64, capacity: i64, now: i64) -> SessionRow {
    SessionRow {
        id: new_id("s"),
        title: title.into(),
        kind: kind.into(),
        starts_at,
        duration_min,
        capacity,
        status: "scheduled".into(),
        created_at: iso(now),
        meeting_id: String::new(),
        passcode: String::new(),
        demo_expires_at: String::new(),
    }
}

struct NewBooking<'a> {
    session_id: &'a str,
    name: &'a str,
    email: &'a str,
    notes: &'a str,
    status: &'a str,
    token_hash: String,
    payment: Option<&'a Payment>,
    paid: bool,
}

fn booking_row(b: NewBooking<'_>, now: i64) -> BookingRow {
    let at = iso(now);
    let (payment_status, amount, currency, paid_at) = match b.payment {
        Some(p) if b.paid => ("paid", p.price, p.currency.clone(), Some(at.clone())),
        Some(p) => ("unpaid", p.price, p.currency.clone(), None),
        None => ("none", None, None, None),
    };
    BookingRow {
        id: new_id("b"),
        session_id: b.session_id.into(),
        name: b.name.into(),
        email: b.email.into(),
        notes: b.notes.into(),
        status: b.status.into(),
        created_at: at.clone(),
        updated_at: at,
        token_hash: b.token_hash,
        payment_status: payment_status.into(),
        amount,
        currency,
        checkout_id: String::new(),
        paid_at,
    }
}

fn not_found_booking() -> Error {
    Error::not_found("This booking was not found.")
}

impl Kit {
    fn session_public(&self, d: &Data, s: &SessionRow) -> Session {
        let status =
            if s.status == "scheduled" && ends_at_ms(s) < self.now_ms() { "ended".into() } else { s.status.clone() };
        Session {
            id: s.id.clone(),
            title: s.title.clone(),
            kind: s.kind.clone(),
            starts_at: s.starts_at.clone(),
            duration_min: s.duration_min,
            capacity: s.capacity,
            seats_left: (s.capacity - d.active_count(&s.id)).max(0),
            status,
            has_meeting: !s.meeting_id.is_empty(),
        }
    }

    fn session_json(&self, id: &str) -> Value {
        self.store.read(|d| d.session(id).map(|s| json!(self.session_public(d, s))).unwrap_or(Value::Null))
    }

    fn booking_json(&self, id: &str) -> Value {
        self.store.read(|d| d.booking(id).map(|b| json!(booking_public(b))).unwrap_or(Value::Null))
    }

    fn session_row(&self, id: &str) -> Option<SessionRow> {
        self.store.read(|d| d.session(id).cloned())
    }

    fn booking_row(&self, id: &str) -> Option<BookingRow> {
        self.store.read(|d| d.booking(id).cloned())
    }

    // ---- Sample data ---------------------------------------------------------------------------------------------

    /// Adds sample data for demo mode, relative to now (once per store).
    pub fn ensure_seeded(&self) -> Result<()> {
        if self.store.read(|d| d.settings.contains_key("seeded")) {
            return Ok(());
        }
        let (u, theme) = (self.use_case(), self.theme());
        let kind = session_kind(&u);
        let now = self.now_ms();
        let demo = self.demo();
        let products = self.products();
        // Sample bookings of paid use cases are paid already.
        let payment = if self.paid_bookings() { self.payment() } else { None };
        let (duration, capacity) = (duration_of(&u), capacity_of(&u));
        // Sessions start on the next 5 minutes.
        let start = |minutes: i64| iso((now + minutes * 60_000 + 299_999) / 300_000 * 300_000);
        let short_name = s(&u["shortName"]).to_string();
        let first_status = if admits(&u) { "waiting" } else { "booked" };
        self.store.write(|d| {
            if d.settings.contains_key("seeded") {
                return Ok(());
            }
            if demo {
                let book = |d: &mut Data, session_id: &str, name: &str, status: &str| {
                    let email = sample_email(name);
                    let new = NewBooking {
                        session_id,
                        name,
                        email: &email,
                        notes: "",
                        status,
                        token_hash: sha256_hex(&random_text(24)),
                        payment: payment.as_ref(),
                        paid: true,
                    };
                    d.bookings.push(booking_row(new, now));
                };
                if kind == "group" || kind == "webinar" {
                    let title = first_text(&[&theme["texts"]["title"], &json!(short_name)]);
                    let sessions: Vec<SessionRow> = [5, 24 * 60, 3 * 24 * 60]
                        .iter()
                        .map(|m| new_session(&title, kind, start(*m), duration, capacity, now))
                        .collect();
                    let first = sessions[0].id.clone();
                    d.sessions.extend(sessions);
                    for name in &SAMPLE_NAMES[..3] {
                        book(d, &first, name, "booked");
                    }
                } else {
                    let visit = new_session(&short_name, kind, start(0), duration, capacity, now);
                    let later = new_session(&short_name, kind, start(26 * 60), duration, capacity, now);
                    let (visit_id, later_id) = (visit.id.clone(), later.id.clone());
                    d.sessions.extend([visit, later]);
                    book(d, &visit_id, SAMPLE_NAMES[0], first_status);
                    book(d, &later_id, SAMPLE_NAMES[1], "booked");
                }
                // Two paid sample orders for the host's Orders tab (live shopping, fundraising).
                for (i, product) in products.iter().take(2).enumerate() {
                    let name = SAMPLE_NAMES[3 + i];
                    let at = iso(now - (2 - i as i64) * 60_000);
                    d.orders.push(OrderRow {
                        id: new_id("o"),
                        product_id: product.id.clone(),
                        product_name: product.name.clone(),
                        quantity: 1,
                        amount: product.price,
                        currency: product.currency.clone(),
                        buyer_name: name.into(),
                        buyer_email: sample_email(name),
                        status: "paid".into(),
                        created_at: at.clone(),
                        paid_at: Some(at),
                        token_hash: sha256_hex(&random_text(24)),
                        checkout_id: String::new(),
                    });
                }
            }
            d.settings.insert("seeded".into(), json!(iso(now)));
            Ok(())
        })
    }

    // ---- Public endpoints ----------------------------------------------------------------------------------------

    /// The free times on a day: every `durationMin` from 09:00 to 17:00 in `KIT_TIMEZONE`, weekdays, future only.
    pub fn slots(&self, date: &str) -> Result<Value> {
        if !valid_date(date) {
            return Err(Error::kit(422, "invalid_date", "Use a date like 2026-12-30."));
        }
        self.ensure_seeded()?;
        let slots = self.store.read(|d| self.slot_list(d, date));
        Ok(json!({ "date": date, "timezone": self.timezone(), "slots": slots }))
    }

    fn slot_list(&self, d: &Data, date: &str) -> Vec<Slot> {
        let tz = self.timezone();
        let duration = duration_of(&self.use_case()).max(5);
        let taken: Vec<&str> = d
            .bookings
            .iter()
            .filter(|b| b.status != "cancelled")
            .filter_map(|b| d.session(&b.session_id))
            .filter(|s| s.kind == "slot")
            .map(|s| s.starts_at.as_str())
            .collect();
        let now = self.now_ms();
        let mut out = Vec::new();
        if weekend(date, &tz) {
            return out;
        }
        let mut minutes = 9 * 60;
        while minutes + duration <= 17 * 60 {
            let at = zoned(date, (minutes / 60) as u32, (minutes % 60) as u32, &tz);
            if at > now {
                let starts_at = iso(at);
                out.push(Slot { available: !taken.contains(&starts_at.as_str()), starts_at });
            }
            minutes += duration;
        }
        out
    }

    fn slot_offered(&self, d: &Data, starts_at: &str) -> bool {
        let day = local(ms_of(starts_at), &self.timezone()).format("%Y-%m-%d").to_string();
        self.slot_list(d, &day).iter().any(|s| s.starts_at == starts_at)
    }

    /// The upcoming and live classes / webinars, soonest first.
    pub fn sessions(&self) -> Result<Value> {
        self.ensure_seeded()?;
        let now = self.now_ms();
        let sessions = self.store.read(|d| {
            let mut rows: Vec<&SessionRow> = d
                .sessions
                .iter()
                .filter(|s| (s.kind == "group" || s.kind == "webinar") && s.status != "ended" && ends_at_ms(s) > now)
                .collect();
            rows.sort_by(|a, b| a.starts_at.cmp(&b.starts_at));
            rows.into_iter().map(|s| self.session_public(d, s)).collect::<Vec<_>>()
        });
        Ok(json!({ "sessions": sessions }))
    }

    pub async fn create_booking(&self, data: &Map<String, Value>) -> Result<Value> {
        self.ensure_seeded()?;
        let u = self.use_case();
        let kind = session_kind(&u);
        let field = |key: &str| text_of(data.get(key).unwrap_or(&Value::Null));
        let name = cut(field("name").trim(), 60);
        let email = field("email").trim().to_lowercase();
        if name.is_empty() {
            return Err(Error::invalid("Please enter your name."));
        }
        if (kind != "queue" || !email.is_empty()) && !valid_email(&email) {
            return Err(Error::invalid("Please enter a valid e-mail address."));
        }
        let notes = cut(field("notes").trim(), 500);
        let guest_token = random_text(32);
        // Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
        let payment = if self.paid_bookings() { self.payment() } else { None };
        let (short_name, duration, full) = (
            s(&u["shortName"]).to_string(),
            duration_of(&u),
            first_of(&[copy_text(&u, &["book", "full"]), "This session is full."]).to_string(),
        );
        let starts = data.get("startsAt").and_then(parse_value);
        let session_id = field("sessionId");

        let (session_id, booking_id) = self.store.write(|d| {
            let now = self.now_ms();
            let session = match kind {
                "slot" => {
                    let Some(ms) = starts.filter(|ms| *ms >= now) else {
                        return Err(Error::kit(422, "invalid_slot", "Please pick one of the free times."));
                    };
                    let starts_at = iso(ms);
                    if !self.slot_offered(d, &starts_at) {
                        return Err(Error::kit(422, "invalid_slot", "Please pick one of the free times."));
                    }
                    let clash = d.bookings.iter().any(|b| {
                        b.status != "cancelled"
                            && d.session(&b.session_id).is_some_and(|s| s.kind == "slot" && s.starts_at == starts_at)
                    });
                    if clash {
                        return Err(Error::kit(409, "taken", "Someone just booked this time. Please pick another."));
                    }
                    let session = new_session(&short_name, kind, starts_at, duration, 1, now);
                    d.sessions.push(session.clone());
                    session
                }
                "queue" => {
                    let session = new_session(&short_name, kind, iso(now), duration, 1, now);
                    d.sessions.push(session.clone());
                    session
                }
                _ => {
                    let Some(session) =
                        d.session(&session_id).filter(|s| s.kind == kind && ends_at_ms(s) >= now).cloned()
                    else {
                        return Err(Error::not_found("This session is not available any more."));
                    };
                    if d.active_count(&session.id) >= session.capacity {
                        return Err(Error::kit(409, "full", full.clone()));
                    }
                    session
                }
            };
            let status = if kind == "queue" { "waiting" } else { "booked" };
            let new = NewBooking {
                session_id: &session.id,
                name: &name,
                email: &email,
                notes: &notes,
                status,
                token_hash: sha256_hex(&guest_token),
                payment: payment.as_ref(),
                paid: false,
            };
            let booking = booking_row(new, now);
            let id = booking.id.clone();
            d.bookings.push(booking);
            Ok((session.id, id))
        })?;

        // Live mode: the Meet Hour meeting is scheduled at once (the host dashboard shows "Scheduled on Meet Hour").
        if !self.demo() {
            self.ensure_meeting(&session_id).await?;
            if kind == "webinar" && !email.is_empty() {
                let meeting_id = self.session_row(&session_id).map(|s| s.meeting_id).unwrap_or_default();
                if !meeting_id.is_empty() {
                    // Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
                    let _ = self.meethour.add_registrant(&self.account(), &meeting_id, &name, &email).await;
                }
            }
        }
        Ok(
            json!({ "booking": self.booking_json(&booking_id), "session": self.session_json(&session_id), "guestToken": guest_token }),
        )
    }

    fn guest_booking(&self, id: &str, token: &str) -> Result<BookingRow> {
        match self.booking_row(id) {
            Some(b) if !token.is_empty() && same(&b.token_hash, &sha256_hex(token)) => Ok(b),
            _ => Err(not_found_booking()),
        }
    }

    fn booking_with_session(&self, booking_id: &str) -> Result<Value> {
        self.store.read(|d| {
            let b = d.booking(booking_id).ok_or_else(not_found_booking)?;
            let s = d.session(&b.session_id).ok_or_else(not_found_booking)?;
            Ok(json!({ "booking": booking_public(b), "session": self.session_public(d, s) }))
        })
    }

    pub async fn get_booking(&self, id: &str, token: &str) -> Result<Value> {
        let b = self.guest_booking(id, token)?;
        self.sync_booking_payment(&b).await?;
        self.booking_with_session(&b.id)
    }

    fn set_booking_status(&self, id: &str, status: &str) -> Result<()> {
        let now = iso(self.now_ms());
        self.store.write(|d| {
            if let Some(b) = d.booking_mut(id) {
                b.status = status.into();
                b.updated_at = now;
            }
            Ok(())
        })
    }

    pub fn checkin(&self, id: &str, token: &str) -> Result<Value> {
        let b = self.guest_booking(id, token)?;
        if b.status == "booked" {
            self.set_booking_status(&b.id, "waiting")?;
        }
        Ok(json!({ "booking": self.booking_json(&b.id) }))
    }

    pub async fn join(&self, id: &str, token: &str) -> Result<Value> {
        let b = self.guest_booking(id, token)?;
        let session = self.session_row(&b.session_id).ok_or_else(not_found_booking)?;
        let u = self.use_case();
        let now = self.now_ms();
        if b.status == "cancelled" {
            return Err(Error::kit(409, "cancelled", "This booking was cancelled."));
        }
        let b = self.sync_booking_payment(&b).await?;
        if b.payment_status == "unpaid" {
            return Err(Error::kit(
                402,
                "payment_required",
                first_of(&[copy_text(&u, &["pay", "required"]), "Please pay to join."]),
            ));
        }
        if admits(&u) && b.status != "admitted" && b.status != "joined" {
            return Err(Error::kit(409, "not_admitted", "Please wait to be let in."));
        }
        if !admits(&u) && !self.demo() {
            if now < ms_of(&session.starts_at) - self.join_early_minutes() * 60_000 {
                return Err(Error::kit(409, "too_early", "It is too early to join.")
                    .with("startsAt", session.starts_at.clone()));
            }
            if now > ends_at_ms(&session) {
                return Err(Error::kit(409, "ended", "This session has ended."));
            }
        }
        // Id and role come from the booking, never from the request body.
        let answer = self.meeting_join(&session.id, "guest", &b.name, &b.email, &format!("guest-{}", b.id)).await?;
        self.set_booking_status(&b.id, "joined")?;
        Ok(json!({ "join": answer }))
    }

    /// Creates the Meet Hour meeting for a session when it has none yet (live mode).
    async fn ensure_meeting(&self, session_id: &str) -> Result<()> {
        let Some(s) = self.session_row(session_id).filter(|s| s.meeting_id.is_empty()) else { return Ok(()) };
        let passcode: String =
            random_text(6).chars().map(|c| if c.is_ascii_alphanumeric() { c } else { 'x' }).take(8).collect();
        let tz = self.timezone();
        let start = ms_of(&s.starts_at);
        let account = self.account();
        let (meeting_id, created) = if s.kind == "webinar" {
            let end = start + s.duration_min * 60_000;
            (
                self.meethour.schedule_webinar(&account, &s.title, &local(start, &tz), &local(end, &tz), &tz).await?,
                String::new(),
            )
        } else {
            let options = self.conference().meeting_options;
            let meeting = Meeting {
                title: &s.title,
                start: local(start, &tz),
                timezone: &tz,
                duration_min: s.duration_min,
                passcode: &passcode,
                options: &options,
                ghost_owner: self.observer_use_case(),
            };
            self.meethour.schedule_meeting(&account, &meeting).await?
        };
        let passcode = first_of(&[&created, &passcode]).to_string();
        self.store.write(|d| {
            if let Some(s) = d.session_mut(session_id) {
                s.meeting_id = meeting_id;
                s.passcode = passcode;
            }
            Ok(())
        })
    }

    /// The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
    /// host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's
    /// own e-mail on a `ghost_owner` meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
    async fn meeting_join(&self, session_id: &str, role: &str, name: &str, email: &str, user_id: &str) -> Result<Join> {
        let observer = role == "observer";
        let mut conf = self.conference();
        if observer {
            conf = for_observer(conf);
        }
        let (ui, config) = (ui_config(&conf), config_for(&conf));
        let mut conference = for_join(&conf);
        let mut name = name.to_string();
        if observer {
            // In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for
            // them), and in the mobile apps no invite, recording or live streaming.
            conference.config.insert("startWithAudioMuted".into(), json!(true));
            conference.config.insert("startWithVideoMuted".into(), json!(true));
            for flag in ["invite.enabled", "recording.enabled", "live-streaming.enabled"] {
                conference.feature_flags.insert(flag, false);
            }
            if self.demo() {
                name.push_str(" (observer)");
            }
        }
        let api_base = self.api_base();
        let mut answer = Join {
            domain: self.domain(),
            meeting_id: String::new(),
            jwt: String::new(),
            passcode: String::new(),
            api_key: String::new(),
            display_name: name.clone(),
            role: role.into(),
            demo: false,
            expires_at: String::new(),
            script_url: format!("{api_base}/libs/{}/external_api.min.js", self.sdk_release()),
            api_base,
            conference,
            join_url: String::new(),
            observer_visible: None,
        };

        if self.demo() {
            // The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
            let demo_role = if role == "host" { "host" } else { "guest" };
            let s = self.session_row(session_id).ok_or_else(|| Error::not_found("This session was not found."))?;
            let running = !s.meeting_id.is_empty()
                && crate::times::parse_time(&s.demo_expires_at).is_some_and(|exp| exp > self.now_ms() + 30_000);
            let mut request = DemoRequest {
                role: demo_role,
                name: &name,
                meeting_id: if running { s.meeting_id.as_str() } else { "" },
                options: &conf.meeting_options,
                ui: &ui,
                config: &conf.config,
            };
            let url = self.demo_url();
            let token = match self.meethour.demo_token(&url, &request).await {
                Err(e) if e.meethour_reason() == Some(&json!("unknown_meeting")) => {
                    request.meeting_id = ""; // that demo meeting ended: start a new one
                    self.meethour.demo_token(&url, &request).await?
                }
                other => other?,
            };
            self.store.write(|d| {
                if let Some(s) = d.session_mut(session_id) {
                    s.meeting_id = token.meeting_id.clone();
                    s.passcode = token.passcode.clone();
                    s.demo_expires_at = token.expires_at.clone();
                }
                Ok(())
            })?;
            // The meeting runs on the conference the demo service issued the token for.
            answer.domain = first_of(&[&token.domain, &self.domain()]).to_string();
            answer.join_url = meethour::join_url(&answer.domain, &token.meeting_id, &token.passcode, &token.jwt);
            answer.meeting_id = token.meeting_id;
            answer.jwt = token.jwt;
            answer.passcode = token.passcode;
            answer.api_key = token.api_key;
            answer.demo = true;
            answer.expires_at = token.expires_at;
            if observer {
                answer.observer_visible = Some(true);
            }
            return Ok(answer);
        }

        self.ensure_meeting(session_id).await?;
        let s = self.session_row(session_id).ok_or_else(|| Error::not_found("This session was not found."))?;
        let account = self.account();
        let jwt = if observer {
            self.meethour.observer_token(&account, &s.meeting_id, &name, &ui, config.as_ref()).await?
        } else if s.kind == "webinar" {
            self.meethour.webinar_token(&account, &s.meeting_id, role == "host", &name, email, user_id).await?
        } else {
            let person = Person { id: user_id, name: &name, email, host: role == "host" };
            self.meethour.join_token(&account, &s.meeting_id, &person, &ui, config.as_ref()).await?
        };
        answer.join_url = meethour::join_url(&self.domain(), &s.meeting_id, &s.passcode, &jwt);
        answer.meeting_id = s.meeting_id.clone();
        answer.jwt = jwt;
        answer.passcode = s.passcode.clone();
        answer.api_key = self.env("MEETHOUR_API_KEY");
        answer.expires_at = iso(ends_at_ms(&s));
        if observer {
            answer.observer_visible = Some(false);
        }
        Ok(answer)
    }

    // ---- Payments (contract › Use case features › Payments) ------------------------------------------------------

    /// Pays for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest
    /// opens (`checkoutUrl`). Already paid: the booking as it is, no new checkout.
    pub async fn pay(&self, id: &str, token: &str, return_url: &Value, origin: &str) -> Result<Value> {
        let b = self.guest_booking(id, token)?;
        if b.payment_status == "none" || b.payment_status.is_empty() {
            return Err(Error::kit(409, "no_payment", "This booking needs no payment."));
        }
        let b = self.sync_booking_payment(&b).await?;
        if b.payment_status == "paid" {
            return Ok(json!({ "booking": booking_public(&b) }));
        }
        if self.payment_provider() == "test" {
            self.mark_booking_paid(&b.id)?;
            return Ok(json!({ "booking": self.booking_json(&b.id) }));
        }
        let session = self.session_row(&b.session_id).ok_or_else(not_found_booking)?;
        let title = match self.payment().and_then(|p| p.label).filter(|l| !l.is_empty()) {
            Some(label) => format!("{label}: {}", session.title),
            None => session.title.clone(),
        };
        let back = self.back_to(return_url, origin, &format!("/visit/{}/waiting", b.id));
        let currency = b.currency.clone().unwrap_or_default();
        let checkout = Checkout {
            reference: &b.id,
            metadata_key: "booking_id",
            name: &title,
            unit_amount: b.amount.unwrap_or(0),
            currency: &currency,
            quantity: 1,
            email: &b.email,
            return_url: &back,
        };
        let (checkout_id, checkout_url) = self.stripe().create_checkout(&checkout).await?;
        let now = iso(self.now_ms());
        self.store.write(|d| {
            if let Some(row) = d.booking_mut(&b.id) {
                row.checkout_id = checkout_id;
                row.updated_at = now;
            }
            Ok(())
        })?;
        Ok(json!({ "booking": booking_public(&b), "checkoutUrl": checkout_url }))
    }

    /// `GET /api/kit/products`: the products for sale (use cases with `payment.mode: "products"`, else none).
    pub fn products_for(&self, origin: &str) -> Value {
        let products: Vec<_> = self
            .products()
            .into_iter()
            .map(|mut p| {
                if p.image_url.starts_with('/') {
                    p.image_url = format!("{}{}", origin.trim_end_matches('/'), p.image_url);
                }
                p
            })
            .collect();
        json!({ "products": products })
    }

    /// Buys a product (or gives): amount = price × quantity; the buyer reads the order back with its `orderToken`.
    pub async fn create_order(&self, data: &Map<String, Value>, origin: &str) -> Result<Value> {
        let field = |key: &str| text_of(data.get(key).unwrap_or(&Value::Null));
        let product_id = field("productId");
        let product = self
            .products()
            .into_iter()
            .find(|p| !product_id.is_empty() && p.id == product_id)
            .ok_or_else(|| Error::not_found("This product was not found."))?;
        let n =
            quantity(data.get("quantity")).ok_or_else(|| Error::invalid("Please choose a quantity from 1 to 10."))?;
        let name = cut(field("name").trim(), 60);
        let email = field("email").trim().to_lowercase();
        if name.is_empty() {
            return Err(Error::invalid("Please enter your name."));
        }
        if !valid_email(&email) {
            return Err(Error::invalid("Please enter a valid e-mail address."));
        }
        let order_token = random_text(32);
        let order_id = new_id("o");
        let row = OrderRow {
            id: order_id.clone(),
            product_id: product.id.clone(),
            product_name: product.name.clone(),
            quantity: n,
            amount: product.price * n,
            currency: product.currency.clone(),
            buyer_name: name,
            buyer_email: email.clone(),
            status: "unpaid".into(),
            created_at: iso(self.now_ms()),
            paid_at: None,
            token_hash: sha256_hex(&order_token),
            checkout_id: String::new(),
        };
        self.store.write(|d| {
            d.orders.push(row);
            Ok(())
        })?;
        let mut answer = json!({ "orderToken": order_token });
        if self.payment_provider() == "test" {
            self.mark_order_paid(&order_id)?;
        } else {
            let back =
                self.back_to(data.get("returnUrl").unwrap_or(&Value::Null), origin, &format!("/?order={order_id}"));
            let checkout = Checkout {
                reference: &order_id,
                metadata_key: "order_id",
                name: &product.name,
                unit_amount: product.price,
                currency: &product.currency,
                quantity: n,
                email: &email,
                return_url: &back,
            };
            let (checkout_id, checkout_url) = self.stripe().create_checkout(&checkout).await?;
            self.store.write(|d| {
                if let Some(o) = d.order_mut(&order_id) {
                    o.checkout_id = checkout_id;
                }
                Ok(())
            })?;
            answer["checkoutUrl"] = json!(checkout_url);
        }
        answer["order"] =
            self.store.read(|d| d.order(&order_id).map(|o| json!(order_public(o)))).unwrap_or(Value::Null);
        Ok(answer)
    }

    pub async fn get_order(&self, id: &str, token: &str) -> Result<Value> {
        let order = self.store.read(|d| d.order(id).cloned());
        let Some(o) = order.filter(|o| !token.is_empty() && same(&o.token_hash, &sha256_hex(token))) else {
            return Err(Error::not_found("This order was not found."));
        };
        if o.status == "unpaid"
            && !o.checkout_id.is_empty()
            && self.payment_provider() == "stripe"
            && self.checkout_paid(&o.checkout_id).await
        {
            self.mark_order_paid(&o.id)?;
        }
        Ok(json!({ "order": self.store.read(|d| d.order(id).map(order_public)) }))
    }

    /// `POST /api/webhooks/stripe`. `Stripe-Signature` is checked first (400 and nothing changed when it is wrong); a
    /// paid `checkout.session.completed` marks its booking (`metadata.booking_id`) or order (`metadata.order_id`) paid.
    pub fn receive_stripe_webhook(&self, raw: &[u8], signature: &str) -> Result<Value> {
        if !stripe::verify_signature(raw, signature, &self.env("STRIPE_WEBHOOK_SECRET"), self.now_ms() / 1000) {
            return Err(Error::kit(400, "bad_signature", "The Stripe signature does not match."));
        }
        let event: Value =
            serde_json::from_slice(raw).map_err(|_| Error::kit(400, "invalid", "The webhook body is not JSON."))?;
        let object = &event["data"]["object"];
        let completed = event["type"] == json!("checkout.session.completed")
            || event["type"] == json!("checkout.session.async_payment_succeeded");
        if completed && object["payment_status"] == json!("paid") {
            if let Some(id) = object["metadata"]["booking_id"].as_str() {
                self.mark_booking_paid(id)?;
            }
            if let Some(id) = object["metadata"]["order_id"].as_str() {
                self.mark_order_paid(id)?;
            }
        }
        Ok(json!({ "received": true }))
    }

    /// Without webhooks (local development), asks Stripe whether the booking's Checkout Session is paid.
    async fn sync_booking_payment(&self, b: &BookingRow) -> Result<BookingRow> {
        if b.payment_status == "unpaid"
            && !b.checkout_id.is_empty()
            && self.payment_provider() == "stripe"
            && self.checkout_paid(&b.checkout_id).await
        {
            self.mark_booking_paid(&b.id)?;
            return self.booking_row(&b.id).ok_or_else(not_found_booking);
        }
        Ok(b.clone())
    }

    async fn checkout_paid(&self, checkout_id: &str) -> bool {
        match self.stripe().checkout_session(checkout_id).await {
            Ok(session) => session["payment_status"] == json!("paid"),
            Err(e) => {
                eprintln!("Stripe: {e:?}");
                false // Stripe not reachable: still unpaid; the next look asks again.
            }
        }
    }

    fn mark_booking_paid(&self, id: &str) -> Result<()> {
        let now = iso(self.now_ms());
        self.store.write(|d| {
            if let Some(b) = d.booking_mut(id).filter(|b| b.payment_status == "unpaid") {
                b.payment_status = "paid".into();
                b.paid_at = Some(now.clone());
                b.updated_at = now;
            }
            Ok(())
        })
    }

    fn mark_order_paid(&self, id: &str) -> Result<()> {
        let now = iso(self.now_ms());
        self.store.write(|d| {
            if let Some(o) = d.order_mut(id).filter(|o| o.status == "unpaid") {
                o.status = "paid".into();
                o.paid_at = Some(now);
            }
            Ok(())
        })
    }

    /// Where Stripe sends the buyer back: `returnUrl` when it is on this kit (`KIT_PUBLIC_URL`, else the address the
    /// request came in on), otherwise the kit's own page for that booking or order.
    fn back_to(&self, given: &Value, origin: &str, fallback_path: &str) -> String {
        let public = self.public_url();
        let base = if public.is_empty() { origin.trim_end_matches('/').to_string() } else { public };
        match given.as_str() {
            Some(url)
                if url.len() <= 2000
                    && (url == base
                        || url.starts_with(&format!("{base}/"))
                        || url.starts_with(&format!("{base}?"))) =>
            {
                url.into()
            }
            _ => format!("{base}{fallback_path}"),
        }
    }

    // ---- Host ----------------------------------------------------------------------------------------------------

    /// What the `kit_host` cookie holds: a hash of the host code, never the code itself.
    pub fn host_cookie_value(&self) -> String {
        sha256_hex(&format!("{}:meethour-kit-host", self.host_code()))
    }

    /// The host code (`X-Host-Code`, mobile). No host code configured: nobody.
    pub fn host_code_ok(&self, code: &str) -> bool {
        let host_code = self.host_code();
        !host_code.is_empty() && !code.is_empty() && same(&host_code, code)
    }

    /// The `kit_host` cookie (web).
    pub fn host_cookie_ok(&self, cookie: &str) -> bool {
        !self.host_code().is_empty() && !cookie.is_empty() && same(&self.host_cookie_value(), cookie)
    }

    pub fn overview(&self) -> Result<Value> {
        self.ensure_seeded()?;
        let now = self.now_ms();
        let mode = self.mode();
        Ok(self.store.read(|d| {
            let mut waiting = Vec::new();
            let mut queued: Vec<&BookingRow> = d.bookings.iter().filter(|b| b.status == "waiting").collect();
            queued.sort_by(|a, b| a.created_at.cmp(&b.created_at));
            for b in queued {
                if let Some(s) = d.session(&b.session_id).filter(|s| ends_at_ms(s) > now - 60 * 60_000) {
                    waiting.push(json!({ "booking": booking_public(b), "session": self.session_public(d, s) }));
                }
            }
            let mut sessions: Vec<&SessionRow> = d.sessions.iter().filter(|s| s.status != "ended" && ends_at_ms(s) > now).collect();
            sessions.sort_by(|a, b| a.starts_at.cmp(&b.starts_at));
            let upcoming: Vec<Value> = sessions
                .into_iter()
                .take(20)
                .map(|s| {
                    let mut bookings: Vec<&BookingRow> = d.bookings.iter().filter(|b| b.session_id == s.id && b.status != "cancelled").collect();
                    bookings.sort_by(|a, b| a.created_at.cmp(&b.created_at));
                    json!({ "session": self.session_public(d, s), "bookings": bookings.into_iter().map(booking_public).collect::<Vec<_>>() })
                })
                .collect();
            let events: Vec<WebhookEvent> = d.events.iter().rev().take(20).map(event_public).collect();
            // Newest first (orders were added oldest first).
            let mut orders: Vec<&OrderRow> = d.orders.iter().rev().collect();
            orders.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            let orders: Vec<Order> = orders.into_iter().take(20).map(order_public).collect();
            json!({ "waiting": waiting, "upcoming": upcoming, "events": events, "orders": orders, "mode": mode })
        }))
    }

    pub async fn create_session(&self, data: &Map<String, Value>) -> Result<Value> {
        let u = self.use_case();
        let kind = session_kind(&u);
        if kind != "group" && kind != "webinar" {
            return Err(Error::invalid("This kit books sessions from free times instead."));
        }
        let title = cut(text_of(data.get("title").unwrap_or(&Value::Null)).trim(), 120);
        let starts = data.get("startsAt").and_then(parse_value);
        let or_default =
            |key: &str, fallback: i64| data.get(key).and_then(number).filter(|n| *n != 0.0).unwrap_or(fallback as f64);
        let duration_min = or_default("durationMin", duration_of(&u)).clamp(5.0, 480.0) as i64;
        let capacity = or_default("capacity", capacity_of(&u)).clamp(1.0, 10000.0) as i64;
        let now = self.now_ms();
        let Some(ms) = starts.filter(|ms| !title.is_empty() && *ms >= now - 60_000) else {
            return Err(Error::invalid("Enter a title and a start time in the future."));
        };
        let session = new_session(&title, kind, iso(ms), duration_min, capacity, now);
        let id = session.id.clone();
        self.store.write(|d| {
            d.sessions.push(session);
            Ok(())
        })?;
        if !self.demo() {
            self.ensure_meeting(&id).await?;
        }
        Ok(json!({ "session": self.session_json(&id) }))
    }

    pub fn admit(&self, id: &str) -> Result<Value> {
        if self.booking_row(id).is_none() {
            return Err(not_found_booking());
        }
        self.set_booking_status(id, "admitted")?;
        Ok(json!({ "booking": self.booking_json(id) }))
    }

    pub async fn host_join(&self, session_id: &str, name: &Value) -> Result<Value> {
        let s = self.session_row(session_id).ok_or_else(|| Error::not_found("This session was not found."))?;
        let display = cut(first_of(&[&text_of(name), s_of(&self.use_case()["hostLabel"])]), 60);
        let answer = self.meeting_join(&s.id, "host", &display, "", "host").await?;
        self.store.write(|d| {
            if let Some(s) = d.session_mut(session_id) {
                s.status = "live".into();
            }
            Ok(())
        })?;
        Ok(json!({ "join": answer }))
    }

    /// Observe silently (use cases with `observer: true`): a join with the read-only ghost toolbar.
    pub async fn host_observe(&self, session_id: &str, name: &Value) -> Result<Value> {
        if !self.observer_use_case() {
            return Err(Error::not_found("This kit has no silent observer."));
        }
        let s = self.session_row(session_id).ok_or_else(|| Error::not_found("This session was not found."))?;
        let display = cut(first_of(&[&text_of(name), s_of(&self.use_case()["hostLabel"])]), 48);
        let answer = self.meeting_join(&s.id, "observer", &display, &self.env("MEETHOUR_USERNAME"), "observer").await?;
        Ok(json!({ "join": answer }))
    }

    pub async fn host_contacts(&self) -> Result<Value> {
        let contacts: Vec<Contact> = if self.demo() {
            SAMPLE_NAMES
                .iter()
                .enumerate()
                .map(|(i, n)| Contact { id: format!("demo-{}", i + 1), name: n.to_string(), email: sample_email(n) })
                .collect()
        } else {
            self.meethour.contacts(&self.account()).await?
        };
        Ok(json!({ "contacts": contacts }))
    }

    pub async fn host_recordings(&self) -> Result<Value> {
        let recordings: Vec<Recording> =
            if self.demo() { Vec::new() } else { self.meethour.recordings(&self.account()).await? };
        Ok(json!({ "recordings": recordings }))
    }

    // ---- Webhooks ------------------------------------------------------------------------------------------------

    /// Records a webhook from Meet Hour after checking its signature; `join_meeting` marks the session live.
    pub fn receive_webhook(&self, raw: &[u8], signature: &str) -> Result<Value> {
        if !meethour::verify_signature(raw, signature, &self.webhook_secret()) {
            return Err(Error::kit(401, "bad_signature", "The webhook signature does not match."));
        }
        let body: Value = serde_json::from_slice(raw).map_err(|_| Error::invalid("The webhook body is not JSON."))?;
        let data = body.get("data").cloned();
        let meeting_id = match &data {
            Some(d @ Value::Object(_)) if !d["meeting_id"].is_null() => scalar(&d["meeting_id"]),
            Some(d @ Value::Object(_)) => scalar(&d["room"]),
            _ => String::new(),
        };
        let event_id = first_of(&[&scalar(&body["event_id"]), &new_id("e")]).to_string();
        let kind = first_of(&[&scalar(&body["event_type"]), "unknown"]).to_string();
        let event = EventRow {
            event_id: cut(&event_id, 128),
            kind: cut(&kind, 64),
            meeting_id: cut(&meeting_id, 128),
            received_at: iso(self.now_ms()),
            verified: true,
            data: data.filter(|d| !d.is_null()),
        };
        self.store.write(|d| {
            d.events.push(event);
            // Only the latest 200 events are kept.
            let extra = d.events.len().saturating_sub(200);
            d.events.drain(..extra);
            if kind == "join_meeting" && !meeting_id.is_empty() {
                for s in d.sessions.iter_mut().filter(|s| s.meeting_id == meeting_id) {
                    s.status = "live".into();
                }
            }
            Ok(())
        })?;
        Ok(json!({ "ok": true }))
    }

    /// Sends a signed sample event to this kit's own receiver (its listening address), so the host sees the webhook
    /// path work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is
    /// checked in-process.
    pub async fn webhook_test(&self) -> Result<Value> {
        let body = serde_json::to_vec(&json!({
            "event_type": "test", "event_id": new_id("e"), "timestamp": self.now_ms() / 1000,
            "data": { "meeting_id": "TEST", "message": "Webhook test from the kit" },
        }))?;
        let signature = meethour::sign(&body, &self.webhook_secret());
        let failed =
            || Error::kit(502, "webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.");
        let mut reached = false;
        if let Some(own) = &self.self_url {
            let request = crate::http::HttpRequest {
                method: "POST",
                url: format!("{own}/api/webhooks/meethour"),
                headers: vec![
                    ("Content-Type", "application/json".into()),
                    ("Accept", "application/json".into()),
                    ("X-Signature", signature.clone()),
                ],
                body: body.clone(),
            };
            if let Ok(response) = self.http.send(request).await {
                if !(200..300).contains(&response.status) {
                    return Err(failed());
                }
                reached = true;
            }
        }
        if !reached {
            self.receive_webhook(&body, &signature).map_err(|_| failed())?;
        }
        Ok(json!({ "event": self.store.read(|d| d.events.last().map(event_public)) }))
    }
}

fn s_of(v: &Value) -> &str {
    s(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emails_quantities_and_secrets() {
        for good in ["a@b.co", "jordan.reyes+kit@example.com"] {
            assert!(valid_email(good), "{good}");
        }
        for bad in ["", "a", "a@b", "a b@c.d", "@b.co", "a@.co", "a@b.", "a@@b.co"] {
            assert!(!valid_email(bad), "{bad}");
        }
        assert_eq!(quantity(None), Some(1));
        assert_eq!(quantity(Some(&json!(3))), Some(3));
        assert_eq!(quantity(Some(&json!("4"))), Some(4));
        for bad in [json!(0), json!(11), json!(2.5), json!(2.0), json!("two"), json!(true), json!([1])] {
            assert_eq!(quantity(Some(&bad)), None, "{bad}");
        }
        let token = random_text(32);
        assert!(token.len() >= 43 && !token.contains(['+', '/', '=']));
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "ab"));
    }
}
