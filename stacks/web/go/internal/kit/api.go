package kit

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// The kit API (contract/kit-api.md, 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers. The web pages
// and the mobile app both call it. JSON in and out, never cached; errors are { error, message } (errors.go). The logic
// is in service.go.
//
// The host signs in with the host code: POST /api/kit/host/login sets the kit_host cookie (web), or every request sends
// X-Host-Code (mobile). The host cookie needs no CSRF token: it is SameSite=Lax (other sites cannot send it with a POST),
// and a change signed by the cookie must also come from the kit's own origin when the browser says where it comes from
// (Origin).

const (
	hostCookie       = "kit_host"
	hostCookieMaxAge = 12 * 60 * 60
	maxBody          = 1 << 20 // JSON bodies and webhooks are small
)

// apiFunc answers a kit API request: a status (200, 201) and the JSON, or an error (errors.go turns it into JSON).
type apiFunc func(w http.ResponseWriter, r *http.Request) (int, any, error)

// Handler is the whole site: pages, static files, the kit API and the webhook receivers.
func (k *Kit) Handler() http.Handler {
	mux := http.NewServeMux()

	// Pages (pages.go) and files.
	mux.HandleFunc("GET /{$}", k.homePage)
	mux.HandleFunc("GET /book", k.bookPage)
	mux.HandleFunc("GET /visit/{id}/waiting", k.waitingPage)
	mux.HandleFunc("GET /visit/{id}", k.visitPage)
	mux.HandleFunc("GET /host", k.hostPage)
	mux.HandleFunc("GET /host/session/{id}", k.hostSessionPage)
	mux.HandleFunc("GET /host/session/{id}/observe", k.observePage)
	mux.HandleFunc("GET /css/{file...}", k.staticFile)
	mux.HandleFunc("GET /js/{file...}", k.staticFile)
	mux.HandleFunc("GET /favicon.ico", k.staticFile)
	mux.HandleFunc("GET /robots.txt", k.staticFile)
	mux.HandleFunc("GET /themes/{file...}", k.themePhoto)
	mux.HandleFunc("/", k.notFoundPage)

	// Public kit API.
	mux.HandleFunc("GET /api/kit/health", k.api(k.health))
	mux.HandleFunc("GET /api/kit/config", k.api(k.config))
	mux.HandleFunc("GET /api/kit/slots", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.slots(r.URL.Query().Get("date")))
	}))
	mux.HandleFunc("GET /api/kit/sessions", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.sessions())
	}))
	mux.HandleFunc("POST /api/kit/bookings", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return created(k.createBooking(r.Context(), readJSON(w, r)))
	}))
	mux.HandleFunc("GET /api/kit/bookings/{id}", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.getBooking(r.Context(), r.PathValue("id"), bookingToken(r)))
	}))
	mux.HandleFunc("POST /api/kit/bookings/{id}/checkin", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.checkin(r.PathValue("id"), bookingToken(r)))
	}))
	mux.HandleFunc("POST /api/kit/bookings/{id}/join", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.join(r.Context(), r.PathValue("id"), bookingToken(r)))
	}))
	mux.HandleFunc("POST /api/kit/bookings/{id}/pay", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.pay(r.Context(), r.PathValue("id"), bookingToken(r), readJSON(w, r)["returnUrl"], origin(r)))
	}))
	mux.HandleFunc("GET /api/kit/products", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return http.StatusOK, k.productsFor(origin(r)), nil
	}))
	mux.HandleFunc("POST /api/kit/orders", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return created(k.createOrder(r.Context(), readJSON(w, r), origin(r)))
	}))
	mux.HandleFunc("GET /api/kit/orders/{id}", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.getOrder(r.Context(), r.PathValue("id"), r.Header.Get("X-Order-Token")))
	}))

	// Host.
	mux.HandleFunc("POST /api/kit/host/login", k.api(k.hostLogin))
	mux.HandleFunc("POST /api/kit/host/logout", k.api(k.hostLogout))
	mux.HandleFunc("GET /api/kit/host/overview", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.overview())
	}))
	mux.HandleFunc("POST /api/kit/host/sessions", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return created(k.createSession(r.Context(), readJSON(w, r)))
	}))
	mux.HandleFunc("POST /api/kit/host/bookings/{id}/admit", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.admit(r.PathValue("id")))
	}))
	mux.HandleFunc("POST /api/kit/host/sessions/{id}/join", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.hostJoin(r.Context(), r.PathValue("id"), readJSON(w, r)["name"]))
	}))
	mux.HandleFunc("POST /api/kit/host/sessions/{id}/observe", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.hostObserve(r.Context(), r.PathValue("id"), readJSON(w, r)["name"]))
	}))
	mux.HandleFunc("GET /api/kit/host/contacts", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.hostContacts(r.Context()))
	}))
	mux.HandleFunc("GET /api/kit/host/recordings", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.hostRecordings(r.Context()))
	}))
	mux.HandleFunc("POST /api/kit/host/webhook-test", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		return ok(k.webhookTest(r.Context()))
	}))
	mux.HandleFunc("GET /api/kit/host/conference", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		c := obj(k.catalog()["conference"])
		return http.StatusOK, M{"settings": k.conference(), "toolbar": c["toolbar"], "configOptions": c["configOptions"], "mode": k.Mode()}, nil
	}))
	mux.HandleFunc("POST /api/kit/host/conference", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		settings, err := k.saveHostChoice(readJSON(w, r))
		return ok(M{"settings": settings}, err)
	}))
	mux.HandleFunc("POST /api/kit/host/conference/reset", k.host(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		settings, err := k.resetHostChoice()
		return ok(M{"settings": settings}, err)
	}))

	// Webhooks. Meet Hour (Developers › Webhooks: join_meeting, exit_meeting, save_meeting_recording): X-Signature,
	// HMAC-SHA256 of the raw body, is checked before anything is stored. Stripe (event checkout.session.completed):
	// Stripe-Signature is checked before anything changes; a bad one answers 400.
	mux.HandleFunc("POST /api/webhooks/meethour", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		raw, err := readRaw(w, r)
		if err != nil {
			return 0, nil, err
		}
		return ok(k.receiveWebhook(raw, r.Header.Get("X-Signature")))
	}))
	mux.HandleFunc("POST /api/webhooks/stripe", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		raw, err := readRaw(w, r)
		if err != nil {
			return 0, nil, err
		}
		return ok(k.receiveStripeWebhook(raw, r.Header.Get("Stripe-Signature")))
	}))

	// Anything else under /api answers JSON; unknown host routes need the host sign-in first, like the known ones.
	mux.HandleFunc("/api/", k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		if strings.HasPrefix(r.URL.Path, "/api/kit/host/") && !k.isHost(r) {
			return 0, nil, kitError(401, "host_auth", "Sign in with the host code.")
		}
		return 0, nil, kitError(404, "not_found", "No such kit API route.")
	}))

	return k.recoverPanics(mux)
}

func ok(data any, err error) (int, any, error)      { return http.StatusOK, data, err }
func created(data any, err error) (int, any, error) { return http.StatusCreated, data, err }

func (k *Kit) api(h apiFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status, data, err := h(w, r)
		if err != nil {
			var body M
			status, body = k.errorAnswer(err)
			data = body
		}
		writeJSON(w, status, data)
	}
}

// host guards the host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); else 401 host_auth.
func (k *Kit) host(h apiFunc) http.HandlerFunc {
	return k.api(func(w http.ResponseWriter, r *http.Request) (int, any, error) {
		if !k.isHost(r) {
			return 0, nil, kitError(401, "host_auth", "Sign in with the host code.")
		}
		return h(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func readRaw(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	return io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
}

// readJSON is the JSON body as an object; anything that is not a JSON object counts as {}. Numbers stay as they were
// written (json.Number), so 2.5 is not taken for a whole quantity.
func readJSON(w http.ResponseWriter, r *http.Request) M {
	raw, err := readRaw(w, r)
	if err != nil || len(bytes.TrimSpace(raw)) == 0 {
		return M{}
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var body map[string]any
	if dec.Decode(&body) != nil || dec.Decode(new(any)) != io.EOF || body == nil {
		return M{}
	}
	return body
}

func bookingToken(r *http.Request) string {
	if t := r.Header.Get("X-Booking-Token"); t != "" {
		return t
	}
	return r.URL.Query().Get("token")
}

// origin is KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back).
func origin(r *http.Request) string {
	if u := publicURL(); u != "" {
		return u
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	return scheme + "://" + r.Host
}

// sameOrigin: a browser's Origin (sent with every POST) must be the kit's own address; no Origin = not a browser page.
func sameOrigin(r *http.Request) bool {
	sent := r.Header.Get("Origin")
	if sent == "" {
		return true
	}
	u, err := url.Parse(sent)
	if err != nil {
		return false
	}
	host := strings.ToLower(u.Host)
	if host == strings.ToLower(r.Host) {
		return true
	}
	if p, err := url.Parse(publicURL()); err == nil && publicURL() != "" && host == strings.ToLower(p.Host) {
		return true
	}
	return false
}

func (k *Kit) isHost(r *http.Request) bool {
	if k.hostCodeOK(r.Header.Get("X-Host-Code")) {
		return true
	}
	if c, err := r.Cookie(hostCookie); err == nil && k.hostCookieOK(c.Value) {
		return r.Method == http.MethodGet || r.Method == http.MethodHead || sameOrigin(r)
	}
	return false
}

// ---- Public --------------------------------------------------------------------------------------------------------

func (k *Kit) health(w http.ResponseWriter, r *http.Request) (int, any, error) {
	return http.StatusOK, M{"ok": true, "mode": k.Mode(), "theme": k.theme()["key"], "useCase": k.useCase()["key"],
		"version": k.catalog()["version"]}, nil
}

func (k *Kit) config(w http.ResponseWriter, r *http.Request) (int, any, error) {
	theme := copyMap(k.theme())
	photo := str(theme["photo"])
	if strings.HasPrefix(photo, "http://") || strings.HasPrefix(photo, "https://") {
		theme["photoUrl"] = photo
	} else {
		theme["photoUrl"] = origin(r) + "/" + strings.TrimLeft(photo, "/")
	}
	// my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
	var brand any
	if theme["key"] == "my-brand" {
		brand = M{"name": theme["name"], "logo": theme["logo"], "colors": theme["colors"]}
	}
	var hint any
	if k.demo() {
		hint = k.hostCode()
	}
	return http.StatusOK, M{
		"mode":         k.Mode(),
		"appName":      k.appName(),
		"theme":        theme,
		"useCase":      k.useCase(),
		"brand":        brand,
		"conference":   M{"domain": domain()},
		"hostCodeHint": hint,
		"timezone":     timezone(),
		// { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
		"payments": k.payment(),
	}, nil
}

// ---- Host sign-in ----------------------------------------------------------------------------------------------------

func (k *Kit) hostLogin(w http.ResponseWriter, r *http.Request) (int, any, error) {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	if !k.tries.allow(ip, time.Now()) {
		return 0, nil, kitError(429, "too_many", "Too many tries. Please wait a minute and try again.")
	}
	if !k.hostCodeOK(textOf(readJSON(w, r)["code"])) {
		return 0, nil, kitError(401, "host_auth", "That host code is not right.")
	}
	// httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
	// (also behind a proxy when KIT_PUBLIC_URL is https).
	http.SetCookie(w, &http.Cookie{
		Name: hostCookie, Value: k.hostCookieValue(), MaxAge: hostCookieMaxAge, Path: "/", HttpOnly: true,
		Secure: r.TLS != nil || strings.HasPrefix(publicURL(), "https://"), SameSite: http.SameSiteLaxMode,
	})
	return http.StatusOK, M{"ok": true}, nil
}

func (k *Kit) hostLogout(w http.ResponseWriter, r *http.Request) (int, any, error) {
	http.SetCookie(w, &http.Cookie{Name: hostCookie, Value: "", MaxAge: -1, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode})
	return http.StatusOK, M{"ok": true}, nil
}

// throttle limits host sign-in tries: 30 a minute per address (per server process), like the other kit stacks.
type throttle struct {
	mu    sync.Mutex
	tries map[string][]time.Time
}

func (t *throttle) allow(key string, now time.Time) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.tries == nil {
		t.tries = map[string][]time.Time{}
	}
	recent := t.tries[key][:0]
	for _, at := range t.tries[key] {
		if now.Sub(at) < time.Minute {
			recent = append(recent, at)
		}
	}
	if len(recent) >= 30 {
		t.tries[key] = recent
		return false
	}
	t.tries[key] = append(recent, now)
	return true
}

// recoverPanics answers 500 instead of dropping the connection when a handler panics (a bug), and logs it.
func (k *Kit) recoverPanics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v == http.ErrAbortHandler {
					panic(v)
				}
				log.Printf("panic: %s %s: %v", r.Method, r.URL.Path, v)
				if strings.HasPrefix(r.URL.Path, "/api/") {
					writeJSON(w, http.StatusInternalServerError, M{"error": "server", "message": "Something went wrong. Please try again."})
				} else {
					http.Error(w, "Something went wrong. Please try again.", http.StatusInternalServerError)
				}
			}
		}()
		next.ServeHTTP(w, r)
	})
}
