package kit

// Themes: the 22 dashboard themes and My brand, their light and dark tokens, the use case words, and the kit folder's
// .env reader.

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"
)

func TestReadsAll22DashboardThemesAndDefaultsToClinic(t *testing.T) {
	k := newKit(t)
	eq(t, len(list(k.catalog()["themes"])), 22)
	eq(t, k.theme()["key"], "clinic")
	eq(t, k.useCase()["key"], "telehealth")
}

func TestComputesTheSameTokensAsTheOtherKitStacks(t *testing.T) {
	// testdata/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
	raw, err := os.ReadFile(filepath.Join("testdata", "theme-tokens.json"))
	if err != nil {
		t.Fatal(err)
	}
	var expected map[string]struct{ Light, Dark map[string]string }
	if err := json.Unmarshal(raw, &expected); err != nil {
		t.Fatal(err)
	}
	k := newKit(t)
	for _, th := range list(k.catalog()["themes"]) {
		theme := obj(th)
		light, dark := themeTokens(theme)
		key := str(theme["key"])
		got := func(ts tokens) map[string]string {
			m := map[string]string{}
			for _, x := range ts {
				m[x.Name] = x.Value
			}
			return m
		}
		eq(t, got(light), expected[key].Light, key, " light")
		eq(t, got(dark), expected[key].Dark, key, " dark")
	}
}

func TestKeepsButtonsAndTextReadableInEveryThemeLightAndDark(t *testing.T) {
	k := newKit(t)
	for _, th := range list(k.catalog()["themes"]) {
		light, dark := themeTokens(obj(th))
		key := obj(th)["key"]
		check(t, contrast(light.get("--primary"), light.get("--on-primary")) >= 4.5, key)
		check(t, contrast(light.get("--text"), light.get("--bg")) >= 7, key)
		check(t, contrast(dark.get("--text"), dark.get("--bg")) >= 7, key)
		check(t, contrast(light.get("--band-text"), light.get("--band-bg")) >= 4.5, key)
	}
}

func TestColourMaths(t *testing.T) {
	eq(t, hexToRGB("#f80"), [3]float64{255, 136, 0})
	eq(t, hexToRGB("nothing"), [3]float64{0, 0, 0})
	eq(t, mix("#000000", "#ffffff", 0.5), "#808080")
	check(t, math.Abs(contrast("#000000", "#ffffff")-21) < 0.001)
	eq(t, safeHex("red;}</style>"), "#000000")
}

func TestKitThemeAndUseCaseOverrideKitConfigAndUnknownKeysFallBack(t *testing.T) {
	k := newKit(t)
	k.setTheme("legal")
	k.setUseCase("webinar")
	eq(t, k.theme()["key"], "legal")
	eq(t, k.useCase()["key"], "webinar")
	k.setTheme("no-such-theme")
	k.setUseCase("no-such-use-case")
	eq(t, k.theme()["key"], "clinic")
	eq(t, k.useCase()["key"], "telehealth")
}

func TestTheUseCaseDefaultsToTheThemesOwn(t *testing.T) {
	k := newKit(t)
	k.config(M{"theme": "education"})
	eq(t, k.useCase()["key"], "classroom")
}

func TestMyBrandFromTheEnvOverKitConfig(t *testing.T) {
	k := newKit(t)
	k.config(M{"theme": "my-brand", "brand": M{"name": "From config", "colors": M{"primary": "#111111"},
		"texts": M{"text1": "Our own words", "text2": ""}}})
	k.env("KIT_BRAND_NAME", "Bright Dental", "KIT_BRAND_PRIMARY", "#0EA5E9", "KIT_BRAND_ACCENT", "#f59e0b",
		"KIT_BRAND_LOGO_URL", "http://insecure.example/logo.png")
	th := k.theme()
	eq(t, th["key"], "my-brand")
	eq(t, th["name"], "Bright Dental")
	eq(t, k.appName(), "Bright Dental")
	eq(t, th["colors"], M{"primary": "#0ea5e9", "primary_hover": "#0ea5e9", "dark": mixDark("#0ea5e9"), "accent": "#f59e0b", "on_primary": "#ffffff"})
	eq(t, th["logo"], nil) // only https logos
	eq(t, obj(th["texts"])["text1"], "Our own words")
	eq(t, obj(th["texts"])["text2"], obj(k.findTheme("corporate")["texts"])["text2"]) // empty brand texts keep the theme's
	k.env("KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")
	eq(t, k.theme()["logo"], "https://cdn.example/logo.png")
}

func TestFillsTextsWithTheUseCaseWords(t *testing.T) {
	k := newKit(t)
	k.setUseCase("classroom")
	u := k.useCase()
	eq(t, k.fill("{host} starts the {noun}"), fill(textVars(u)["host"], nil)+" starts the "+textVars(u)["noun"])
	eq(t, k.fill("{unknown} stays"), "{unknown} stays")
}

func TestReadsTheKitFolderEnvLikeDockerCompose(t *testing.T) {
	parsed := parseEnv("# comment\nKIT_BRAND_PRIMARY=#0ea5e9\nKIT_BRAND_NAME=Bright Dental  # note\nexport A=\"two words\"\nC=\"line\\nnext\"\nB='single # kept'\nnot a line\n")
	eq(t, parsed, map[string]string{"KIT_BRAND_PRIMARY": "#0ea5e9", "KIT_BRAND_NAME": "Bright Dental", "A": "two words", "C": "line\nnext", "B": "single # kept"})
}

func TestTimes(t *testing.T) {
	eq(t, iso(mustParse("2027-01-04T09:00:00+05:30")), "2027-01-04T03:30:00.000Z")
	eq(t, iso(mustParse("2027-01-04 09:00")), "2027-01-04T09:00:00.000Z")
	for _, bad := range []string{"2027-02-30", "tomorrow", "", "2027-01-04T24:00:00Z"} {
		_, ok := parseTime(bad)
		check(t, !ok, bad)
	}
	check(t, validDate("2028-02-29") && !validDate("2027-02-29"))
}
