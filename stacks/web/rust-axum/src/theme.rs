//! Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by `templates/layout.html`.
//! The same colour maths as the other kit stacks (`web/nextjs/lib/theme.ts`, `mobile/src/theme.ts`), so web and
//! mobile look alike.

use serde_json::Value;

/// CSS variables in the order they are written.
pub type Tokens = Vec<(&'static str, String)>;

pub fn hex_to_rgb(hex: &str) -> [f64; 3] {
    let mut h: String = hex.replacen('#', "", 1).trim().to_string();
    if h.chars().count() == 3 {
        h = h.chars().flat_map(|c| [c, c]).collect();
    }
    let h: String = h.chars().take(6).collect();
    // Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
    let digits: String = h.chars().take_while(char::is_ascii_hexdigit).collect();
    let n = u32::from_str_radix(&digits, 16).unwrap_or(0);
    [f64::from((n >> 16) & 255), f64::from((n >> 8) & 255), f64::from(n & 255)]
}

pub fn rgb_to_hex(rgb: [f64; 3]) -> String {
    // Math.round: halves go up.
    rgb.iter().fold(String::from("#"), |out, v| out + &format!("{:02x}", (v + 0.5).floor().clamp(0.0, 255.0) as u8))
}

/// Mix colour a with b; amount 0 = a, 1 = b.
pub fn mix(a: &str, b: &str, amount: f64) -> String {
    let (x, y) = (hex_to_rgb(a), hex_to_rgb(b));
    rgb_to_hex([0, 1, 2].map(|i| x[i] + (y[i] - x[i]) * amount))
}

/// The WCAG relative luminance.
pub fn luminance(hex: &str) -> f64 {
    let channel = |v: f64| {
        let s = v / 255.0;
        if s <= 0.03928 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) }
    };
    let c = hex_to_rgb(hex);
    0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
}

pub fn contrast(a: &str, b: &str) -> f64 {
    let (l1, l2) = (luminance(a), luminance(b));
    let (hi, lo) = if l1 > l2 { (l1, l2) } else { (l2, l1) };
    (hi + 0.05) / (lo + 0.05)
}

/// Darkens a colour (towards black) until text on it reaches the contrast ratio.
pub fn readable_on(color: &str, text: &str, ratio: f64) -> String {
    let mut c = color.to_string();
    for _ in 0..20 {
        if contrast(&c, text) >= ratio {
            break;
        }
        c = mix(&c, "#000000", 0.08);
    }
    c
}

/// A colour as written when it is a hex colour, else normalised to one (it goes into a `<style>` element).
pub fn safe_hex(color: &str) -> String {
    let hex = color.strip_prefix('#').unwrap_or("");
    if (3..=8).contains(&hex.len()) && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        color.to_string()
    } else {
        rgb_to_hex(hex_to_rgb(color))
    }
}

/// A copy with some values replaced (and new ones added at the end).
fn with(tokens: &Tokens, changes: Tokens) -> Tokens {
    let mut out = tokens.clone();
    for (name, value) in changes {
        match out.iter_mut().find(|(n, _)| *n == name) {
            Some(slot) => slot.1 = value,
            None => out.push((name, value)),
        }
    }
    out
}

/// The light and dark CSS variables of a theme.
pub fn theme_tokens(theme: &Value) -> (Tokens, Tokens) {
    let colors = &theme["colors"];
    let color = |key: &str| colors[key].as_str().unwrap_or("").to_string();
    let (primary, dark_color) = (color("primary"), color("dark"));
    let on_primary = "#ffffff";
    let light: Tokens = vec![
        ("--primary", readable_on(&primary, on_primary, 4.5)),
        ("--primary-hover", readable_on(&color("primary_hover"), on_primary, 4.5)),
        ("--on-primary", on_primary.into()),
        ("--accent", safe_hex(&color("accent"))),
        ("--brand-dark", safe_hex(&dark_color)),
        ("--link", readable_on(&primary, "#ffffff", 4.5)),
        ("--bg", "#ffffff".into()),
        ("--surface", mix(&primary, "#ffffff", 0.94)),
        ("--card", "#ffffff".into()),
        ("--text", "#0f172a".into()),
        ("--muted", "#475569".into()),
        ("--border", mix(&primary, "#e2e8f0", 0.8)),
        ("--band-bg", readable_on(&dark_color, "#ffffff", 7.0)),
        ("--band-text", "#ffffff".into()),
        ("--band-muted", mix(&primary, "#ffffff", 0.82)),
    ];
    let dark_bg = mix(&dark_color, "#000000", 0.55);
    let dark = with(
        &light,
        vec![
            ("--link", mix(&primary, "#ffffff", 0.45)),
            ("--surface", mix(&dark_bg, "#ffffff", 0.05)),
            ("--card", mix(&dark_bg, "#ffffff", 0.08)),
            ("--text", "#e5e7eb".into()),
            ("--muted", "#a3adbb".into()),
            ("--border", mix(&dark_bg, "#ffffff", 0.16)),
            ("--band-bg", mix(&dark_bg, "#ffffff", 0.04)),
            ("--band-muted", "#cbd5e1".into()),
            ("--bg", dark_bg),
        ],
    );
    (light, dark)
}

fn css(tokens: &Tokens) -> String {
    tokens.iter().map(|(name, value)| format!("{name}:{value}")).collect::<Vec<_>>().join(";")
}

/// The page's colour rules: light by default, dark with the system setting, and the switch's choice (`data-scheme`
/// on `<html>`) over both.
pub fn theme_css(theme: &Value) -> String {
    let (light, dark) = theme_tokens(theme);
    let (light, dark) = (css(&light), css(&dark));
    format!(
        ":root{{{light};color-scheme:light}}\n\
         @media (prefers-color-scheme: dark){{:root:not([data-scheme=\"light\"]){{{dark};color-scheme:dark}}}}\n\
         :root[data-scheme=\"dark\"]{{{dark};color-scheme:dark}}"
    )
}
