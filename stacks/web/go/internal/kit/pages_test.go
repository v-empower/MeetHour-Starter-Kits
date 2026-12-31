package kit

// The pages: what each one renders for the page scripts (#kit-data), per flow and use case feature, light and dark.

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

var kitData = regexp.MustCompile(`(?s)<script type="application/json" id="kit-data">(.*?)</script>`)

func pageData(t *testing.T, html string) M {
	t.Helper()
	m := kitData.FindStringSubmatch(html)
	if m == nil {
		t.Fatal("no #kit-data on the page")
	}
	var data M
	if err := json.Unmarshal([]byte(m[1]), &data); err != nil {
		t.Fatal(err)
	}
	return data
}

// escaped is text as html/template writes it in HTML.
func escaped(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&#34;", "'", "&#39;", "+", "&#43;").Replace(s)
}

func TestTheHomePageShowsTheThemeAndTheUseCase(t *testing.T) {
	k := newKit(t)
	k.setTheme("dental")
	html := k.client().get("/").Body
	th := k.theme()
	check(t, strings.Contains(html, escaped(str(obj(th["texts"])["text1"]))) && strings.Contains(html, "url(/"+str(th["photo"])+")"), "theme text and photo")
	check(t, strings.Contains(html, "Demo mode: sample data and a 10-minute test meeting") && strings.Contains(html, `href="/book"`))
	check(t, strings.Contains(html, "@media (prefers-color-scheme: dark)") && strings.Contains(html, `:root[data-scheme="dark"]`), "light and dark")
	check(t, regexp.MustCompile(`/css/kit\.css\?v=[0-9a-f]+`).MatchString(html) && regexp.MustCompile(`/js/kit\.js\?v=[0-9a-f]+`).MatchString(html))
	check(t, !strings.Contains(html, "data-shop") && !strings.Contains(html, "kit-data"))
}

func TestQueueUseCasesBookFromTheHomePageToo(t *testing.T) {
	k := newKit(t)
	k.setUseCase("support") // queue: /book is the queue
	check(t, strings.Contains(k.client().get("/").Body, `href="/book"`))
}

func TestTheBookingPagePerFlow(t *testing.T) {
	k := newKit(t)
	c := k.client()
	html := c.get("/book").Body
	check(t, strings.Contains(html, "data-days") && strings.Contains(html, "data-slots") && strings.Contains(html, "Times in UTC.") && strings.Contains(html, "/js/book.js"))
	eq(t, pageData(t, html), M{"flow": "one_to_one", "copy": obj(k.useCase()["copy"])["book"], "vars": textVars(k.useCase()), "timezone": "UTC"})
	k.setUseCase("classroom")
	html = c.get("/book").Body
	check(t, strings.Contains(html, "data-sessions") && !strings.Contains(html, "data-days") && strings.Contains(html, `class="layout-2"`))
	k.setUseCase("support")
	html = c.get("/book").Body
	check(t, !strings.Contains(html, "data-sessions") && !strings.Contains(html, "data-days") && strings.Contains(html, "max-width: 560px"))
	check(t, strings.Contains(html, `id="email" name="email" type="email" autocomplete="email">`), "not required for the queue")
}

func TestLiveShoppingHasARegistrationPage(t *testing.T) {
	k := newKit(t)
	k.setUseCase("live-shopping")
	c := k.client()
	html := c.get("/").Body
	check(t, strings.Contains(html, `<a href="/book">Register</a>`) && strings.Contains(html, "data-shop") && strings.Contains(html, "/js/shop.js"))
	eq(t, c.get("/book").Status, 200)
}

func TestTheWaitingRoomHasTheDemoNoteAndThePaymentStepForPaidBookings(t *testing.T) {
	k := newKit(t)
	c := k.client()
	data := pageData(t, c.get("/visit/b_1/waiting").Body)
	check(t, data["id"] == "b_1" && data["admit"] == true && strings.HasPrefix(str(data["demoNote"]), "Demo mode"), data)
	check(t, data["pay"] == nil && data["payments"] == nil && obj(data["copy"])["done"] != "", data)
	k.setUseCase("paid-sessions")
	data = pageData(t, c.get("/visit/b_1/waiting").Body)
	check(t, obj(data["pay"])["button"] == "Pay {amount}" && obj(data["payments"])["mode"] == "booking" &&
		strings.Contains(str(obj(data["icons"])["pay"]), "feather-credit-card"), data)
}

func TestTheMeetingPageAndItsShop(t *testing.T) {
	k := newKit(t)
	c := k.client()
	html := c.get("/visit/b_1").Body
	check(t, pageData(t, html)["role"] == "guest" && strings.Contains(html, "/js/visit.js") && !strings.Contains(html, "data-shop"))
	k.setUseCase("fundraising")
	html = c.get("/visit/b_1").Body
	check(t, strings.Contains(html, "shop-panel card") && strings.Contains(html, `id="kit-shop"`))
}

func TestTheHostDashboardData(t *testing.T) {
	k := newKit(t)
	c := k.client()
	data := pageData(t, c.get("/host").Body)
	check(t, data["hint"] == "demo" && data["live"] == false && data["planBadge"] == nil && data["observer"] == nil, data)
	check(t, data["scheduledLabel"] == "Scheduled on Meet Hour" && data["shop"] == nil && data["payProvider"] == nil, data)
	k.setUseCase("live-shopping")
	data = pageData(t, c.get("/host").Body)
	check(t, data["planBadge"] == "Needs the Meet Hour Webinar plan in live mode" && obj(data["shop"])["title"] != nil && data["payProvider"] == "test", data)
	k.setUseCase("quality-review")
	eq(t, obj(pageData(t, c.get("/host").Body)["observer"])["button"], "Observe silently")
	k.live("letmein")
	data = pageData(t, c.get("/host").Body)
	check(t, data["hint"] == nil && data["live"] == true, data)
}

func TestTheHostSessionPage(t *testing.T) {
	k := newKit(t)
	eq(t, pageData(t, k.client().get("/host/session/s_1").Body), M{"id": "s_1", "role": "host", "hostLabel": k.useCase()["hostLabel"], "vars": textVars(k.useCase()), "copy": M{}})
}

func TestUnknownPagesGetTheThemed404AndUnknownAPIRoutesJSON(t *testing.T) {
	c := newKit(t).client()
	r := c.get("/nope")
	check(t, r.Status == 404 && strings.Contains(r.Body, "This page could not be found"))
	for _, method := range []string{"GET", "POST"} {
		r := c.do(method, "/api/kit/nope", nil)
		eq(t, r.Status, 404)
		eq(t, r.json(), M{"error": "not_found", "message": "No such kit API route."})
	}
	eq(t, c.get("/api/kit/bookings").Status, 404, "POST only")
	eq(t, c.get("/api/kit/health").Header.Get("Cache-Control"), "no-store")
	eq(t, c.get("/css/").Status, 404, "no folder listings")
}

func TestPublicFilesAndThemePhotosAreServed(t *testing.T) {
	c := newKit(t).client()
	for _, f := range [][2]string{{"/css/kit.css", "text/css"}, {"/js/kit.js", "javascript"}, {"/themes/clinic.jpg", "image/jpeg"}, {"/favicon.ico", "icon"}, {"/robots.txt", "text/plain"}} {
		r := c.get(f[0])
		check(t, r.Status == 200 && strings.Contains(r.Header.Get("Content-Type"), f[1]), f, r.Status, r.Header.Get("Content-Type"))
	}
	eq(t, c.get("/themes/..%2fkit.config.json").Status, 404, "nothing outside the photos folder")
}

func TestMyBrandShowsItsNameAndLogoAndPageDataIsSafe(t *testing.T) {
	k := newKit(t)
	k.setTheme("my-brand")
	k.env("KIT_BRAND_NAME", "Acme </script><b>", "KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")
	html := k.client().get("/host").Body
	check(t, strings.Contains(html, `<img src="https://cdn.example/logo.png" alt="">`), "logo")
	check(t, !strings.Contains(html, "<b>") && strings.Contains(html, "Acme &lt;/script&gt;&lt;b&gt;"), "escaped")
	check(t, strings.Count(html, "</script>") == strings.Count(html, "<script"), "nothing ends a script early")
}

func TestHealthAndConfig(t *testing.T) {
	k := newKit(t)
	c := k.client()
	eq(t, c.get("/api/kit/health").json(), M{"ok": true, "mode": "demo", "theme": "clinic", "useCase": "telehealth", "version": k.catalog()["version"]})
	cfg := c.get("/api/kit/config").json()
	check(t, obj(cfg["theme"])["photoUrl"] == "http://localhost/themes/clinic.jpg" && cfg["brand"] == nil && cfg["hostCodeHint"] == "demo", cfg)
	check(t, obj(cfg["conference"])["domain"] == "meethour.io" && cfg["appName"] == "Clinic" && cfg["timezone"] == "UTC", cfg)
	k.env("KIT_PUBLIC_URL", "https://kit.example.com/")
	eq(t, obj(c.get("/api/kit/config").json()["theme"])["photoUrl"], "https://kit.example.com/themes/clinic.jpg")
	k.setTheme("my-brand")
	k.env("KIT_BRAND_NAME", "Acme", "KIT_BRAND_PRIMARY", "#1f6feb")
	cfg = c.get("/api/kit/config").json()
	check(t, cfg["appName"] == "Acme" && obj(cfg["brand"])["name"] == "Acme" && obj(obj(cfg["brand"])["colors"])["primary"] == "#1f6feb", cfg)
}

func TestMoney(t *testing.T) {
	eq(t, money(3200, "usd"), "$32.00")
	eq(t, money(123456789, "EUR"), "€1,234,567.89")
	eq(t, money(500, "JPY"), "¥500")
	eq(t, money(1200, "CHF"), "12.00 CHF")
}
