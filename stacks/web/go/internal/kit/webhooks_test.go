package kit

// Webhook receivers: Meet Hour (X-Signature) and Stripe (Stripe-Signature). Nothing is stored or changed without a
// good signature.

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"starterkit/internal/meethour"
	"starterkit/internal/stripe"
)

func signed(body M, secret string) ([]byte, []string) {
	raw, _ := json.Marshal(body)
	return raw, []string{"X-Signature", meethour.Sign(raw, secret)}
}

func (k *tkit) countEvents() int {
	var n int
	_ = k.db.QueryRow(`SELECT COUNT(*) FROM webhook_events`).Scan(&n)
	return n
}

func TestASignedMeetHourWebhookIsStoredAndJoinMeetingMarksTheSessionLive(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	_, _ = k.db.Exec(`UPDATE sessions SET meeting_id = 'MHR9' WHERE id = ?`, sessionID(r))
	raw, headers := signed(M{"event_type": "join_meeting", "event_id": "ev1", "timestamp": 1, "data": M{"meeting_id": "MHR9", "name": "Jordan"}}, "demo-secret")
	res := c.do("POST", "/api/webhooks/meethour", raw, headers...)
	check(t, res.Status == 200, res.Body)
	eq(t, res.json(), M{"ok": true})
	s, _ := k.session(sessionID(r))
	eq(t, s.Status, "live")
	c.hostLogin("demo")
	event := obj(list(c.get("/api/kit/host/overview").json()["events"])[0])
	check(t, event["id"] == "ev1" && event["type"] == "join_meeting" && event["meetingId"] == "MHR9" && event["verified"] == true, event)
	eq(t, event["data"], M{"meeting_id": "MHR9", "name": "Jordan"})
}

func TestABadOrMissingSignatureIsRefusedAndNothingIsStored(t *testing.T) {
	k := newKit(t)
	c := k.client()
	raw, _ := signed(M{"event_type": "join_meeting"}, "demo-secret")
	for _, headers := range [][]string{{"X-Signature", "bad"}, {}, {"X-Signature", meethour.Sign(raw, "other-secret")}} {
		res := c.do("POST", "/api/webhooks/meethour", raw, headers...)
		check(t, res.Status == 401 && res.json()["error"] == "bad_signature", res.Body)
	}
	eq(t, k.countEvents(), 0)
}

func TestTheSignatureIsCheckedWithTheLiveSecretAndCaseDoesNotMatter(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.env("MEETHOUR_WEBHOOK_SECRET", "whsec_meethour")
	raw, headers := signed(M{"event_type": "exit_meeting", "data": M{"room": "R1"}}, "whsec_meethour")
	headers[1] = strings.ToUpper(headers[1])
	eq(t, c.do("POST", "/api/webhooks/meethour", raw, headers...).Status, 200)
	var meeting string
	_ = k.db.QueryRow(`SELECT meeting_id FROM webhook_events`).Scan(&meeting)
	eq(t, meeting, "R1")
	raw, headers = signed(M{"event_type": "x"}, "demo-secret") // demo-secret no longer counts
	eq(t, c.do("POST", "/api/webhooks/meethour", raw, headers...).Status, 401)
}

func TestASignedBodyThatIsNotJSONIsRefused(t *testing.T) {
	c := newKit(t).client()
	raw := []byte("not json")
	eq(t, c.do("POST", "/api/webhooks/meethour", raw, "X-Signature", meethour.Sign(raw, "demo-secret")).Status, 422)
}

func TestTheHostSendsASignedTestWebhookToTheKit(t *testing.T) {
	c := newKit(t).client()
	c.hostLogin("demo")
	res := c.post("/api/kit/host/webhook-test", nil)
	eq(t, res.Status, 200)
	event := obj(res.json()["event"])
	check(t, event["type"] == "test" && event["verified"] == true && obj(event["data"])["meeting_id"] == "TEST", event)
}

func TestOnlyTheLatest200EventsAreKept(t *testing.T) {
	k := newKit(t)
	c := k.client()
	for i := range 205 {
		raw, headers := signed(M{"event_type": "test", "event_id": fmt.Sprintf("e%d", i)}, "demo-secret")
		c.do("POST", "/api/webhooks/meethour", raw, headers...)
	}
	eq(t, k.countEvents(), 200)
	var last string
	_ = k.db.QueryRow(`SELECT event_id FROM webhook_events ORDER BY seq DESC LIMIT 1`).Scan(&last)
	eq(t, last, "e204")
}

// ---- Stripe --------------------------------------------------------------------------------------------------------

func stripeEvent(bookingID, orderID, paymentStatus string) []byte {
	meta := M{}
	if bookingID != "" {
		meta["booking_id"] = bookingID
	}
	if orderID != "" {
		meta["order_id"] = orderID
	}
	raw, _ := json.Marshal(M{"type": "checkout.session.completed", "data": M{"object": M{"id": "cs_test_1", "payment_status": paymentStatus, "metadata": meta}}})
	return raw
}

func (k *tkit) stripeHeader(raw []byte, secret string, ago int64) []string {
	return []string{"Stripe-Signature", stripe.SignatureHeader(raw, secret, k.nowMs()/1000-ago)}
}

func TestASignedStripeCheckoutMarksTheBookingPaid(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	k.stripeOn()
	r := c.book(nil)
	raw := stripeEvent(bookingID(r), "", "paid")
	res := c.do("POST", "/api/webhooks/stripe", raw, k.stripeHeader(raw, "whsec_kit", 0)...)
	check(t, res.Status == 200, res.Body)
	eq(t, res.json(), M{"received": true})
	eq(t, obj(c.get("/api/kit/bookings/"+bookingID(r), guest(r)...).json()["booking"])["paymentStatus"], "paid")
}

func TestStripeWebhooksWithABadOldOrMissingSignatureChangeNothing(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	k.stripeOn()
	r := c.book(nil)
	raw := stripeEvent(bookingID(r), "", "paid")
	for _, headers := range [][]string{{"Stripe-Signature", "t=1,v1=bad"}, k.stripeHeader(raw, "whsec_other", 0), k.stripeHeader(raw, "whsec_kit", 301), {}} {
		res := c.do("POST", "/api/webhooks/stripe", raw, headers...)
		check(t, res.Status == 400 && res.json()["error"] == "bad_signature", headers, res.Body)
	}
	b, _ := k.booking(bookingID(r))
	eq(t, b.PaymentStatus, "unpaid")
}

func TestStripeWebhooksNeedTheWebhookSecret(t *testing.T) {
	k := newKit(t)
	raw := stripeEvent("b_1", "", "paid")
	eq(t, k.client().do("POST", "/api/webhooks/stripe", raw, k.stripeHeader(raw, "", 0)...).Status, 400)
}

func TestAnUnpaidCheckoutLeavesItUnpaidAndOrdersAreMarkedPaidToo(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("live-shopping")
	k.stripeOn()
	order := c.post("/api/kit/orders", M{"productId": "p_1", "name": "Jordan", "email": "jordan@example.com"}).json()
	oid := str(obj(order["order"])["id"])
	raw := stripeEvent("", oid, "unpaid")
	c.do("POST", "/api/webhooks/stripe", raw, k.stripeHeader(raw, "whsec_kit", 0)...)
	o, _ := k.order(oid)
	eq(t, o.Status, "unpaid")
	raw = stripeEvent("", oid, "paid")
	c.do("POST", "/api/webhooks/stripe", raw, k.stripeHeader(raw, "whsec_kit", 0)...)
	o, _ = k.order(oid)
	check(t, o.Status == "paid" && o.PaidAt.Valid, o)
}

func TestTheStripeSignatureCheck(t *testing.T) {
	raw := []byte(`{"a":1}`)
	at := func(s int64) time.Time { return time.Unix(s, 0) }
	header := stripe.SignatureHeader(raw, "k", 1000)
	check(t, stripe.VerifySignature(raw, header, "k", at(1100)))
	check(t, stripe.VerifySignature(raw, "t=1000,v1=bad,"+strings.Split(header, ",")[1], "k", at(1000)))
	check(t, !stripe.VerifySignature(raw, header, "k", at(1301)))
	check(t, !stripe.VerifySignature(raw, header, "", at(1000)))
	check(t, !stripe.VerifySignature(append(raw, ' '), header, "k", at(1000)))
}
