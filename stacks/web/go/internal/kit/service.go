package kit

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"starterkit/internal/meethour"
	"starterkit/internal/stripe"
)

// The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid bookings,
// products and orders), the silent observer, the host dashboard and webhooks. The routes in api.go call these
// methods; nothing here reads an HTTP request.

var (
	sampleNames = []string{"Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka"}
	emailRe     = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	wholeNumber = regexp.MustCompile(`^[+-]?\d+$`)
	notAlnum    = regexp.MustCompile(`[^A-Za-z0-9]`)
)

// ---- What browsers and apps see (contract › Objects) ----------------------------------------------------------------

type Session struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	StartsAt    string `json:"startsAt"`
	DurationMin int    `json:"durationMin"`
	Capacity    int    `json:"capacity"`
	SeatsLeft   int    `json:"seatsLeft"`
	Status      string `json:"status"`
	HasMeeting  bool   `json:"hasMeeting"`
}

type Booking struct {
	ID            string  `json:"id"`
	SessionID     string  `json:"sessionId"`
	Name          string  `json:"name"`
	Email         string  `json:"email"`
	Notes         string  `json:"notes"`
	Status        string  `json:"status"`
	PaymentStatus string  `json:"paymentStatus"`
	Amount        *int64  `json:"amount"`
	Currency      *string `json:"currency"`
	CreatedAt     string  `json:"createdAt"`
	UpdatedAt     string  `json:"updatedAt"`
}

type Order struct {
	ID          string  `json:"id"`
	ProductID   string  `json:"productId"`
	ProductName string  `json:"productName"`
	Quantity    int     `json:"quantity"`
	Amount      int64   `json:"amount"`
	Currency    string  `json:"currency"`
	BuyerName   string  `json:"buyerName"`
	BuyerEmail  string  `json:"buyerEmail"`
	Status      string  `json:"status"`
	CreatedAt   string  `json:"createdAt"`
	PaidAt      *string `json:"paidAt"`
}

type WebhookEvent struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	MeetingID  string `json:"meetingId"`
	ReceivedAt string `json:"receivedAt"`
	Verified   bool   `json:"verified"`
	Data       any    `json:"data"`
}

// Join is what the Meet Hour SDKs need.
type Join struct {
	Domain          string         `json:"domain"`
	MeetingID       string         `json:"meetingId"`
	JWT             string         `json:"jwt"`
	Passcode        string         `json:"passcode"`
	APIKey          string         `json:"apiKey"`
	DisplayName     string         `json:"displayName"`
	Role            string         `json:"role"`
	Demo            bool           `json:"demo"`
	ExpiresAt       string         `json:"expiresAt"`
	ScriptURL       string         `json:"scriptUrl"`
	APIBase         string         `json:"apiBase"`
	Conference      JoinConference `json:"conference"`
	JoinURL         string         `json:"joinUrl"`
	ObserverVisible *bool          `json:"observerVisible,omitempty"`
}

type Slot struct {
	StartsAt  string `json:"startsAt"`
	Available bool   `json:"available"`
}

func endsAtMs(s *sessionRow) int64 { return mustMs(s.StartsAt) + int64(s.DurationMin)*60_000 }

func (k *Kit) activeCount(sessionID string) (int, error) {
	var n int
	err := k.db.QueryRow(`SELECT COUNT(*) FROM bookings WHERE session_id = ? AND status != 'cancelled'`, sessionID).Scan(&n)
	return n, err
}

func (k *Kit) sessionPublic(s *sessionRow) (Session, error) {
	n, err := k.activeCount(s.ID)
	if err != nil {
		return Session{}, err
	}
	status := s.Status
	if status == "scheduled" && endsAtMs(s) < k.nowMs() {
		status = "ended"
	}
	return Session{ID: s.ID, Title: s.Title, Kind: s.Kind, StartsAt: s.StartsAt, DurationMin: s.DurationMin,
		Capacity: s.Capacity, SeatsLeft: max(0, s.Capacity-n), Status: status, HasMeeting: s.MeetingID != ""}, nil
}

func bookingPublic(b *bookingRow) Booking {
	out := Booking{ID: b.ID, SessionID: b.SessionID, Name: b.Name, Email: b.Email, Notes: b.Notes, Status: b.Status,
		PaymentStatus: b.PaymentStatus, CreatedAt: b.CreatedAt, UpdatedAt: b.UpdatedAt}
	if out.PaymentStatus == "" {
		out.PaymentStatus = "none"
	}
	// Bookings of use cases without payments have no amount or currency (null).
	if out.PaymentStatus != "none" {
		amount, cur := b.Amount.Int64, b.Currency.String
		out.Amount = &amount
		if b.Currency.Valid {
			out.Currency = &cur
		}
	}
	return out
}

func orderPublic(o *orderRow) Order {
	out := Order{ID: o.ID, ProductID: o.ProductID, ProductName: o.ProductName, Quantity: o.Quantity, Amount: o.Amount,
		Currency: o.Currency, BuyerName: o.BuyerName, BuyerEmail: o.BuyerEmail, Status: o.Status, CreatedAt: o.CreatedAt}
	if o.PaidAt.Valid {
		out.PaidAt = &o.PaidAt.String
	}
	return out
}

// ---- Helpers -------------------------------------------------------------------------------------------------------

func randomText(bytes int) string {
	b := make([]byte, bytes)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func newID(prefix string) string { return prefix + "_" + randomText(6) }

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func sampleEmail(name string) string {
	first, _, _ := strings.Cut(name, " ")
	return strings.ToLower(first) + "@example.com"
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (k *Kit) newSession(title, kind, startsAt string, durationMin, capacity int) (*sessionRow, error) {
	s := &sessionRow{ID: newID("s"), Title: title, Kind: kind, StartsAt: startsAt, DurationMin: durationMin,
		Capacity: capacity, Status: "scheduled", CreatedAt: iso(k.nowMs())}
	_, err := k.db.Exec(`INSERT INTO sessions (id, title, kind, starts_at, duration_min, capacity, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, s.ID, s.Title, s.Kind, s.StartsAt, s.DurationMin, s.Capacity, s.Status, s.CreatedAt)
	return s, err
}

type newBooking struct {
	sessionID, name, email, notes, status, tokenHash string
	payment                                          *Payment
	paid                                             bool
}

func (k *Kit) insertBooking(b newBooking) (string, error) {
	id, now := newID("b"), iso(k.nowMs())
	paymentStatus, paidAt := "none", any(nil)
	var amount, cur any
	if b.payment != nil {
		paymentStatus, amount, cur = "unpaid", *b.payment.Price, *b.payment.Currency
		if b.paid {
			paymentStatus, paidAt = "paid", now
		}
	}
	_, err := k.db.Exec(`INSERT INTO bookings (id, session_id, name, email, notes, status, created_at, updated_at, token_hash,
		payment_status, amount, currency, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, b.sessionID, b.name, b.email, b.notes, b.status, now, now, b.tokenHash, paymentStatus, amount, cur, paidAt)
	return id, err
}

// ---- Sample data ---------------------------------------------------------------------------------------------------

// ensureSeeded adds sample data for demo mode, relative to now (once per database).
func (k *Kit) ensureSeeded() error {
	if k.setting("seeded") != nil {
		return nil
	}
	k.writeMu.Lock()
	defer k.writeMu.Unlock()
	if k.setting("seeded") != nil {
		return nil
	}
	u, t := k.useCase(), k.theme()
	kind := sessionKind(u)
	now := k.nowMs()
	start := func(minutes int64) string { // the next 5 minutes
		at := now + minutes*60_000
		return iso((at + 299_999) / 300_000 * 300_000)
	}
	mk := func(title string, minutes int64) (*sessionRow, error) {
		return k.newSession(title, kind, start(minutes), durationOf(u), capacityOf(u))
	}
	// Sample bookings of paid use cases are paid already.
	var p *Payment
	if k.paidBookings() {
		p = k.payment()
	}
	book := func(s *sessionRow, name, status string) error {
		_, err := k.insertBooking(newBooking{sessionID: s.ID, name: name, email: sampleEmail(name), status: status,
			tokenHash: sha256Hex(randomText(24)), payment: p, paid: true})
		return err
	}
	if k.demo() {
		shortName := str(u["shortName"])
		if kind == "group" || kind == "webinar" {
			title := firstText(obj(t["texts"])["title"], shortName)
			var sessions []*sessionRow
			for _, minutes := range []int64{5, 24 * 60, 3 * 24 * 60} {
				s, err := mk(title, minutes)
				if err != nil {
					return err
				}
				sessions = append(sessions, s)
			}
			for _, name := range sampleNames[:3] {
				if err := book(sessions[0], name, "booked"); err != nil {
					return err
				}
			}
		} else {
			visit, err := mk(shortName, 0)
			if err != nil {
				return err
			}
			later, err := mk(shortName, 26*60)
			if err != nil {
				return err
			}
			status := "booked"
			if admits(u) {
				status = "waiting"
			}
			if err := book(visit, sampleNames[0], status); err != nil {
				return err
			}
			if err := book(later, sampleNames[1], "booked"); err != nil {
				return err
			}
		}
		// Two paid sample orders for the host's Orders tab (live shopping, fundraising).
		for i, product := range k.products() {
			if i == 2 {
				break
			}
			name := sampleNames[3+i]
			at := iso(now - int64(2-i)*60_000)
			if _, err := k.db.Exec(`INSERT INTO orders (id, product_id, product_name, quantity, amount, currency, buyer_name,
				buyer_email, status, created_at, paid_at, token_hash) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 'paid', ?, ?, ?)`,
				newID("o"), product.ID, product.Name, product.Price, product.Currency, name, sampleEmail(name), at, at,
				sha256Hex(randomText(24))); err != nil {
				return err
			}
		}
	}
	return k.setSetting("seeded", iso(now))
}

// ---- Public endpoints ----------------------------------------------------------------------------------------------

// slots are the free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only.
func (k *Kit) slots(date string) (M, error) {
	if !validDate(date) {
		return nil, kitError(422, "invalid_date", "Use a date like 2026-12-30.")
	}
	if err := k.ensureSeeded(); err != nil {
		return nil, err
	}
	slots, err := k.slotList(date)
	if err != nil {
		return nil, err
	}
	return M{"date": date, "timezone": timezone(), "slots": slots}, nil
}

func (k *Kit) slotList(date string) ([]Slot, error) {
	tz := timezone()
	duration := max(5, durationOf(k.useCase()))
	day := local(zoned(date, 12, 0, tz), tz).Weekday()
	rows, err := k.db.Query(`SELECT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id
		WHERE s.kind = 'slot' AND b.status != 'cancelled'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	taken := map[string]bool{}
	for rows.Next() {
		var at string
		if err := rows.Scan(&at); err != nil {
			return nil, err
		}
		taken[at] = true
	}
	now := k.nowMs()
	out := []Slot{}
	for minutes := 9 * 60; day != time.Saturday && day != time.Sunday && minutes+duration <= 17*60; minutes += duration {
		at := zoned(date, minutes/60, minutes%60, tz)
		if at > now {
			out = append(out, Slot{StartsAt: iso(at), Available: !taken[iso(at)]})
		}
	}
	return out, rows.Err()
}

// sessions are the upcoming and live classes / webinars, soonest first.
func (k *Kit) sessions() (M, error) {
	if err := k.ensureSeeded(); err != nil {
		return nil, err
	}
	rows, err := many(k.db, scanSession, `SELECT `+sessionCols+` FROM sessions
		WHERE kind IN ('group', 'webinar') AND status != 'ended' ORDER BY starts_at`)
	if err != nil {
		return nil, err
	}
	out := []Session{}
	for _, s := range rows {
		if endsAtMs(s) > k.nowMs() {
			p, err := k.sessionPublic(s)
			if err != nil {
				return nil, err
			}
			out = append(out, p)
		}
	}
	return M{"sessions": out}, nil
}

func (k *Kit) createBooking(ctx context.Context, data M) (M, error) {
	if err := k.ensureSeeded(); err != nil {
		return nil, err
	}
	u := k.useCase()
	kind := sessionKind(u)
	name := cut(strings.TrimSpace(textOf(data["name"])), 60)
	email := strings.ToLower(strings.TrimSpace(textOf(data["email"])))
	if name == "" {
		return nil, kitError(422, "invalid", "Please enter your name.")
	}
	if (kind != "queue" || email != "") && !emailRe.MatchString(email) {
		return nil, kitError(422, "invalid", "Please enter a valid e-mail address.")
	}
	guestToken := randomText(32)
	// Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
	var p *Payment
	if k.paidBookings() {
		p = k.payment()
	}

	session, bookingID, err := func() (*sessionRow, string, error) {
		k.writeMu.Lock()
		defer k.writeMu.Unlock()
		now := k.nowMs()
		var s *sessionRow
		var err error
		switch kind {
		case "slot":
			ms, ok := parseTime(data["startsAt"])
			if !ok || ms < now {
				return nil, "", kitError(422, "invalid_slot", "Please pick one of the free times.")
			}
			startsAt := iso(ms)
			if offered, err := k.slotOffered(startsAt); err != nil || !offered {
				return nil, "", cmpErr(err, kitError(422, "invalid_slot", "Please pick one of the free times."))
			}
			var clash int
			err = k.db.QueryRow(`SELECT COUNT(*) FROM sessions s JOIN bookings b ON b.session_id = s.id
				WHERE s.kind = 'slot' AND s.starts_at = ? AND b.status != 'cancelled'`, startsAt).Scan(&clash)
			if err != nil {
				return nil, "", err
			}
			if clash > 0 {
				return nil, "", kitError(409, "taken", "Someone just booked this time. Please pick another.")
			}
			s, err = k.newSession(str(u["shortName"]), kind, startsAt, durationOf(u), 1)
		case "queue":
			s, err = k.newSession(str(u["shortName"]), kind, iso(now), durationOf(u), 1)
		default:
			s, err = one(k.db, scanSession, `SELECT `+sessionCols+` FROM sessions WHERE id = ? AND kind = ?`, textOf(data["sessionId"]), kind)
			if err != nil {
				return nil, "", err
			}
			if s == nil || endsAtMs(s) < now {
				return nil, "", kitError(404, "not_found", "This session is not available any more.")
			}
			n, err := k.activeCount(s.ID)
			if err != nil {
				return nil, "", err
			}
			if n >= s.Capacity {
				return nil, "", kitError(409, "full", firstText(copyText(u, "book", "full"), "This session is full."))
			}
		}
		if err != nil {
			return nil, "", err
		}
		status := "booked"
		if kind == "queue" {
			status = "waiting"
		}
		id, err := k.insertBooking(newBooking{sessionID: s.ID, name: name, email: email,
			notes: cut(strings.TrimSpace(textOf(data["notes"])), 500), status: status, tokenHash: sha256Hex(guestToken), payment: p})
		return s, id, err
	}()
	if err != nil {
		return nil, err
	}

	// Live mode: the Meet Hour meeting is scheduled at once (the host dashboard shows "Scheduled on Meet Hour").
	if !k.demo() {
		switch kind {
		case "webinar":
			if err := k.ensureMeeting(ctx, session.ID); err != nil {
				return nil, err
			}
			if s, err := k.session(session.ID); err == nil && s.MeetingID != "" && email != "" {
				// Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
				_ = k.meetHour.AddRegistrant(ctx, k.account(), s.MeetingID, name, email)
			}
		case "slot", "queue":
			if err := k.ensureMeeting(ctx, session.ID); err != nil {
				return nil, err
			}
		}
	}
	b, err := k.booking(bookingID)
	if err != nil {
		return nil, err
	}
	s, err := k.session(session.ID)
	if err != nil {
		return nil, err
	}
	sp, err := k.sessionPublic(s)
	if err != nil {
		return nil, err
	}
	return M{"booking": bookingPublic(b), "session": sp, "guestToken": guestToken}, nil
}

// cmpErr is err when there is one, else fallback.
func cmpErr(err error, fallback error) error {
	if err != nil {
		return err
	}
	return fallback
}

func (k *Kit) slotOffered(startsAt string) (bool, error) {
	day := local(mustMs(startsAt), timezone()).Format("2006-01-02")
	slots, err := k.slotList(day)
	if err != nil {
		return false, err
	}
	return slices.ContainsFunc(slots, func(s Slot) bool { return s.StartsAt == startsAt }), nil
}

func (k *Kit) guestBooking(id, token string) (*bookingRow, error) {
	b, err := k.booking(id)
	if err != nil {
		return nil, err
	}
	if b == nil || token == "" || !same(b.TokenHash, sha256Hex(token)) {
		return nil, kitError(404, "not_found", "This booking was not found.")
	}
	return b, nil
}

func (k *Kit) bookingWithSession(b *bookingRow) (M, error) {
	s, err := k.session(b.SessionID)
	if err != nil || s == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This booking was not found."))
	}
	sp, err := k.sessionPublic(s)
	if err != nil {
		return nil, err
	}
	return M{"booking": bookingPublic(b), "session": sp}, nil
}

func (k *Kit) getBooking(ctx context.Context, id, token string) (M, error) {
	b, err := k.guestBooking(id, token)
	if err != nil {
		return nil, err
	}
	if b, err = k.syncBookingPayment(ctx, b); err != nil {
		return nil, err
	}
	return k.bookingWithSession(b)
}

func (k *Kit) setBookingStatus(id, status string) error {
	_, err := k.db.Exec(`UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?`, status, iso(k.nowMs()), id)
	return err
}

func (k *Kit) checkin(id, token string) (M, error) {
	b, err := k.guestBooking(id, token)
	if err != nil {
		return nil, err
	}
	if b.Status == "booked" {
		if err := k.setBookingStatus(b.ID, "waiting"); err != nil {
			return nil, err
		}
		if b, err = k.booking(b.ID); err != nil {
			return nil, err
		}
	}
	return M{"booking": bookingPublic(b)}, nil
}

func (k *Kit) join(ctx context.Context, id, token string) (M, error) {
	b, err := k.guestBooking(id, token)
	if err != nil {
		return nil, err
	}
	s, err := k.session(b.SessionID)
	if err != nil || s == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This booking was not found."))
	}
	u := k.useCase()
	now := k.nowMs()
	if b.Status == "cancelled" {
		return nil, kitError(409, "cancelled", "This booking was cancelled.")
	}
	if b, err = k.syncBookingPayment(ctx, b); err != nil {
		return nil, err
	}
	if b.PaymentStatus == "unpaid" {
		return nil, kitError(402, "payment_required", firstText(copyText(u, "pay", "required"), "Please pay to join."))
	}
	if admits(u) && b.Status != "admitted" && b.Status != "joined" {
		return nil, kitError(409, "not_admitted", "Please wait to be let in.")
	}
	if !admits(u) && !k.demo() {
		if now < mustMs(s.StartsAt)-int64(joinEarlyMinutes())*60_000 {
			return nil, &KitError{Status: 409, Code: "too_early", Message: "It is too early to join.", Extra: M{"startsAt": s.StartsAt}}
		}
		if now > endsAtMs(s) {
			return nil, kitError(409, "ended", "This session has ended.")
		}
	}
	// Id and role come from the booking, never from the request body.
	answer, err := k.meetingJoin(ctx, s.ID, "guest", b.Name, b.Email, "guest-"+b.ID)
	if err != nil {
		return nil, err
	}
	if err := k.setBookingStatus(b.ID, "joined"); err != nil {
		return nil, err
	}
	return M{"join": answer}, nil
}

// ensureMeeting creates the Meet Hour meeting for a session when it has none yet (live mode).
func (k *Kit) ensureMeeting(ctx context.Context, sessionID string) error {
	s, err := k.session(sessionID)
	if err != nil || s == nil || s.MeetingID != "" {
		return err
	}
	passcode := notAlnum.ReplaceAllString(randomText(6), "x")[:8]
	tz := timezone()
	start := mustMs(s.StartsAt)
	var meetingID, created string
	if s.Kind == "webinar" {
		meetingID, err = k.meetHour.ScheduleWebinar(ctx, k.account(), s.Title, local(start, tz),
			local(start+int64(s.DurationMin)*60_000, tz), tz)
	} else {
		meetingID, created, err = k.meetHour.ScheduleMeeting(ctx, k.account(), meethour.Meeting{
			Title: s.Title, Start: local(start, tz), Timezone: tz, DurationMin: s.DurationMin, Passcode: passcode,
			Options: k.conference().MeetingOptions, GhostOwner: k.observerUseCase(),
		})
	}
	if err != nil {
		return err
	}
	_, err = k.db.Exec(`UPDATE sessions SET meeting_id = ?, passcode = ? WHERE id = ?`, meetingID, firstText(created, passcode), sessionID)
	return err
}

func (k *Kit) observerUseCase() bool { return k.useCase()["observer"] == true }

// meetingJoin is the SDK join payload for a session: the demo token in demo mode, the account's own meeting in live
// mode. Roles: host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the
// owner's own e-mail on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
func (k *Kit) meetingJoin(ctx context.Context, sessionID, role, name, email, userID string) (Join, error) {
	observer := role == "observer"
	conf := k.conference()
	if observer {
		conf = forObserver(conf)
	}
	ui, config, conference := uiConfig(conf), configFor(conf), forJoin(conf)
	if observer {
		// In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
		// and in the mobile apps no invite, recording or live streaming.
		conference.Config = merge(conf.Config, M{"startWithAudioMuted": true, "startWithVideoMuted": true})
		conference.FeatureFlags["invite.enabled"] = false
		conference.FeatureFlags["recording.enabled"] = false
		conference.FeatureFlags["live-streaming.enabled"] = false
		if k.demo() {
			name += " (observer)"
		}
	}
	answer := Join{
		Domain: domain(), DisplayName: name, Role: role,
		ScriptURL: apiBase() + "/libs/" + sdkRelease() + "/external_api.min.js", APIBase: apiBase(), Conference: conference,
	}
	if k.demo() {
		// The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
		demoRole := "guest"
		if role == "host" {
			demoRole = "host"
		}
		s, err := k.session(sessionID)
		if err != nil {
			return Join{}, err
		}
		meetingID := ""
		if exp, ok := parseTime(s.DemoExpiresAt); ok && s.MeetingID != "" && exp > k.nowMs()+30_000 {
			meetingID = s.MeetingID
		}
		req := meethour.DemoRequest{Role: demoRole, Name: name, MeetingID: meetingID, Options: conf.MeetingOptions, UI: ui, Config: conf.Config}
		t, err := k.meetHour.DemoToken(ctx, demoURL(), req)
		var me *meethour.Error
		if errors.As(err, &me) && me.Reason == "unknown_meeting" {
			req.MeetingID = "" // that demo meeting ended: start a new one
			t, err = k.meetHour.DemoToken(ctx, demoURL(), req)
		}
		if err != nil {
			return Join{}, err
		}
		if _, err := k.db.Exec(`UPDATE sessions SET meeting_id = ?, passcode = ?, demo_expires_at = ? WHERE id = ?`,
			t.MeetingID, t.Passcode, t.ExpiresAt, sessionID); err != nil {
			return Join{}, err
		}
		// The meeting runs on the conference the demo service issued the token for.
		answer.Domain = firstText(t.Domain, domain())
		answer.MeetingID, answer.JWT, answer.Passcode, answer.APIKey = t.MeetingID, t.JWT, t.Passcode, t.APIKey
		answer.Demo, answer.ExpiresAt = true, t.ExpiresAt
		answer.JoinURL = meethour.JoinURL(answer.Domain, t.MeetingID, t.Passcode, t.JWT)
		if observer {
			visible := true
			answer.ObserverVisible = &visible
		}
		return answer, nil
	}

	if err := k.ensureMeeting(ctx, sessionID); err != nil {
		return Join{}, err
	}
	s, err := k.session(sessionID)
	if err != nil {
		return Join{}, err
	}
	var jwt string
	switch {
	case observer:
		jwt, err = k.meetHour.ObserverToken(ctx, k.account(), s.MeetingID, name, ui, config)
	case s.Kind == "webinar":
		jwt, err = k.meetHour.WebinarToken(ctx, k.account(), s.MeetingID, role == "host", name, email, userID)
	default:
		jwt, err = k.meetHour.JoinToken(ctx, k.account(), s.MeetingID, meethour.Person{ID: userID, Name: name, Email: email, Host: role == "host"}, ui, config)
	}
	if err != nil {
		return Join{}, err
	}
	answer.MeetingID, answer.JWT, answer.Passcode, answer.APIKey = s.MeetingID, jwt, s.Passcode, env("MEETHOUR_API_KEY")
	answer.ExpiresAt = iso(endsAtMs(s))
	answer.JoinURL = meethour.JoinURL(domain(), s.MeetingID, s.Passcode, jwt)
	if observer {
		visible := false
		answer.ObserverVisible = &visible
	}
	return answer, nil
}

// ---- Payments (contract › Use case features › Payments) -------------------------------------------------------------

// pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
// (checkoutUrl). Already paid: the booking as it is, no new checkout.
func (k *Kit) pay(ctx context.Context, id, token string, returnURL any, origin string) (M, error) {
	b, err := k.guestBooking(id, token)
	if err != nil {
		return nil, err
	}
	if b.PaymentStatus == "none" || b.PaymentStatus == "" {
		return nil, kitError(409, "no_payment", "This booking needs no payment.")
	}
	if b, err = k.syncBookingPayment(ctx, b); err != nil {
		return nil, err
	}
	if b.PaymentStatus == "paid" {
		return M{"booking": bookingPublic(b)}, nil
	}
	if paymentProvider() == "test" {
		if err := k.markBookingPaid(b.ID); err != nil {
			return nil, err
		}
		if b, err = k.booking(b.ID); err != nil {
			return nil, err
		}
		return M{"booking": bookingPublic(b)}, nil
	}
	s, err := k.session(b.SessionID)
	if err != nil || s == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This booking was not found."))
	}
	title := s.Title
	if p := k.payment(); p != nil && p.Label != nil && *p.Label != "" {
		title = *p.Label + ": " + s.Title
	}
	checkoutID, checkoutURL, err := k.stripe().CreateCheckout(ctx, stripe.Checkout{
		Reference: b.ID, MetadataKey: "booking_id", Name: title, UnitAmount: b.Amount.Int64, Currency: b.Currency.String,
		Quantity: 1, Email: b.Email, ReturnURL: backTo(returnURL, origin, "/visit/"+b.ID+"/waiting"),
	})
	if err != nil {
		return nil, err
	}
	if _, err := k.db.Exec(`UPDATE bookings SET checkout_id = ?, updated_at = ? WHERE id = ?`, checkoutID, iso(k.nowMs()), b.ID); err != nil {
		return nil, err
	}
	return M{"booking": bookingPublic(b), "checkoutUrl": checkoutURL}, nil
}

// productsFor answers GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none).
func (k *Kit) productsFor(origin string) M {
	out := []Product{}
	for _, p := range k.products() {
		if strings.HasPrefix(p.ImageURL, "/") {
			p.ImageURL = strings.TrimRight(origin, "/") + p.ImageURL
		}
		out = append(out, p)
	}
	return M{"products": out}
}

// quantity is 1-10 (1 when not given); ok is false for anything else (2.5, "two", true).
func quantity(v any) (int, bool) {
	if v == nil {
		return 1, true
	}
	var s string
	switch t := v.(type) {
	case json.Number:
		s = t.String()
	case string:
		s = strings.TrimSpace(t)
	default:
		return 0, false
	}
	if !wholeNumber.MatchString(s) {
		return 0, false
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 || n > 10 {
		return 0, false
	}
	return n, true
}

// createOrder buys a product (or gives): amount = price × quantity; the buyer reads the order back with its orderToken.
func (k *Kit) createOrder(ctx context.Context, data M, origin string) (M, error) {
	productID := textOf(data["productId"])
	var product *Product
	for _, p := range k.products() {
		if productID != "" && p.ID == productID {
			product = &p
			break
		}
	}
	if product == nil {
		return nil, kitError(404, "not_found", "This product was not found.")
	}
	n, ok := quantity(data["quantity"])
	if !ok {
		return nil, kitError(422, "invalid", "Please choose a quantity from 1 to 10.")
	}
	name := cut(strings.TrimSpace(textOf(data["name"])), 60)
	email := strings.ToLower(strings.TrimSpace(textOf(data["email"])))
	if name == "" {
		return nil, kitError(422, "invalid", "Please enter your name.")
	}
	if !emailRe.MatchString(email) {
		return nil, kitError(422, "invalid", "Please enter a valid e-mail address.")
	}
	orderToken := randomText(32)
	orderID := newID("o")
	if _, err := k.db.Exec(`INSERT INTO orders (id, product_id, product_name, quantity, amount, currency, buyer_name,
		buyer_email, status, created_at, token_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?)`,
		orderID, product.ID, product.Name, n, product.Price*int64(n), product.Currency, name, email, iso(k.nowMs()),
		sha256Hex(orderToken)); err != nil {
		return nil, err
	}
	answer := M{"orderToken": orderToken}
	if paymentProvider() == "test" {
		if err := k.markOrderPaid(orderID); err != nil {
			return nil, err
		}
	} else {
		checkoutID, checkoutURL, err := k.stripe().CreateCheckout(ctx, stripe.Checkout{
			Reference: orderID, MetadataKey: "order_id", Name: product.Name, UnitAmount: product.Price,
			Currency: product.Currency, Quantity: n, Email: email, ReturnURL: backTo(data["returnUrl"], origin, "/?order="+orderID),
		})
		if err != nil {
			return nil, err
		}
		if _, err := k.db.Exec(`UPDATE orders SET checkout_id = ? WHERE id = ?`, checkoutID, orderID); err != nil {
			return nil, err
		}
		answer["checkoutUrl"] = checkoutURL
	}
	o, err := k.order(orderID)
	if err != nil {
		return nil, err
	}
	answer["order"] = orderPublic(o)
	return answer, nil
}

func (k *Kit) getOrder(ctx context.Context, id, token string) (M, error) {
	o, err := k.order(id)
	if err != nil {
		return nil, err
	}
	if o == nil || token == "" || !same(o.TokenHash, sha256Hex(token)) {
		return nil, kitError(404, "not_found", "This order was not found.")
	}
	if o.Status == "unpaid" && o.CheckoutID != "" && paymentProvider() == "stripe" && k.checkoutPaid(ctx, o.CheckoutID) {
		if err := k.markOrderPaid(o.ID); err != nil {
			return nil, err
		}
		if o, err = k.order(id); err != nil {
			return nil, err
		}
	}
	return M{"order": orderPublic(o)}, nil
}

// receiveStripeWebhook: POST /api/webhooks/stripe. Stripe-Signature is checked first (400 and nothing changed when it
// is wrong); a paid checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
func (k *Kit) receiveStripeWebhook(raw []byte, signature string) (M, error) {
	if !stripe.VerifySignature(raw, signature, env("STRIPE_WEBHOOK_SECRET"), k.now()) {
		return nil, kitError(400, "bad_signature", "The Stripe signature does not match.")
	}
	var event map[string]any
	if json.Unmarshal(raw, &event) != nil {
		return nil, kitError(400, "invalid", "The webhook body is not JSON.")
	}
	object := obj(obj(event["data"])["object"])
	if t := event["type"]; (t == "checkout.session.completed" || t == "checkout.session.async_payment_succeeded") && object["payment_status"] == "paid" {
		meta := obj(object["metadata"])
		if id, ok := meta["booking_id"].(string); ok {
			if err := k.markBookingPaid(id); err != nil {
				return nil, err
			}
		}
		if id, ok := meta["order_id"].(string); ok {
			if err := k.markOrderPaid(id); err != nil {
				return nil, err
			}
		}
	}
	return M{"received": true}, nil
}

// syncBookingPayment: without webhooks (local development), ask Stripe whether the booking's Checkout Session is paid.
func (k *Kit) syncBookingPayment(ctx context.Context, b *bookingRow) (*bookingRow, error) {
	if b.PaymentStatus == "unpaid" && b.CheckoutID != "" && paymentProvider() == "stripe" && k.checkoutPaid(ctx, b.CheckoutID) {
		if err := k.markBookingPaid(b.ID); err != nil {
			return nil, err
		}
		return k.booking(b.ID)
	}
	return b, nil
}

func (k *Kit) checkoutPaid(ctx context.Context, checkoutID string) bool {
	session, err := k.stripe().CheckoutSession(ctx, checkoutID)
	if err != nil {
		log.Printf("Stripe: %v", err)
		return false // Stripe not reachable: still unpaid; the next look asks again.
	}
	return session["payment_status"] == "paid"
}

func (k *Kit) markBookingPaid(id string) error {
	now := iso(k.nowMs())
	_, err := k.db.Exec(`UPDATE bookings SET payment_status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND payment_status = 'unpaid'`, now, now, id)
	return err
}

func (k *Kit) markOrderPaid(id string) error {
	_, err := k.db.Exec(`UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'unpaid'`, iso(k.nowMs()), id)
	return err
}

// backTo is where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the
// request came in on), otherwise the kit's own page for that booking or order.
func backTo(given any, origin, fallbackPath string) string {
	base := publicURL()
	if base == "" {
		base = strings.TrimRight(origin, "/")
	}
	if s, ok := given.(string); ok && len(s) <= 2000 && (s == base || strings.HasPrefix(s, base+"/") || strings.HasPrefix(s, base+"?")) {
		return s
	}
	return base + fallbackPath
}

// ---- Host ----------------------------------------------------------------------------------------------------------

// hostCookieValue is what the kit_host cookie holds: a hash of the host code, never the code itself.
func (k *Kit) hostCookieValue() string { return sha256Hex(k.hostCode() + ":meethour-kit-host") }

// hostCodeOK: the host code (X-Host-Code, mobile). No host code configured: nobody.
func (k *Kit) hostCodeOK(code string) bool {
	hostCode := k.hostCode()
	return hostCode != "" && code != "" && same(hostCode, code)
}

// hostCookieOK: the kit_host cookie (web).
func (k *Kit) hostCookieOK(cookie string) bool {
	return k.hostCode() != "" && cookie != "" && same(k.hostCookieValue(), cookie)
}

type waitingEntry struct {
	Booking Booking `json:"booking"`
	Session Session `json:"session"`
}

type upcomingEntry struct {
	Session  Session   `json:"session"`
	Bookings []Booking `json:"bookings"`
}

func (k *Kit) overview() (M, error) {
	if err := k.ensureSeeded(); err != nil {
		return nil, err
	}
	now := k.nowMs()
	waiting := []waitingEntry{}
	bookings, err := many(k.db, scanBooking, `SELECT `+bookingCols+` FROM bookings WHERE status = 'waiting' ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	for _, b := range bookings {
		s, err := k.session(b.SessionID)
		if err != nil {
			return nil, err
		}
		if s != nil && endsAtMs(s) > now-60*60_000 {
			sp, err := k.sessionPublic(s)
			if err != nil {
				return nil, err
			}
			waiting = append(waiting, waitingEntry{bookingPublic(b), sp})
		}
	}
	upcoming := []upcomingEntry{}
	sessions, err := many(k.db, scanSession, `SELECT `+sessionCols+` FROM sessions WHERE status != 'ended' ORDER BY starts_at`)
	if err != nil {
		return nil, err
	}
	for _, s := range sessions {
		if endsAtMs(s) <= now {
			continue
		}
		found, err := many(k.db, scanBooking, `SELECT `+bookingCols+` FROM bookings WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at`, s.ID)
		if err != nil {
			return nil, err
		}
		entry := upcomingEntry{Bookings: []Booking{}}
		if entry.Session, err = k.sessionPublic(s); err != nil {
			return nil, err
		}
		for _, b := range found {
			entry.Bookings = append(entry.Bookings, bookingPublic(b))
		}
		if upcoming = append(upcoming, entry); len(upcoming) == 20 {
			break
		}
	}
	events, err := k.events(20)
	if err != nil {
		return nil, err
	}
	orderRows, err := many(k.db, scanOrder, `SELECT `+orderCols+` FROM orders ORDER BY created_at DESC, id DESC LIMIT 20`)
	if err != nil {
		return nil, err
	}
	orders := []Order{}
	for _, o := range orderRows {
		orders = append(orders, orderPublic(o))
	}
	return M{"waiting": waiting, "upcoming": upcoming, "events": events, "orders": orders, "mode": k.Mode()}, nil
}

func (k *Kit) createSession(ctx context.Context, data M) (M, error) {
	u := k.useCase()
	kind := sessionKind(u)
	if kind != "group" && kind != "webinar" {
		return nil, kitError(422, "invalid", "This kit books sessions from free times instead.")
	}
	title := cut(strings.TrimSpace(textOf(data["title"])), 120)
	ms, ok := parseTime(data["startsAt"])
	orDefault := func(v any, fallback int) float64 {
		if n, ok := number(v); ok && n != 0 {
			return n
		}
		return float64(fallback)
	}
	durationMin := int(max(5, min(480, orDefault(data["durationMin"], durationOf(u)))))
	capacity := int(max(1, min(10000, orDefault(data["capacity"], capacityOf(u)))))
	if title == "" || !ok || ms < k.nowMs()-60_000 {
		return nil, kitError(422, "invalid", "Enter a title and a start time in the future.")
	}
	s, err := k.newSession(title, kind, iso(ms), durationMin, capacity)
	if err != nil {
		return nil, err
	}
	if !k.demo() {
		if err := k.ensureMeeting(ctx, s.ID); err != nil {
			return nil, err
		}
	}
	if s, err = k.session(s.ID); err != nil {
		return nil, err
	}
	sp, err := k.sessionPublic(s)
	if err != nil {
		return nil, err
	}
	return M{"session": sp}, nil
}

func (k *Kit) admit(id string) (M, error) {
	b, err := k.booking(id)
	if err != nil || b == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This booking was not found."))
	}
	if err := k.setBookingStatus(id, "admitted"); err != nil {
		return nil, err
	}
	if b, err = k.booking(id); err != nil {
		return nil, err
	}
	return M{"booking": bookingPublic(b)}, nil
}

func (k *Kit) hostJoin(ctx context.Context, sessionID string, name any) (M, error) {
	s, err := k.session(sessionID)
	if err != nil || s == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This session was not found."))
	}
	display := cut(firstText(textOf(name), k.useCase()["hostLabel"]), 60)
	answer, err := k.meetingJoin(ctx, s.ID, "host", display, "", "host")
	if err != nil {
		return nil, err
	}
	if _, err := k.db.Exec(`UPDATE sessions SET status = 'live' WHERE id = ?`, s.ID); err != nil {
		return nil, err
	}
	return M{"join": answer}, nil
}

// hostObserve: Observe silently (use cases with observer: true), a join with the read-only ghost toolbar.
func (k *Kit) hostObserve(ctx context.Context, sessionID string, name any) (M, error) {
	if !k.observerUseCase() {
		return nil, kitError(404, "not_found", "This kit has no silent observer.")
	}
	s, err := k.session(sessionID)
	if err != nil || s == nil {
		return nil, cmpErr(err, kitError(404, "not_found", "This session was not found."))
	}
	display := cut(firstText(textOf(name), k.useCase()["hostLabel"]), 48)
	answer, err := k.meetingJoin(ctx, s.ID, "observer", display, env("MEETHOUR_USERNAME"), "observer")
	if err != nil {
		return nil, err
	}
	return M{"join": answer}, nil
}

func (k *Kit) hostContacts(ctx context.Context) (M, error) {
	if k.demo() {
		contacts := []meethour.Contact{}
		for i, n := range sampleNames {
			contacts = append(contacts, meethour.Contact{ID: fmt.Sprintf("demo-%d", i+1), Name: n, Email: sampleEmail(n)})
		}
		return M{"contacts": contacts}, nil
	}
	contacts, err := k.meetHour.Contacts(ctx, k.account())
	if err != nil {
		return nil, err
	}
	return M{"contacts": contacts}, nil
}

func (k *Kit) hostRecordings(ctx context.Context) (M, error) {
	if k.demo() {
		return M{"recordings": []meethour.Recording{}}, nil
	}
	recordings, err := k.meetHour.Recordings(ctx, k.account())
	if err != nil {
		return nil, err
	}
	return M{"recordings": recordings}, nil
}

// ---- Webhooks ------------------------------------------------------------------------------------------------------

func (k *Kit) events(limit int) ([]WebhookEvent, error) {
	rows, err := k.db.Query(`SELECT event_id, type, meeting_id, received_at, verified, data FROM webhook_events ORDER BY seq DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []WebhookEvent{}
	for rows.Next() {
		var e WebhookEvent
		var data sql.NullString
		if err := rows.Scan(&e.ID, &e.Type, &e.MeetingID, &e.ReceivedAt, &e.Verified, &data); err != nil {
			return nil, err
		}
		if data.Valid {
			dec := json.NewDecoder(strings.NewReader(data.String))
			dec.UseNumber()
			_ = dec.Decode(&e.Data)
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// scalar is a JSON value as text when it is one (true/false, a number, a string); "" otherwise.
func scalar(v any) string {
	switch t := v.(type) {
	case bool:
		if t {
			return "true"
		}
		return "false"
	case string, json.Number, float64:
		return textOf(t)
	}
	return ""
}

// receiveWebhook records a webhook from Meet Hour after checking its signature; join_meeting marks the session live.
func (k *Kit) receiveWebhook(raw []byte, signature string) (M, error) {
	if !meethour.VerifySignature(raw, signature, k.webhookSecret()) {
		return nil, kitError(401, "bad_signature", "The webhook signature does not match.")
	}
	var body any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&body) != nil {
		return nil, kitError(422, "invalid", "The webhook body is not JSON.")
	}
	event := obj(body)
	data, hasData := event["data"]
	meetingID := ""
	if d, ok := data.(map[string]any); ok {
		if d["meeting_id"] != nil {
			meetingID = scalar(d["meeting_id"])
		} else {
			meetingID = scalar(d["room"])
		}
	}
	eventID := firstText(scalar(event["event_id"]), newID("e"))
	eventType := firstText(scalar(event["event_type"]), "unknown")
	var stored any
	if hasData && data != nil {
		raw, _ := json.Marshal(data)
		stored = string(raw)
	}
	k.writeMu.Lock()
	defer k.writeMu.Unlock()
	if _, err := k.db.Exec(`INSERT INTO webhook_events (event_id, type, meeting_id, received_at, verified, data) VALUES (?, ?, ?, ?, 1, ?)`,
		cut(eventID, 128), cut(eventType, 64), cut(meetingID, 128), iso(k.nowMs()), stored); err != nil {
		return nil, err
	}
	// Only the latest 200 events are kept.
	if _, err := k.db.Exec(`DELETE FROM webhook_events WHERE seq <= (SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT 1 OFFSET 200)`); err != nil {
		return nil, err
	}
	if eventType == "join_meeting" && meetingID != "" {
		if _, err := k.db.Exec(`UPDATE sessions SET status = 'live' WHERE meeting_id = ?`, meetingID); err != nil {
			return nil, err
		}
	}
	return M{"ok": true}, nil
}

// webhookTest sends a signed sample event to this kit's own receiver (its listening address), so the host sees the
// webhook path work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is
// checked in-process.
func (k *Kit) webhookTest(ctx context.Context) (M, error) {
	body, _ := json.Marshal(M{
		"event_type": "test", "event_id": newID("e"), "timestamp": k.nowMs() / 1000,
		"data": M{"meeting_id": "TEST", "message": "Webhook test from the kit"},
	})
	signature := meethour.Sign(body, k.webhookSecret())
	failed := kitError(502, "webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.")
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, k.selfURL+"/api/webhooks/meethour", bytes.NewReader(body))
	if err == nil {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json")
		req.Header.Set("X-Signature", signature)
		var res *http.Response
		if res, err = k.http.Do(req); err == nil {
			res.Body.Close()
			if res.StatusCode < 200 || res.StatusCode > 299 {
				return nil, failed
			}
		}
	}
	if err != nil {
		if _, err := k.receiveWebhook(body, signature); err != nil {
			return nil, failed
		}
	}
	events, err := k.events(1)
	if err != nil {
		return nil, err
	}
	if len(events) == 0 {
		return M{"event": nil}, nil
	}
	return M{"event": events[0]}, nil
}
