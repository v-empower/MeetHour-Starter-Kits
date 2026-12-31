//! Live mode: the Meet Hour API v1.2 calls and their bodies (contract › Meet Hour calls), with Meet Hour faked.

use serde_json::json;

use super::*;
use crate::meethour::schedule_parts;
use crate::times::local;

fn digits(text: &str, pattern: &str) -> bool {
    text.len() == pattern.len()
        && text.chars().zip(pattern.chars()).all(|(c, p)| if p == '9' { c.is_ascii_digit() } else { c == p })
}

#[tokio::test]
async fn booking_schedules_the_meeting_and_the_host_joins_as_an_app_user_moderator() {
    let k = new_kit();
    k.live("letmein");
    let r = k.book(json!({})).await;
    assert_eq!(r["session"]["hasMeeting"], true);
    let s = k.fake.sent("/meeting/schedulemeeting");
    assert_eq!(s.url, "https://api.meethour.io/api/v1.2/meeting/schedulemeeting");
    assert_eq!(s.headers["Authorization"], "Bearer at");
    let body = &s.json;
    assert_eq!(body["options"], k.kit.use_case()["conference"]["meeting_options"]);
    assert!(
        digits(body["meeting_date"].as_str().unwrap(), "99-99-9999")
            && digits(body["meeting_time"].as_str().unwrap(), "99:99"),
        "{body}"
    );
    assert!(
        (body["meeting_meridiem"] == "AM" || body["meeting_meridiem"] == "PM") && body["timezone"] == "UTC",
        "{body}"
    );
    assert!(
        body["duration_hr"] == 0
            && body["duration_min"] == 30
            && body["is_show_portal"] == 0
            && body["send_calendar_invite"] == 0,
        "{body}"
    );
    let passcode = body["passcode"].as_str().unwrap();
    assert!(
        body["meeting_name"] == "Telehealth"
            && passcode.len() == 8
            && passcode.chars().all(|c| c.is_ascii_alphanumeric()),
        "{body}"
    );
    assert!(body.get("attend").is_none() && body.get("ghost_owner").is_none());
    assert_eq!(
        k.fake.sent("/oauth/token").json,
        json!({ "grant_type": "password", "client_id": "cid", "client_secret": "secret", "username": "owner@example.com", "password": "pw", "scope": "" })
    );
    k.host_login("letmein").await;
    let host =
        k.post(&format!("/api/kit/host/sessions/{}/join", session_id(&r)), json!({})).await.json()["join"].clone();
    assert!(
        host["meetingId"] == "MHR1" && host["passcode"] == "pw" && host["apiKey"] == "key" && host["demo"] == false,
        "{host}"
    );
    assert_eq!(
        host["joinUrl"],
        json!(format!("https://meethour.io/MHR1?pcode=pw&mt={}", host["jwt"].as_str().unwrap()))
    );
    assert_eq!(moderator(host["jwt"].as_str().unwrap()), json!(true));
    let jwt = k.fake.sent("/getjwt").json;
    assert!(jwt["meeting_id"] == "MHR1" && jwt["is_host"] == 1 && jwt["role"] == "moderator", "{jwt}");
    assert!(
        jwt["app_user_id"] == "host"
            && jwt["app_user_name"] == k.kit.use_case()["hostLabel"]
            && jwt.get("contact_id").is_none(),
        "{jwt}"
    );
    assert_eq!(jwt["ui_config"]["TOOLBAR_BUTTONS"], k.kit.use_case()["conference"]["toolbar"]);
    assert_eq!(jwt["ui_config"]["applyMeetingSettings"], "true");
    assert!(jwt.get("config").is_none(), "the account's Config Settings apply");
    assert_eq!(k.fake.count("/oauth/token"), 1, "the access token is kept");
    let overview = k.get("/api/kit/host/overview").await.json();
    assert!(
        overview["mode"] == "live"
            && overview["upcoming"].as_array().unwrap().iter().any(|u| u["session"]["hasMeeting"] == true),
        "{overview}"
    );
}

#[tokio::test]
async fn guests_are_participants_and_cannot_ask_for_more() {
    let k = new_kit();
    k.live("letmein");
    let r = k.book(json!({})).await;
    k.host_login("letmein").await;
    k.post(&format!("/api/kit/host/bookings/{}/admit", booking_id(&r)), json!({})).await;
    let res = k
        .as_guest(
            "POST",
            &format!("/api/kit/bookings/{}/join", booking_id(&r)),
            &r,
            json!({ "role": "host", "userId": "host", "is_host": 1 }),
        )
        .await;
    assert_eq!(res.status, 200);
    let jwt = k.fake.sent("/getjwt").json;
    assert!(jwt["is_host"] == 0 && jwt["role"] == "participant", "{jwt}");
    assert!(
        jwt["app_user_id"] == json!(format!("guest-{}", booking_id(&r)))
            && jwt["app_user_email"] == "jordan@example.com",
        "{jwt}"
    );
    assert_eq!(moderator(res.json()["join"]["jwt"].as_str().unwrap()), json!(false));
}

#[tokio::test]
async fn config_is_sent_when_the_host_picks_the_kits_config_settings() {
    let k = new_kit();
    k.live("letmein");
    k.host_login("letmein").await;
    k.post("/api/kit/host/conference", json!({ "configSource": "kit", "config": { "customResolution": "1080" } }))
        .await;
    let r = k.book(json!({})).await;
    k.post(&format!("/api/kit/host/bookings/{}/admit", booking_id(&r)), json!({})).await;
    k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await;
    assert_eq!(k.fake.sent("/getjwt").json["config"]["customResolution"], "1080");
}

#[tokio::test]
async fn live_joins_keep_to_the_time_window() {
    let k = new_kit();
    k.live("letmein");
    k.use_case("booking"); // no admit
    let at = k.first_free_slot().await;
    let r = k.book(json!({ "startsAt": at })).await;
    let path = format!("/api/kit/bookings/{}/join", booking_id(&r));
    let start = ms(&at);
    k.at(start - 11 * 60_000);
    let early = k.as_guest("POST", &path, &r, json!({})).await;
    assert_eq!(early.status, 409);
    assert_eq!(early.json(), json!({ "error": "too_early", "message": "It is too early to join.", "startsAt": at }));
    k.at(start - 9 * 60_000);
    assert_eq!(k.as_guest("POST", &path, &r, json!({})).await.status, 200);
    k.at(start + 31 * 60_000);
    assert_eq!(k.as_guest("POST", &path, &r, json!({})).await.json()["error"], "ended");
}

#[tokio::test]
async fn webinars_schedule_register_and_use_webinar_tokens() {
    let k = new_kit();
    k.live("letmein");
    k.use_case("webinar");
    k.host_login("letmein").await;
    let created = k
        .post(
            "/api/kit/host/sessions",
            json!({ "title": "Launch", "startsAt": "2030-03-04T15:00:00Z", "durationMin": 90 }),
        )
        .await;
    assert!(created.status == 201 && created.json()["session"]["hasMeeting"] == true, "{}", created.body);
    assert_eq!(
        k.fake.sent("/webinar/schedule").json,
        json!({ "title": "Launch", "topic": "Launch", "startAt": "2030-03-04 15:00", "endAt": "2030-03-04 16:30", "timezone": "UTC" })
    );
    let sid = session_id(&created.json());
    let r = k.book(json!({ "sessionId": sid, "name": "Priya Nair Rao", "email": "priya@example.com" })).await;
    assert_eq!(
        k.fake.sent("/webinar/registrants/create").json,
        json!({ "meeting_id": "WEB1", "first_name": "Priya", "last_name": "Nair Rao", "email": "priya@example.com" })
    );
    k.at(ms("2030-03-04T14:55:00Z"));
    let guest =
        k.as_guest("POST", &format!("/api/kit/bookings/{}/join", booking_id(&r)), &r, json!({})).await.json()["join"]
            .clone();
    assert_eq!(
        k.fake.sent("/webinar/token").json,
        json!({ "room": "WEB1", "role": "visitor", "name": "Priya Nair Rao", "email": "priya@example.com", "user_id": format!("guest-{}", booking_id(&r)) })
    );
    assert_eq!(moderator(guest["jwt"].as_str().unwrap()), json!(false));
    k.post(&format!("/api/kit/host/sessions/{sid}/join"), json!({})).await;
    let host = k.fake.sent("/webinar/token").json;
    assert!(host["role"] == "moderator" && host["user_id"] == "host" && host.get("email").is_none(), "{host}");
}

#[tokio::test]
async fn contacts_and_recordings_come_from_meet_hour() {
    let k = new_kit();
    k.live("letmein");
    k.host_login("letmein").await;
    assert_eq!(
        k.get("/api/kit/host/contacts").await.json(),
        json!({ "contacts": [{ "id": "7", "name": "Ada Lovelace", "email": "ada@example.com" }] })
    );
    assert_eq!(
        k.get("/api/kit/host/recordings").await.json(),
        json!({ "recordings": [{ "name": "Visit", "date": "2026-12-30", "duration": "00:30:00", "meetingId": "MHR1" }] })
    );
}

#[tokio::test]
async fn a_missing_plan_feature_answers_plan_required() {
    let k = new_kit();
    k.live("letmein");
    k.use_case("town-hall");
    k.fake.on(
        "POST",
        "/webinar/schedule",
        403,
        json!({ "success": false, "code": 1181, "message": "Upgrade your plan" }),
    );
    assert_eq!(k.get("/api/kit/sessions").await.json()["sessions"], json!([]), "live mode: no sample data");
    k.host_login("letmein").await;
    let res =
        k.post("/api/kit/host/sessions", json!({ "title": "All hands", "startsAt": "2030-03-04T15:00:00Z" })).await;
    assert_eq!(res.status, 402);
    assert_eq!(
        res.json(),
        json!({ "error": "plan_required", "plan": "webinar", "message": "This needs the Meet Hour Webinar plan." })
    );
}

#[tokio::test]
async fn other_meet_hour_errors_answer_502_and_an_unreachable_meet_hour_too() {
    let k = new_kit();
    k.live("letmein");
    k.fake.on(
        "POST",
        "/meeting/schedulemeeting",
        422,
        json!({ "success": false, "message": "Bad date", "code": 1001 }),
    );
    let res = k
        .post(
            "/api/kit/bookings",
            json!({ "name": "J", "email": "j@example.com", "startsAt": k.first_free_slot().await }),
        )
        .await;
    assert_eq!(res.status, 502);
    assert_eq!(res.json(), json!({ "error": "meethour", "message": "Bad date", "code": 1001 }));
    k.fake.drop_route("/meeting/schedulemeeting");
    let res = k
        .post(
            "/api/kit/bookings",
            json!({ "name": "J", "email": "j@example.com", "startsAt": k.first_free_slot().await }),
        )
        .await;
    assert!(res.status == 502 && res.json()["code"] == "unreachable", "{}", res.body);
}

#[test]
fn the_schedule_date_parts_follow_the_kit_time_zone() {
    let parts = |at: &str, tz: &str| schedule_parts(&local(ms(at), tz));
    assert_eq!(parts("2027-01-04T13:05:00Z", "UTC"), ("04-01-2027".into(), "01:05".into(), "PM".into()));
    assert_eq!(parts("2027-01-04T23:30:00Z", "Asia/Kolkata"), ("05-01-2027".into(), "05:00".into(), "AM".into()));
    assert_eq!(parts("2027-01-04T00:15:00Z", "UTC").1, "12:15");
}

#[tokio::test]
async fn the_demo_note_is_for_demo_mode_only() {
    let k = new_kit();
    assert!(k.get("/visit/b_1/waiting").await.body.contains("nothing is scheduled ahead"));
    k.live("letmein");
    assert!(!k.get("/visit/b_1/waiting").await.body.contains("nothing is scheduled ahead"));
}

#[tokio::test]
async fn the_conference_layers_reach_the_token() {
    let k = new_kit();
    k.live("letmein");
    k.config(
        json!({ "conference": { "ui": { "TOOLBAR_BUTTONS": ["microphone", "hangup"], "DISABLE_TOURS": "false" } } }),
    );
    assert_eq!(k.kit.conference().toolbar, vec!["microphone", "hangup"]);
    k.host_login("letmein").await;
    let r = k.book(json!({})).await;
    k.post(&format!("/api/kit/host/sessions/{}/join", session_id(&r)), json!({})).await;
    let ui = k.fake.sent("/getjwt").json["ui_config"].clone();
    assert_eq!(ui["TOOLBAR_BUTTONS"], json!(["microphone", "hangup"]));
    assert_eq!(ui["DISABLE_TOURS"], "false");
}
