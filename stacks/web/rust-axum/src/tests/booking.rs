//! Booking rules for every flow (contract › Public endpoints), the waiting room and joining in demo mode.

use serde_json::json;

use super::*;
use crate::service::sha256_hex;

const MONDAY_8AM: &str = "2027-01-04T08:00:00Z";

#[tokio::test]
async fn slots_every_duration_from_9_to_17_on_weekdays_in_the_kit_time_zone() {
    let k = new_kit();
    k.at(ms(MONDAY_8AM));
    let r = k.get("/api/kit/slots?date=2027-01-04").await.json();
    assert_eq!((r["date"].as_str(), r["timezone"].as_str()), (Some("2027-01-04"), Some("UTC")));
    let slots = r["slots"].as_array().unwrap();
    assert_eq!(slots[0], json!({ "startsAt": "2027-01-04T09:00:00.000Z", "available": true }));
    assert_eq!(slots.last().unwrap()["startsAt"], "2027-01-04T16:30:00.000Z");
    assert_eq!(slots.len(), 16, "telehealth: 30 minutes");
    assert_eq!(k.get("/api/kit/slots?date=2027-01-09").await.json()["slots"], json!([]), "Saturday");
    k.env(&[("KIT_TIMEZONE", "Europe/Berlin")]);
    k.at(ms(MONDAY_8AM) - 2 * 3_600_000);
    assert_eq!(
        k.get("/api/kit/slots?date=2027-01-04").await.json()["slots"][0]["startsAt"],
        "2027-01-04T08:00:00.000Z"
    );
}

#[tokio::test]
async fn slots_are_future_only_and_a_bad_date_is_refused() {
    let k = new_kit();
    k.at(ms("2027-01-04T12:10:00Z"));
    assert_eq!(
        k.get("/api/kit/slots?date=2027-01-04").await.json()["slots"][0]["startsAt"],
        "2027-01-04T12:30:00.000Z"
    );
    for bad in ["2027-02-30", "tomorrow", ""] {
        let r = k.get(&format!("/api/kit/slots?date={bad}")).await;
        assert!(r.status == 422 && r.json()["error"] == "invalid_date", "{bad}");
    }
}

#[tokio::test]
async fn a_slot_is_booked_once_and_only_a_free_time_can_be_booked() {
    let k = new_kit();
    let at = k.first_free_slot().await;
    let r = k.book(json!({ "startsAt": at })).await;
    assert_eq!(r["booking"]["status"], "booked");
    let s = &r["session"];
    assert!(s["kind"] == "slot" && s["startsAt"] == json!(at) && s["seatsLeft"] == 0, "{s}");
    let again = k.post("/api/kit/bookings", json!({ "name": "Sam", "email": "sam@example.com", "startsAt": at })).await;
    assert!(again.status == 409 && again.json()["error"] == "taken", "{}", again.body);
    let slots = k.get(&format!("/api/kit/slots?date={}", &at[..10])).await.json();
    assert!(
        slots["slots"].as_array().unwrap().iter().any(|s| s["startsAt"] == json!(at) && s["available"] == false),
        "the slot shows as taken"
    );
    let odd = k
        .post(
            "/api/kit/bookings",
            json!({ "name": "Sam", "email": "sam@example.com", "startsAt": format!("{}09:07:00.000Z", &at[..11]) }),
        )
        .await;
    assert!(odd.status == 422 && odd.json()["error"] == "invalid_slot", "{}", odd.body);
}

#[tokio::test]
async fn name_and_email_are_checked() {
    let k = new_kit();
    let at = k.first_free_slot().await;
    for (body, message) in
        [(json!({ "email": "a@example.com" }), "name"), (json!({ "name": "A", "email": "nope" }), "e-mail")]
    {
        let mut body = body;
        body["startsAt"] = json!(at);
        let r = k.post("/api/kit/bookings", body).await;
        assert!(
            r.status == 422
                && r.json()["error"] == "invalid"
                && r.json()["message"].as_str().unwrap().contains(message),
            "{}",
            r.body
        );
    }
    assert_eq!(k.send("POST", "/api/kit/bookings", b"not json".to_vec(), &[]).await.status, 422);
}

#[tokio::test]
async fn only_the_hash_of_the_guest_token_is_kept() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let token = r["guestToken"].as_str().unwrap();
    assert!(token.len() >= 43 && token.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'), "{token}");
    let id = booking_id(&r);
    assert_eq!(k.kit.store.read(|d| d.booking(&id).unwrap().token_hash.clone()), sha256_hex(token));
    let raw = std::fs::read_to_string(k._dir.path().join("kit-store.json")).unwrap();
    assert!(!raw.contains(token), "the token itself is never written");
    assert!(r["booking"].get("token_hash").is_none() && r["booking"].get("checkout_id").is_none());
}

#[tokio::test]
async fn free_bookings_have_no_amount_or_currency() {
    let k = new_kit();
    let b = k.book(json!({})).await["booking"].clone();
    assert!(b["paymentStatus"] == "none" && b["amount"].is_null() && b["currency"].is_null(), "{b}");
}

#[tokio::test]
async fn the_booking_is_read_with_its_token_only() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let id = booking_id(&r);
    assert_eq!(k.get_with(&format!("/api/kit/bookings/{id}"), &[("X-Booking-Token", "wrong")]).await.status, 404);
    assert_eq!(k.get(&format!("/api/kit/bookings/{id}")).await.status, 404);
    let got = k.as_guest("GET", &format!("/api/kit/bookings/{id}"), &r, json!(null)).await.json();
    assert!(booking_id(&got) == id && session_id(&got) == session_id(&r), "{got}");
    let token = r["guestToken"].as_str().unwrap();
    assert_eq!(
        k.get(&format!("/api/kit/bookings/{id}?token={token}")).await.status,
        200,
        "the token in the query string works too"
    );
}

#[tokio::test]
async fn group_sessions_have_seats_and_fill_up() {
    let k = new_kit();
    k.use_case("classroom");
    let sessions = k.get("/api/kit/sessions").await.json()["sessions"].clone();
    let list = sessions.as_array().unwrap();
    assert!(list.len() == 3 && list[0]["kind"] == "group", "{sessions}");
    assert!(
        list[0]["startsAt"].as_str() <= list[1]["startsAt"].as_str()
            && list[1]["startsAt"].as_str() <= list[2]["startsAt"].as_str()
    );
    k.host_login("demo").await;
    let small = k
        .post(
            "/api/kit/host/sessions",
            json!({ "title": "Small", "startsAt": iso(k.kit.now_ms() + 3_600_000), "capacity": 1 }),
        )
        .await;
    assert_eq!(small.status, 201);
    let sid = session_id(&small.json());
    k.book(json!({ "sessionId": sid })).await;
    let full =
        k.post("/api/kit/bookings", json!({ "name": "Sam", "email": "sam@example.com", "sessionId": sid })).await;
    assert!(full.status == 409 && full.json()["error"] == "full", "{}", full.body);
    assert_eq!(
        k.post("/api/kit/bookings", json!({ "name": "Sam", "email": "sam@example.com", "sessionId": "nope" }))
            .await
            .status,
        404
    );
}

#[tokio::test]
async fn the_host_adds_classes_but_not_slots() {
    let k = new_kit();
    k.host_login("demo").await;
    assert_eq!(
        k.post("/api/kit/host/sessions", json!({ "title": "x", "startsAt": iso(k.kit.now_ms() + 3_600_000) }))
            .await
            .status,
        422
    );
    k.use_case("webinar");
    assert_eq!(k.post("/api/kit/host/sessions", json!({ "title": "", "startsAt": "soon" })).await.status, 422);
    let ok = k
        .post(
            "/api/kit/host/sessions",
            json!({ "title": "Launch", "startsAt": iso(k.kit.now_ms() + 3_600_000), "durationMin": 9999 }),
        )
        .await;
    assert_eq!(ok.status, 201);
    let s = ok.json()["session"].clone();
    assert!(s["durationMin"] == 480 && s["kind"] == "webinar", "{s}");
}

#[tokio::test]
async fn queue_bookings_wait_at_once_and_need_no_email() {
    let k = new_kit();
    k.use_case("support");
    let r = k.post("/api/kit/bookings", json!({ "name": "Sam" })).await;
    assert_eq!(r.status, 201);
    assert!(r.json()["booking"]["status"] == "waiting" && r.json()["session"]["kind"] == "queue", "{}", r.body);
}

#[tokio::test]
async fn admit_use_cases_join_only_after_the_host_lets_them_in() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let id = booking_id(&r);
    assert_eq!(
        k.as_guest("POST", &format!("/api/kit/bookings/{id}/checkin"), &r, json!({})).await.json()["booking"]["status"],
        "waiting"
    );
    let early = k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await;
    assert!(early.status == 409 && early.json()["error"] == "not_admitted", "{}", early.body);
    k.host_login("demo").await;
    assert_eq!(
        k.post(&format!("/api/kit/host/bookings/{id}/admit"), json!({})).await.json()["booking"]["status"],
        "admitted"
    );
    let joined = k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await;
    assert_eq!(joined.status, 200);
    let j = joined.json()["join"].clone();
    assert!(j["role"] == "guest" && j["demo"] == true && j["displayName"] == "Jordan Reyes", "{j}");
    assert_eq!(j["scriptUrl"], "https://api.meethour.io/libs/v2.4.6/external_api.min.js");
    assert_eq!(j["apiBase"], "https://api.meethour.io");
    assert_eq!(
        j["joinUrl"],
        json!(format!("https://meethour.io/{}?mt={}", j["meetingId"].as_str().unwrap(), j["jwt"].as_str().unwrap()))
    );
    assert!(
        !j["conference"]["toolbar"].as_array().unwrap().is_empty() && j["conference"]["featureFlags"].is_object(),
        "{j}"
    );
    assert_eq!(
        k.as_guest("GET", &format!("/api/kit/bookings/{id}"), &r, json!(null)).await.json()["booking"]["status"],
        "joined"
    );
}

#[tokio::test]
async fn tokens_by_role_in_demo_mode() {
    let k = new_kit();
    k.use_case("booking"); // no admit: guests join at once in demo mode
    let r = k.book(json!({})).await;
    let guest =
        k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await.json()["join"]
            .clone();
    assert_eq!(moderator(guest["jwt"].as_str().unwrap()), json!(false));
    assert_eq!(k.fake.sent("demo/token").json["role"], "guest");
    // No host token without the host code.
    assert_eq!(k.post(&format!("/api/kit/host/sessions/{}/join", session_id(&r)), json!({})).await.status, 401);
    k.host_login("demo").await;
    let host = k
        .post(&format!("/api/kit/host/sessions/{}/join", session_id(&r)), json!({ "role": "guest" }))
        .await
        .json()["join"]
        .clone();
    assert!(host["role"] == "host" && moderator(host["jwt"].as_str().unwrap()) == json!(true), "{host}");
    assert_eq!(host["meetingId"], guest["meetingId"], "host and guests share the session's demo meeting");
    let sent = k.fake.sent("demo/token").json;
    assert!(sent["role"] == "host" && sent["meeting_id"] == guest["meetingId"], "{sent}");
    assert_eq!(sent["ui_config"]["applyMeetingSettings"], "true");
    assert_eq!(sent["ui_config"]["TOOLBAR_BUTTONS"], host["conference"]["toolbar"]);
}

#[tokio::test]
async fn an_ended_demo_meeting_is_replaced_by_a_new_one() {
    let k = new_kit();
    k.use_case("booking");
    let r = k.book(json!({})).await;
    let path = format!("/api/kit/bookings/{}/join", booking_id(&r));
    let first = k.as_guest("POST", &path, &r, json!({})).await.json()["join"].clone();
    k.fake.demo.meetings.lock().unwrap().clear(); // the portal forgot it (ended)
    let again = k.as_guest("POST", &path, &r, json!({})).await.json()["join"].clone();
    assert!(again["meetingId"].is_string() && again["meetingId"] != first["meetingId"], "{again}");
}

#[tokio::test]
async fn demo_unavailable_when_the_demo_service_cannot_be_reached() {
    let k = new_kit();
    k.use_case("booking");
    k.fake.on("POST", "starter-kits/demo/token", 404, json!(null));
    let r = k.book(json!({})).await;
    let res = k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await;
    assert!(res.status == 503 && res.json()["error"] == "demo_unavailable", "{}", res.body);
}

#[tokio::test]
async fn the_demo_meeting_runs_on_the_domain_the_demo_service_answers() {
    let k = new_kit();
    k.use_case("booking");
    k.env(&[("MEETHOUR_CONFERENCE_DOMAIN", "video.example.com")]);
    let r = k.book(json!({})).await;
    let j =
        k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await.json()["join"]
            .clone();
    assert!(j["domain"] == "meethour.io" && j["joinUrl"].as_str().unwrap().starts_with("https://meethour.io/"), "{j}");
}

#[tokio::test]
async fn cancelled_and_unknown_bookings_cannot_join() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let id = booking_id(&r);
    k.kit
        .store
        .write(|d| {
            d.booking_mut(&id).unwrap().status = "cancelled".into();
            Ok(())
        })
        .unwrap();
    let res = k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await;
    assert!(res.status == 409 && res.json()["error"] == "cancelled", "{}", res.body);
    assert_eq!(k.as_guest("POST", "/api/kit/bookings/nope/join", &r, json!({})).await.status, 404);
}

#[tokio::test]
async fn demo_data_is_seeded_once() {
    let k = new_kit();
    k.host_login("demo").await;
    let o = k.get("/api/kit/host/overview").await.json();
    assert!(
        o["mode"] == "demo"
            && o["upcoming"].as_array().unwrap().len() == 2
            && o["waiting"].as_array().unwrap().len() == 1,
        "{o}"
    );
    assert_eq!(k.get("/api/kit/host/overview").await.json()["upcoming"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn the_store_is_kept_on_disk() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let reopened = crate::store::Store::open(Some(k._dir.path().join("kit-store.json"))).unwrap();
    assert!(reopened.read(|d| d.booking(&booking_id(&r)).is_some()));
}
