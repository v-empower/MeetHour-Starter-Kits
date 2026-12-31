//! Kit configuration: which theme and use case this app is (`kit.config.json`, overridable with `KIT_THEME` and
//! `KIT_USE_CASE`), read from `kit/catalog.json` (the 22 Meet Hour dashboard themes and the use cases with their
//! texts), and the kit's environment (`contract/kit-api.md` › Environment). Empty values fall back to the defaults here.

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::kit::Kit;
use crate::times;

// ---- JSON values ------------------------------------------------------------------------------------------------

/// A JSON value as `&str` ("" for anything that is not a string).
pub fn s(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}

/// The first value that is a non-empty string.
pub fn first_text(values: &[&Value]) -> String {
    values.iter().find_map(|v| v.as_str().filter(|t| !t.is_empty())).unwrap_or("").to_string()
}

/// The first of some texts that is not empty.
pub fn first_of<'a>(values: &[&'a str]) -> &'a str {
    values.iter().copied().find(|v| !v.is_empty()).unwrap_or("")
}

/// A request value as text (numbers too); anything else is empty.
pub fn text_of(v: &Value) -> String {
    match v {
        Value::String(t) => t.clone(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

/// A JSON number (or numeric text); `None` for anything else, booleans included.
pub fn number(v: &Value) -> Option<f64> {
    let n = match v {
        Value::Number(n) => n.as_f64()?,
        Value::String(t) => t.trim().parse::<f64>().ok()?,
        _ => return None,
    };
    n.is_finite().then_some(n)
}

/// JavaScript's idea of a value that counts (not null, false, 0 or "").
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::String(t) => !t.is_empty(),
        Value::Number(n) => n.as_f64() != Some(0.0),
        _ => true,
    }
}

/// The first n characters (not bytes).
pub fn cut(text: &str, n: usize) -> String {
    text.chars().take(n).collect()
}

pub fn string_list(v: &Value) -> Vec<String> {
    v.as_array().map(|l| l.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// An object's fields (an empty map for anything else).
pub fn fields(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

fn empty_value(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(t) => t.is_empty(),
        Value::Array(l) => l.is_empty(),
        Value::Object(m) => m.is_empty(),
        _ => false,
    }
}

/// `#rrggbb` in lower case, or "" when it is not one.
pub fn hex_color(v: &str) -> String {
    let v = v.trim();
    let ok = v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit());
    if ok { v.to_ascii_lowercase() } else { String::new() }
}

/// A colour 55% of the way to black (the brand's dark shade for footers and bands).
pub fn mix_dark(hex: &str) -> String {
    let n = u32::from_str_radix(&hex[1..7], 16).unwrap_or(0);
    let c = |v: u32| (f64::from(v) * 0.45 + 0.5) as u32;
    format!("#{:02x}{:02x}{:02x}", c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255))
}

/// Puts the use case's words into a text (`{noun}`, `{host}`, `{guest}` ...) and starts it with a capital letter.
pub fn fill(text: &str, vars: &Map<String, Value>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let word_len = after.find(|c: char| !(c.is_alphanumeric() || c == '_')).unwrap_or(after.len());
        let word = &after[..word_len];
        match vars.get(word).and_then(Value::as_str) {
            Some(value) if !word.is_empty() && after[word_len..].starts_with('}') => {
                out.push_str(value);
                rest = &after[word_len + 1..];
            }
            _ => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    let mut chars = out.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => out,
    }
}

// ---- The use case's fields the code reads often -----------------------------------------------------------------

pub fn flow_of(u: &Value) -> &str {
    s(&u["flow"])
}

pub fn admits(u: &Value) -> bool {
    u["admit"] == json!(true)
}

/// A text of the use case's copy: `copy_text(u, &["book", "title"])`.
pub fn copy_text<'a>(u: &'a Value, path: &[&str]) -> &'a str {
    s(path.iter().fold(&u["copy"], |v, p| &v[*p]))
}

pub fn duration_of(u: &Value) -> i64 {
    number(&u["session"]["durationMin"]).unwrap_or(0.0) as i64
}

pub fn capacity_of(u: &Value) -> i64 {
    number(&u["session"]["capacity"]).unwrap_or(0.0) as i64
}

/// The words texts are filled with: `{noun}`, `{nounPlural}`, `{host}`, `{guest}`.
pub fn text_vars(u: &Value) -> Map<String, Value> {
    let mut vars = Map::new();
    vars.insert("noun".into(), json!(s(&u["session"]["noun"])));
    vars.insert("nounPlural".into(), json!(s(&u["session"]["nounPlural"])));
    vars.insert("host".into(), json!(s(&u["hostLabel"]).to_lowercase()));
    vars.insert("guest".into(), json!(s(&u["guestLabel"]).to_lowercase()));
    vars
}

/// The kind of session the use case's flow books.
pub fn session_kind(u: &Value) -> &'static str {
    match flow_of(u) {
        "queue" => "queue",
        "group" => "group",
        "webinar" => "webinar",
        _ => "slot",
    }
}

// ---- Payments and products (contract › Use case features › Payments) --------------------------------------------

/// The use case's payment with the `.env` overrides; `GET /api/kit/config` answers it as `payments`.
#[derive(Clone, Serialize)]
pub struct Payment {
    pub provider: &'static str,
    pub mode: &'static str,
    pub price: Option<i64>,
    pub currency: Option<String>,
    pub label: Option<String>,
}

/// What `GET /api/kit/products` answers.
#[derive(Clone, Serialize)]
pub struct Product {
    pub id: String,
    pub name: String,
    pub description: String,
    pub price: i64,
    pub currency: String,
    #[serde(rename = "imageUrl")]
    pub image_url: String,
}

fn currency_code(v: &str) -> Option<String> {
    let v = v.trim().to_uppercase();
    (v.len() == 3 && v.chars().all(|c| c.is_ascii_uppercase())).then_some(v)
}

impl Kit {
    fn find_theme(&self, key: &str) -> Option<Value> {
        self.catalog()["themes"].as_array()?.iter().find(|t| t["key"] == json!(key)).cloned()
    }

    /// The customer's own brand (`my-brand` kits) or one of the 22 dashboard themes.
    pub fn theme(&self) -> Value {
        let config = self.kit_config();
        let key = first_of(&[&self.env("KIT_THEME"), s(&config["theme"])]).to_string();
        if key == "my-brand" {
            let base = self.find_theme("corporate").unwrap_or_else(|| self.catalog()["themes"][0].clone());
            return self.brand_theme(base, &config);
        }
        self.find_theme(&key).or_else(|| self.find_theme("clinic")).unwrap_or(Value::Null)
    }

    /// "My brand": `.env` (`KIT_BRAND_NAME`, `KIT_BRAND_PRIMARY`, `KIT_BRAND_ACCENT`, `KIT_BRAND_LOGO_URL`, written by
    /// the Studio download) over `kit.config.json` `brand` over the corporate theme (texts, photo, icons). A
    /// `KIT_BRAND_PRIMARY` sets all the colours: `primary_hover` is the same colour and `dark` is it 55% of the way
    /// to black.
    fn brand_theme(&self, base: Value, config: &Value) -> Value {
        let brand = &config["brand"];
        let env_primary = hex_color(&self.env("KIT_BRAND_PRIMARY"));
        let primary = if env_primary.is_empty() {
            first_text(&[&brand["colors"]["primary"], &base["colors"]["primary"]])
        } else {
            env_primary.clone()
        };
        let mut accent = hex_color(&self.env("KIT_BRAND_ACCENT"));
        if accent.is_empty() {
            accent = first_text(&[&brand["colors"]["accent"], &base["colors"]["accent"]]);
        }
        let colors = if env_primary.is_empty() {
            let mut c = fields(&base["colors"]);
            c.extend(fields(&brand["colors"]));
            c.insert("accent".into(), json!(accent));
            Value::Object(c)
        } else {
            json!({ "primary": primary, "primary_hover": primary, "dark": mix_dark(&primary), "accent": accent, "on_primary": "#ffffff" })
        };
        let env_logo = self.env("KIT_BRAND_LOGO_URL");
        let logo = if env_logo.starts_with("https://") { json!(env_logo) } else { brand["logo"].clone() };
        let mut texts = fields(&base["texts"]);
        texts.extend(fields(&brand["texts"]).into_iter().filter(|(_, v)| !empty_value(v)));
        let mut out = fields(&base);
        out.extend(fields(brand));
        let name = first_of(&[&self.env("KIT_BRAND_NAME"), &first_text(&[&brand["name"], &base["name"]])]).to_string();
        out.insert("key".into(), json!("my-brand"));
        out.insert("name".into(), json!(name));
        out.insert("colors".into(), colors);
        out.insert("logo".into(), logo);
        out.insert("texts".into(), Value::Object(texts));
        Value::Object(out)
    }

    pub fn use_case(&self) -> Value {
        let cases = &self.catalog()["useCases"];
        let config = self.kit_config();
        let theme = self.theme();
        let own = self.env("KIT_USE_CASE");
        let key = first_of(&[&own, s(&config["useCase"]), s(&theme["defaultUseCase"]), "telehealth"]);
        match &cases[key] {
            Value::Object(_) => cases[key].clone(),
            _ => cases["telehealth"].clone(),
        }
    }

    pub fn app_name(&self) -> String {
        let config = self.kit_config();
        let brand_name = if first_of(&[&self.env("KIT_THEME"), s(&config["theme"])]) == "my-brand" {
            first_of(&[&self.env("KIT_BRAND_NAME"), s(&config["brand"]["name"])]).to_string()
        } else {
            String::new()
        };
        first_of(&[&self.env("KIT_APP_NAME"), s(&config["appName"]), &brand_name, s(&self.theme()["name"])]).to_string()
    }

    /// A text with the use case's words in it.
    pub fn fill(&self, text: &str) -> String {
        fill(text, &text_vars(&self.use_case()))
    }

    // ---- Environment ---------------------------------------------------------------------------------------------

    /// `live` when the four Meet Hour account values are set, else `demo`.
    pub fn mode(&self) -> &'static str {
        let keys = ["MEETHOUR_CLIENT_ID", "MEETHOUR_CLIENT_SECRET", "MEETHOUR_USERNAME", "MEETHOUR_PASSWORD"];
        if keys.iter().any(|k| self.env(k).is_empty()) { "demo" } else { "live" }
    }

    pub fn demo(&self) -> bool {
        self.mode() == "demo"
    }

    pub fn webhook_secret(&self) -> String {
        let secret = self.env("MEETHOUR_WEBHOOK_SECRET");
        if secret.is_empty() && self.demo() { "demo-secret".into() } else { secret }
    }

    pub fn api_base(&self) -> String {
        first_of(&[&self.env("MEETHOUR_API_BASE"), "https://api.meethour.io"]).trim_end_matches('/').to_string()
    }

    pub fn domain(&self) -> String {
        first_of(&[&self.env("MEETHOUR_CONFERENCE_DOMAIN"), "meethour.io"]).to_string()
    }

    pub fn sdk_release(&self) -> String {
        first_of(&[&self.env("MEETHOUR_SDK_RELEASE"), "v2.4.6"]).to_string()
    }

    pub fn demo_url(&self) -> String {
        first_of(&[&self.env("MEETHOUR_DEMO_TOKEN_URL"), "https://api.meethour.io/api/v1.2/starter-kits/demo/token"])
            .to_string()
    }

    /// `HOST_ACCESS_CODE`; `demo` in demo mode when empty; required in live mode.
    pub fn host_code(&self) -> String {
        let code = self.env("HOST_ACCESS_CODE");
        if code.is_empty() && self.demo() { "demo".into() } else { code }
    }

    pub fn timezone(&self) -> String {
        let tz = self.env("KIT_TIMEZONE");
        if !tz.is_empty() && times::zone(&tz).is_some() { tz } else { "UTC".into() }
    }

    pub fn join_early_minutes(&self) -> i64 {
        number(&json!(self.env("KIT_JOIN_EARLY_MINUTES"))).map_or(10, |n| n as i64)
    }

    /// `KIT_PUBLIC_URL` without the trailing slash, or "" when not set.
    pub fn public_url(&self) -> String {
        self.env("KIT_PUBLIC_URL").trim_end_matches('/').to_string()
    }

    // ---- Payments ------------------------------------------------------------------------------------------------

    /// `stripe` with `STRIPE_SECRET_KEY`, else `test` (the Pay button marks it paid, nothing is charged).
    pub fn payment_provider(&self) -> &'static str {
        if self.env("STRIPE_SECRET_KEY").is_empty() { "test" } else { "stripe" }
    }

    /// `None` when the use case takes no payments.
    pub fn payment(&self) -> Option<Payment> {
        let u = self.use_case();
        let p = &u["payment"];
        match s(&p["mode"]) {
            "products" => Some(Payment {
                provider: self.payment_provider(),
                mode: "products",
                price: None,
                currency: self.products().first().map(|p| p.currency.clone()),
                label: None,
            }),
            "booking" => {
                let mut amount = number(&p["price"]).map_or(0, |n| (n as i64).max(0));
                // KIT_PRICE: whole cents only ("4900"); anything else keeps the use case's price.
                let own = self.env("KIT_PRICE");
                if own.bytes().all(|b| b.is_ascii_digit())
                    && let Ok(n) = own.parse::<i64>()
                    && n > 0
                {
                    amount = n;
                }
                let currency = currency_code(&self.env("KIT_CURRENCY"))
                    .unwrap_or_else(|| first_text(&[&p["currency"], &json!("USD")]).to_uppercase());
                let label = first_text(&[&p["label"], &json!("Booking")]);
                Some(Payment {
                    provider: self.payment_provider(),
                    mode: "booking",
                    price: Some(amount),
                    currency: Some(currency),
                    label: Some(label),
                })
            }
            _ => None,
        }
    }

    /// A new booking is unpaid until the guest pays.
    pub fn paid_bookings(&self) -> bool {
        self.payment().is_some_and(|p| p.mode == "booking" && p.price.unwrap_or(0) > 0)
    }

    /// The products for sale when the use case's `payment.mode` is `products`: `kit.config.json` `products` replaces
    /// the use case's list. Products without an id or a price are left out.
    pub fn products(&self) -> Vec<Product> {
        let u = self.use_case();
        if u["payment"]["mode"] != json!("products") {
            return Vec::new();
        }
        let config = self.kit_config();
        let rows = match &config["products"] {
            Value::Array(own) => own.clone(),
            _ => u["products"].as_array().cloned().unwrap_or_default(),
        };
        rows.iter()
            .filter(|p| p.is_object())
            .filter_map(|p| {
                let id = match &p["id"] {
                    Value::String(t) => t.trim().to_string(),
                    Value::Number(n) => n.to_string(),
                    _ => String::new(),
                };
                let price = number(&p["price"]).unwrap_or(0.0) as i64;
                if id.is_empty() || price <= 0 {
                    return None;
                }
                let currency = currency_code(s(&p["currency"])).unwrap_or_else(|| "USD".into());
                let image = first_text(&[&p["imageUrl"], &p["image"]]);
                let image_url =
                    if image.starts_with("https://") || image.starts_with('/') { image } else { String::new() };
                Some(Product {
                    name: cut(first_of(&[s(&p["name"]), &id]), 120),
                    id: cut(&id, 64),
                    description: cut(s(&p["description"]), 300),
                    price,
                    currency,
                    image_url,
                })
            })
            .collect()
    }

    pub fn observer_use_case(&self) -> bool {
        self.use_case()["observer"] == json!(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fills_texts_with_the_use_case_words() {
        let vars = text_vars(
            &json!({ "hostLabel": "Doctor", "guestLabel": "Patient", "session": { "noun": "visit", "nounPlural": "visits" } }),
        );
        assert_eq!(fill("{host} dashboard", &vars), "Doctor dashboard");
        assert_eq!(fill("your {noun} with the {host}", &vars), "Your visit with the doctor");
        assert_eq!(fill("all {nounPlural}, {unknown} and {", &vars), "All visits, {unknown} and {");
        assert_eq!(fill("", &vars), "");
        assert_eq!(fill("élan {guest}", &vars), "Élan patient");
    }

    #[test]
    fn values() {
        assert_eq!(mix_dark("#0ea5e9"), "#064a69");
        assert_eq!(hex_color(" #0EA5E9 "), "#0ea5e9");
        assert_eq!(hex_color("0ea5e9"), "");
        assert!(truthy(&json!(1)) && !truthy(&json!(0)) && !truthy(&json!("")) && truthy(&json!([])));
        assert_eq!(number(&json!("12")), Some(12.0));
        assert_eq!(number(&json!(true)), None);
        assert_eq!(number(&json!("inf")), None);
        assert_eq!(cut("héllo", 2), "hé");
    }
}
