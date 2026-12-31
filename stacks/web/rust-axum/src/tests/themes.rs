//! Themes: the 22 dashboard themes and My brand, their light and dark tokens, and the use case words.

use serde_json::json;

use super::*;
use crate::config::{fill, mix_dark, text_vars};
use crate::theme::{contrast, hex_to_rgb, mix, safe_hex, theme_tokens};

fn token(tokens: &crate::theme::Tokens, name: &str) -> String {
    tokens.iter().find(|(n, _)| *n == name).map(|(_, v)| v.clone()).unwrap_or_default()
}

#[test]
fn reads_all_22_dashboard_themes_and_defaults_to_clinic() {
    let k = new_kit();
    assert_eq!(k.kit.catalog()["themes"].as_array().unwrap().len(), 22);
    assert_eq!(k.kit.theme()["key"], "clinic");
    assert_eq!(k.kit.use_case()["key"], "telehealth");
}

#[test]
fn computes_the_same_tokens_as_the_other_kit_stacks() {
    // testdata/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
    let expected: Value = serde_json::from_str(include_str!("testdata/theme-tokens.json")).unwrap();
    let k = new_kit();
    for theme in k.kit.catalog()["themes"].as_array().unwrap() {
        let key = theme["key"].as_str().unwrap();
        let (light, dark) = theme_tokens(theme);
        let as_map =
            |t: &crate::theme::Tokens| Value::Object(t.iter().map(|(n, v)| (n.to_string(), json!(v))).collect());
        assert_eq!(as_map(&light), expected[key]["light"], "{key} light");
        assert_eq!(as_map(&dark), expected[key]["dark"], "{key} dark");
    }
}

#[test]
fn keeps_buttons_and_text_readable_in_every_theme_light_and_dark() {
    let k = new_kit();
    for theme in k.kit.catalog()["themes"].as_array().unwrap() {
        let (light, dark) = theme_tokens(theme);
        let key = &theme["key"];
        assert!(contrast(&token(&light, "--primary"), &token(&light, "--on-primary")) >= 4.5, "{key}");
        assert!(contrast(&token(&light, "--text"), &token(&light, "--bg")) >= 7.0, "{key}");
        assert!(contrast(&token(&dark, "--text"), &token(&dark, "--bg")) >= 7.0, "{key}");
        assert!(contrast(&token(&light, "--band-text"), &token(&light, "--band-bg")) >= 4.5, "{key}");
    }
}

#[test]
fn colour_maths() {
    assert_eq!(hex_to_rgb("#f80"), [255.0, 136.0, 0.0]);
    assert_eq!(hex_to_rgb("nothing"), [0.0, 0.0, 0.0]);
    assert_eq!(mix("#000000", "#ffffff", 0.5), "#808080");
    assert!((contrast("#000000", "#ffffff") - 21.0).abs() < 0.001);
    assert_eq!(safe_hex("red;}</style>"), "#000000");
}

#[test]
fn kit_theme_and_use_case_override_kit_config_and_unknown_keys_fall_back() {
    let k = new_kit();
    k.theme("legal");
    k.use_case("webinar");
    assert_eq!((k.kit.theme()["key"].clone(), k.kit.use_case()["key"].clone()), (json!("legal"), json!("webinar")));
    k.theme("no-such-theme");
    k.use_case("no-such-use-case");
    assert_eq!((k.kit.theme()["key"].clone(), k.kit.use_case()["key"].clone()), (json!("clinic"), json!("telehealth")));
}

#[test]
fn the_use_case_defaults_to_the_themes_own() {
    let k = new_kit();
    k.config(json!({ "theme": "education" }));
    assert_eq!(k.kit.use_case()["key"], "classroom");
}

#[test]
fn my_brand_from_the_env_over_kit_config() {
    let k = new_kit();
    k.config(json!({ "theme": "my-brand", "brand": { "name": "From config", "colors": { "primary": "#111111" }, "texts": { "text1": "Our own words", "text2": "" } } }));
    k.env(&[
        ("KIT_BRAND_NAME", "Bright Dental"),
        ("KIT_BRAND_PRIMARY", "#0EA5E9"),
        ("KIT_BRAND_ACCENT", "#f59e0b"),
        ("KIT_BRAND_LOGO_URL", "http://insecure.example/logo.png"),
    ]);
    let theme = k.kit.theme();
    assert_eq!(theme["key"], "my-brand");
    assert_eq!(theme["name"], "Bright Dental");
    assert_eq!(k.kit.app_name(), "Bright Dental");
    assert_eq!(
        theme["colors"],
        json!({ "primary": "#0ea5e9", "primary_hover": "#0ea5e9", "dark": mix_dark("#0ea5e9"), "accent": "#f59e0b", "on_primary": "#ffffff" })
    );
    assert!(theme["logo"].is_null(), "only https logos");
    assert_eq!(theme["texts"]["text1"], "Our own words");
    let corporate =
        k.kit.catalog()["themes"].as_array().unwrap().iter().find(|t| t["key"] == "corporate").unwrap().clone();
    assert_eq!(theme["texts"]["text2"], corporate["texts"]["text2"], "empty brand texts keep the theme's");
    k.env(&[("KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")]);
    assert_eq!(k.kit.theme()["logo"], "https://cdn.example/logo.png");
}

#[test]
fn fills_texts_with_the_use_case_words() {
    let k = new_kit();
    k.use_case("classroom");
    let vars = text_vars(&k.kit.use_case());
    assert_eq!(
        k.kit.fill("{host} starts the {noun}"),
        format!("{} starts the {}", fill(vars["host"].as_str().unwrap(), &vars), vars["noun"].as_str().unwrap())
    );
    assert_eq!(k.kit.fill("{unknown} stays"), "{unknown} stays");
}
