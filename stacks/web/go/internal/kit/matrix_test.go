package kit

// Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page, the booking page, the
// host dashboard and GET /api/kit/config.

import (
	"strings"
	"testing"
)

func TestEveryThemeWithEveryUseCaseRenders(t *testing.T) {
	k := newKit(t)
	c := k.client()
	var themes, useCases []string
	for _, th := range list(k.catalog()["themes"]) {
		themes = append(themes, str(obj(th)["key"]))
	}
	themes = append(themes, "my-brand")
	for key := range obj(k.catalog()["useCases"]) {
		useCases = append(useCases, key)
	}
	if len(themes) != 23 || len(useCases) != 18 {
		t.Fatalf("%d themes, %d use cases", len(themes), len(useCases))
	}
	k.env("KIT_BRAND_NAME", "Bright Dental", "KIT_BRAND_PRIMARY", "#0ea5e9")
	checked := 0
	for _, theme := range themes {
		for _, useCase := range useCases {
			k.setTheme(theme)
			k.setUseCase(useCase)
			th, u := k.theme(), k.useCase()
			what := theme + " × " + useCase

			home := c.get("/")
			if home.Status != 200 {
				t.Fatalf("%s: home %d", what, home.Status)
			}
			html := home.Body
			check(t, strings.Contains(html, escaped(str(obj(th["texts"])["text1"]))), what, ": theme text")
			check(t, strings.Contains(html, escaped(k.fill(copyText(u, "cta")))), what, ": call to action")
			check(t, strings.Contains(html, "<title>"+escaped(k.appName())+"</title>"), what, ": title")
			check(t, strings.Contains(html, "data-shop") == (len(k.products()) > 0), what, ": shop")
			check(t, strings.Contains(html, "Video meetings by") == (u["whiteLabel"] != true), what, ": credits")
			check(t, !strings.Contains(html, "{{") && !strings.Contains(html, "ZgotmplZ"), what, ": template leftovers")

			for _, page := range []string{"/book", "/host", "/visit/b_1/waiting", "/visit/b_1"} {
				r := c.get(page)
				check(t, r.Status == 200 && strings.Contains(r.Body, `id="kit-data"`), what, ": ", page, " ", r.Status)
			}

			cfg := c.get("/api/kit/config").json()
			check(t, obj(cfg["theme"])["key"] == theme && obj(cfg["useCase"])["key"] == useCase, what, ": config keys")
			check(t, str(obj(obj(cfg["theme"])["texts"])["text1"]) != "", what, ": config texts")
			check(t, obj(cfg["payments"])["mode"] == obj(u["payment"])["mode"], what, ": payments")
			checked++
		}
	}
	eq(t, checked, 23*18)
}
