//! The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
//! with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
//! review). The templates (`templates/*.html`, minijinja) are the Laravel stack's Blade views, ported; each page gets
//! its texts here and the `#kit-data` JSON for its script; `static/js/*.js` (Laravel's files as they are) does the rest
//! with the kit API. The templates, CSS and scripts are built into the binary; the theme photos are read from disk.

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use axum::extract::{Path, State};
use axum::http::{StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use minijinja::{AutoEscape, Environment, Value as Tmpl};
use serde_json::{Map, Value, json};

use crate::config::{copy_text, first_text, flow_of, s, string_list, text_vars};
use crate::kit::Kit;
use crate::service::sha256_hex;

/// The files under `static/`, built in: path → (bytes, content type).
const STATIC: [(&str, &[u8], &str); 9] = [
    ("css/kit.css", include_bytes!("../static/css/kit.css"), "text/css; charset=utf-8"),
    ("js/kit.js", include_bytes!("../static/js/kit.js"), "text/javascript; charset=utf-8"),
    ("js/book.js", include_bytes!("../static/js/book.js"), "text/javascript; charset=utf-8"),
    ("js/waiting.js", include_bytes!("../static/js/waiting.js"), "text/javascript; charset=utf-8"),
    ("js/visit.js", include_bytes!("../static/js/visit.js"), "text/javascript; charset=utf-8"),
    ("js/host.js", include_bytes!("../static/js/host.js"), "text/javascript; charset=utf-8"),
    ("js/shop.js", include_bytes!("../static/js/shop.js"), "text/javascript; charset=utf-8"),
    ("favicon.ico", include_bytes!("../static/favicon.ico"), "image/x-icon"),
    ("robots.txt", include_bytes!("../static/robots.txt"), "text/plain; charset=utf-8"),
];

const TEMPLATES: [(&str, &str); 9] = [
    ("layout.html", include_str!("../templates/layout.html")),
    ("shop.html", include_str!("../templates/shop.html")),
    ("home.html", include_str!("../templates/home.html")),
    ("book.html", include_str!("../templates/book.html")),
    ("waiting.html", include_str!("../templates/waiting.html")),
    ("visit.html", include_str!("../templates/visit.html")),
    ("host.html", include_str!("../templates/host.html")),
    ("host_session.html", include_str!("../templates/host_session.html")),
    ("404.html", include_str!("../templates/404.html")),
];

/// Feather icons, the set the Meet Hour dashboard themes name (theme icon, `featureIcons`, `videoFeatureIcons`):
/// feather.json is feather-icons 4.29.2 (MIT licence, <https://feathericons.com>).
fn feather() -> &'static HashMap<String, String> {
    static ICONS: OnceLock<HashMap<String, String>> = OnceLock::new();
    ICONS.get_or_init(|| serde_json::from_str(include_str!("feather.json")).expect("feather.json is JSON"))
}

/// A Feather icon as inline SVG (decorative: hidden from screen readers).
pub fn icon(name: &str, size: u32) -> String {
    let name = if feather().contains_key(name) { name } else { "circle" };
    format!(
        "<span style=\"display:inline-flex;line-height:0\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{size}\" height=\"{size}\" \
         viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" \
         class=\"feather feather-{}\" aria-hidden=\"true\" focusable=\"false\">{}</svg></span>",
        escape_html(name),
        feather()[name]
    )
}

/// Text for HTML: `& < > " '` (the formatter of every template).
pub fn escape_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            c => out.push(c),
        }
    }
    out
}

/// JSON for `<script type="application/json">`: `<`, `>` and `&` written as `\u003c` ..., so no text can end the script
/// element.
pub fn script_json(v: &Value) -> String {
    v.to_string()
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('&', "\\u0026")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

// Currencies without minor units (Stripe's zero-decimal currencies) and the symbols the shop writes prices with.
const ZERO_DECIMAL: [&str; 16] =
    ["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"];
const SYMBOLS: [(&str, &str); 12] = [
    ("USD", "$"),
    ("EUR", "€"),
    ("GBP", "£"),
    ("INR", "₹"),
    ("JPY", "¥"),
    ("AUD", "A$"),
    ("CAD", "CA$"),
    ("NZD", "NZ$"),
    ("SGD", "S$"),
    ("HKD", "HK$"),
    ("BRL", "R$"),
    ("MXN", "MX$"),
];

fn thousands(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}

/// An amount in minor units (cents) as text (`$32.00`, `¥500`, `12.00 CHF`). The page scripts format the rest.
pub fn money(amount: i64, currency: &str) -> String {
    let c = currency.to_uppercase();
    let n = if ZERO_DECIMAL.contains(&c.as_str()) {
        thousands(amount)
    } else {
        let sign = if amount < 0 && amount > -100 { "-" } else { "" };
        format!("{sign}{}.{:02}", thousands(amount / 100), (amount % 100).abs())
    };
    match SYMBOLS.iter().find(|(code, _)| *code == c) {
        Some((_, symbol)) => format!("{symbol}{n}"),
        None => format!("{n} {c}"),
    }
}

// ---- Templates ----------------------------------------------------------------------------------------------------

pub struct Pages {
    env: Environment<'static>,
}

impl Pages {
    pub fn new() -> Pages {
        let mut env = Environment::new();
        for (name, source) in TEMPLATES {
            env.add_template(name, source).expect("the templates parse");
        }
        // Static files are linked with a short hash of their content, so browsers fetch a changed file again.
        let versions: HashMap<&'static str, String> = STATIC
            .iter()
            .map(|(path, bytes, _)| (*path, sha256_hex(&String::from_utf8_lossy(bytes))[..10].to_string()))
            .collect();
        env.add_function("asset", move |path: String| match versions.get(path.as_str()) {
            Some(v) => format!("/{path}?v={v}"),
            None => format!("/{path}"),
        });
        env.add_function("icon", |name: String, size: u32| Tmpl::from_safe_string(icon(&name, size)));
        // Text is escaped (& < > " '); none and undefined write nothing.
        env.set_formatter(|out, state, value| {
            if value.is_none() || value.is_undefined() {
                return Ok(());
            }
            if matches!(state.auto_escape(), AutoEscape::Html) && !value.is_safe() {
                let text = value.as_str().map_or_else(|| value.to_string(), String::from);
                out.write_str(&escape_html(&text))?;
                return Ok(());
            }
            minijinja::escape_formatter(out, state, value)
        });
        Pages { env }
    }
}

impl Kit {
    fn render(&self, status: StatusCode, name: &str, view: &Value) -> Response {
        let html = self.pages.env.get_template(name).and_then(|t| t.render(Tmpl::from_serialize(view)));
        match html {
            Ok(html) => (status, [(header::CONTENT_TYPE, "text/html; charset=utf-8")], html).into_response(),
            Err(e) => {
                eprintln!("page {name}: {e:#}");
                (StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong. Please try again.").into_response()
            }
        }
    }

    /// The page frame (`templates/layout.html`): brand, links, theme colours (light and dark), the page's script data.
    fn layout(&self, title: &str, page: Option<Value>, scripts: &[&str]) -> Map<String, Value> {
        let (theme, u) = (self.theme(), self.use_case());
        let flow = flow_of(&u);
        let book_label = if flow == "queue" { copy_text(&u, &["cta"]) } else { copy_text(&u, &["book", "title"]) };
        let year: i32 = crate::times::iso(self.now_ms())[..4].parse().unwrap_or(2027);
        let view = json!({
            "title": title,
            "appName": self.app_name(),
            "description": first_text(&[&theme["texts"]["text2"], &theme["summary"]]),
            // The colours come from theme.rs: hex values only (safe_hex), so the CSS is safe to write as it is.
            "themeCss": crate::theme::theme_css(&theme),
            "logo": theme["logo"].as_str().filter(|l| !l.is_empty()),
            "brandIcon": first_text(&[&theme["icon"], &json!("video")]),
            "bookLink": string_list(&u["pages"]).iter().any(|p| p == "book") || flow == "queue",
            "bookLabel": self.fill(book_label),
            "hostLabel": u["hostLabel"],
            "demo": self.demo(),
            "whiteLabel": u["whiteLabel"] == json!(true),
            "year": year,
            "pageJson": page.as_ref().map(script_json),
            "scripts": scripts,
        });
        view.as_object().cloned().unwrap_or_default()
    }

    /// One tile of the home page per pair: a feature, a step.
    fn cards(&self, pairs: &Value, icons: &Value, fallback_icon: &str, filled: bool) -> Vec<Value> {
        let names = string_list(icons);
        let vars = text_vars(&self.use_case());
        pairs
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .enumerate()
            .map(|(i, pair)| {
                let (mut title, mut text) = (s(&pair[0]).to_string(), s(&pair[1]).to_string());
                if filled {
                    (title, text) = (crate::config::fill(&title, &vars), crate::config::fill(&text, &vars));
                }
                let icon = names.get(i).filter(|n| !n.is_empty()).map_or(fallback_icon, String::as_str);
                json!({ "no": i + 1, "title": title, "text": text, "icon": icon })
            })
            .collect()
    }

    /// The shop panel (`payment.mode: "products"`: live shopping, fundraising), or null.
    fn shop(&self, compact: bool) -> Value {
        let products = self.products();
        if products.is_empty() {
            return Value::Null;
        }
        let u = self.use_case();
        let (c, pay) = (&u["copy"]["shop"], &u["copy"]["pay"]);
        let provider = self.payment_provider();
        let note = if provider == "test" {
            first_text(&[&pay["test"], &json!("Test payment: no money is taken.")])
        } else {
            String::new()
        };
        let label = |key: &str, fallback: &str| self.fill(&first_text(&[&c[key], &json!(fallback)]));
        let data = json!({ "copy": c, "pay": pay, "provider": provider, "vars": text_vars(&u) });
        let products: Vec<Value> = products
            .iter()
            .map(|p| json!({ "id": p.id, "name": p.name, "description": p.description, "price": money(p.price, &p.currency), "imageUrl": p.image_url }))
            .collect();
        json!({
            "compact": compact, "title": label("title", "Shop"), "note": note, "quantity": label("quantity", "Quantity"),
            "buy": label("buy", "Buy"), "products": products, "dataJson": script_json(&data),
        })
    }

    /// What the waiting room and the meeting page need for the payment step (paid bookings).
    fn pay_page(&self, mut page: Value) -> Value {
        if !self.paid_bookings() {
            page["pay"] = Value::Null;
            page["payments"] = Value::Null;
            return page;
        }
        page["pay"] = self.use_case()["copy"]["pay"].clone();
        page["payments"] = json!(self.payment());
        page["icons"] = json!({ "pay": icon("credit-card", 22) });
        page
    }

    pub fn not_found_page(&self) -> Response {
        let view = self.layout("Not found", None, &[]);
        self.render(StatusCode::NOT_FOUND, "404.html", &Value::Object(view))
    }
}

type S = State<Arc<Kit>>;

fn with(mut view: Map<String, Value>, extra: Value) -> Value {
    view.extend(extra.as_object().cloned().unwrap_or_default());
    Value::Object(view)
}

/// The theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop (use
/// cases that sell or take gifts), the theme's two feature sections and "How it works".
pub async fn home(State(k): S) -> Response {
    let (theme, u) = (k.theme(), k.use_case());
    let texts = &theme["texts"];
    let photo = s(&theme["photo"]);
    let photo = if photo.starts_with("http://") || photo.starts_with("https://") {
        photo.to_string()
    } else {
        format!("/{}", photo.trim_start_matches('/'))
    };
    let cta =
        if flow_of(&u) == "queue" || string_list(&u["pages"]).iter().any(|p| p == "book") { "/book" } else { "/host" };
    let shop = k.shop(false);
    let scripts: &[&str] = if shop.is_null() { &[] } else { &["js/shop.js"] };
    let view = with(
        k.layout("", None, scripts),
        json!({
            "photo": photo, "kicker": texts["title"], "text1": texts["text1"], "text2": texts["text2"],
            "cta": cta, "ctaLabel": k.fill(copy_text(&u, &["cta"])),
            "featuresTitle": texts["features_title"], "featuresText": texts["features_text"],
            "features": k.cards(&texts["features"], &theme["featureIcons"], "check", false),
            "summary": u["summary"], "steps": k.cards(&u["copy"]["steps"], &Value::Null, "", true),
            "videoTitle": texts["video_title"], "videoText": texts["video_text"],
            "videoFeatures": k.cards(&texts["videofeatures"], &theme["videoFeatureIcons"], "video", false),
            "themeSummary": theme["summary"], "shop": shop,
        }),
    );
    k.render(StatusCode::OK, "home.html", &view)
}

/// Free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
pub async fn book(State(k): S) -> Response {
    let u = k.use_case();
    let flow = flow_of(&u);
    let c = &u["copy"]["book"];
    let vars = text_vars(&u);
    let heading = if flow == "queue" { copy_text(&u, &["cta"]) } else { s(&c["title"]) };
    let page = json!({ "flow": flow, "copy": c, "vars": vars, "timezone": k.timezone() });
    let label = |key: &str, fallback: &str| k.fill(&first_text(&[&c[key], &json!(fallback)]));
    let notes = s(&c["notes"]);
    let view = with(
        k.layout("Book", Some(page), &["js/book.js"]),
        json!({
            "heading": k.fill(heading), "intro": k.fill(s(&c["intro"])), "flow": flow,
            "picker": matches!(flow, "one_to_one" | "group" | "webinar"), "emailRequired": flow != "queue",
            "slotsTitle": k.fill(s(&c["slots"])), "sessionsTitle": k.fill(s(&vars["nounPlural"])), "timezone": k.timezone(),
            "nameLabel": label("name", "Your name"), "emailLabel": label("email", "E-mail"),
            "notesLabel": if notes.is_empty() { String::new() } else { k.fill(notes) }, "submitLabel": label("submit", "Book"),
        }),
    );
    k.render(StatusCode::OK, "book.html", &view)
}

/// Shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with admit) or
/// when it is time to join (the rest). `static/js/waiting.js` keeps it up to date.
pub async fn waiting(State(k): S, Path(id): Path<String>) -> Response {
    let u = k.use_case();
    let mut copy = u["copy"]["waiting"].as_object().cloned().unwrap_or_default();
    copy.insert("done".into(), json!(copy_text(&u, &["book", "done"])));
    copy.insert("doneText".into(), json!(copy_text(&u, &["book", "doneText"])));
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    let demo_note =
        if k.demo() { u["copy"]["demo"]["booked"].as_str().map_or(Value::Null, |n| json!(n)) } else { Value::Null };
    let page = k.pay_page(json!({
        "id": id, "admit": crate::config::admits(&u), "flow": flow_of(&u), "copy": copy, "vars": text_vars(&u),
        "timezone": k.timezone(), "demoNote": demo_note,
    }));
    let view = Value::Object(k.layout("Waiting room", Some(page), &["js/waiting.js"]));
    k.render(StatusCode::OK, "waiting.html", &view)
}

/// The guest's meeting. `static/js/visit.js` asks the kit API for a join token and embeds the Meet Hour meeting (or
/// shows the payment step while a paid booking is unpaid). Use cases that sell show the shop under it.
pub async fn visit(State(k): S, Path(id): Path<String>) -> Response {
    let u = k.use_case();
    let vars = text_vars(&u);
    let page = k.pay_page(
        json!({ "id": id, "role": "guest", "copy": u["copy"]["visit"], "vars": vars, "timezone": k.timezone() }),
    );
    let shop = k.shop(true);
    let scripts: &[&str] = if shop.is_null() { &["js/visit.js"] } else { &["js/visit.js", "js/shop.js"] };
    let view = with(k.layout("Video call", Some(page), scripts), json!({ "noun": vars["noun"], "shop": shop }));
    k.render(StatusCode::OK, "visit.html", &view)
}

/// Sign in with the host code, see who is waiting and admit them, start a session as host, add sessions, Meeting
/// settings, webhooks, contacts, recordings and orders. `static/js/host.js` runs it.
pub async fn host(State(k): S) -> Response {
    let u = k.use_case();
    let c = &u["copy"];
    let theme = k.theme();
    let colors = &theme["colors"];
    let plan = first_text(&[&u["plan"], &json!("developer")]);
    // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
    let plan_badge =
        if plan == "webinar" { c["plan"]["webinar"].as_str().map_or(Value::Null, |b| json!(b)) } else { Value::Null };
    let page = json!({
        "title": k.fill(copy_text(&u, &["host", "title"])), "flow": flow_of(&u), "admit": crate::config::admits(&u), "copy": c["host"],
        "vars": text_vars(&u), "timezone": k.timezone(), "hint": if k.demo() { json!(k.host_code()) } else { Value::Null },
        "hostLabel": u["hostLabel"], "guestLabel": u["guestLabel"], "session": u["session"], "live": !k.demo(),
        "colors": { "primary": colors["primary"], "dark": colors["dark"], "accent": colors["accent"] },
        "plan": plan, "planBadge": plan_badge,
        "paidBookings": k.paid_bookings(), "pay": c["pay"], "payProvider": if k.payment().is_some() { json!(k.payment_provider()) } else { Value::Null },
        "shop": if k.products().is_empty() { Value::Null } else { c["shop"].clone() },
        "observer": if k.observer_use_case() { c["observer"].clone() } else { Value::Null },
        // Live mode: sessions whose Meet Hour meeting is scheduled say so.
        "scheduledLabel": first_text(&[&c["demo"]["scheduled"], &json!("Scheduled on Meet Hour")]),
    });
    let view = Value::Object(k.layout("Host dashboard", Some(page), &["js/host.js"]));
    k.render(StatusCode::OK, "host.html", &view)
}

/// The host's side of a session, joining as moderator (admits from the lobby, ends the meeting for everyone).
pub async fn host_session(State(k): S, Path(id): Path<String>) -> Response {
    let u = k.use_case();
    let page = json!({ "id": id, "role": "host", "hostLabel": u["hostLabel"], "vars": text_vars(&u), "copy": {} });
    let view = Value::Object(k.layout("Host", Some(page), &["js/visit.js"]));
    k.render(StatusCode::OK, "host_session.html", &view)
}

/// The host's silent observer view of a session (use cases with `observer: true`).
pub async fn observe(State(k): S, Path(id): Path<String>) -> Response {
    if !k.observer_use_case() {
        return k.not_found_page();
    }
    let u = k.use_case();
    let o = &u["copy"]["observer"];
    let page = json!({
        "id": id, "role": "observer", "hostLabel": u["hostLabel"], "vars": text_vars(&u), "copy": {},
        "observer": o, "icons": { "observer": icon("eye-off", 20) },
    });
    let view = Value::Object(k.layout(&first_text(&[&o["title"], &json!("Observing")]), Some(page), &["js/visit.js"]));
    k.render(StatusCode::OK, "host_session.html", &view)
}

pub fn not_found(k: &Kit) -> Response {
    k.not_found_page()
}

// ---- Files ----------------------------------------------------------------------------------------------------------

/// `css/kit.css`, the page scripts, `favicon.ico`, `robots.txt`, from the binary.
pub async fn static_file(State(k): S, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    match STATIC.iter().find(|(p, _, _)| *p == path) {
        Some((_, bytes, kind)) => {
            ([(header::CONTENT_TYPE, *kind), (header::CACHE_CONTROL, "public, max-age=3600")], *bytes).into_response()
        }
        None => k.not_found_page(),
    }
}

/// The 22 theme photos from `static/themes` on disk (`scripts/create-kit.mjs` puts them there).
pub async fn theme_photo(State(k): S, Path(file): Path<String>) -> Response {
    let safe = !file.is_empty()
        && !file.starts_with('.')
        && file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    let kind = match file.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()) {
        Some(ext) if ext == "jpg" || ext == "jpeg" => "image/jpeg",
        Some(ext) if ext == "png" => "image/png",
        Some(ext) if ext == "webp" => "image/webp",
        Some(ext) if ext == "md" => "text/markdown; charset=utf-8",
        _ => "application/octet-stream",
    };
    if !safe {
        return k.not_found_page();
    }
    match tokio::fs::read(k.root.join("static").join("themes").join(&file)).await {
        Ok(bytes) => {
            ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "public, max-age=86400")], bytes).into_response()
        }
        Err(_) => k.not_found_page(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn money_and_html() {
        assert_eq!(money(3200, "USD"), "$32.00");
        assert_eq!(money(123456789, "eur"), "€1,234,567.89");
        assert_eq!(money(500, "JPY"), "¥500");
        assert_eq!(money(1200, "CHF"), "12.00 CHF");
        assert_eq!(money(-50, "USD"), "$-0.50");
        assert_eq!(money(-12345, "USD"), "$-123.45");
        assert_eq!(
            escape_html(r#"<a href="x">Tom & Jerry's</a>"#),
            "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#x27;s&lt;/a&gt;"
        );
        assert_eq!(script_json(&json!({ "t": "</script><b>&" })), r#"{"t":"\u003c/script\u003e\u003cb\u003e\u0026"}"#);
        assert!(icon("nope", 20).contains("feather-circle"));
        assert!(icon("video", 22).contains("width=\"22\""));
    }
}
