package kit

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // SQLite in pure Go (no cgo): the binary stays static
)

// The kit's data: SQLite through database/sql (no database server, no ORM). One file, data/kit.sqlite (KIT_DB_PATH
// moves it; /app/data is a volume in Docker). The tables are made when the kit starts. Writes that check something
// first (a free slot, seats left) run under Kit.writeMu, so two requests cannot both take the last place.

const schema = `
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- slot | group | webinar | queue
    starts_at TEXT NOT NULL,            -- ISO-8601 UTC
    duration_min INTEGER NOT NULL,
    capacity INTEGER NOT NULL,
    status TEXT NOT NULL,               -- scheduled | live | ended
    created_at TEXT NOT NULL,
    meeting_id TEXT,                    -- the Meet Hour meeting (never sent to browsers)
    passcode TEXT,
    demo_expires_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_starts_at ON sessions (starts_at);
CREATE INDEX IF NOT EXISTS sessions_meeting_id ON sessions (meeting_id);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,               -- booked | waiting | admitted | joined | left | cancelled
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    token_hash TEXT NOT NULL,           -- SHA-256 of the guest's private token (the token itself is never kept)
    payment_status TEXT NOT NULL DEFAULT 'none',   -- none | unpaid | paid
    amount INTEGER,                     -- minor units (cents)
    currency TEXT,
    checkout_id TEXT,                   -- Stripe Checkout Session (never sent to browsers or apps)
    paid_at TEXT
);
CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id);
CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status);

CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    amount INTEGER NOT NULL,            -- minor units (cents)
    currency TEXT NOT NULL,
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    status TEXT NOT NULL,               -- unpaid | paid
    created_at TEXT NOT NULL,
    paid_at TEXT,
    token_hash TEXT NOT NULL,           -- SHA-256 of the buyer's order token
    checkout_id TEXT
);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL,
    type TEXT NOT NULL,
    meeting_id TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    verified INTEGER NOT NULL,
    data TEXT                           -- JSON
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT                          -- JSON
);
`

func openDB(path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	// WAL: the pages poll (read) while a booking writes; busy_timeout: a writer waits for another instead of failing.
	dsn := path + "?_pragma=journal_mode(WAL)&_pragma=busy_timeout(15000)&_pragma=foreign_keys(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return db, nil
}

// ---- Rows ----------------------------------------------------------------------------------------------------------

type sessionRow struct {
	ID, Title, Kind, StartsAt string
	DurationMin, Capacity     int
	Status, CreatedAt         string
	MeetingID, Passcode       string // "" until the Meet Hour meeting exists
	DemoExpiresAt             string
}

const sessionCols = `id, title, kind, starts_at, duration_min, capacity, status, created_at,
	COALESCE(meeting_id, ''), COALESCE(passcode, ''), COALESCE(demo_expires_at, '')`

func scanSession(row interface{ Scan(...any) error }) (*sessionRow, error) {
	s := &sessionRow{}
	err := row.Scan(&s.ID, &s.Title, &s.Kind, &s.StartsAt, &s.DurationMin, &s.Capacity, &s.Status, &s.CreatedAt,
		&s.MeetingID, &s.Passcode, &s.DemoExpiresAt)
	return s, err
}

type bookingRow struct {
	ID, SessionID, Name, Email, Notes, Status string
	CreatedAt, UpdatedAt, TokenHash           string
	PaymentStatus                             string // none | unpaid | paid
	Amount                                    sql.NullInt64
	Currency                                  sql.NullString
	CheckoutID, PaidAt                        string
}

const bookingCols = `id, session_id, name, email, notes, status, created_at, updated_at, token_hash,
	COALESCE(payment_status, 'none'), amount, currency, COALESCE(checkout_id, ''), COALESCE(paid_at, '')`

func scanBooking(row interface{ Scan(...any) error }) (*bookingRow, error) {
	b := &bookingRow{}
	err := row.Scan(&b.ID, &b.SessionID, &b.Name, &b.Email, &b.Notes, &b.Status, &b.CreatedAt, &b.UpdatedAt, &b.TokenHash,
		&b.PaymentStatus, &b.Amount, &b.Currency, &b.CheckoutID, &b.PaidAt)
	return b, err
}

type orderRow struct {
	ID, ProductID, ProductName string
	Quantity                   int
	Amount                     int64
	Currency, BuyerName        string
	BuyerEmail, Status         string
	CreatedAt                  string
	PaidAt                     sql.NullString
	TokenHash, CheckoutID      string
}

const orderCols = `id, product_id, product_name, quantity, amount, currency, buyer_name, buyer_email, status, created_at,
	paid_at, token_hash, COALESCE(checkout_id, '')`

func scanOrder(row interface{ Scan(...any) error }) (*orderRow, error) {
	o := &orderRow{}
	err := row.Scan(&o.ID, &o.ProductID, &o.ProductName, &o.Quantity, &o.Amount, &o.Currency, &o.BuyerName, &o.BuyerEmail,
		&o.Status, &o.CreatedAt, &o.PaidAt, &o.TokenHash, &o.CheckoutID)
	return o, err
}

// one runs a query for a single row; nil (and no error) when there is none.
func one[T any](db *sql.DB, scan func(interface{ Scan(...any) error }) (*T, error), query string, args ...any) (*T, error) {
	v, err := scan(db.QueryRow(query, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return v, err
}

func many[T any](db *sql.DB, scan func(interface{ Scan(...any) error }) (*T, error), query string, args ...any) ([]*T, error) {
	rows, err := db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*T
	for rows.Next() {
		v, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (k *Kit) session(id string) (*sessionRow, error) {
	return one(k.db, scanSession, `SELECT `+sessionCols+` FROM sessions WHERE id = ?`, id)
}

func (k *Kit) booking(id string) (*bookingRow, error) {
	return one(k.db, scanBooking, `SELECT `+bookingCols+` FROM bookings WHERE id = ?`, id)
}

func (k *Kit) order(id string) (*orderRow, error) {
	return one(k.db, scanOrder, `SELECT `+orderCols+` FROM orders WHERE id = ?`, id)
}

// ---- Settings (key → JSON value): seeding stamp, the host's Meeting settings ------------------------------------

func (k *Kit) setting(key string) any {
	var raw sql.NullString
	if err := k.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&raw); err != nil || !raw.Valid {
		return nil
	}
	var v any
	if json.Unmarshal([]byte(raw.String), &v) != nil {
		return nil
	}
	return v
}

func (k *Kit) setSetting(key string, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	_, err = k.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, string(raw))
	return err
}

func (k *Kit) forgetSetting(key string) error {
	_, err := k.db.Exec(`DELETE FROM settings WHERE key = ?`, key)
	return err
}
