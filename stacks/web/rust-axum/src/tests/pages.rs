//! The pages: what each one renders for the page scripts (`#kit-data`), per flow and use case feature, light and dark.

use serde_json::json;

use super::*;
use crate::config::text_vars;
use crate::pages::escape_html;

/// The `#kit-data` JSON of a page.
pub fn page_data(html: &str) -> Value {
    let start = r#"<script type="application/json" id="kit-data">"#;
    let from = html.find(start).expect("#kit-data on the page") + start.len();
    let to = from + html[from..].find("</script>").unwrap();
    serde_json::from_str(&html[from..to]).expect("#kit-data is JSON")
}

#[tokio::test]
async fn the_home_page_shows_the_theme_and_the_use_case() {
    let k = new_kit();
    k.theme("dental");
    let html = k.get("/").await.body;
    let theme = k.kit.theme();
    assert!(html.contains(&escape_html(theme["texts"]["text1"].as_str().unwrap())), "theme text");
    assert!(html.contains(&format!("url(/{})", theme["photo"].as_str().unwrap())), "photo");
    assert!(html.contains("Demo mode: sample data and a 10-minute test meeting") && html.contains(r#"href="/book""#));
    assert!(
        html.contains("@media (prefers-color-scheme: dark)") && html.contains(r#":root[data-scheme="dark"]"#),
        "light and dark"
    );
    assert!(html.contains("/css/kit.css?v=") && html.contains("/js/kit.js?v="));
    assert!(!html.contains("data-shop") && !html.contains("kit-data"));
}

#[tokio::test]
async fn queue_use_cases_book_from_the_home_page_too() {
    let k = new_kit();
    k.use_case("support"); // queue: /book is the queue
    assert!(k.get("/").await.body.contains(r#"href="/book""#));
}

#[tokio::test]
async fn the_booking_page_per_flow() {
    let k = new_kit();
    let html = k.get("/book").await.body;
    assert!(
        html.contains("data-days")
            && html.contains("data-slots")
            && html.contains("Times in UTC.")
            && html.contains("/js/book.js")
    );
    let u = k.kit.use_case();
    assert_eq!(
        page_data(&html),
        json!({ "flow": "one_to_one", "copy": u["copy"]["book"], "vars": text_vars(&u), "timezone": "UTC" })
    );
    k.use_case("classroom");
    let html = k.get("/book").await.body;
    assert!(html.contains("data-sessions") && !html.contains("data-days") && html.contains(r#"class="layout-2""#));
    k.use_case("support");
    let html = k.get("/book").await.body;
    assert!(!html.contains("data-sessions") && !html.contains("data-days") && html.contains("max-width: 560px"));
    assert!(
        html.contains(r#"id="email" name="email" type="email" autocomplete="email">"#),
        "not required for the queue"
    );
}

#[tokio::test]
async fn live_shopping_has_a_registration_page() {
    let k = new_kit();
    k.use_case("live-shopping");
    let html = k.get("/").await.body;
    assert!(
        html.contains(r#"<a href="/book">Register</a>"#) && html.contains("data-shop") && html.contains("/js/shop.js")
    );
    assert!(html.contains("Test payment: no money is taken.") && html.contains("$32.00"));
    assert_eq!(k.get("/book").await.status, 200);
}

#[tokio::test]
async fn the_waiting_room_has_the_demo_note_and_the_payment_step_for_paid_bookings() {
    let k = new_kit();
    let data = page_data(&k.get("/visit/b_1/waiting").await.body);
    assert!(
        data["id"] == "b_1" && data["admit"] == true && data["demoNote"].as_str().unwrap().starts_with("Demo mode"),
        "{data}"
    );
    assert!(data["pay"].is_null() && data["payments"].is_null() && data["copy"]["done"] != "", "{data}");
    k.use_case("paid-sessions");
    let data = page_data(&k.get("/visit/b_1/waiting").await.body);
    assert!(
        data["pay"]["button"] == "Pay {amount}"
            && data["payments"]["mode"] == "booking"
            && data["icons"]["pay"].as_str().unwrap().contains("feather-credit-card"),
        "{data}"
    );
}

#[tokio::test]
async fn the_meeting_page_and_its_shop() {
    let k = new_kit();
    let html = k.get("/visit/b_1").await.body;
    assert!(page_data(&html)["role"] == "guest" && html.contains("/js/visit.js") && !html.contains("data-shop"));
    k.use_case("fundraising");
    let html = k.get("/visit/b_1").await.body;
    assert!(html.contains("shop-panel card") && html.contains(r#"id="kit-shop""#));
}

#[tokio::test]
async fn the_host_dashboard_data() {
    let k = new_kit();
    let data = page_data(&k.get("/host").await.body);
    assert!(
        data["hint"] == "demo" && data["live"] == false && data["planBadge"].is_null() && data["observer"].is_null(),
        "{data}"
    );
    assert!(
        data["scheduledLabel"] == "Scheduled on Meet Hour" && data["shop"].is_null() && data["payProvider"].is_null(),
        "{data}"
    );
    k.use_case("live-shopping");
    let data = page_data(&k.get("/host").await.body);
    assert!(
        data["planBadge"] == "Needs the Meet Hour Webinar plan in live mode"
            && data["shop"]["title"].is_string()
            && data["payProvider"] == "test",
        "{data}"
    );
    k.use_case("quality-review");
    assert_eq!(page_data(&k.get("/host").await.body)["observer"]["button"], "Observe silently");
    k.live("letmein");
    let data = page_data(&k.get("/host").await.body);
    assert!(data["hint"].is_null() && data["live"] == true, "{data}");
}

#[tokio::test]
async fn the_host_session_page() {
    let k = new_kit();
    let u = k.kit.use_case();
    assert_eq!(
        page_data(&k.get("/host/session/s_1").await.body),
        json!({ "id": "s_1", "role": "host", "hostLabel": u["hostLabel"], "vars": text_vars(&u), "copy": {} })
    );
}

#[tokio::test]
async fn unknown_pages_get_the_themed_404_and_unknown_api_routes_json() {
    let k = new_kit();
    let r = k.get("/nope").await;
    assert!(r.status == 404 && r.body.contains("This page could not be found"));
    for method in ["GET", "POST"] {
        let r = k.send(method, "/api/kit/nope", Vec::new(), &[]).await;
        assert_eq!(r.status, 404);
        assert_eq!(r.json(), json!({ "error": "not_found", "message": "No such kit API route." }));
    }
    assert_eq!(k.get("/api/kit/bookings").await.status, 404, "POST only");
    assert_eq!(k.get("/api/kit/health").await.header("cache-control"), "no-store");
    assert_eq!(k.get("/css/").await.status, 404, "no folder listings");
}

#[tokio::test]
async fn public_files_and_theme_photos_are_served() {
    let k = new_kit();
    for (path, kind) in [
        ("/css/kit.css", "text/css"),
        ("/js/kit.js", "javascript"),
        ("/themes/clinic.jpg", "image/jpeg"),
        ("/favicon.ico", "icon"),
        ("/robots.txt", "text/plain"),
    ] {
        let r = k.get(path).await;
        assert!(
            r.status == 200 && r.header("content-type").contains(kind),
            "{path} {} {}",
            r.status,
            r.header("content-type")
        );
    }
    assert_eq!(k.get("/themes/..%2fkit.config.json").await.status, 404, "nothing outside the photos folder");
    assert_eq!(k.get("/js/nope.js").await.status, 404);
}

#[tokio::test]
async fn my_brand_shows_its_name_and_logo_and_page_data_is_safe() {
    let k = new_kit();
    k.theme("my-brand");
    k.env(&[("KIT_BRAND_NAME", "Acme </script><b>"), ("KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")]);
    let html = k.get("/host").await.body;
    assert!(html.contains(r#"<img src="https://cdn.example/logo.png" alt="">"#), "logo");
    assert!(!html.contains("<b>") && html.contains("Acme &lt;/script&gt;&lt;b&gt;"), "escaped");
    assert_eq!(html.matches("</script>").count(), html.matches("<script").count(), "nothing ends a script early");
}

#[tokio::test]
async fn health_and_config() {
    let k = new_kit();
    assert_eq!(
        k.get("/api/kit/health").await.json(),
        json!({ "ok": true, "mode": "demo", "theme": "clinic", "useCase": "telehealth", "version": k.kit.catalog()["version"] })
    );
    let cfg = k.get("/api/kit/config").await.json();
    assert!(
        cfg["theme"]["photoUrl"] == "http://localhost/themes/clinic.jpg"
            && cfg["brand"].is_null()
            && cfg["hostCodeHint"] == "demo",
        "{cfg}"
    );
    assert!(
        cfg["conference"]["domain"] == "meethour.io" && cfg["appName"] == "Clinic" && cfg["timezone"] == "UTC",
        "{cfg}"
    );
    k.env(&[("KIT_PUBLIC_URL", "https://kit.example.com/")]);
    assert_eq!(k.get("/api/kit/config").await.json()["theme"]["photoUrl"], "https://kit.example.com/themes/clinic.jpg");
    k.theme("my-brand");
    k.env(&[("KIT_BRAND_NAME", "Acme"), ("KIT_BRAND_PRIMARY", "#1f6feb")]);
    let cfg = k.get("/api/kit/config").await.json();
    assert!(
        cfg["appName"] == "Acme" && cfg["brand"]["name"] == "Acme" && cfg["brand"]["colors"]["primary"] == "#1f6feb",
        "{cfg}"
    );
}

#[tokio::test]
async fn a_body_over_one_megabyte_is_refused() {
    let k = new_kit();
    let big = vec![b' '; (1 << 20) + 1];
    let r = k.send("POST", "/api/webhooks/meethour", big, &[("X-Signature", "x")]).await;
    assert!(r.status == 413 && r.json()["error"] == "too_large", "{}", r.status);
}
