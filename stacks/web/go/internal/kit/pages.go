package kit

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
// with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
// review). The templates (templates/*.html) are the Laravel stack's Blade views, ported; each page gets its texts here
// and the #kit-data JSON for its script; static/js/*.js does the rest with the kit API.

//go:embed feather.json
var featherJSON []byte

// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons):
// feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
var feather = func() map[string]string {
	icons := map[string]string{}
	if err := json.Unmarshal(featherJSON, &icons); err != nil {
		panic(err)
	}
	return icons
}()

func init() {
	_ = mime.AddExtensionType(".ico", "image/x-icon")
}

// icon is a Feather icon as inline SVG (decorative: hidden from screen readers).
func icon(name string, size int) template.HTML {
	if _, ok := feather[name]; !ok {
		name = "circle"
	}
	return template.HTML(fmt.Sprintf(`<span style="display:inline-flex;line-height:0"><svg xmlns="http://www.w3.org/2000/svg" `+
		`width="%d" height="%d" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" `+
		`stroke-linejoin="round" class="feather feather-%s" aria-hidden="true" focusable="false">%s</svg></span>`,
		size, size, template.HTMLEscapeString(name), feather[name]))
}

// Currencies without minor units (Stripe's zero-decimal currencies) and the symbols the shop writes prices with.
var (
	zeroDecimal = []string{"BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"}
	symbols     = map[string]string{"USD": "$", "EUR": "€", "GBP": "£", "INR": "₹", "JPY": "¥", "AUD": "A$", "CAD": "CA$",
		"NZD": "NZ$", "SGD": "S$", "HKD": "HK$", "BRL": "R$", "MXN": "MX$"}
)

// money is an amount in minor units (cents) as text ("$32.00", "¥500", "12.00 CHF"). The page scripts format the rest.
func money(amount int64, currency string) string {
	c := strings.ToUpper(currency)
	var n string
	if slices.Contains(zeroDecimal, c) {
		n = thousands(amount)
	} else {
		n = fmt.Sprintf("%s.%02d", thousands(amount/100), abs(amount%100))
		if amount < 0 && amount > -100 {
			n = "-" + n
		}
	}
	if s, ok := symbols[c]; ok {
		return s + n
	}
	return n + " " + c
}

func abs(n int64) int64 {
	if n < 0 {
		return -n
	}
	return n
}

func thousands(n int64) string {
	s := fmt.Sprint(abs(n))
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	if n < 0 {
		return "-" + s
	}
	return s
}

// ---- Templates -----------------------------------------------------------------------------------------------------

var pageTemplates = []string{"home", "book", "waiting", "visit", "host", "host_session", "404"}

func (k *Kit) loadTemplates() error {
	// Static files are linked with a short hash of their content, so browsers fetch a changed file again.
	k.versions = map[string]string{}
	err := fs.WalkDir(k.assets, "static", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := fs.ReadFile(k.assets, path)
		if err != nil {
			return err
		}
		k.versions[strings.TrimPrefix(path, "static/")] = sha256Hex(string(data))[:10]
		return nil
	})
	if err != nil {
		return err
	}
	funcs := template.FuncMap{
		"asset": func(path string) string {
			if v := k.versions[path]; v != "" {
				return "/" + path + "?v=" + v
			}
			return "/" + path
		},
		"icon": icon,
		// JSON for <script type="application/json">: json.Marshal writes <, > and & as \u003c ..., so no text can
		// end the script element.
		"json": func(v any) (template.JS, error) {
			raw, err := json.Marshal(v)
			return template.JS(raw), err
		},
	}
	base, err := template.New("layout.html").Funcs(funcs).ParseFS(k.assets, "templates/layout.html", "templates/shop.html")
	if err != nil {
		return err
	}
	k.pages = map[string]*template.Template{}
	for _, name := range pageTemplates {
		t, err := template.Must(base.Clone()).ParseFS(k.assets, "templates/"+name+".html")
		if err != nil {
			return err
		}
		k.pages[name] = t
	}
	return nil
}

func (k *Kit) render(w http.ResponseWriter, status int, name string, view any) {
	var buf bytes.Buffer
	if err := k.pages[name].ExecuteTemplate(&buf, "layout", view); err != nil {
		log.Printf("page %s: %v", name, err)
		http.Error(w, "Something went wrong. Please try again.", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(buf.Bytes())
}

// layoutView is the page frame (templates/layout.html): brand, links, theme colours (light and dark).
type layoutView struct {
	Title, AppName, Description string
	ThemeCSS                    template.CSS
	Logo, BrandIcon             string
	BookLink                    bool
	BookLabel, HostLabel        string
	Demo, WhiteLabel            bool
	Year                        int
	Page                        any      // the #kit-data JSON for the page script (nil: none)
	Scripts                     []string // page scripts after js/kit.js
	Shop                        *shopView
}

func (k *Kit) layout(title string, page any, scripts ...string) layoutView {
	t, u := k.theme(), k.useCase()
	flow := flowOf(u)
	bookLabel := copyText(u, "book", "title")
	if flow == "queue" {
		bookLabel = copyText(u, "cta")
	}
	return layoutView{
		Title: title, AppName: k.appName(), Description: firstText(obj(t["texts"])["text2"], t["summary"]),
		// The colours come from theme.go: hex values only (safeHex), so the CSS is safe to write as it is.
		ThemeCSS: template.CSS(themeCSS(t)), Logo: str(t["logo"]), BrandIcon: firstText(t["icon"], "video"),
		BookLink:  slices.Contains(stringList(u["pages"]), "book") || flow == "queue",
		BookLabel: k.fill(bookLabel), HostLabel: str(u["hostLabel"]),
		Demo: k.demo(), WhiteLabel: u["whiteLabel"] == true, Year: k.now().Year(),
		Page: page, Scripts: scripts,
	}
}

// card is one tile of the home page (a feature, a step).
type card struct {
	No                int
	Title, Text, Icon string
}

func (k *Kit) cards(pairs any, icons any, fallbackIcon string, filled bool) []card {
	out := []card{}
	names := stringList(icons)
	for i, p := range list(pairs) {
		pair := stringList(p)
		for len(pair) < 2 {
			pair = append(pair, "")
		}
		c := card{No: i + 1, Title: pair[0], Text: pair[1], Icon: fallbackIcon}
		if i < len(names) && names[i] != "" {
			c.Icon = names[i]
		}
		if filled {
			c.Title, c.Text = k.fill(c.Title), k.fill(c.Text)
		}
		out = append(out, c)
	}
	return out
}

// shopView is the shop panel (payment.mode "products": live shopping, fundraising).
type shopView struct {
	Compact                    bool
	Title, Note, Quantity, Buy string // Note: the test payment line ("" with Stripe)
	Products                   []productView
	Data                       any // the #kit-shop JSON for static/js/shop.js
}

type productView struct {
	ID, Name, Description, Price, ImageURL string
	Quantities                             []int
}

func (k *Kit) shop(compact bool) *shopView {
	products := k.products()
	if len(products) == 0 {
		return nil
	}
	u := k.useCase()
	c, pay := obj(obj(u["copy"])["shop"]), obj(obj(u["copy"])["pay"])
	s := &shopView{
		Compact: compact, Title: k.fill(firstText(c["title"], "Shop")), Quantity: k.fill(firstText(c["quantity"], "Quantity")),
		Buy:  k.fill(firstText(c["buy"], "Buy")),
		Data: M{"copy": c, "pay": pay, "provider": paymentProvider(), "vars": textVars(u)},
	}
	if paymentProvider() == "test" {
		s.Note = firstText(pay["test"], "Test payment: no money is taken.")
	}
	for _, p := range products {
		s.Products = append(s.Products, productView{ID: p.ID, Name: p.Name, Description: p.Description,
			Price: money(p.Price, p.Currency), ImageURL: p.ImageURL, Quantities: []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}})
	}
	return s
}

// payPage is what the waiting room and the meeting page need for the payment step (paid bookings).
func (k *Kit) payPage(page M) M {
	if !k.paidBookings() {
		page["pay"], page["payments"] = nil, nil
		return page
	}
	page["pay"] = obj(obj(k.useCase()["copy"])["pay"])
	page["payments"] = k.payment()
	page["icons"] = M{"pay": icon("credit-card", 22)}
	return page
}

// ---- Pages ---------------------------------------------------------------------------------------------------------

type homeView struct {
	layoutView
	Photo, Kicker, Text1, Text2, CTA, CTALabel string
	FeaturesTitle, FeaturesText                string
	Features                                   []card
	Summary                                    string
	Steps                                      []card
	VideoTitle, VideoText                      string
	VideoFeatures                              []card
	ThemeSummary                               string
}

// homePage: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// shop (use cases that sell or take gifts), the theme's two feature sections and "How it works".
func (k *Kit) homePage(w http.ResponseWriter, r *http.Request) {
	t, u := k.theme(), k.useCase()
	texts := obj(t["texts"])
	photo := str(t["photo"])
	if !strings.HasPrefix(photo, "http://") && !strings.HasPrefix(photo, "https://") {
		photo = "/" + strings.TrimLeft(photo, "/")
	}
	cta := "/host"
	if flowOf(u) == "queue" || slices.Contains(stringList(u["pages"]), "book") {
		cta = "/book"
	}
	v := homeView{
		layoutView: k.layout("", nil),
		Photo:      photo, Kicker: str(texts["title"]), Text1: str(texts["text1"]), Text2: str(texts["text2"]),
		CTA: cta, CTALabel: k.fill(copyText(u, "cta")),
		FeaturesTitle: str(texts["features_title"]), FeaturesText: str(texts["features_text"]),
		Features: k.cards(texts["features"], t["featureIcons"], "check", false),
		Summary:  str(u["summary"]), Steps: k.cards(obj(u["copy"])["steps"], nil, "", true),
		VideoTitle: str(texts["video_title"]), VideoText: str(texts["video_text"]),
		VideoFeatures: k.cards(texts["videofeatures"], t["videoFeatureIcons"], "video", false),
		ThemeSummary:  str(t["summary"]),
	}
	if v.Shop = k.shop(false); v.Shop != nil {
		v.Scripts = append(v.Scripts, "js/shop.js")
	}
	k.render(w, http.StatusOK, "home", v)
}

type bookView struct {
	layoutView
	Heading, Intro, Flow                           string
	Picker, EmailRequired                          bool
	SlotsTitle, SessionsTitle, Timezone            string
	NameLabel, EmailLabel, NotesLabel, SubmitLabel string
}

// bookPage: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
func (k *Kit) bookPage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	flow := flowOf(u)
	c := obj(obj(u["copy"])["book"])
	vars := textVars(u)
	heading := str(c["title"])
	if flow == "queue" {
		heading = copyText(u, "cta")
	}
	page := M{"flow": flow, "copy": c, "vars": vars, "timezone": timezone()}
	v := bookView{
		layoutView: k.layout("Book", page, "js/book.js"),
		Heading:    k.fill(heading), Intro: k.fill(str(c["intro"])), Flow: flow,
		Picker:        flow == "one_to_one" || flow == "group" || flow == "webinar",
		EmailRequired: flow != "queue",
		SlotsTitle:    k.fill(str(c["slots"])), SessionsTitle: k.fill(vars["nounPlural"]), Timezone: timezone(),
		NameLabel: k.fill(firstText(c["name"], "Your name")), EmailLabel: k.fill(firstText(c["email"], "E-mail")),
		SubmitLabel: k.fill(firstText(c["submit"], "Book")),
	}
	if notes := str(c["notes"]); notes != "" {
		v.NotesLabel = k.fill(notes)
	}
	k.render(w, http.StatusOK, "book", v)
}

// waitingPage shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). static/js/waiting.js keeps it up to date.
func (k *Kit) waitingPage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	c := merge(obj(obj(u["copy"])["waiting"]), M{"done": copyText(u, "book", "done"), "doneText": copyText(u, "book", "doneText")})
	// Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
	var demoNote any
	if k.demo() {
		if note, ok := obj(obj(u["copy"])["demo"])["booked"].(string); ok {
			demoNote = note
		}
	}
	page := k.payPage(M{"id": r.PathValue("id"), "admit": admits(u), "flow": flowOf(u), "copy": c, "vars": textVars(u),
		"timezone": timezone(), "demoNote": demoNote})
	k.render(w, http.StatusOK, "waiting", k.layout("Waiting room", page, "js/waiting.js"))
}

type visitView struct {
	layoutView
	Noun string
}

// visitPage: the guest's meeting. static/js/visit.js asks the kit API for a join token and embeds the Meet Hour
// meeting (or shows the payment step while a paid booking is unpaid). Use cases that sell show the shop under it.
func (k *Kit) visitPage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	page := k.payPage(M{"id": r.PathValue("id"), "role": "guest", "copy": obj(obj(u["copy"])["visit"]), "vars": textVars(u),
		"timezone": timezone()})
	v := visitView{layoutView: k.layout("Video call", page, "js/visit.js"), Noun: textVars(u)["noun"]}
	if v.Shop = k.shop(true); v.Shop != nil {
		v.Scripts = append(v.Scripts, "js/shop.js")
	}
	k.render(w, http.StatusOK, "visit", v)
}

// hostPage: sign in with the host code, see who is waiting and admit them, start a session as host, add sessions,
// Meeting settings, webhooks, contacts, recordings and orders. static/js/host.js runs it.
func (k *Kit) hostPage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	c := obj(u["copy"])
	colors := obj(k.theme()["colors"])
	plan := firstText(u["plan"], "developer")
	var hint, planBadge, payProvider, shop, observer any
	if k.demo() {
		hint = k.hostCode()
	}
	// Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
	if plan == "webinar" {
		if b, ok := obj(c["plan"])["webinar"].(string); ok {
			planBadge = b
		}
	}
	if k.payment() != nil {
		payProvider = paymentProvider()
	}
	if len(k.products()) > 0 {
		shop = c["shop"]
	}
	if k.observerUseCase() {
		observer = c["observer"]
	}
	page := M{
		"title": k.fill(copyText(u, "host", "title")), "flow": flowOf(u), "admit": admits(u), "copy": c["host"],
		"vars": textVars(u), "timezone": timezone(), "hint": hint,
		"hostLabel": u["hostLabel"], "guestLabel": u["guestLabel"], "session": u["session"], "live": !k.demo(),
		"colors": M{"primary": colors["primary"], "dark": colors["dark"], "accent": colors["accent"]},
		"plan":   plan, "planBadge": planBadge,
		"paidBookings": k.paidBookings(), "pay": c["pay"], "payProvider": payProvider,
		"shop": shop, "observer": observer,
		// Live mode: sessions whose Meet Hour meeting is scheduled say so.
		"scheduledLabel": firstText(obj(c["demo"])["scheduled"], "Scheduled on Meet Hour"),
	}
	k.render(w, http.StatusOK, "host", k.layout("Host dashboard", page, "js/host.js"))
}

// hostSessionPage: the host's side of a session, joining as moderator (admits from the lobby, ends the meeting for
// everyone).
func (k *Kit) hostSessionPage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	page := M{"id": r.PathValue("id"), "role": "host", "hostLabel": u["hostLabel"], "vars": textVars(u), "copy": M{}}
	k.render(w, http.StatusOK, "host_session", k.layout("Host", page, "js/visit.js"))
}

// observePage: the host's silent observer view of a session (use cases with observer: true).
func (k *Kit) observePage(w http.ResponseWriter, r *http.Request) {
	u := k.useCase()
	if !k.observerUseCase() {
		k.notFoundPage(w, r)
		return
	}
	o := obj(obj(u["copy"])["observer"])
	page := M{"id": r.PathValue("id"), "role": "observer", "hostLabel": u["hostLabel"], "vars": textVars(u), "copy": M{},
		"observer": o, "icons": M{"observer": icon("eye-off", 20)}}
	k.render(w, http.StatusOK, "host_session", k.layout(firstText(o["title"], "Observing"), page, "js/visit.js"))
}

func (k *Kit) notFoundPage(w http.ResponseWriter, r *http.Request) {
	k.render(w, http.StatusNotFound, "404", k.layout("Not found", nil))
}

// ---- Files ---------------------------------------------------------------------------------------------------------

// staticFile serves static/ from the binary: css/kit.css, the page scripts, favicon.ico, robots.txt.
func (k *Kit) staticFile(w http.ResponseWriter, r *http.Request) {
	static, err := fs.Sub(k.assets, "static")
	if err != nil {
		k.notFoundPage(w, r)
		return
	}
	k.serveFile(w, r, static, strings.TrimPrefix(r.URL.Path, "/"))
}

// themePhoto serves the 22 theme photos from static/themes on disk (scripts/create-kit.mjs puts them there).
func (k *Kit) themePhoto(w http.ResponseWriter, r *http.Request) {
	k.serveFile(w, r, os.DirFS(filepath.Join(k.root, "static", "themes")), r.PathValue("file"))
}

func (k *Kit) serveFile(w http.ResponseWriter, r *http.Request, fsys fs.FS, name string) {
	if !fs.ValidPath(name) {
		k.notFoundPage(w, r)
		return
	}
	f, err := fsys.Open(name)
	if err != nil {
		k.notFoundPage(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	content, seekable := f.(io.ReadSeeker)
	if err != nil || st.IsDir() || !seekable {
		k.notFoundPage(w, r)
		return
	}
	http.ServeContent(w, r, name, st.ModTime(), content)
}
