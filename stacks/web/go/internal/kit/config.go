package kit

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME and
// KIT_USE_CASE), read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and
// the kit's environment (contract/kit-api.md › Environment), read from the process environment when it is used. Empty
// values fall back to the defaults here.

// M is a JSON object: the catalog's themes and use cases are passed through as they are.
type M = map[string]any

var (
	hex6     = regexp.MustCompile(`(?i)^#[0-9a-f]{6}$`)
	currency = regexp.MustCompile(`^[A-Z]{3}$`)
	textVar  = regexp.MustCompile(`\{(\w+)\}`)
)

// ---- JSON values ---------------------------------------------------------------------------------------------------

func obj(v any) M {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return M{}
}

func list(v any) []any {
	l, _ := v.([]any)
	return l
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

// textOf is a request value as text (numbers too); anything else is empty.
func textOf(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case json.Number:
		return t.String()
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	}
	return ""
}

// number reads a JSON number (or numeric text); ok is false for anything else, booleans included.
func number(v any) (float64, bool) {
	var f float64
	var err error
	switch t := v.(type) {
	case float64:
		f = t
	case json.Number:
		f, err = t.Float64()
	case string:
		f, err = strconv.ParseFloat(strings.TrimSpace(t), 64)
	default:
		return 0, false
	}
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, false
	}
	return f, true
}

// truthy is JavaScript's idea of a value that counts (not null, false, 0 or "").
func truthy(v any) bool {
	switch t := v.(type) {
	case nil:
		return false
	case bool:
		return t
	case string:
		return t != ""
	case float64:
		return t != 0
	}
	return true
}

// cut keeps the first n characters (not bytes).
func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func stringList(v any) []string {
	out := []string{}
	for _, x := range list(v) {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func copyMap(m M) M {
	out := make(M, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

// ---- Files: kit/catalog.json and kit.config.json, read again when they change --------------------------------------

type jsonFiles struct {
	mu    sync.Mutex
	files map[string]cachedFile
}

type cachedFile struct {
	mod  time.Time
	size int64
	data any
}

func (c *jsonFiles) read(path string) (any, error) {
	st, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if hit, ok := c.files[path]; ok && hit.mod.Equal(st.ModTime()) && hit.size == st.Size() {
		return hit.data, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var data any
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if c.files == nil {
		c.files = map[string]cachedFile{}
	}
	c.files[path] = cachedFile{st.ModTime(), st.Size(), data}
	return data, nil
}

// catalog is kit/catalog.json (New checks it is there).
func (k *Kit) catalog() M {
	data, err := k.files.read(k.catalogPath)
	if err != nil {
		k.files.mu.Lock()
		defer k.files.mu.Unlock()
		return obj(k.files.files[k.catalogPath].data) // the last good copy
	}
	return obj(data)
}

// kitConfig is kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products.
func (k *Kit) kitConfig() M {
	data, _ := k.files.read(k.configPath)
	return obj(data)
}

func env(name string) string { return strings.TrimSpace(os.Getenv(name)) }

// ---- Theme and use case ------------------------------------------------------------------------------------------

func (k *Kit) findTheme(key string) M {
	for _, t := range list(k.catalog()["themes"]) {
		if obj(t)["key"] == key {
			return obj(t)
		}
	}
	return nil
}

// theme is the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.
func (k *Kit) theme() M {
	key := env("KIT_THEME")
	if key == "" {
		key = str(k.kitConfig()["theme"])
	}
	if key == "my-brand" {
		base := k.findTheme("corporate")
		if base == nil {
			base = obj(list(k.catalog()["themes"])[0])
		}
		return k.brandTheme(base)
	}
	if t := k.findTheme(key); t != nil {
		return t
	}
	return k.findTheme("clinic")
}

func hexColor(v string) string {
	v = strings.TrimSpace(v)
	if hex6.MatchString(v) {
		return strings.ToLower(v)
	}
	return ""
}

// brandTheme is "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by
// the Studio download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A
// KIT_BRAND_PRIMARY sets all the colours: primary_hover is the same colour and dark is it 55% of the way to black.
func (k *Kit) brandTheme(base M) M {
	brand := obj(k.kitConfig()["brand"])
	brandColors := obj(brand["colors"])
	baseColors := obj(base["colors"])
	envPrimary := hexColor(env("KIT_BRAND_PRIMARY"))
	primary := envPrimary
	if primary == "" {
		primary = firstText(brandColors["primary"], baseColors["primary"])
	}
	accent := hexColor(env("KIT_BRAND_ACCENT"))
	if accent == "" {
		accent = firstText(brandColors["accent"], baseColors["accent"])
	}
	var colors M
	if envPrimary != "" {
		colors = M{"primary": primary, "primary_hover": primary, "dark": mixDark(primary), "accent": accent, "on_primary": "#ffffff"}
	} else {
		colors = copyMap(baseColors)
		for key, v := range brandColors {
			colors[key] = v
		}
		colors["accent"] = accent
	}
	var logo any = brand["logo"]
	if envLogo := env("KIT_BRAND_LOGO_URL"); strings.HasPrefix(envLogo, "https://") {
		logo = envLogo
	}
	texts := copyMap(obj(base["texts"]))
	for key, v := range obj(brand["texts"]) {
		if !emptyValue(v) {
			texts[key] = v
		}
	}
	out := copyMap(base)
	for key, v := range brand {
		out[key] = v
	}
	name := env("KIT_BRAND_NAME")
	if name == "" {
		name = firstText(brand["name"], base["name"])
	}
	out["key"], out["name"], out["colors"], out["logo"], out["texts"] = "my-brand", name, colors, logo, texts
	return out
}

// firstText is the first value that is a non-empty string.
func firstText(values ...any) string {
	for _, v := range values {
		if s, ok := v.(string); ok && s != "" {
			return s
		}
	}
	return ""
}

func emptyValue(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case string:
		return t == ""
	case []any:
		return len(t) == 0
	case map[string]any:
		return len(t) == 0
	}
	return false
}

// mixDark is a colour 55% of the way to black (the brand's dark shade for footers and bands).
func mixDark(hex string) string {
	n, _ := strconv.ParseUint(hex[1:7], 16, 32)
	c := func(v uint64) int { return int(float64(float64(v)*0.45) + 0.5) }
	return fmt.Sprintf("#%02x%02x%02x", c((n>>16)&255), c((n>>8)&255), c(n&255))
}

func (k *Kit) useCase() M {
	cases := obj(k.catalog()["useCases"])
	key := firstText(env("KIT_USE_CASE"), k.kitConfig()["useCase"], k.theme()["defaultUseCase"], "telehealth")
	if u, ok := cases[key].(map[string]any); ok {
		return u
	}
	return obj(cases["telehealth"])
}

func (k *Kit) appName() string {
	config := k.kitConfig()
	brandName := ""
	if firstText(env("KIT_THEME"), config["theme"]) == "my-brand" {
		brandName = firstText(env("KIT_BRAND_NAME"), obj(config["brand"])["name"])
	}
	return firstText(env("KIT_APP_NAME"), config["appName"], brandName, k.theme()["name"])
}

// useCase fields the code reads often.
func flowOf(u M) string { return str(u["flow"]) }
func admits(u M) bool   { return u["admit"] == true }
func copyText(u M, path ...string) string {
	v := any(obj(u["copy"]))
	for _, p := range path {
		v = obj(v)[p]
	}
	return str(v)
}
func durationOf(u M) int { n, _ := number(obj(u["session"])["durationMin"]); return int(n) }
func capacityOf(u M) int { n, _ := number(obj(u["session"])["capacity"]); return int(n) }

// textVars are the words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
func textVars(u M) map[string]string {
	s := obj(u["session"])
	return map[string]string{
		"noun":       str(s["noun"]),
		"nounPlural": str(s["nounPlural"]),
		"host":       strings.ToLower(str(u["hostLabel"])),
		"guest":      strings.ToLower(str(u["guestLabel"])),
	}
}

// fill puts the use case's words into a text ({noun}, {host}, {guest} ...) and starts it with a capital letter.
func fill(text string, vars map[string]string) string {
	out := textVar.ReplaceAllStringFunc(text, func(m string) string {
		if v, ok := vars[m[1:len(m)-1]]; ok {
			return v
		}
		return m
	})
	r, size := utf8.DecodeRuneInString(out)
	if size == 0 {
		return out
	}
	return string(unicode.ToUpper(r)) + out[size:]
}

func (k *Kit) fill(text string) string { return fill(text, textVars(k.useCase())) }

// sessionKind is the kind of session the use case's flow books.
func sessionKind(u M) string {
	switch flowOf(u) {
	case "queue":
		return "queue"
	case "group":
		return "group"
	case "webinar":
		return "webinar"
	}
	return "slot"
}

// ---- Environment ---------------------------------------------------------------------------------------------------

// Mode is "live" when the four Meet Hour account values are set, else "demo".
func (k *Kit) Mode() string {
	for _, key := range []string{"MEETHOUR_CLIENT_ID", "MEETHOUR_CLIENT_SECRET", "MEETHOUR_USERNAME", "MEETHOUR_PASSWORD"} {
		if env(key) == "" {
			return "demo"
		}
	}
	return "live"
}

func (k *Kit) demo() bool { return k.Mode() == "demo" }

func (k *Kit) webhookSecret() string {
	if s := env("MEETHOUR_WEBHOOK_SECRET"); s != "" || !k.demo() {
		return s
	}
	return "demo-secret"
}

func apiBase() string {
	return strings.TrimRight(firstText(env("MEETHOUR_API_BASE"), "https://api.meethour.io"), "/")
}
func domain() string     { return firstText(env("MEETHOUR_CONFERENCE_DOMAIN"), "meethour.io") }
func sdkRelease() string { return firstText(env("MEETHOUR_SDK_RELEASE"), "v2.4.6") }
func demoURL() string {
	return firstText(env("MEETHOUR_DEMO_TOKEN_URL"), "https://api.meethour.io/api/v1.2/starter-kits/demo/token")
}

// hostCode is HOST_ACCESS_CODE; "demo" in demo mode when empty; required in live mode.
func (k *Kit) hostCode() string {
	if c := env("HOST_ACCESS_CODE"); c != "" || !k.demo() {
		return c
	}
	return "demo"
}

func timezone() string {
	tz := firstText(env("KIT_TIMEZONE"), "UTC")
	if _, ok := location(tz); ok {
		return tz
	}
	return "UTC"
}

func joinEarlyMinutes() int {
	if n, ok := number(env("KIT_JOIN_EARLY_MINUTES")); ok {
		return int(n)
	}
	return 10
}

// publicURL is KIT_PUBLIC_URL without the trailing slash, or "" when not set.
func publicURL() string { return strings.TrimRight(env("KIT_PUBLIC_URL"), "/") }

// ---- Payments (contract › Use case features › Payments) -------------------------------------------------------------

// paymentProvider is "stripe" with STRIPE_SECRET_KEY, else "test" (the Pay button marks it paid, nothing is charged).
func paymentProvider() string {
	if env("STRIPE_SECRET_KEY") != "" {
		return "stripe"
	}
	return "test"
}

// Payment is the use case's payment with the .env overrides; GET /api/kit/config adds the provider.
type Payment struct {
	Provider string  `json:"provider"`
	Mode     string  `json:"mode"`
	Price    *int64  `json:"price"`
	Currency *string `json:"currency"`
	Label    *string `json:"label"`
}

// payment is nil when the use case takes no payments.
func (k *Kit) payment() *Payment {
	p := obj(k.useCase()["payment"])
	switch p["mode"] {
	case "products":
		out := &Payment{Provider: paymentProvider(), Mode: "products"}
		if products := k.products(); len(products) > 0 {
			out.Currency = &products[0].Currency
		}
		return out
	case "booking":
		price, _ := number(p["price"])
		amount := max(0, int64(price))
		if own := env("KIT_PRICE"); own != "" && strings.Trim(own, "0123456789") == "" {
			if n, err := strconv.ParseInt(own, 10, 64); err == nil && n > 0 {
				amount = n
			}
		}
		cur := strings.ToUpper(env("KIT_CURRENCY"))
		if !currency.MatchString(cur) {
			cur = strings.ToUpper(firstText(p["currency"], "USD"))
		}
		label := firstText(p["label"], "Booking")
		return &Payment{Provider: paymentProvider(), Mode: "booking", Price: &amount, Currency: &cur, Label: &label}
	}
	return nil
}

// paidBookings: a new booking is unpaid until the guest pays.
func (k *Kit) paidBookings() bool {
	p := k.payment()
	return p != nil && p.Mode == "booking" && *p.Price > 0
}

// Product is what GET /api/kit/products answers.
type Product struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Price       int64  `json:"price"`
	Currency    string `json:"currency"`
	ImageURL    string `json:"imageUrl"`
}

// products are for sale when the use case's payment.mode is "products": kit.config.json "products" replaces the use
// case's list. Products without an id or a price are left out.
func (k *Kit) products() []Product {
	u := k.useCase()
	if obj(u["payment"])["mode"] != "products" {
		return nil
	}
	rows := list(u["products"])
	if own, ok := k.kitConfig()["products"].([]any); ok {
		rows = own
	}
	out := []Product{}
	for _, row := range rows {
		p, ok := row.(map[string]any)
		if !ok {
			continue
		}
		id := ""
		switch v := p["id"].(type) {
		case string:
			id = strings.TrimSpace(v)
		case float64:
			id = strconv.FormatFloat(v, 'f', -1, 64)
		}
		price, _ := number(p["price"])
		if id == "" || int64(price) <= 0 {
			continue
		}
		cur := strings.ToUpper(str(p["currency"]))
		if !currency.MatchString(cur) {
			cur = "USD"
		}
		image := firstText(p["imageUrl"], p["image"])
		if !strings.HasPrefix(image, "https://") && !strings.HasPrefix(image, "/") {
			image = ""
		}
		out = append(out, Product{
			ID: cut(id, 64), Name: cut(firstText(p["name"], id), 120), Description: cut(str(p["description"]), 300),
			Price: int64(price), Currency: cur, ImageURL: image,
		})
	}
	return out
}
