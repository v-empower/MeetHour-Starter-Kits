package io.meethour.starterkit.kit;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by
 * src/main/resources/templates/layout.html. The same colour maths as the other kit stacks (web/lib/theme.ts,
 * mobile/src/theme.ts, mobile/lib/theme.dart), so web and mobile look alike.
 */
public final class Theme {

    private static final Pattern LEADING_HEX = Pattern.compile("^[0-9a-fA-F]+");
    private static final Pattern SAFE = Pattern.compile("^#[0-9a-fA-F]{3,8}$");

    private Theme() {}

    public static int[] hexToRgb(String hex) {
        String h = (hex == null ? "" : hex).replaceFirst("#", "").trim();
        if (h.length() == 3) {
            h = "" + h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        }
        // Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
        Matcher m = LEADING_HEX.matcher(h.length() > 6 ? h.substring(0, 6) : h);
        if (!m.find()) {
            return new int[] {0, 0, 0};
        }
        int n = Integer.parseInt(m.group(), 16);
        return new int[] {(n >> 16) & 255, (n >> 8) & 255, n & 255};
    }

    public static String rgbToHex(double[] rgb) {
        StringBuilder out = new StringBuilder("#");
        for (double v : rgb) {
            out.append(String.format("%02x", (int) Math.max(0, Math.min(255, Math.round(v)))));
        }
        return out.toString();
    }

    /** Mix colour a with b; amount 0 = a, 1 = b. */
    public static String mix(String a, String b, double amount) {
        int[] x = hexToRgb(a);
        int[] y = hexToRgb(b);
        double[] out = new double[3];
        for (int i = 0; i < 3; i++) {
            out[i] = x[i] + (y[i] - x[i]) * amount;
        }
        return rgbToHex(out);
    }

    /** WCAG relative luminance. */
    public static double luminance(String hex) {
        int[] rgb = hexToRgb(hex);
        double[] c = new double[3];
        for (int i = 0; i < 3; i++) {
            double s = rgb[i] / 255.0;
            c[i] = s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }

    public static double contrast(String a, String b) {
        double l1 = luminance(a);
        double l2 = luminance(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    /** Darken (towards black) until text on the colour reaches the contrast ratio. */
    public static String readableOn(String color, String text, double ratio) {
        String c = color;
        for (int i = 0; i < 20 && contrast(c, text) < ratio; i++) {
            c = mix(c, "#000000", 0.08);
        }
        return c;
    }

    /** A colour as written when it is a hex colour, else normalised to one (it goes into a style element). */
    public static String safe(Object color) {
        String c = Json.str(color);
        return SAFE.matcher(c).matches() ? c : rgbToHex(toDouble(hexToRgb(c)));
    }

    private static double[] toDouble(int[] v) {
        return new double[] {v[0], v[1], v[2]};
    }

    public record Tokens(Map<String, String> light, Map<String, String> dark) {}

    public static Tokens tokens(Map<String, Object> theme) {
        Map<String, Object> colors = Json.map(theme.get("colors"));
        String primary = Json.str(colors.get("primary"));
        String dark = Json.str(colors.get("dark"));
        String onPrimary = "#ffffff";
        Map<String, String> light = new LinkedHashMap<>();
        light.put("--primary", readableOn(primary, onPrimary, 4.5));
        light.put("--primary-hover", readableOn(Json.str(colors.get("primary_hover")), onPrimary, 4.5));
        light.put("--on-primary", onPrimary);
        light.put("--accent", safe(colors.get("accent")));
        light.put("--brand-dark", safe(dark));
        light.put("--link", readableOn(primary, "#ffffff", 4.5));
        light.put("--bg", "#ffffff");
        light.put("--surface", mix(primary, "#ffffff", 0.94));
        light.put("--card", "#ffffff");
        light.put("--text", "#0f172a");
        light.put("--muted", "#475569");
        light.put("--border", mix(primary, "#e2e8f0", 0.8));
        light.put("--band-bg", readableOn(dark, "#ffffff", 7));
        light.put("--band-text", "#ffffff");
        light.put("--band-muted", mix(primary, "#ffffff", 0.82));
        String darkBg = mix(dark, "#000000", 0.55);
        Map<String, String> darkTokens = new LinkedHashMap<>(light);
        darkTokens.put("--link", mix(primary, "#ffffff", 0.45));
        darkTokens.put("--bg", darkBg);
        darkTokens.put("--surface", mix(darkBg, "#ffffff", 0.05));
        darkTokens.put("--card", mix(darkBg, "#ffffff", 0.08));
        darkTokens.put("--text", "#e5e7eb");
        darkTokens.put("--muted", "#a3adbb");
        darkTokens.put("--border", mix(darkBg, "#ffffff", 0.16));
        darkTokens.put("--band-bg", mix(darkBg, "#ffffff", 0.04));
        darkTokens.put("--band-muted", "#cbd5e1");
        return new Tokens(light, darkTokens);
    }

    /** The tokens as CSS declarations; anything that is not a hex colour is written as one (it goes into a style element). */
    public static String cssVars(Map<String, String> tokens) {
        return tokens.entrySet().stream().map(e -> e.getKey() + ":" + safe(e.getValue())).collect(Collectors.joining(";"));
    }

    /**
     * The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme on
     * html) over both.
     */
    public static String css(Map<String, Object> theme) {
        Tokens t = tokens(theme);
        String l = cssVars(t.light());
        String d = cssVars(t.dark());
        return ":root{" + l + ";color-scheme:light}\n"
                + "@media (prefers-color-scheme: dark){:root:not([data-scheme=\"light\"]){" + d + ";color-scheme:dark}}\n"
                + ":root[data-scheme=\"dark\"]{" + d + ";color-scheme:dark}";
    }
}
