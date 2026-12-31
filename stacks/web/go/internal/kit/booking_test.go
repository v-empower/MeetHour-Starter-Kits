package kit

// Booking rules for every flow (contract › Public endpoints), the waiting room and joining in demo mode.

import (
	"regexp"
	"strings"
	"testing"
)

var monday8am = mustParse("2027-01-04T08:00:00Z")

func TestSlotsEveryDurationFrom9To17OnWeekdaysInTheKitTimeZone(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.at(monday8am)
	r := c.get("/api/kit/slots?date=2027-01-04").json()
	eq(t, r["date"], "2027-01-04")
	eq(t, r["timezone"], "UTC")
	slots := list(r["slots"])
	eq(t, slots[0], M{"startsAt": "2027-01-04T09:00:00.000Z", "available": true})
	eq(t, obj(slots[len(slots)-1])["startsAt"], "2027-01-04T16:30:00.000Z")
	eq(t, len(slots), 16) // telehealth: 30 minutes
	eq(t, c.get("/api/kit/slots?date=2027-01-09").json()["slots"], []any{}, "Saturday")
	k.env("KIT_TIMEZONE", "Europe/Berlin")
	k.at(monday8am - 2*3_600_000)
	eq(t, obj(list(c.get("/api/kit/slots?date=2027-01-04").json()["slots"])[0])["startsAt"], "2027-01-04T08:00:00.000Z")
}

func TestSlotsAreFutureOnlyAndABadDateIsRefused(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.at(mustParse("2027-01-04T12:10:00Z"))
	eq(t, obj(list(c.get("/api/kit/slots?date=2027-01-04").json()["slots"])[0])["startsAt"], "2027-01-04T12:30:00.000Z")
	for _, bad := range []string{"2027-02-30", "tomorrow", ""} {
		r := c.get("/api/kit/slots?date=" + bad)
		check(t, r.Status == 422 && r.json()["error"] == "invalid_date", bad)
	}
}

func TestASlotIsBookedOnceAndOnlyAFreeTimeCanBeBooked(t *testing.T) {
	k := newKit(t)
	c := k.client()
	at := c.firstFreeSlot()
	r := c.book(M{"startsAt": at})
	eq(t, obj(r["booking"])["status"], "booked")
	s := obj(r["session"])
	check(t, s["kind"] == "slot" && s["startsAt"] == at && s["seatsLeft"] == 0.0, s)
	again := c.post("/api/kit/bookings", M{"name": "Sam", "email": "sam@example.com", "startsAt": at})
	check(t, again.Status == 409 && again.json()["error"] == "taken", again.Body)
	found := false
	for _, slot := range list(c.get("/api/kit/slots?date=" + at[:10]).json()["slots"]) {
		found = found || (obj(slot)["startsAt"] == at && obj(slot)["available"] == false)
	}
	check(t, found, "the slot shows as taken")
	odd := c.post("/api/kit/bookings", M{"name": "Sam", "email": "sam@example.com", "startsAt": at[:11] + "09:07:00.000Z"})
	check(t, odd.Status == 422 && odd.json()["error"] == "invalid_slot", odd.Body)
}

func TestNameAndEmailAreChecked(t *testing.T) {
	k := newKit(t)
	c := k.client()
	at := c.firstFreeSlot()
	for _, tc := range []struct {
		body    M
		message string
	}{{M{"email": "a@example.com"}, "name"}, {M{"name": "A", "email": "nope"}, "e-mail"}} {
		tc.body["startsAt"] = at
		r := c.post("/api/kit/bookings", tc.body)
		check(t, r.Status == 422 && r.json()["error"] == "invalid" && strings.Contains(str(r.json()["message"]), tc.message), r.Body)
	}
	eq(t, c.do("POST", "/api/kit/bookings", "not json").Status, 422)
}

func TestOnlyTheHashOfTheGuestTokenIsKept(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	tok := str(r["guestToken"])
	check(t, len(tok) >= 43 && regexp.MustCompile(`^[A-Za-z0-9_-]+$`).MatchString(tok), tok)
	b, _ := k.booking(bookingID(r))
	eq(t, b.TokenHash, sha256Hex(tok))
	var n int
	_ = k.db.QueryRow(`SELECT COUNT(*) FROM bookings WHERE token_hash = ? OR id = ? OR name = ?`, tok, tok, tok).Scan(&n)
	eq(t, n, 0)
	_, hasHash := obj(r["booking"])["token_hash"]
	_, hasCheckout := obj(r["booking"])["checkout_id"]
	check(t, !hasHash && !hasCheckout)
}

func TestFreeBookingsHaveNoAmountOrCurrency(t *testing.T) {
	k := newKit(t)
	b := obj(k.client().book(nil)["booking"])
	check(t, b["paymentStatus"] == "none" && b["amount"] == nil && b["currency"] == nil, b)
}

func TestTheBookingIsReadWithItsTokenOnly(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	bid := bookingID(r)
	eq(t, c.get("/api/kit/bookings/"+bid, "X-Booking-Token", "wrong").Status, 404)
	eq(t, c.get("/api/kit/bookings/"+bid).Status, 404)
	got := c.get("/api/kit/bookings/"+bid, guest(r)...).json()
	check(t, bookingID(got) == bid && sessionID(got) == sessionID(r), got)
}

func TestGroupSessionsHaveSeatsAndFillUp(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("classroom")
	sessions := list(c.get("/api/kit/sessions").json()["sessions"])
	check(t, len(sessions) == 3 && obj(sessions[0])["kind"] == "group", sessions)
	check(t, str(obj(sessions[0])["startsAt"]) <= str(obj(sessions[1])["startsAt"]) && str(obj(sessions[1])["startsAt"]) <= str(obj(sessions[2])["startsAt"]))
	c.hostLogin("demo")
	small := c.post("/api/kit/host/sessions", M{"title": "Small", "startsAt": iso(k.nowMs() + 3_600_000), "capacity": 1})
	eq(t, small.Status, 201)
	sid := sessionID(small.json())
	c.book(M{"sessionId": sid})
	full := c.post("/api/kit/bookings", M{"name": "Sam", "email": "sam@example.com", "sessionId": sid})
	check(t, full.Status == 409 && full.json()["error"] == "full", full.Body)
	eq(t, c.post("/api/kit/bookings", M{"name": "Sam", "email": "sam@example.com", "sessionId": "nope"}).Status, 404)
}

func TestTheHostAddsClassesButNotSlots(t *testing.T) {
	k := newKit(t)
	c := k.client()
	c.hostLogin("demo")
	eq(t, c.post("/api/kit/host/sessions", M{"title": "x", "startsAt": iso(k.nowMs() + 3_600_000)}).Status, 422)
	k.setUseCase("webinar")
	eq(t, c.post("/api/kit/host/sessions", M{"title": "", "startsAt": "soon"}).Status, 422)
	ok := c.post("/api/kit/host/sessions", M{"title": "Launch", "startsAt": iso(k.nowMs() + 3_600_000), "durationMin": 9999})
	eq(t, ok.Status, 201)
	s := obj(ok.json()["session"])
	check(t, s["durationMin"] == 480.0 && s["kind"] == "webinar", s)
}

func TestQueueBookingsWaitAtOnceAndNeedNoEmail(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("support")
	r := c.post("/api/kit/bookings", M{"name": "Sam"})
	eq(t, r.Status, 201)
	check(t, obj(r.json()["booking"])["status"] == "waiting" && obj(r.json()["session"])["kind"] == "queue", r.Body)
}

func TestAdmitUseCasesJoinOnlyAfterTheHostLetsThemIn(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	bid := bookingID(r)
	eq(t, obj(c.post("/api/kit/bookings/"+bid+"/checkin", nil, guest(r)...).json()["booking"])["status"], "waiting")
	early := c.post("/api/kit/bookings/"+bid+"/join", nil, guest(r)...)
	check(t, early.Status == 409 && early.json()["error"] == "not_admitted", early.Body)
	c.hostLogin("demo")
	eq(t, obj(c.post("/api/kit/host/bookings/"+bid+"/admit", nil).json()["booking"])["status"], "admitted")
	joined := c.post("/api/kit/bookings/"+bid+"/join", nil, guest(r)...)
	eq(t, joined.Status, 200)
	j := obj(joined.json()["join"])
	check(t, j["role"] == "guest" && j["demo"] == true && j["displayName"] == "Jordan Reyes", j)
	eq(t, j["scriptUrl"], "https://api.meethour.io/libs/v2.4.6/external_api.min.js")
	eq(t, j["apiBase"], "https://api.meethour.io")
	eq(t, j["joinUrl"], "https://meethour.io/"+str(j["meetingId"])+"?mt="+str(j["jwt"]))
	conf := obj(j["conference"])
	check(t, len(list(conf["toolbar"])) > 0 && conf["featureFlags"] != nil, conf)
	eq(t, obj(c.get("/api/kit/bookings/"+bid, guest(r)...).json()["booking"])["status"], "joined")
}

func TestTokensByRoleInDemoMode(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("booking") // no admit: guests join at once in demo mode
	r := c.book(nil)
	guest := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	eq(t, moderator(t, str(guest["jwt"])), false)
	eq(t, k.fake.sent(t, "demo/token").JSON["role"], "guest")
	// No host token without the host code.
	eq(t, c.post("/api/kit/host/sessions/"+sessionID(r)+"/join", nil).Status, 401)
	c.hostLogin("demo")
	host := obj(c.post("/api/kit/host/sessions/"+sessionID(r)+"/join", M{"role": "guest"}).json()["join"])
	check(t, host["role"] == "host" && moderator(t, str(host["jwt"])) == true, host)
	eq(t, host["meetingId"], guest["meetingId"], "host and guests share the session's demo meeting")
	sent := k.fake.sent(t, "demo/token").JSON
	check(t, sent["role"] == "host" && sent["meeting_id"] == guest["meetingId"], sent)
	eq(t, obj(sent["ui_config"])["applyMeetingSettings"], "true")
	eq(t, obj(sent["ui_config"])["TOOLBAR_BUTTONS"], obj(host["conference"])["toolbar"])
}

func TestAnEndedDemoMeetingIsReplacedByANewOne(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("booking")
	r := c.book(nil)
	first := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	k.fake.demo.mu.Lock()
	k.fake.demo.meetings = map[string]int64{} // the portal forgot it (ended)
	k.fake.demo.mu.Unlock()
	_, _ = k.db.Exec(`UPDATE sessions SET demo_expires_at = ?`, iso(k.nowMs()+600_000))
	again := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	check(t, again["meetingId"] != nil && again["meetingId"] != first["meetingId"], again)
}

func TestDemoUnavailableWhenTheDemoServiceCannotBeReached(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("booking")
	k.fake.on("POST", "starter-kits/demo/token", 404, nil)
	r := c.book(nil)
	res := c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...)
	check(t, res.Status == 503 && res.json()["error"] == "demo_unavailable", res.Body)
}

func TestTheDemoMeetingRunsOnTheDomainTheDemoServiceAnswers(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("booking")
	k.env("MEETHOUR_CONFERENCE_DOMAIN", "video.example.com")
	r := c.book(nil)
	j := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	check(t, j["domain"] == "meethour.io" && strings.HasPrefix(str(j["joinUrl"]), "https://meethour.io/"), j)
}

func TestCancelledAndUnknownBookingsCannotJoin(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	_, _ = k.db.Exec(`UPDATE bookings SET status = 'cancelled'`)
	res := c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...)
	check(t, res.Status == 409 && res.json()["error"] == "cancelled", res.Body)
	eq(t, c.post("/api/kit/bookings/nope/join", nil, guest(r)...).Status, 404)
}

func TestDemoDataIsSeededOnce(t *testing.T) {
	k := newKit(t)
	c := k.client()
	c.hostLogin("demo")
	o := c.get("/api/kit/host/overview").json()
	check(t, o["mode"] == "demo" && len(list(o["upcoming"])) == 2 && len(list(o["waiting"])) == 1, o)
	eq(t, len(list(c.get("/api/kit/host/overview").json()["upcoming"])), 2)
}
