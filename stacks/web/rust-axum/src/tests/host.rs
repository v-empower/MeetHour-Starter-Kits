//! Host sign-in (contract › Host endpoints): the host code, the `kit_host` cookie (web) and `X-Host-Code` (mobile).

use serde_json::json;

use super::*;
use crate::service::sha256_hex;

#[tokio::test]
async fn a_wrong_or_missing_code_is_refused() {
    let k = new_kit();
    for body in [json!({ "code": "wrong" }), json!({}), json!({ "code": ["demo"] })] {
        let r = k.post("/api/kit/host/login", body.clone()).await;
        assert!(r.status == 401 && r.json()["error"] == "host_auth", "{body} {}", r.body);
    }
    assert_eq!(k.get("/api/kit/host/overview").await.status, 401);
}

#[tokio::test]
async fn signing_in_sets_an_http_only_lax_cookie_with_a_hash_not_the_code() {
    let k = new_kit();
    let r = k.post("/api/kit/host/login", json!({ "code": "demo" })).await;
    assert!(r.status == 200 && r.json()["ok"] == true, "{}", r.body);
    let cookie = r.header("set-cookie");
    assert!(
        cookie.starts_with("kit_host=")
            && cookie.contains("HttpOnly")
            && cookie.contains("SameSite=Lax")
            && cookie.contains("Path=/")
            && !cookie.contains("Secure"),
        "{cookie}"
    );
    let value = cookie.split(';').next().unwrap().split_once('=').unwrap().1;
    assert!(value == sha256_hex("demo:meethour-kit-host") && !value.contains("demo"), "{value}");
    assert_eq!(k.get("/api/kit/host/overview").await.status, 200);
}

#[tokio::test]
async fn the_cookie_is_secure_when_the_kit_runs_on_https() {
    let k = new_kit();
    k.env(&[("KIT_PUBLIC_URL", "https://kit.example.com")]);
    assert!(k.post("/api/kit/host/login", json!({ "code": "demo" })).await.header("set-cookie").contains("Secure"));
}

#[tokio::test]
async fn mobile_apps_send_the_host_code_header() {
    let k = new_kit();
    assert_eq!(k.get_with("/api/kit/host/overview", &[("X-Host-Code", "demo")]).await.status, 200);
    assert_eq!(k.get_with("/api/kit/host/overview", &[("X-Host-Code", "nope")]).await.status, 401);
}

#[tokio::test]
async fn signing_out_clears_the_cookie() {
    let k = new_kit();
    k.host_login("demo").await;
    assert_eq!(k.post("/api/kit/host/logout", json!({})).await.status, 200);
    assert_eq!(k.get("/api/kit/host/overview").await.status, 401);
}

#[tokio::test]
async fn live_mode_needs_its_own_host_code() {
    let k = new_kit();
    k.live("");
    assert_eq!(k.post("/api/kit/host/login", json!({ "code": "demo" })).await.status, 401);
    assert_eq!(k.post("/api/kit/host/login", json!({ "code": "" })).await.status, 401);
    k.env(&[("HOST_ACCESS_CODE", "letmein")]);
    k.host_login("letmein").await;
}

#[tokio::test]
async fn a_cookie_signed_change_from_another_site_is_refused() {
    let k = new_kit();
    k.host_login("demo").await;
    assert_eq!(
        k.post_with("/api/kit/host/conference/reset", json!({}), &[("Origin", "https://evil.example")]).await.status,
        401
    );
    assert_eq!(
        k.post_with("/api/kit/host/conference/reset", json!({}), &[("Origin", "http://localhost")]).await.status,
        200
    );
}

#[tokio::test]
async fn every_host_route_needs_the_code_and_unknown_ones_answer_json() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let (bid, sid) = (booking_id(&r), session_id(&r));
    let routes = [
        ("GET", "/api/kit/host/overview".to_string()),
        ("GET", "/api/kit/host/contacts".into()),
        ("GET", "/api/kit/host/recordings".into()),
        ("GET", "/api/kit/host/conference".into()),
        ("POST", "/api/kit/host/conference".into()),
        ("POST", "/api/kit/host/conference/reset".into()),
        ("POST", "/api/kit/host/webhook-test".into()),
        ("POST", "/api/kit/host/sessions".into()),
        ("POST", format!("/api/kit/host/bookings/{bid}/admit")),
        ("POST", format!("/api/kit/host/sessions/{sid}/join")),
        ("POST", format!("/api/kit/host/sessions/{sid}/observe")),
        ("GET", "/api/kit/host/nope".into()),
    ];
    for (method, path) in &routes {
        let res = k.send(method, path, b"{}".to_vec(), &[]).await;
        assert!(res.status == 401 && res.json()["error"] == "host_auth", "{method} {path} {}", res.body);
    }
    k.host_login("demo").await;
    let res = k.get("/api/kit/host/nope").await;
    assert!(res.status == 404 && res.json()["error"] == "not_found", "{}", res.body);
}

#[tokio::test]
async fn the_host_dashboard_tabs() {
    let k = new_kit();
    k.host_login("demo").await;
    let o = k.get("/api/kit/host/overview").await.json();
    let keys: Vec<&String> = o.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["waiting", "upcoming", "events", "orders", "mode"]);
    let contacts = k.get("/api/kit/host/contacts").await.json()["contacts"].clone();
    assert!(contacts[0]["name"] == "Jordan Reyes" && contacts[1]["name"] == "Priya Nair", "{contacts}");
    assert_eq!(k.get("/api/kit/host/recordings").await.json(), json!({ "recordings": [] }));
}

#[tokio::test]
async fn sign_in_tries_are_limited() {
    let k = new_kit();
    for _ in 0..30 {
        k.post("/api/kit/host/login", json!({ "code": "wrong" })).await;
    }
    let r = k.post("/api/kit/host/login", json!({ "code": "demo" })).await;
    assert!(r.status == 429 && r.json()["error"] == "too_many", "{}", r.body);
}
