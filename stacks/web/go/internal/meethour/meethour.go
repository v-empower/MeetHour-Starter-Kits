// Package meethour is the kit server's Meet Hour API v1.2 client: access token, schedule meeting, join tokens
// (Generate JWT) for app users, webinars, contacts, recordings, the demo token and the webhook signature. Plain HTTPS
// with net/http, so every request body is exactly the one in contract/kit-api.md.
//
// API reference: https://portal.meethour.io/docs/api
// SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
package meethour

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// UserAgent is sent with every call.
const UserAgent = "meethour-starter-kit-go/1.1"

// PlanFeatureMissing is Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403).
const PlanFeatureMissing = 1181

// DemoOptions are the Schedule Meeting options demo meetings accept.
var DemoOptions = []string{"ALLOW_GUEST", "ENABLE_LOBBY", "WHITE_BOARD", "LIVEPAD", "ENABLE_BREAKOUT_ROOMS", "DISABLE_SCREEN_SHARING_FOR_GUEST", "MUTE_PARTICIPANTS"}

// Account is the Meet Hour account that owns the meetings (.env: MEETHOUR_CLIENT_ID, MEETHOUR_CLIENT_SECRET,
// MEETHOUR_USERNAME, MEETHOUR_PASSWORD) and the API address (MEETHOUR_API_BASE).
type Account struct {
	APIBase, ClientID, ClientSecret, Username, Password string
}

// Error is a refusal from Meet Hour, or Meet Hour not being reachable. Reason is Meet Hour's code (a number), or
// "unreachable", or the demo service's reason ("unknown_meeting", ...).
type Error struct {
	Message string
	Status  int
	Reason  any
}

func (e *Error) Error() string { return e.Message }

// PlanMissing: the account's plan lacks the feature (Meet Hour code 1181).
func (e *Error) PlanMissing() bool {
	n, err := strconv.Atoi(fmt.Sprint(e.Reason))
	return err == nil && n == PlanFeatureMissing
}

// Client calls Meet Hour. The access token is kept until a minute before it expires.
type Client struct {
	HTTP *http.Client

	mu      sync.Mutex
	key     string
	token   string
	expires time.Time
}

// ForgetToken makes the next call ask for a new access token.
func (c *Client) ForgetToken() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.key, c.token = "", ""
}

func (c *Client) send(ctx context.Context, url string, body any, bearer string) (int, map[string]any, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return 0, nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return 0, nil, &Error{Message: "Meet Hour could not be reached. Check MEETHOUR_API_BASE.", Status: 503, Reason: "unreachable"}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", UserAgent)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return 0, nil, &Error{Message: "Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.", Status: 503, Reason: "unreachable"}
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	var answer map[string]any
	if json.Unmarshal(data, &answer) != nil {
		answer = nil
	}
	return res.StatusCode, answer, nil
}

// post calls the Meet Hour API (with the account's access token unless it is the token request itself); Meet Hour's
// own errors become *Error.
func (c *Client) post(ctx context.Context, a Account, path string, body any, auth bool) (map[string]any, error) {
	bearer := ""
	if auth {
		var err error
		if bearer, err = c.AccessToken(ctx, a); err != nil {
			return nil, err
		}
	}
	status, data, err := c.send(ctx, strings.TrimRight(a.APIBase, "/")+"/"+strings.TrimLeft(path, "/"), body, bearer)
	if err != nil {
		return nil, err
	}
	if data == nil {
		return nil, &Error{Message: fmt.Sprintf("Meet Hour answered HTTP %d without JSON", status), Status: 502}
	}
	if status < 200 || status > 299 || data["success"] == false {
		message, _ := data["message"].(string)
		if message == "" {
			message = fmt.Sprintf("Meet Hour answered HTTP %d", status)
		}
		if status < 400 {
			status = 502
		}
		return nil, &Error{Message: message, Status: status, Reason: data["code"]}
	}
	return data, nil
}

// AccessToken is the OAuth password grant with the account in .env.
func (c *Client) AccessToken(ctx context.Context, a Account) (string, error) {
	key := a.APIBase + "\n" + a.ClientID + "\n" + a.Username
	c.mu.Lock()
	if c.key == key && c.token != "" && time.Now().Before(c.expires) {
		defer c.mu.Unlock()
		return c.token, nil
	}
	c.mu.Unlock()
	data, err := c.post(ctx, a, "oauth/token", map[string]any{
		"grant_type": "password", "client_id": a.ClientID, "client_secret": a.ClientSecret,
		"username": a.Username, "password": a.Password, "scope": "",
	}, false)
	if err != nil {
		return "", err
	}
	token, _ := data["access_token"].(string)
	if token == "" {
		return "", &Error{Message: "No access token in the Meet Hour answer", Status: 502}
	}
	ttl := 3600
	if n, ok := data["expires_in"].(float64); ok && n > 0 {
		ttl = int(n)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.key, c.token, c.expires = key, token, time.Now().Add(time.Duration(max(1, ttl-60))*time.Second)
	return token, nil
}

// ScheduleParts are the date parts Meet Hour's schedule API takes, for a wall-clock time in the kit's time zone.
func ScheduleParts(t time.Time) (date, clock, meridiem string) {
	hour := t.Hour() % 12
	if hour == 0 {
		hour = 12
	}
	meridiem = "AM"
	if t.Hour() >= 12 {
		meridiem = "PM"
	}
	return fmt.Sprintf("%02d-%02d-%04d", t.Day(), int(t.Month()), t.Year()), fmt.Sprintf("%02d:%02d", hour, t.Minute()), meridiem
}

// Meeting is what ScheduleMeeting needs. Start is the wall-clock time in Timezone.
type Meeting struct {
	Title       string
	Start       time.Time
	Timezone    string
	DurationMin int
	Passcode    string
	Options     []string
	// GhostOwner (silent observer use cases): a token issued for the owner's own e-mail joins in Ghost mode.
	GhostOwner bool
}

// ScheduleMeeting schedules a meeting on the account with no attendees (nobody is added to the account's contacts).
func (c *Client) ScheduleMeeting(ctx context.Context, a Account, m Meeting) (meetingID, passcode string, err error) {
	date, clock, meridiem := ScheduleParts(m.Start)
	options := m.Options
	if len(options) == 0 {
		options = []string{"ALLOW_GUEST"}
	}
	body := map[string]any{
		"meeting_name": m.Title, "agenda": m.Title, "passcode": m.Passcode,
		"meeting_date": date, "meeting_time": clock, "meeting_meridiem": meridiem, "timezone": m.Timezone,
		"duration_hr": m.DurationMin / 60, "duration_min": m.DurationMin % 60,
		"options": options, "is_show_portal": 0, "send_calendar_invite": 0,
	}
	if m.GhostOwner {
		body["ghost_owner"] = 1
	}
	data, err := c.post(ctx, a, "api/v1.2/meeting/schedulemeeting", body, true)
	if err != nil {
		return "", "", err
	}
	meeting, _ := data["data"].(map[string]any)
	passcode = text(meeting["passcode"])
	if passcode == "" {
		passcode = m.Passcode
	}
	return text(meeting["meeting_id"]), passcode, nil
}

// Person is an app user: the kit's own id for them, their name and e-mail, and the role the kit server decided.
type Person struct {
	ID, Name, Email string
	Host            bool
}

// JoinToken is Generate JWT for an app user (no Meet Hour contact needed), requested with the meeting owner's access
// token, which is what lets Meet Hour make an app user a moderator. It carries the kit's Conference UI Settings
// (ui_config) and, when the kit uses its own, Config Settings (config).
func (c *Client) JoinToken(ctx context.Context, a Account, meetingID string, p Person, ui, config map[string]any) (string, error) {
	isHost, role := 0, "participant"
	if p.Host {
		isHost, role = 1, "moderator"
	}
	body := map[string]any{
		"meeting_id": meetingID, "app_user_id": p.ID, "app_user_name": p.Name, "app_user_email": p.Email,
		"is_host": isHost, "role": role,
	}
	if len(ui) > 0 {
		body["ui_config"] = ui
	}
	if len(config) > 0 {
		body["config"] = config
	}
	data, err := c.post(ctx, a, "api/v1.2/getjwt", body, true)
	if err != nil {
		return "", err
	}
	return text(data["jwt"]), nil
}

// ObserverToken is the silent observer's token: app user "observer" with the meeting owner's own e-mail
// (MEETHOUR_USERNAME) as moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE
// (the observer is not shown); ui_config carries the read-only ghost toolbar.
func (c *Client) ObserverToken(ctx context.Context, a Account, meetingID, name string, ui, config map[string]any) (string, error) {
	body := map[string]any{
		"meeting_id": meetingID, "app_user_id": "observer", "app_user_name": name, "app_user_email": a.Username,
		"is_host": 1, "role": "moderator", "ui_config": ui,
	}
	if len(config) > 0 {
		body["config"] = config
	}
	data, err := c.post(ctx, a, "api/v1.2/getjwt", body, true)
	if err != nil {
		return "", err
	}
	return text(data["jwt"]), nil
}

// ScheduleWebinar schedules a webinar; start and end are wall-clock times in tz. It answers the webinar's room.
func (c *Client) ScheduleWebinar(ctx context.Context, a Account, title string, start, end time.Time, tz string) (string, error) {
	const layout = "2006-01-02 15:04"
	data, err := c.post(ctx, a, "api/v1.2/webinar/schedule", map[string]any{
		"title": title, "topic": title, "startAt": start.Format(layout), "endAt": end.Format(layout), "timezone": tz,
	}, true)
	if err != nil {
		return "", err
	}
	meeting, _ := data["meeting"].(map[string]any)
	if room := text(data["room"]); room != "" {
		return room, nil
	}
	return text(meeting["meeting_id"]), nil
}

// AddRegistrant registers a person for a webinar (Meet Hour's reminder e-mails).
func (c *Client) AddRegistrant(ctx context.Context, a Account, meetingID, name, email string) error {
	first, last, _ := strings.Cut(name, " ")
	_, err := c.post(ctx, a, "api/v1.2/webinar/registrants/create", map[string]any{
		"meeting_id": meetingID, "first_name": first, "last_name": last, "email": email,
	}, true)
	return err
}

// WebinarToken is a webinar role token: moderator for the host, visitor for everyone else. email may be empty (left out).
func (c *Client) WebinarToken(ctx context.Context, a Account, room string, host bool, name, email, userID string) (string, error) {
	role := "visitor"
	if host {
		role = "moderator"
	}
	body := map[string]any{"room": room, "role": role, "name": name, "user_id": userID}
	if email != "" {
		body["email"] = email
	}
	data, err := c.post(ctx, a, "api/v1.2/webinar/token", body, true)
	if err != nil {
		return "", err
	}
	return text(data["jwt"]), nil
}

// Contact is one of the account's Meet Hour contacts.
type Contact struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

func (c *Client) Contacts(ctx context.Context, a Account) ([]Contact, error) {
	data, err := c.post(ctx, a, "api/v1.2/customer/contacts", map[string]any{"limit": 50, "page": 1}, true)
	if err != nil {
		return nil, err
	}
	out := []Contact{}
	found, _ := data["contacts"].([]any)
	for _, x := range found {
		m, ok := x.(map[string]any)
		if !ok {
			continue
		}
		var names []string
		for _, n := range []any{m["first_name"], m["last_name"]} {
			if s := text(n); s != "" {
				names = append(names, s)
			}
		}
		out = append(out, Contact{ID: text(m["id"]), Name: strings.Join(names, " "), Email: text(m["email"])})
	}
	return out, nil
}

// Recording is one of the account's video recordings.
type Recording struct {
	Name      string `json:"name"`
	Date      string `json:"date"`
	Duration  string `json:"duration"`
	MeetingID string `json:"meetingId"`
}

func (c *Client) Recordings(ctx context.Context, a Account) ([]Recording, error) {
	data, err := c.post(ctx, a, "api/v1.2/customer/videorecordinglist", map[string]any{"limit": 20, "page": 1}, true)
	if err != nil {
		return nil, err
	}
	// The list comes under a key ending in "recordings" (meeting_recordings, ...).
	keys := make([]string, 0, len(data))
	for key := range data {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := []Recording{}
	for _, key := range keys {
		found, ok := data[key].([]any)
		if !ok || !strings.HasSuffix(key, "recordings") {
			continue
		}
		for _, x := range found {
			m, ok := x.(map[string]any)
			if !ok {
				continue
			}
			name := text(m["recording_name"])
			if name == "" {
				name = text(m["name"])
			}
			if name == "" {
				name = "Recording"
			}
			out = append(out, Recording{Name: name, Date: text(m["recording_date"]), Duration: text(m["duration"]), MeetingID: text(m["meeting_id"])})
		}
	}
	return out, nil
}

// DemoRequest asks the portal's demo service (MEETHOUR_DEMO_TOKEN_URL) for a token: role "host" or "guest", and the
// demo meeting to join when one is running for the session.
type DemoRequest struct {
	Role, Name, MeetingID string
	Lobby                 bool
	Options               []string
	UI, Config            map[string]any
}

// DemoToken is the demo service's answer: a token for a short test meeting on Domain.
type DemoToken struct {
	MeetingID, Passcode, JWT, Domain string
	APIKey                           string
	ExpiresAt                        string
}

// DemoToken: demo mode joins a 10-minute test meeting from the Meet Hour portal (no keys needed).
func (c *Client) DemoToken(ctx context.Context, url string, r DemoRequest) (DemoToken, error) {
	body := map[string]any{"role": r.Role, "name": r.Name, "lobby": r.Lobby}
	if r.MeetingID != "" {
		body["meeting_id"] = r.MeetingID
	}
	if r.UI != nil {
		body["ui_config"] = r.UI
	}
	if r.Config != nil {
		body["config"] = r.Config
	}
	options := []string{}
	for _, o := range r.Options {
		if slices.Contains(DemoOptions, o) {
			options = append(options, o)
		}
	}
	body["options"] = options
	status, data, err := c.send(ctx, url, body, "")
	if err != nil {
		return DemoToken{}, err
	}
	if status < 200 || status > 299 || data == nil || data["success"] != true {
		reason, hasReason := data["reason"]
		if !hasReason {
			reason = "failed"
			if status == 404 && data == nil {
				reason = "unavailable"
			}
		}
		// The portal's own words when it gives a reason (demo off, meeting ended); otherwise a plain sentence.
		message, _ := data["message"].(string)
		if !hasReason || message == "" {
			message = "Demo meetings are not available right now."
		}
		code := 503
		if status == 404 && reason == "unknown_meeting" {
			code = 404
		}
		return DemoToken{}, &Error{Message: message, Status: code, Reason: reason}
	}
	return DemoToken{
		MeetingID: text(data["meeting_id"]), Passcode: text(data["passcode"]), JWT: text(data["jwt"]),
		Domain: text(data["domain"]), APIKey: text(data["api_key"]), ExpiresAt: text(data["expires_at"]),
	}, nil
}

// Sign is a webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret.
func Sign(body []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifySignature checks X-Signature in constant time; no secret or no signature never matches.
func VerifySignature(body []byte, signature, secret string) bool {
	signature = strings.ToLower(strings.TrimSpace(signature))
	if signature == "" || secret == "" {
		return false
	}
	return hmac.Equal([]byte(Sign(body, secret)), []byte(signature))
}

// JoinURL is this person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token.
func JoinURL(domain, meetingID, passcode, jwt string) string {
	query := "mt=" + url.QueryEscape(jwt)
	if passcode != "" {
		query = "pcode=" + url.QueryEscape(passcode) + "&" + query
	}
	return "https://" + domain + "/" + url.PathEscape(meetingID) + "?" + query
}

// text is a JSON value as text: strings as they are, numbers without a trailing ".0", nothing for null.
func text(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	}
	return ""
}
