//! Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page, the booking page, the
//! waiting room, the meeting page, the host dashboard and `GET /api/kit/config`.

use serde_json::json;

use super::*;
use crate::config::copy_text;
use crate::pages::escape_html;

#[tokio::test]
async fn every_theme_with_every_use_case_renders() {
    let k = new_kit();
    let mut themes: Vec<String> =
        k.kit.catalog()["themes"].as_array().unwrap().iter().map(|t| t["key"].as_str().unwrap().to_string()).collect();
    themes.push("my-brand".into());
    let use_cases: Vec<String> = k.kit.catalog()["useCases"].as_object().unwrap().keys().cloned().collect();
    assert_eq!((themes.len(), use_cases.len()), (23, 18));
    k.env(&[("KIT_BRAND_NAME", "Bright Dental"), ("KIT_BRAND_PRIMARY", "#0ea5e9")]);
    let mut checked = 0;
    for theme in &themes {
        for use_case in &use_cases {
            k.theme(theme);
            k.use_case(use_case);
            let (th, u) = (k.kit.theme(), k.kit.use_case());
            let what = format!("{theme} × {use_case}");

            let home = k.get("/").await;
            assert_eq!(home.status, 200, "{what}: home");
            let html = &home.body;
            assert!(html.contains(&escape_html(th["texts"]["text1"].as_str().unwrap())), "{what}: theme text");
            assert!(html.contains(&escape_html(&k.kit.fill(copy_text(&u, &["cta"])))), "{what}: call to action");
            assert!(html.contains(&format!("<title>{}</title>", escape_html(&k.kit.app_name()))), "{what}: title");
            assert_eq!(html.contains("data-shop"), !k.kit.products().is_empty(), "{what}: shop");
            assert_eq!(html.contains("Video meetings by"), u["whiteLabel"] != json!(true), "{what}: credits");
            assert!(
                !html.contains("{{") && !html.contains("{%") && !html.contains(">none<"),
                "{what}: template leftovers"
            );

            for page in ["/book", "/host", "/visit/b_1/waiting", "/visit/b_1"] {
                let r = k.get(page).await;
                assert!(r.status == 200 && r.body.contains(r#"id="kit-data""#), "{what}: {page} {}", r.status);
            }

            let cfg = k.get("/api/kit/config").await.json();
            assert!(
                cfg["theme"]["key"] == json!(theme) && cfg["useCase"]["key"] == json!(use_case),
                "{what}: config keys"
            );
            assert!(!cfg["theme"]["texts"]["text1"].as_str().unwrap_or("").is_empty(), "{what}: config texts");
            assert_eq!(cfg["payments"]["mode"], u["payment"]["mode"], "{what}: payments");
            checked += 1;
        }
    }
    assert_eq!(checked, 23 * 18);
}
