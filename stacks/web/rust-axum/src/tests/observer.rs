//! The silent observer (contract › Silent observer): quality review only; the ghost toolbar; hidden in live mode,
//! visible in demo.

use serde_json::json;

use super::*;
use crate::conference::GHOST_TOOLBAR;

#[tokio::test]
async fn use_cases_without_an_observer_answer_404() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    k.host_login("demo").await;
    assert_eq!(k.post(&format!("/api/kit/host/sessions/{}/observe", session_id(&r)), json!({})).await.status, 404);
    assert_eq!(k.get(&format!("/host/session/{}/observe", session_id(&r))).await.status, 404);
}

#[tokio::test]
async fn no_observer_token_without_the_host_code() {
    let k = new_kit();
    k.use_case("quality-review");
    let r = k.book(json!({})).await;
    assert_eq!(k.post(&format!("/api/kit/host/sessions/{}/observe", session_id(&r)), json!({})).await.status, 401);
}

#[tokio::test]
async fn demo_the_observer_is_a_visible_guest_with_the_ghost_toolbar() {
    let k = new_kit();
    k.use_case("quality-review");
    let r = k.book(json!({})).await;
    k.host_login("demo").await;
    let res =
        k.post(&format!("/api/kit/host/sessions/{}/observe", session_id(&r)), json!({ "name": "Supervisor" })).await;
    assert_eq!(res.status, 200);
    let j = res.json()["join"].clone();
    assert!(
        j["role"] == "observer" && j["observerVisible"] == true && j["displayName"] == "Supervisor (observer)",
        "{j}"
    );
    let conf = &j["conference"];
    assert_eq!(conf["toolbar"], json!(GHOST_TOOLBAR));
    assert!(conf["config"]["startWithAudioMuted"] == true && conf["config"]["startWithVideoMuted"] == true, "{conf}");
    let flags = &conf["featureFlags"];
    assert!(
        flags["invite.enabled"] == false
            && flags["recording.enabled"] == false
            && flags["live-streaming.enabled"] == false,
        "{flags}"
    );
    assert_eq!(moderator(j["jwt"].as_str().unwrap()), json!(false));
    let sent = k.fake.sent("demo/token").json;
    assert_eq!(sent["role"], "guest");
    assert_eq!(sent["ui_config"]["TOOLBAR_BUTTONS"], json!(GHOST_TOOLBAR));
    // The host still gets the use case's toolbar.
    let host =
        k.post(&format!("/api/kit/host/sessions/{}/join", session_id(&r)), json!({})).await.json()["join"].clone();
    let toolbar = &host["conference"]["toolbar"];
    assert!(
        *toolbar != json!(GHOST_TOOLBAR) && toolbar.as_array().unwrap().contains(&json!("microphone")),
        "{toolbar}"
    );
}

#[tokio::test]
async fn live_the_meeting_has_a_ghost_owner_and_the_observer_is_a_hidden_moderator() {
    let k = new_kit();
    k.live("letmein");
    k.use_case("quality-review");
    let r = k.book(json!({})).await;
    let schedule = k.fake.sent("/meeting/schedulemeeting").json;
    assert!(schedule["ghost_owner"] == 1 && schedule.get("attend").is_none(), "{schedule}");
    k.host_login("letmein").await;
    let j =
        k.post(&format!("/api/kit/host/sessions/{}/observe", session_id(&r)), json!({})).await.json()["join"].clone();
    assert!(j["role"] == "observer" && j["observerVisible"] == false && j["demo"] == false, "{j}");
    let sent = k.fake.sent("/getjwt").json;
    assert!(sent["app_user_id"] == "observer" && sent["app_user_email"] == "owner@example.com", "{sent}");
    assert!(sent["role"] == "moderator" && sent["is_host"] == 1 && sent.get("contact_id").is_none(), "{sent}");
    assert_eq!(sent["ui_config"]["TOOLBAR_BUTTONS"], json!(GHOST_TOOLBAR));
    assert_eq!(sent["ui_config"]["applyMeetingSettings"], "true");
    assert_eq!(moderator(j["jwt"].as_str().unwrap()), json!(true));
}

#[tokio::test]
async fn other_use_cases_schedule_without_a_ghost_owner() {
    let k = new_kit();
    k.live("letmein");
    k.book(json!({})).await;
    assert!(k.fake.sent("/meeting/schedulemeeting").json.get("ghost_owner").is_none());
}

#[tokio::test]
async fn the_observe_page_shows_for_quality_review() {
    let k = new_kit();
    k.use_case("quality-review");
    let html = k.get("/host/session/s_1/observe").await.body;
    assert!(
        html.contains(r#""role":"observer""#)
            && html.contains("<title>Observing · ")
            && html.contains("feather-eye-off"),
        "{html}"
    );
}
