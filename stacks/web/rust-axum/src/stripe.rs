//! Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
//! `Stripe-Signature` of webhooks. The kit uses the kit owner's own Stripe account (`STRIPE_SECRET_KEY`; test keys
//! work); without a key it uses test payments and nothing here is called.
//!
//! API reference: <https://docs.stripe.com/api/checkout/sessions>

use std::sync::Arc;

use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::Sha256;
use subtle::ConstantTimeEq;

use crate::error::{Error, Result};
use crate::http::{HttpRequest, Transport};
use crate::meethour::{USER_AGENT, hex};

pub const API: &str = "https://api.stripe.com/v1";

/// Webhook timestamps older (or newer) than this many seconds are refused.
pub const TOLERANCE: i64 = 300;

/// One line item to pay for.
pub struct Checkout<'a> {
    /// The booking or order id (`client_reference_id` and metadata).
    pub reference: &'a str,
    /// `booking_id` or `order_id`.
    pub metadata_key: &'a str,
    pub name: &'a str,
    /// Minor units (cents).
    pub unit_amount: i64,
    pub currency: &'a str,
    pub quantity: i64,
    /// Only sent when the person gave one: Stripe refuses an empty one.
    pub email: &'a str,
    /// `success_url` and `cancel_url`.
    pub return_url: &'a str,
}

/// Calls Stripe with a secret key.
pub struct Stripe {
    pub http: Arc<dyn Transport>,
    pub secret_key: String,
}

fn unavailable() -> Error {
    Error::Stripe {
        status: 503,
        code: "payment_unavailable",
        message: "Stripe could not be reached. Please try again.".into(),
    }
}

impl Stripe {
    async fn call(&self, method: &'static str, path: &str, form: Option<String>) -> Result<Value> {
        let mut headers = vec![
            ("Authorization", format!("Bearer {}", self.secret_key)),
            ("Accept", "application/json".into()),
            ("User-Agent", USER_AGENT.into()),
        ];
        if form.is_some() {
            headers.push(("Content-Type", "application/x-www-form-urlencoded".into()));
        }
        let request =
            HttpRequest { method, url: format!("{API}{path}"), headers, body: form.unwrap_or_default().into_bytes() };
        let response = self.http.send(request).await.map_err(|_| unavailable())?;
        let data = serde_json::from_slice::<Value>(&response.body).ok().filter(Value::is_object);
        match data {
            Some(data) if (200..300).contains(&response.status) => Ok(data),
            data => {
                let message = data
                    .as_ref()
                    .and_then(|d| d["error"]["message"].as_str())
                    .map_or_else(|| format!("Stripe answered HTTP {}", response.status), String::from);
                Err(Error::Stripe { status: 502, code: "payment_failed", message })
            }
        }
    }

    /// Makes a Checkout Session (`POST /v1/checkout/sessions`, form-encoded) and answers its id and url.
    pub async fn create_checkout(&self, c: &Checkout<'_>) -> Result<(String, String)> {
        // The form is built before the call (the serializer cannot be held across an await).
        let form = {
            let mut form = form_urlencoded::Serializer::new(String::new());
            form.append_pair("mode", "payment")
                .append_pair("line_items[0][price_data][currency]", &c.currency.to_lowercase())
                .append_pair("line_items[0][price_data][unit_amount]", &c.unit_amount.to_string())
                .append_pair(
                    "line_items[0][price_data][product_data][name]",
                    &c.name.chars().take(250).collect::<String>(),
                )
                .append_pair("line_items[0][quantity]", &c.quantity.to_string());
            if !c.email.is_empty() {
                form.append_pair("customer_email", c.email);
            }
            form.append_pair("client_reference_id", c.reference)
                .append_pair(&format!("metadata[{}]", c.metadata_key), c.reference)
                .append_pair("success_url", c.return_url)
                .append_pair("cancel_url", c.return_url);
            form.finish()
        };
        let data = self.call("POST", "/checkout/sessions", Some(form)).await?;
        match (data["id"].as_str(), data["url"].as_str()) {
            (Some(id), Some(url)) if !id.is_empty() && !url.is_empty() => Ok((id.into(), url.into())),
            _ => Err(Error::Stripe {
                status: 502,
                code: "payment_failed",
                message: "Stripe did not return a payment page.".into(),
            }),
        }
    }

    /// Reads a Checkout Session back (`payment_status` is `paid` once the money is taken).
    pub async fn checkout_session(&self, id: &str) -> Result<Value> {
        let id: String = form_urlencoded::byte_serialize(id.as_bytes()).collect();
        self.call("GET", &format!("/checkout/sessions/{id}"), None).await
    }
}

/// Checks `Stripe-Signature`: `t=<unix>,v1=<hex>[,v1=...]`. v1 is the hex HMAC-SHA256 of `<t>.<raw body>` with the
/// webhook's signing secret, compared in constant time; `t` must be within [`TOLERANCE`] of now. No secret: never
/// valid.
pub fn verify_signature(body: &[u8], header: &str, secret: &str, now_secs: i64) -> bool {
    if secret.is_empty() || header.trim().is_empty() {
        return false;
    }
    let mut stamp: Option<i64> = None;
    let mut signatures = Vec::new();
    for part in header.split(',') {
        let (key, value) = part.trim().split_once('=').unwrap_or((part.trim(), ""));
        match key {
            "t" if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) => stamp = value.parse().ok(),
            "v1" if !value.is_empty() => signatures.push(value.trim().to_ascii_lowercase()),
            _ => {}
        }
    }
    let Some(stamp) = stamp else { return false };
    if signatures.is_empty() || (now_secs - stamp).abs() > TOLERANCE {
        return false;
    }
    let expected = sign(body, secret, stamp);
    // Every signature is compared: no early exit.
    signatures.iter().fold(false, |ok, s| ok | bool::from(expected.as_bytes().ct_eq(s.as_bytes())))
}

/// The header Stripe would send for a body (tests).
#[cfg(test)]
pub fn signature_header(body: &[u8], secret: &str, stamp: i64) -> String {
    format!("t={stamp},v1={}", sign(body, secret, stamp))
}

fn sign(body: &[u8], secret: &str, stamp: i64) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC takes any key");
    mac.update(format!("{stamp}.").as_bytes());
    mac.update(body);
    hex(&mac.finalize().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stripe_signature_check() {
        let body = br#"{"type":"checkout.session.completed"}"#;
        let now = 1_767_000_000;
        let header = signature_header(body, "whsec_kit", now);
        assert!(verify_signature(body, &header, "whsec_kit", now));
        assert!(verify_signature(body, &header, "whsec_kit", now + 299));
        assert!(!verify_signature(body, &header, "whsec_kit", now + 301), "too old");
        assert!(!verify_signature(body, &header, "whsec_kit", now - 301), "from the future");
        assert!(!verify_signature(body, &header, "other", now));
        assert!(!verify_signature(body, &header, "", now));
        assert!(!verify_signature(b"{}", &header, "whsec_kit", now));
        assert!(!verify_signature(body, "t=1,v1=bad", "whsec_kit", now));
        assert!(
            !verify_signature(body, &format!("v1={}", &header[header.find("v1=").unwrap() + 3..]), "whsec_kit", now),
            "no t"
        );
        // A second v1 (Stripe rolling the secret) still matches.
        let two = format!("t={now},v1=deadbeef,{}", &header[header.find("v1=").unwrap()..]);
        assert!(verify_signature(body, &two, "whsec_kit", now));
    }
}
