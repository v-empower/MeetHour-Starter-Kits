// Package kit is the Meet Hour starter kit's server: the pages (html/template), the kit API (contract/kit-api.md,
// contract 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers.
//
//   - config.go: theme and use case (KIT_THEME / KIT_USE_CASE over kit.config.json), My brand, the environment,
//     payments and products
//   - service.go: the logic: slots, sessions, bookings, waiting room, join, payments and orders, the silent observer,
//     the host dashboard, webhooks
//   - api.go: the routes and JSON; pages.go: the pages; conference.go: Conference UI / Config Settings
//   - store.go: SQLite; theme.go: theme colours (light and dark)
//
// The Meet Hour calls are in starterkit/internal/meethour, Stripe Checkout in starterkit/internal/stripe.
package kit

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"html/template"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"starterkit/internal/meethour"
	"starterkit/internal/stripe"
)

// Options say where the kit's files are and what it talks to.
type Options struct {
	// Root is this folder (web/ in a kit): kit/catalog.json, kit.config.json, static/themes and data/ are in it.
	Root string
	// Assets has templates/ and static/ (built into the binary by main.go).
	Assets fs.FS
	// SelfURL is this server's own address (the host's webhook test posts the signed sample there).
	SelfURL string
	// The rest have defaults: an http.Client with timeouts, the clock, KIT_DB_PATH or <Root>/data/kit.sqlite, and
	// <Root>/kit.config.json.
	HTTPClient *http.Client
	Now        func() time.Time
	DBPath     string
	ConfigPath string
}

// Kit is the running kit: open it with New, serve Handler, Close it at the end.
type Kit struct {
	root        string
	catalogPath string
	configPath  string
	assets      fs.FS
	selfURL     string
	http        *http.Client
	now         func() time.Time
	db          *sql.DB
	meetHour    *meethour.Client
	files       jsonFiles
	pages       map[string]*template.Template
	versions    map[string]string // static file → short content hash (?v= in the pages)
	writeMu     sync.Mutex        // check-then-write: a free slot, seats left, seeding
	tries       throttle          // host sign-in tries
}

// New opens the kit: checks the catalog is there, opens (and makes) the database, parses the templates.
func New(o Options) (*Kit, error) {
	k := &Kit{
		root:        o.Root,
		catalogPath: filepath.Join(o.Root, "kit", "catalog.json"),
		configPath:  o.ConfigPath,
		assets:      o.Assets,
		selfURL:     o.SelfURL,
		http:        o.HTTPClient,
		now:         o.Now,
	}
	if k.configPath == "" {
		k.configPath = filepath.Join(o.Root, "kit.config.json")
	}
	if k.http == nil {
		k.http = &http.Client{Timeout: 25 * time.Second}
	}
	if k.now == nil {
		k.now = time.Now
	}
	k.meetHour = &meethour.Client{HTTP: k.http}
	if _, err := k.files.read(k.catalogPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("the theme catalog is missing (%s). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack go", k.catalogPath)
		}
		return nil, err
	}
	dbPath := o.DBPath
	if dbPath == "" {
		dbPath = env("KIT_DB_PATH")
	}
	if dbPath == "" {
		dbPath = filepath.Join(o.Root, "data", "kit.sqlite")
	}
	db, err := openDB(dbPath)
	if err != nil {
		return nil, err
	}
	k.db = db
	if err := k.loadTemplates(); err != nil {
		db.Close()
		return nil, err
	}
	return k, nil
}

// Close closes the database.
func (k *Kit) Close() error { return k.db.Close() }

func (k *Kit) stripe() *stripe.Client {
	return &stripe.Client{HTTP: k.http, SecretKey: env("STRIPE_SECRET_KEY")}
}

func (k *Kit) account() meethour.Account {
	return meethour.Account{
		APIBase: apiBase(), ClientID: env("MEETHOUR_CLIENT_ID"), ClientSecret: env("MEETHOUR_CLIENT_SECRET"),
		Username: env("MEETHOUR_USERNAME"), Password: env("MEETHOUR_PASSWORD"),
	}
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}
