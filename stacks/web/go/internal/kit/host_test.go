package kit

// Host sign-in (contract › Host endpoints): the host code, the kit_host cookie (web) and X-Host-Code (mobile).

import (
	"strings"
	"testing"
)

func TestAWrongOrMissingCodeIsRefused(t *testing.T) {
	c := newKit(t).client()
	for _, body := range []M{{"code": "wrong"}, {}, {"code": []any{"demo"}}} {
		r := c.post("/api/kit/host/login", body)
		check(t, r.Status == 401 && r.json()["error"] == "host_auth", body, r.Body)
	}
	eq(t, c.get("/api/kit/host/overview").Status, 401)
}

func TestSigningInSetsAnHTTPOnlyLaxCookieWithAHashNotTheCode(t *testing.T) {
	c := newKit(t).client()
	r := c.post("/api/kit/host/login", M{"code": "demo"})
	check(t, r.Status == 200 && r.json()["ok"] == true, r.Body)
	cookie := r.Header.Get("Set-Cookie")
	check(t, strings.HasPrefix(cookie, "kit_host=") && strings.Contains(cookie, "HttpOnly") && strings.Contains(cookie, "SameSite=Lax") &&
		strings.Contains(cookie, "Path=/") && !strings.Contains(cookie, "Secure"), cookie)
	value := strings.SplitN(strings.Split(cookie, ";")[0], "=", 2)[1]
	check(t, value == sha256Hex("demo:meethour-kit-host") && !strings.Contains(value, "demo"), value)
	eq(t, c.get("/api/kit/host/overview").Status, 200)
}

func TestTheCookieIsSecureWhenTheKitRunsOnHTTPS(t *testing.T) {
	k := newKit(t)
	k.env("KIT_PUBLIC_URL", "https://kit.example.com")
	check(t, strings.Contains(k.client().post("/api/kit/host/login", M{"code": "demo"}).Header.Get("Set-Cookie"), "Secure"))
}

func TestMobileAppsSendTheHostCodeHeader(t *testing.T) {
	c := newKit(t).client()
	eq(t, c.get("/api/kit/host/overview", "X-Host-Code", "demo").Status, 200)
	eq(t, c.get("/api/kit/host/overview", "X-Host-Code", "nope").Status, 401)
}

func TestSigningOutClearsTheCookie(t *testing.T) {
	c := newKit(t).client()
	c.hostLogin("demo")
	eq(t, c.post("/api/kit/host/logout", nil).Status, 200)
	eq(t, c.get("/api/kit/host/overview").Status, 401)
}

func TestLiveModeNeedsItsOwnHostCode(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.live("")
	eq(t, c.post("/api/kit/host/login", M{"code": "demo"}).Status, 401)
	eq(t, c.post("/api/kit/host/login", M{"code": ""}).Status, 401)
	k.env("HOST_ACCESS_CODE", "letmein")
	c.hostLogin("letmein")
}

func TestACookieSignedChangeFromAnotherSiteIsRefused(t *testing.T) {
	c := newKit(t).client()
	c.hostLogin("demo")
	eq(t, c.post("/api/kit/host/conference/reset", nil, "Origin", "https://evil.example").Status, 401)
	eq(t, c.post("/api/kit/host/conference/reset", nil, "Origin", "http://localhost").Status, 200)
}

func TestEveryHostRouteNeedsTheCodeAndUnknownOnesAnswerJSON(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	for _, route := range [][2]string{
		{"GET", "/api/kit/host/overview"}, {"GET", "/api/kit/host/contacts"}, {"GET", "/api/kit/host/recordings"},
		{"GET", "/api/kit/host/conference"}, {"POST", "/api/kit/host/conference"}, {"POST", "/api/kit/host/conference/reset"},
		{"POST", "/api/kit/host/webhook-test"}, {"POST", "/api/kit/host/sessions"},
		{"POST", "/api/kit/host/bookings/" + bookingID(r) + "/admit"},
		{"POST", "/api/kit/host/sessions/" + sessionID(r) + "/join"},
		{"POST", "/api/kit/host/sessions/" + sessionID(r) + "/observe"}, {"GET", "/api/kit/host/nope"},
	} {
		res := c.do(route[0], route[1], M{})
		check(t, res.Status == 401 && res.json()["error"] == "host_auth", route, res.Body)
	}
	c.hostLogin("demo")
	res := c.get("/api/kit/host/nope")
	check(t, res.Status == 404 && res.json()["error"] == "not_found", res.Body)
}

func TestTheHostDashboardTabs(t *testing.T) {
	c := newKit(t).client()
	c.hostLogin("demo")
	o := c.get("/api/kit/host/overview").json()
	for _, key := range []string{"waiting", "upcoming", "events", "orders", "mode"} {
		_, ok := o[key]
		check(t, ok, key)
	}
	eq(t, len(o), 5)
	contacts := list(c.get("/api/kit/host/contacts").json()["contacts"])
	check(t, obj(contacts[0])["name"] == "Jordan Reyes" && obj(contacts[1])["name"] == "Priya Nair", contacts)
	eq(t, c.get("/api/kit/host/recordings").json(), M{"recordings": []any{}})
}

func TestSignInTriesAreLimited(t *testing.T) {
	c := newKit(t).client()
	for range 30 {
		c.post("/api/kit/host/login", M{"code": "wrong"})
	}
	r := c.post("/api/kit/host/login", M{"code": "demo"})
	check(t, r.Status == 429 && r.json()["error"] == "too_many", r.Body)
}
