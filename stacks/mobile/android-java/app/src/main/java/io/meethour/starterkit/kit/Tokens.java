// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the React Native app (src/theme.ts), so the app and the web pages look alike. Colours are "#rrggbb" strings; the
// screens turn them into Android colours with argb().
package io.meethour.starterkit.kit;

import java.util.Locale;

public final class Tokens {
    // The web kit's CSS variables (--primary, --on-primary ...), camelCased.
    public final String primary, primaryHover, onPrimary, accent, brandDark, link;
    public final String bg, surface, card, text, muted, border;
    public final String bandBg, bandText, bandMuted;
    // What the web kit writes inline with color-mix(): soft tints, the hero kicker, alert and badge colours.
    public final String primarySoft, kicker;
    public final String danger, dangerSurface, dangerText;
    public final String waitBg, waitText, waitBorder;
    public final String liveBg, liveText, liveBorder;
    public final boolean dark;

    private Tokens(Builder b) {
        primary = b.primary; primaryHover = b.primaryHover; onPrimary = b.onPrimary; accent = b.accent;
        brandDark = b.brandDark; link = b.link; bg = b.bg; surface = b.surface; card = b.card; text = b.text;
        muted = b.muted; border = b.border; bandBg = b.bandBg; bandText = b.bandText; bandMuted = b.bandMuted;
        primarySoft = b.primarySoft; kicker = b.kicker; danger = b.danger; dangerSurface = b.dangerSurface;
        dangerText = b.dangerText; waitBg = b.waitBg; waitText = b.waitText; waitBorder = b.waitBorder;
        liveBg = b.liveBg; liveText = b.liveText; liveBorder = b.liveBorder; dark = b.dark;
    }

    private static final class Builder {
        String primary, primaryHover, onPrimary, accent, brandDark, link, bg, surface, card, text, muted, border;
        String bandBg, bandText, bandMuted, primarySoft, kicker, danger, dangerSurface, dangerText;
        String waitBg, waitText, waitBorder, liveBg, liveText, liveBorder;
        boolean dark;
    }

    /** The light tokens of a theme. */
    public static Tokens light(Theme theme) {
        return build(theme, false);
    }

    /** The dark tokens of a theme. */
    public static Tokens dark(Theme theme) {
        return build(theme, true);
    }

    public static Tokens of(Theme theme, boolean dark) {
        return build(theme, dark);
    }

    private static Tokens build(Theme theme, boolean dark) {
        String onPrimary = "#ffffff";
        String button = readableOn(theme.primary, onPrimary, 4.5);
        Builder b = new Builder();
        b.waitBg = "#fef3c7"; b.waitText = "#78350f"; b.waitBorder = "#fcd34d";
        b.liveBg = "#dcfce7"; b.liveText = "#14532d"; b.liveBorder = "#86efac";
        b.danger = "#dc2626";
        b.primary = button;
        b.primaryHover = readableOn(theme.primaryHover, onPrimary, 4.5);
        b.onPrimary = onPrimary;
        b.accent = norm(theme.accent);
        b.brandDark = norm(theme.dark);
        b.link = readableOn(theme.primary, "#ffffff", 4.5);
        b.bg = "#ffffff";
        b.surface = mix(theme.primary, "#ffffff", 0.94);
        b.card = "#ffffff";
        b.text = "#0f172a";
        b.muted = "#475569";
        b.border = mix(theme.primary, "#e2e8f0", 0.8);
        b.bandBg = readableOn(theme.dark, "#ffffff", 7);
        b.bandText = "#ffffff";
        b.bandMuted = mix(theme.primary, "#ffffff", 0.82);
        b.primarySoft = mix("#ffffff", button, 0.12);
        b.kicker = mix("#ffffff", theme.accent, 0.7);
        b.dangerSurface = mix("#ffffff", b.danger, 0.1);
        b.dangerText = "#991b1b";
        if (dark) {
            String darkBg = mix(theme.dark, "#000000", 0.55);
            String darkCard = mix(darkBg, "#ffffff", 0.08);
            // Same as the web; liftOn only steps in for a palette whose light primary would be too dim on the dark card.
            b.link = liftOn(mix(theme.primary, "#ffffff", 0.45), darkCard, 4.5);
            b.bg = darkBg;
            b.surface = mix(darkBg, "#ffffff", 0.05);
            b.card = darkCard;
            b.text = "#e5e7eb";
            b.muted = "#a3adbb";
            b.border = mix(darkBg, "#ffffff", 0.16);
            b.bandBg = mix(darkBg, "#ffffff", 0.04);
            b.bandMuted = "#cbd5e1";
            b.primarySoft = mix(darkCard, button, 0.25);
            b.dangerSurface = mix(darkCard, b.danger, 0.18);
            b.dangerText = "#fecaca";
        }
        b.dark = dark;
        return new Tokens(b);
    }

    /** The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary. */
    public static String[] heroGradient(Theme theme) {
        return new String[] {
            readableOn(theme.dark, "#ffffff", 7), mix(theme.dark, theme.primary, 0.55), readableOn(theme.primary, "#ffffff", 4.5),
        };
    }

    // ---- Colour maths -------------------------------------------------------------------------------------------

    public static int[] hexToRgb(String hex) {
        String h = hex == null ? "" : hex.replace("#", "").trim();
        if (h.length() == 3) {
            StringBuilder sb = new StringBuilder();
            for (char c : h.toCharArray()) sb.append(c).append(c);
            h = sb.toString();
        }
        try {
            int n = Integer.parseInt(h.substring(0, Math.min(6, h.length())), 16);
            return new int[] {(n >> 16) & 255, (n >> 8) & 255, n & 255};
        } catch (RuntimeException e) {
            return new int[] {0, 0, 0};
        }
    }

    public static String rgbToHex(double r, double g, double b) {
        return String.format(Locale.ROOT, "#%02x%02x%02x", clamp(r), clamp(g), clamp(b));
    }

    private static int clamp(double v) {
        return (int) Math.max(0, Math.min(255, Math.round(v)));
    }

    private static String norm(String hex) {
        int[] c = hexToRgb(hex);
        return rgbToHex(c[0], c[1], c[2]);
    }

    /** Mix colour a with b; amount 0 = a, 1 = b. */
    public static String mix(String a, String b, double amount) {
        int[] x = hexToRgb(a);
        int[] y = hexToRgb(b);
        return rgbToHex(x[0] + (y[0] - x[0]) * amount, x[1] + (y[1] - x[1]) * amount, x[2] + (y[2] - x[2]) * amount);
    }

    /** WCAG relative luminance. */
    public static double luminance(String hex) {
        int[] c = hexToRgb(hex);
        double[] l = new double[3];
        for (int i = 0; i < 3; i++) {
            double s = c[i] / 255.0;
            l[i] = s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    }

    public static double contrast(String a, String b) {
        double l1 = luminance(a);
        double l2 = luminance(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    /** Darken (towards black) until text on the colour reaches the contrast ratio. */
    public static String readableOn(String color, String text, double ratio) {
        String c = norm(color);
        for (int i = 0; i < 20 && contrast(c, text) < ratio; i++) c = mix(c, "#000000", 0.08);
        return c;
    }

    /** Lighten (towards white) until the colour reaches the contrast ratio on a dark background. */
    public static String liftOn(String color, String background, double ratio) {
        String c = norm(color);
        for (int i = 0; i < 20 && contrast(c, background) < ratio; i++) c = mix(c, "#ffffff", 0.1);
        return c;
    }

    /** An Android colour int from "#rrggbb". */
    public static int argb(String hex) {
        int[] c = hexToRgb(hex);
        return 0xff000000 | (c[0] << 16) | (c[1] << 8) | c[2];
    }

    /** An Android colour int with an opacity (0..1). */
    public static int argb(String hex, double opacity) {
        int[] c = hexToRgb(hex);
        int a = (int) Math.round(Math.max(0, Math.min(1, opacity)) * 255);
        return (a << 24) | (c[0] << 16) | (c[1] << 8) | c[2];
    }
}
