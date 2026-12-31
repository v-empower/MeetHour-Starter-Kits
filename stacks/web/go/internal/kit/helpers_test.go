package kit

// Test setup: a fresh SQLite file and a clean kit environment for every test (demo mode, the stack's own
// kit.config.json: clinic × telehealth), and fake HTTP: Meet Hour, the demo token service and Stripe answer here,
// nothing leaves the machine. Run the kit generator first (node scripts/create-kit.mjs --in-place --stack go) so
// kit/catalog.json, kit.config.json and static/themes are in the stack folder.

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// stackRoot is this stack's folder (web/ in a kit): templates/, static/, kit/catalog.json, kit.config.json.
var stackRoot = filepath.Join("..", "..")

// ---- Fake HTTP -----------------------------------------------------------------------------------------------------

type call struct {
	Method, URL string
	JSON        map[string]any
	Form        url.Values
	Header      http.Header
}

type route struct {
	method, part string
	answer       func(c *call) (int, any)
}

// fakeHTTP stands in for the network: routes are (method, part of the URL) → an answer; later routes win.
type fakeHTTP struct {
	mu     sync.Mutex
	calls  []*call
	routes []route
	demo   *demoService
	paid   bool // what the fake Stripe says about Checkout Sessions
}

func (f *fakeHTTP) on(method, part string, status int, data any) {
	f.onFunc(method, part, func(*call) (int, any) { return status, data })
}

func (f *fakeHTTP) onFunc(method, part string, answer func(c *call) (int, any)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.routes = append([]route{{method, part, answer}}, f.routes...)
}

func (f *fakeHTTP) drop(part string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var keep []route
	for _, r := range f.routes {
		if r.part != part {
			keep = append(keep, r)
		}
	}
	f.routes = keep
}

func (f *fakeHTTP) RoundTrip(req *http.Request) (*http.Response, error) {
	raw := []byte{}
	if req.Body != nil {
		raw, _ = io.ReadAll(req.Body)
	}
	c := &call{Method: req.Method, URL: req.URL.String(), Header: req.Header}
	if strings.Contains(req.Header.Get("Content-Type"), "json") {
		_ = json.Unmarshal(raw, &c.JSON)
	}
	if strings.Contains(req.Header.Get("Content-Type"), "form") {
		c.Form, _ = url.ParseQuery(string(raw))
	}
	f.mu.Lock()
	f.calls = append(f.calls, c)
	routes := append([]route{}, f.routes...)
	f.mu.Unlock()
	for _, r := range routes {
		if r.method == req.Method && strings.Contains(c.URL, r.part) {
			status, data := r.answer(c)
			body := []byte{}
			if data != nil {
				body, _ = json.Marshal(data)
			}
			return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(body)), Header: http.Header{}, Request: req}, nil
		}
	}
	return nil, errors.New("no fake for " + req.Method + " " + c.URL)
}

// sent is the last call whose URL has this part.
func (f *fakeHTTP) sent(t *testing.T, part string) *call {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := len(f.calls) - 1; i >= 0; i-- {
		if strings.Contains(f.calls[i].URL, part) {
			return f.calls[i]
		}
	}
	t.Fatalf("nothing sent to %s", part)
	return nil
}

func (f *fakeHTTP) count(part string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, c := range f.calls {
		if strings.Contains(c.URL, part) {
			n++
		}
	}
	return n
}

// jwtFor is a JWT shaped like Meet Hour's (not signed with a real key).
func jwtFor(payload M) string {
	enc := func(v any) string { raw, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(raw) }
	return enc(M{"alg": "HS256", "typ": "JWT"}) + "." + enc(payload) + ".signature"
}

func moderator(t *testing.T, jwt string) any {
	t.Helper()
	parts := strings.Split(jwt, ".")
	if len(parts) != 3 {
		t.Fatalf("not a JWT: %q", jwt)
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		t.Fatal(err)
	}
	var claims M
	_ = json.Unmarshal(raw, &claims)
	return obj(obj(claims["context"])["user"])["moderator"]
}

// demoService is the portal's demo token endpoint, as scripts/verify/mock-demo-token.mjs answers: a meeting per demo
// meeting (kept while valid, shared by host and guests) and a token for the role asked (host → moderator).
type demoService struct {
	mu       sync.Mutex
	meetings map[string]int64
}

func (d *demoService) answer(c *call) (int, any) {
	d.mu.Lock()
	defer d.mu.Unlock()
	now := time.Now().UnixMilli()
	room := str(c.JSON["meeting_id"])
	if room != "" && d.meetings[room] <= now {
		return 404, M{"success": false, "reason": "unknown_meeting", "message": "This demo meeting has ended."}
	}
	if room == "" {
		b := make([]byte, 3)
		_, _ = rand.Read(b)
		room = "KitTest" + hex.EncodeToString(b)
	}
	if d.meetings[room] == 0 {
		d.meetings[room] = now + 10*60_000
	}
	mod := c.JSON["role"] == "host"
	return 200, M{"success": true, "meeting_id": room, "passcode": "", "domain": "meethour.io", "api_key": nil,
		"jwt":        jwtFor(M{"context": M{"user": M{"name": c.JSON["name"], "moderator": mod}}, "room": room, "moderator": mod}),
		"expires_at": iso(d.meetings[room]), "starts_at": iso(now)}
}

// ---- The kit -------------------------------------------------------------------------------------------------------

type tkit struct {
	*Kit
	t    *testing.T
	fake *fakeHTTP
}

// newKit is the kit in demo mode with an empty database and no network.
func newKit(t *testing.T) *tkit {
	t.Helper()
	for _, kv := range os.Environ() {
		key, _, _ := strings.Cut(kv, "=")
		if strings.HasPrefix(key, "MEETHOUR_") || strings.HasPrefix(key, "KIT_") || strings.HasPrefix(key, "STRIPE_") || key == "HOST_ACCESS_CODE" {
			t.Setenv(key, "")
		}
	}
	fake := &fakeHTTP{demo: &demoService{meetings: map[string]int64{}}}
	fake.onFunc("POST", "starter-kits/demo/token", fake.demo.answer)
	k, err := New(Options{
		Root: stackRoot, Assets: os.DirFS(stackRoot), SelfURL: "http://127.0.0.1:1",
		HTTPClient: &http.Client{Transport: fake}, DBPath: filepath.Join(t.TempDir(), "kit.sqlite"),
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	return &tkit{Kit: k, t: t, fake: fake}
}

func (k *tkit) setUseCase(key string) { k.t.Setenv("KIT_USE_CASE", key) }
func (k *tkit) setTheme(key string)   { k.t.Setenv("KIT_THEME", key) }

func (k *tkit) env(pairs ...string) {
	for i := 0; i+1 < len(pairs); i += 2 {
		k.t.Setenv(pairs[i], pairs[i+1])
	}
}

// config is a kit.config.json of this test's own.
func (k *tkit) config(data M) {
	path := filepath.Join(k.t.TempDir(), "kit.config.json")
	raw, _ := json.Marshal(data)
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		k.t.Fatal(err)
	}
	k.configPath = path
}

func (k *tkit) at(ms int64) { k.now = func() time.Time { return time.UnixMilli(ms) } }

// live is live mode with a fake Meet Hour account (every call answers like Meet Hour).
func (k *tkit) live(hostCode string) string {
	k.env("MEETHOUR_CLIENT_ID", "cid", "MEETHOUR_CLIENT_SECRET", "secret", "MEETHOUR_USERNAME", "owner@example.com",
		"MEETHOUR_PASSWORD", "pw", "MEETHOUR_API_KEY", "key", "HOST_ACCESS_CODE", hostCode)
	h := k.fake
	token := func(c *call) (int, any) {
		return 200, M{"success": true, "jwt": jwtFor(M{"context": M{"user": M{"moderator": c.JSON["role"] == "moderator"}}})}
	}
	h.on("POST", "/oauth/token", 200, M{"access_token": "at", "expires_in": 3600})
	h.on("POST", "/meeting/schedulemeeting", 200, M{"success": true, "data": M{"meeting_id": "MHR1", "passcode": "pw"}})
	h.onFunc("POST", "/getjwt", token)
	h.on("POST", "/webinar/schedule", 200, M{"success": true, "room": "WEB1"})
	h.on("POST", "/webinar/registrants/create", 200, M{"success": true})
	h.onFunc("POST", "/webinar/token", token)
	h.on("POST", "/customer/contacts", 200, M{"success": true, "contacts": []any{M{"id": 7, "first_name": "Ada", "last_name": "Lovelace", "email": "ada@example.com"}}})
	h.on("POST", "/customer/videorecordinglist", 200, M{"success": true, "meeting_recordings": []any{
		M{"recording_name": "Visit", "recording_date": "2026-12-30", "duration": "00:30:00", "meeting_id": "MHR1"}}})
	return hostCode
}

// stripeOn is Stripe Checkout with a test key: sessions are created and read back here.
func (k *tkit) stripeOn() {
	k.env("STRIPE_SECRET_KEY", "sk_test_kit", "STRIPE_WEBHOOK_SECRET", "whsec_kit")
	k.fake.on("POST", "api.stripe.com/v1/checkout/sessions", 200, M{"id": "cs_test_1", "url": "https://checkout.stripe.com/c/pay/cs_test_1"})
	k.fake.onFunc("GET", "api.stripe.com/v1/checkout/sessions/", func(*call) (int, any) {
		status := "unpaid"
		if k.fake.paid {
			status = "paid"
		}
		return 200, M{"id": "cs_test_1", "payment_status": status}
	})
}

// ---- Requests ------------------------------------------------------------------------------------------------------

type resp struct {
	Status int
	Body   string
	Header http.Header
}

func (r resp) json() M {
	var m M
	_ = json.Unmarshal([]byte(r.Body), &m)
	return m
}

// client sends requests to the kit's handler and keeps its cookies (the host sign-in).
type client struct {
	k       *tkit
	h       http.Handler
	cookies map[string]string
}

func (k *tkit) client() *client { return &client{k: k, h: k.Handler(), cookies: map[string]string{}} }

// do sends a request; body is JSON (M), raw ([]byte, string) or nil; headers are name, value pairs.
func (c *client) do(method, path string, body any, headers ...string) resp {
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case []byte:
		reader = bytes.NewReader(b)
	case string:
		reader = strings.NewReader(b)
	default:
		raw, _ := json.Marshal(b)
		reader = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "http://localhost"+path, reader)
	req.Header.Set("Content-Type", "application/json")
	var parts []string
	for name, value := range c.cookies {
		parts = append(parts, name+"="+value)
	}
	if len(parts) > 0 {
		req.Header.Set("Cookie", strings.Join(parts, "; "))
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	res := rec.Result()
	for _, ck := range res.Cookies() {
		if ck.MaxAge < 0 {
			delete(c.cookies, ck.Name)
		} else {
			c.cookies[ck.Name] = ck.Value
		}
	}
	return resp{Status: rec.Code, Body: rec.Body.String(), Header: rec.Header()}
}

func (c *client) get(path string, headers ...string) resp { return c.do("GET", path, nil, headers...) }
func (c *client) post(path string, body any, headers ...string) resp {
	if body == nil {
		body = M{}
	}
	return c.do("POST", path, body, headers...)
}

// ---- Flows ---------------------------------------------------------------------------------------------------------

func (c *client) firstFreeSlot() string {
	c.k.t.Helper()
	for d := int64(1); d <= 7; d++ {
		day := iso(c.k.nowMs() + d*86_400_000)[:10]
		for _, s := range list(c.get("/api/kit/slots?date=" + day).json()["slots"]) {
			if obj(s)["available"] == true {
				return str(obj(s)["startsAt"])
			}
		}
	}
	c.k.t.Fatal("no free slot this week")
	return ""
}

// book books the use case's way (a free slot, the first session with seats, or the queue).
func (c *client) book(extra M) M {
	c.k.t.Helper()
	body := M{"name": "Jordan Reyes", "email": "jordan@example.com"}
	for key, v := range extra {
		body[key] = v
	}
	flow := flowOf(c.k.useCase())
	if _, given := body["startsAt"]; flow == "one_to_one" && !given {
		body["startsAt"] = c.firstFreeSlot()
	}
	if _, given := body["sessionId"]; (flow == "group" || flow == "webinar") && !given {
		for _, s := range list(c.get("/api/kit/sessions").json()["sessions"]) {
			if n, _ := number(obj(s)["seatsLeft"]); n > 0 {
				body["sessionId"] = obj(s)["id"]
				break
			}
		}
	}
	r := c.post("/api/kit/bookings", body)
	if r.Status != 201 {
		c.k.t.Fatalf("booking: %d %s", r.Status, r.Body)
	}
	return r.json()
}

func (c *client) hostLogin(code string) {
	c.k.t.Helper()
	if r := c.post("/api/kit/host/login", M{"code": code}); r.Status != 200 {
		c.k.t.Fatalf("host login: %d %s", r.Status, r.Body)
	}
}

func guest(r M) []string { return []string{"X-Booking-Token", str(r["guestToken"])} }

func bookingID(r M) string { return str(obj(r["booking"])["id"]) }
func sessionID(r M) string { return str(obj(r["session"])["id"]) }

func eq(t *testing.T, got, want any, what ...any) {
	t.Helper()
	g, _ := json.Marshal(got)
	w, _ := json.Marshal(want)
	if string(g) != string(w) {
		t.Errorf("%s\n got: %s\nwant: %s", fmt.Sprint(what...), g, w)
	}
}

func check(t *testing.T, cond bool, what ...any) {
	t.Helper()
	if !cond {
		t.Error(what...)
	}
}

func mustParse(value string) int64 {
	ms, ok := parseTime(value)
	if !ok {
		panic("not a time: " + value)
	}
	return ms
}
