// Package stripe is Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back,
// and check the Stripe-Signature of webhooks. The kit uses the kit owner's own Stripe account (STRIPE_SECRET_KEY; test
// keys work); without a key it uses test payments and nothing here is called.
//
// API reference: https://docs.stripe.com/api/checkout/sessions
package stripe

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// API is Stripe's address.
const API = "https://api.stripe.com/v1"

const userAgent = "meethour-starter-kit-go/1.1"

// Tolerance: webhook timestamps older (or newer) than this are refused.
const Tolerance = 300 * time.Second

// Error is a payment error for the kit API: Code "payment_unavailable" (503, Stripe not reachable) or
// "payment_failed" (502, Stripe refused).
type Error struct {
	Status        int
	Code, Message string
}

func (e *Error) Error() string { return e.Message }

// Client calls Stripe with a secret key.
type Client struct {
	HTTP      *http.Client
	SecretKey string
}

func (c *Client) call(ctx context.Context, method, path string, form url.Values) (map[string]any, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var body io.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, API+path, body)
	if err != nil {
		return nil, &Error{503, "payment_unavailable", "Stripe could not be reached. Please try again."}
	}
	req.Header.Set("Authorization", "Bearer "+c.SecretKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", userAgent)
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, &Error{503, "payment_unavailable", "Stripe could not be reached. Please try again."}
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	var data map[string]any
	if json.Unmarshal(raw, &data) != nil {
		data = nil
	}
	if res.StatusCode < 200 || res.StatusCode > 299 || data == nil {
		message := fmt.Sprintf("Stripe answered HTTP %d", res.StatusCode)
		if e, ok := data["error"].(map[string]any); ok {
			if m, ok := e["message"].(string); ok {
				message = m
			}
		}
		return nil, &Error{502, "payment_failed", message}
	}
	return data, nil
}

// Checkout is one line item to pay for.
type Checkout struct {
	Reference   string // the booking or order id (client_reference_id and metadata)
	MetadataKey string // "booking_id" or "order_id"
	Name        string
	UnitAmount  int64 // minor units (cents)
	Currency    string
	Quantity    int
	Email       string // only sent when the person gave one: Stripe refuses an empty one
	ReturnURL   string // success_url and cancel_url
}

// CreateCheckout makes a Checkout Session (POST /v1/checkout/sessions, form-encoded) and answers its id and url.
func (c *Client) CreateCheckout(ctx context.Context, ch Checkout) (id, payURL string, err error) {
	form := url.Values{}
	form.Set("mode", "payment")
	form.Set("line_items[0][price_data][currency]", strings.ToLower(ch.Currency))
	form.Set("line_items[0][price_data][unit_amount]", strconv.FormatInt(ch.UnitAmount, 10))
	form.Set("line_items[0][price_data][product_data][name]", cut(ch.Name, 250))
	form.Set("line_items[0][quantity]", strconv.Itoa(ch.Quantity))
	if ch.Email != "" {
		form.Set("customer_email", ch.Email)
	}
	form.Set("client_reference_id", ch.Reference)
	form.Set("metadata["+ch.MetadataKey+"]", ch.Reference)
	form.Set("success_url", ch.ReturnURL)
	form.Set("cancel_url", ch.ReturnURL)
	data, err := c.call(ctx, http.MethodPost, "/checkout/sessions", form)
	if err != nil {
		return "", "", err
	}
	id, _ = data["id"].(string)
	payURL, _ = data["url"].(string)
	if id == "" || payURL == "" {
		return "", "", &Error{502, "payment_failed", "Stripe did not return a payment page."}
	}
	return id, payURL, nil
}

// CheckoutSession reads a Checkout Session back (payment_status "paid" once the money is taken).
func (c *Client) CheckoutSession(ctx context.Context, id string) (map[string]any, error) {
	return c.call(ctx, http.MethodGet, "/checkout/sessions/"+url.PathEscape(id), nil)
}

// VerifySignature checks Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]". v1 is the hex HMAC-SHA256 of
// "<t>.<raw body>" with the webhook's signing secret, compared in constant time; t must be within Tolerance of now.
// No secret: never valid.
func VerifySignature(body []byte, header, secret string, now time.Time) bool {
	if secret == "" || strings.TrimSpace(header) == "" {
		return false
	}
	var stamp int64 = -1
	var signatures []string
	for _, part := range strings.Split(header, ",") {
		key, value, _ := strings.Cut(strings.TrimSpace(part), "=")
		switch {
		case key == "t" && value != "" && strings.Trim(value, "0123456789") == "":
			stamp, _ = strconv.ParseInt(value, 10, 64)
		case key == "v1" && value != "":
			signatures = append(signatures, strings.ToLower(strings.TrimSpace(value)))
		}
	}
	if stamp < 0 || len(signatures) == 0 {
		return false
	}
	if d := now.Unix() - stamp; d > int64(Tolerance/time.Second) || d < -int64(Tolerance/time.Second) {
		return false
	}
	expected := []byte(sign(body, secret, stamp))
	ok := false
	for _, s := range signatures {
		if hmac.Equal(expected, []byte(s)) { // every signature is compared: no early exit
			ok = true
		}
	}
	return ok
}

// SignatureHeader is the header Stripe would send for a body (tests, and trying the receiver by hand).
func SignatureHeader(body []byte, secret string, stamp int64) string {
	return fmt.Sprintf("t=%d,v1=%s", stamp, sign(body, secret, stamp))
}

func sign(body []byte, secret string, stamp int64) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "%d.", stamp)
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}
