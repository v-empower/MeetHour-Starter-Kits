//! Webhook receivers: Meet Hour (`X-Signature`) and Stripe (`Stripe-Signature`). Nothing is stored or changed without
//! a good signature.

use serde_json::json;

use super::*;
use crate::meethour::sign;
use crate::stripe::signature_header;

fn signed(body: Value, secret: &str) -> (Vec<u8>, String) {
    let raw = body.to_string().into_bytes();
    let signature = sign(&raw, secret);
    (raw, signature)
}

fn events(k: &T) -> usize {
    k.kit.store.read(|d| d.events.len())
}

#[tokio::test]
async fn a_signed_meet_hour_webhook_is_stored_and_join_meeting_marks_the_session_live() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let sid = session_id(&r);
    k.kit
        .store
        .write(|d| {
            d.session_mut(&sid).unwrap().meeting_id = "MHR9".into();
            Ok(())
        })
        .unwrap();
    let (raw, signature) = signed(
        json!({ "event_type": "join_meeting", "event_id": "ev1", "timestamp": 1, "data": { "meeting_id": "MHR9", "name": "Jordan" } }),
        "demo-secret",
    );
    let res = k.send("POST", "/api/webhooks/meethour", raw, &[("X-Signature", &signature)]).await;
    assert_eq!(res.status, 200, "{}", res.body);
    assert_eq!(res.json(), json!({ "ok": true }));
    assert_eq!(k.kit.store.read(|d| d.session(&sid).unwrap().status.clone()), "live");
    k.host_login("demo").await;
    let event = k.get("/api/kit/host/overview").await.json()["events"][0].clone();
    assert!(
        event["id"] == "ev1"
            && event["type"] == "join_meeting"
            && event["meetingId"] == "MHR9"
            && event["verified"] == true,
        "{event}"
    );
    assert_eq!(event["data"], json!({ "meeting_id": "MHR9", "name": "Jordan" }));
}

#[tokio::test]
async fn a_bad_or_missing_signature_is_refused_and_nothing_is_stored() {
    let k = new_kit();
    let (raw, _) = signed(json!({ "event_type": "join_meeting" }), "demo-secret");
    let other = sign(&raw, "other-secret");
    for headers in [vec![("X-Signature", "bad")], vec![], vec![("X-Signature", other.as_str())]] {
        let res = k.send("POST", "/api/webhooks/meethour", raw.clone(), &headers).await;
        assert!(res.status == 401 && res.json()["error"] == "bad_signature", "{}", res.body);
    }
    assert_eq!(events(&k), 0);
}

#[tokio::test]
async fn the_signature_is_checked_with_the_live_secret_and_case_does_not_matter() {
    let k = new_kit();
    k.env(&[("MEETHOUR_WEBHOOK_SECRET", "whsec_meethour")]);
    let (raw, signature) = signed(json!({ "event_type": "exit_meeting", "data": { "room": "R1" } }), "whsec_meethour");
    assert_eq!(
        k.send("POST", "/api/webhooks/meethour", raw, &[("X-Signature", &signature.to_uppercase())]).await.status,
        200
    );
    assert_eq!(k.kit.store.read(|d| d.events[0].meeting_id.clone()), "R1");
    let (raw, signature) = signed(json!({ "event_type": "x" }), "demo-secret"); // demo-secret no longer counts
    assert_eq!(k.send("POST", "/api/webhooks/meethour", raw, &[("X-Signature", &signature)]).await.status, 401);
}

#[tokio::test]
async fn a_signed_body_that_is_not_json_is_refused() {
    let k = new_kit();
    let raw = b"not json".to_vec();
    let signature = sign(&raw, "demo-secret");
    assert_eq!(k.send("POST", "/api/webhooks/meethour", raw, &[("X-Signature", &signature)]).await.status, 422);
}

#[tokio::test]
async fn the_host_sends_a_signed_test_webhook_to_the_kit() {
    let k = new_kit();
    k.host_login("demo").await;
    let res = k.post("/api/kit/host/webhook-test", json!({})).await;
    assert_eq!(res.status, 200);
    let event = res.json()["event"].clone();
    assert!(event["type"] == "test" && event["verified"] == true && event["data"]["meeting_id"] == "TEST", "{event}");
}

#[tokio::test]
async fn the_webhook_test_posts_to_the_kits_own_address() {
    let k = new_kit();
    // A kit that can reach itself: the fake network hands the request to the kit's own receiver.
    let kit = Kit::new(Options {
        root: k.kit.root.clone(),
        env: HashMap::new(),
        transport: Some(k.fake.clone()),
        store_path: Some(k._dir.path().join("own.json")),
        self_url: Some("http://127.0.0.1:8080".into()),
    })
    .unwrap();
    let receiver = Arc::new(kit);
    let target = receiver.clone();
    k.fake.on_fn("POST", "127.0.0.1:8080/api/webhooks/meethour", move |c| {
        let raw = c.json.to_string();
        Some(match target.receive_webhook(raw.as_bytes(), &c.headers["X-Signature"]) {
            Ok(answer) => (200, answer),
            Err(_) => (401, json!({ "error": "bad_signature" })),
        })
    });
    let answer = receiver.webhook_test().await.unwrap();
    assert_eq!(answer["event"]["type"], "test");
    assert_eq!(k.fake.count("127.0.0.1:8080/api/webhooks/meethour"), 1);
}

#[tokio::test]
async fn only_the_latest_200_events_are_kept() {
    let k = new_kit();
    for i in 0..205 {
        let (raw, signature) = signed(json!({ "event_type": "test", "event_id": format!("e{i}") }), "demo-secret");
        k.send("POST", "/api/webhooks/meethour", raw, &[("X-Signature", &signature)]).await;
    }
    assert_eq!(events(&k), 200);
    assert_eq!(k.kit.store.read(|d| d.events.last().unwrap().event_id.clone()), "e204");
}

// ---- Stripe ---------------------------------------------------------------------------------------------------------

fn stripe_event(booking_id: &str, order_id: &str, payment_status: &str) -> Vec<u8> {
    let mut meta = json!({});
    if !booking_id.is_empty() {
        meta["booking_id"] = json!(booking_id);
    }
    if !order_id.is_empty() {
        meta["order_id"] = json!(order_id);
    }
    json!({ "type": "checkout.session.completed", "data": { "object": { "id": "cs_test_1", "payment_status": payment_status, "metadata": meta } } }).to_string().into_bytes()
}

fn stripe_header(k: &T, raw: &[u8], secret: &str, ago: i64) -> String {
    signature_header(raw, secret, k.kit.now_ms() / 1000 - ago)
}

#[tokio::test]
async fn a_signed_stripe_checkout_marks_the_booking_paid() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.stripe_on();
    let r = k.book(json!({})).await;
    let raw = stripe_event(&booking_id(&r), "", "paid");
    let header = stripe_header(&k, &raw, "whsec_kit", 0);
    let res = k.send("POST", "/api/webhooks/stripe", raw, &[("Stripe-Signature", &header)]).await;
    assert_eq!(res.status, 200, "{}", res.body);
    assert_eq!(res.json(), json!({ "received": true }));
    assert_eq!(
        k.as_guest("GET", &format!("/api/kit/bookings/{}", booking_id(&r)), &r, json!(null)).await.json()["booking"]["paymentStatus"],
        "paid"
    );
}

#[tokio::test]
async fn stripe_webhooks_with_a_bad_old_or_missing_signature_change_nothing() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.stripe_on();
    let r = k.book(json!({})).await;
    let raw = stripe_event(&booking_id(&r), "", "paid");
    let (other, old) = (stripe_header(&k, &raw, "whsec_other", 0), stripe_header(&k, &raw, "whsec_kit", 301));
    for headers in [
        vec![("Stripe-Signature", "t=1,v1=bad")],
        vec![("Stripe-Signature", other.as_str())],
        vec![("Stripe-Signature", old.as_str())],
        vec![],
    ] {
        let res = k.send("POST", "/api/webhooks/stripe", raw.clone(), &headers).await;
        assert!(res.status == 400 && res.json()["error"] == "bad_signature", "{headers:?} {}", res.body);
    }
    assert_eq!(k.kit.store.read(|d| d.booking(&booking_id(&r)).unwrap().payment_status.clone()), "unpaid");
}

#[tokio::test]
async fn stripe_webhooks_need_the_webhook_secret() {
    let k = new_kit();
    let raw = stripe_event("b_1", "", "paid");
    let header = stripe_header(&k, &raw, "", 0);
    assert_eq!(k.send("POST", "/api/webhooks/stripe", raw, &[("Stripe-Signature", &header)]).await.status, 400);
}

#[tokio::test]
async fn an_unpaid_checkout_leaves_it_unpaid_and_orders_are_marked_paid_too() {
    let k = new_kit();
    k.use_case("live-shopping");
    k.stripe_on();
    let order = k
        .post("/api/kit/orders", json!({ "productId": "p_1", "name": "Jordan", "email": "jordan@example.com" }))
        .await
        .json();
    let id = order["order"]["id"].as_str().unwrap().to_string();
    let status = |k: &T| k.kit.store.read(|d| d.order(&id).map(|o| (o.status.clone(), o.paid_at.is_some())).unwrap());
    let raw = stripe_event("", &id, "unpaid");
    let header = stripe_header(&k, &raw, "whsec_kit", 0);
    k.send("POST", "/api/webhooks/stripe", raw, &[("Stripe-Signature", &header)]).await;
    assert_eq!(status(&k), ("unpaid".into(), false));
    let raw = stripe_event("", &id, "paid");
    let header = stripe_header(&k, &raw, "whsec_kit", 0);
    k.send("POST", "/api/webhooks/stripe", raw, &[("Stripe-Signature", &header)]).await;
    assert_eq!(status(&k), ("paid".into(), true));
}
