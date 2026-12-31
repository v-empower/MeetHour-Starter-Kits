package kit

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by templates/layout.html. The
// same colour maths as the other kit stacks (web/nextjs/lib/theme.ts, mobile/src/theme.ts), so web and mobile look
// alike.

var (
	leadingHex = regexp.MustCompile(`(?i)^[0-9a-f]+`)
	safeColor  = regexp.MustCompile(`(?i)^#[0-9a-f]{3,8}$`)
)

// token is one CSS variable; tokens keep their order in the page's <style>.
type token struct{ Name, Value string }

type tokens []token

func (t tokens) get(name string) string {
	for _, x := range t {
		if x.Name == name {
			return x.Value
		}
	}
	return ""
}

// with is a copy with some values replaced (and new ones added at the end).
func (t tokens) with(changes ...token) tokens {
	out := append(tokens{}, t...)
	for _, c := range changes {
		found := false
		for i := range out {
			if out[i].Name == c.Name {
				out[i].Value, found = c.Value, true
			}
		}
		if !found {
			out = append(out, c)
		}
	}
	return out
}

func (t tokens) css() string {
	parts := make([]string, len(t))
	for i, x := range t {
		parts[i] = x.Name + ":" + x.Value
	}
	return strings.Join(parts, ";")
}

func hexToRGB(hex string) [3]float64 {
	h := strings.TrimSpace(strings.Replace(hex, "#", "", 1))
	if len(h) == 3 {
		h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
	}
	if len(h) > 6 {
		h = h[:6]
	}
	// Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
	digits := leadingHex.FindString(h)
	if digits == "" {
		return [3]float64{}
	}
	n, _ := strconv.ParseUint(digits, 16, 32)
	return [3]float64{float64((n >> 16) & 255), float64((n >> 8) & 255), float64(n & 255)}
}

func rgbToHex(rgb [3]float64) string {
	out := "#"
	for _, v := range rgb {
		out += fmt.Sprintf("%02x", int(max(0, min(255, math.Floor(v+0.5))))) // Math.round: halves go up
	}
	return out
}

// mix colour a with b; amount 0 = a, 1 = b.
func mix(a, b string, amount float64) string {
	x, y := hexToRGB(a), hexToRGB(b)
	var out [3]float64
	for i := range out {
		// float64(...) rounds the product first, as JavaScript does: without it the compiler may fuse the multiply
		// and add (arm64), and a colour can come out one step different from the other stacks.
		out[i] = x[i] + float64((y[i]-x[i])*amount)
	}
	return rgbToHex(out)
}

// luminance is the WCAG relative luminance.
func luminance(hex string) float64 {
	channel := func(v float64) float64 {
		s := v / 255
		if s <= 0.03928 {
			return s / 12.92
		}
		return math.Pow((s+0.055)/1.055, 2.4)
	}
	c := hexToRGB(hex)
	return float64(0.2126*channel(c[0])) + float64(0.7152*channel(c[1])) + float64(0.0722*channel(c[2]))
}

func contrast(a, b string) float64 {
	l1, l2 := luminance(a), luminance(b)
	if l2 > l1 {
		l1, l2 = l2, l1
	}
	return (l1 + 0.05) / (l2 + 0.05)
}

// readableOn darkens a colour (towards black) until text on it reaches the contrast ratio.
func readableOn(color, text string, ratio float64) string {
	c := color
	for i := 0; i < 20 && contrast(c, text) < ratio; i++ {
		c = mix(c, "#000000", 0.08)
	}
	return c
}

// safeHex is a colour as written when it is a hex colour, else normalised to one (it goes into a <style> element).
func safeHex(color string) string {
	if safeColor.MatchString(color) {
		return color
	}
	return rgbToHex(hexToRGB(color))
}

// themeTokens are the light and dark CSS variables of a theme.
func themeTokens(theme M) (light, dark tokens) {
	colors := obj(theme["colors"])
	primary, darkColor := str(colors["primary"]), str(colors["dark"])
	onPrimary := "#ffffff"
	light = tokens{
		{"--primary", readableOn(primary, onPrimary, 4.5)},
		{"--primary-hover", readableOn(str(colors["primary_hover"]), onPrimary, 4.5)},
		{"--on-primary", onPrimary},
		{"--accent", safeHex(str(colors["accent"]))},
		{"--brand-dark", safeHex(darkColor)},
		{"--link", readableOn(primary, "#ffffff", 4.5)},
		{"--bg", "#ffffff"},
		{"--surface", mix(primary, "#ffffff", 0.94)},
		{"--card", "#ffffff"},
		{"--text", "#0f172a"},
		{"--muted", "#475569"},
		{"--border", mix(primary, "#e2e8f0", 0.8)},
		{"--band-bg", readableOn(darkColor, "#ffffff", 7)},
		{"--band-text", "#ffffff"},
		{"--band-muted", mix(primary, "#ffffff", 0.82)},
	}
	darkBg := mix(darkColor, "#000000", 0.55)
	dark = light.with(
		token{"--link", mix(primary, "#ffffff", 0.45)},
		token{"--bg", darkBg},
		token{"--surface", mix(darkBg, "#ffffff", 0.05)},
		token{"--card", mix(darkBg, "#ffffff", 0.08)},
		token{"--text", "#e5e7eb"},
		token{"--muted", "#a3adbb"},
		token{"--border", mix(darkBg, "#ffffff", 0.16)},
		token{"--band-bg", mix(darkBg, "#ffffff", 0.04)},
		token{"--band-muted", "#cbd5e1"},
	)
	return light, dark
}

// themeCSS is the page's colour rules: light by default, dark with the system setting, and the switch's choice
// (data-scheme on <html>) over both.
func themeCSS(theme M) string {
	light, dark := themeTokens(theme)
	return fmt.Sprintf(":root{%s;color-scheme:light}\n"+
		"@media (prefers-color-scheme: dark){:root:not([data-scheme=\"light\"]){%s;color-scheme:dark}}\n"+
		":root[data-scheme=\"dark\"]{%s;color-scheme:dark}", light.css(), dark.css(), dark.css())
}
