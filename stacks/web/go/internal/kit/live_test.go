package kit

// Live mode: the Meet Hour API v1.2 calls and their bodies (contract › Meet Hour calls), with Meet Hour faked.

import (
	"regexp"
	"strings"
	"testing"

	"starterkit/internal/meethour"
)

func TestBookingSchedulesTheMeetingAndTheHostJoinsAsAnAppUserModerator(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	c := k.client()
	r := c.book(nil)
	eq(t, obj(r["session"])["hasMeeting"], true)
	s := k.fake.sent(t, "/meeting/schedulemeeting")
	eq(t, s.URL, "https://api.meethour.io/api/v1.2/meeting/schedulemeeting")
	eq(t, s.Header.Get("Authorization"), "Bearer at")
	body := s.JSON
	eq(t, body["options"], obj(k.useCase()["conference"])["meeting_options"])
	check(t, regexp.MustCompile(`^\d{2}-\d{2}-\d{4}$`).MatchString(str(body["meeting_date"])) && regexp.MustCompile(`^\d{2}:\d{2}$`).MatchString(str(body["meeting_time"])), body)
	check(t, (body["meeting_meridiem"] == "AM" || body["meeting_meridiem"] == "PM") && body["timezone"] == "UTC", body)
	check(t, body["duration_hr"] == 0.0 && body["duration_min"] == 30.0 && body["is_show_portal"] == 0.0 && body["send_calendar_invite"] == 0.0, body)
	check(t, body["meeting_name"] == "Telehealth" && regexp.MustCompile(`^[A-Za-z0-9]{8}$`).MatchString(str(body["passcode"])), body)
	_, attend := body["attend"]
	check(t, !attend)
	eq(t, k.fake.sent(t, "/oauth/token").JSON, M{"grant_type": "password", "client_id": "cid", "client_secret": "secret",
		"username": "owner@example.com", "password": "pw", "scope": ""})

	c.hostLogin(code)
	host := obj(c.post("/api/kit/host/sessions/"+sessionID(r)+"/join", nil).json()["join"])
	check(t, host["meetingId"] == "MHR1" && host["passcode"] == "pw" && host["apiKey"] == "key" && host["demo"] == false, host)
	eq(t, host["joinUrl"], "https://meethour.io/MHR1?pcode=pw&mt="+str(host["jwt"]))
	eq(t, moderator(t, str(host["jwt"])), true)
	jwt := k.fake.sent(t, "/getjwt").JSON
	check(t, jwt["meeting_id"] == "MHR1" && jwt["is_host"] == 1.0 && jwt["role"] == "moderator", jwt)
	_, contact := jwt["contact_id"]
	check(t, jwt["app_user_id"] == "host" && jwt["app_user_name"] == k.useCase()["hostLabel"] && !contact, jwt)
	eq(t, obj(jwt["ui_config"])["TOOLBAR_BUTTONS"], obj(k.useCase()["conference"])["toolbar"])
	eq(t, obj(jwt["ui_config"])["applyMeetingSettings"], "true")
	_, config := jwt["config"]
	check(t, !config, "the account's Config Settings apply")
	eq(t, k.fake.count("/oauth/token"), 1, "the access token is kept")

	overview := c.get("/api/kit/host/overview").json()
	hasMeeting := false
	for _, u := range list(overview["upcoming"]) {
		hasMeeting = hasMeeting || obj(obj(u)["session"])["hasMeeting"] == true
	}
	check(t, overview["mode"] == "live" && hasMeeting, overview)
}

func TestGuestsAreParticipantsAndCannotAskForMore(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	c := k.client()
	r := c.book(nil)
	c.hostLogin(code)
	c.post("/api/kit/host/bookings/"+bookingID(r)+"/admit", nil)
	res := c.post("/api/kit/bookings/"+bookingID(r)+"/join", M{"role": "host", "userId": "host", "is_host": 1}, guest(r)...)
	eq(t, res.Status, 200)
	jwt := k.fake.sent(t, "/getjwt").JSON
	check(t, jwt["is_host"] == 0.0 && jwt["role"] == "participant", jwt)
	check(t, jwt["app_user_id"] == "guest-"+bookingID(r) && jwt["app_user_email"] == "jordan@example.com", jwt)
	eq(t, moderator(t, str(obj(res.json()["join"])["jwt"])), false)
}

func TestConfigIsSentWhenTheHostPicksTheKitsConfigSettings(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	c := k.client()
	c.hostLogin(code)
	c.post("/api/kit/host/conference", M{"configSource": "kit", "config": M{"customResolution": "1080"}})
	r := c.book(nil)
	c.post("/api/kit/host/bookings/"+bookingID(r)+"/admit", nil)
	c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...)
	eq(t, obj(k.fake.sent(t, "/getjwt").JSON["config"])["customResolution"], "1080")
}

func TestLiveJoinsKeepToTheTimeWindow(t *testing.T) {
	k := newKit(t)
	k.live("letmein")
	k.setUseCase("booking") // no admit
	c := k.client()
	at := c.firstFreeSlot()
	r := c.book(M{"startsAt": at})
	start := mustParse(at)
	k.at(start - 11*60_000)
	early := c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...)
	eq(t, early.Status, 409)
	eq(t, early.json(), M{"error": "too_early", "message": "It is too early to join.", "startsAt": at})
	k.at(start - 9*60_000)
	eq(t, c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).Status, 200)
	k.at(start + 31*60_000)
	eq(t, c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["error"], "ended")
}

func TestWebinarsScheduleRegisterAndUseWebinarTokens(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	k.setUseCase("webinar")
	c := k.client()
	c.hostLogin(code)
	created := c.post("/api/kit/host/sessions", M{"title": "Launch", "startsAt": "2030-03-04T15:00:00Z", "durationMin": 90})
	check(t, created.Status == 201 && obj(created.json()["session"])["hasMeeting"] == true, created.Body)
	eq(t, k.fake.sent(t, "/webinar/schedule").JSON, M{"title": "Launch", "topic": "Launch", "startAt": "2030-03-04 15:00", "endAt": "2030-03-04 16:30", "timezone": "UTC"})
	sid := sessionID(created.json())
	r := c.book(M{"sessionId": sid, "name": "Priya Nair Rao", "email": "priya@example.com"})
	eq(t, k.fake.sent(t, "/webinar/registrants/create").JSON, M{"meeting_id": "WEB1", "first_name": "Priya", "last_name": "Nair Rao", "email": "priya@example.com"})
	k.at(mustParse("2030-03-04T14:55:00Z"))
	guest := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	eq(t, k.fake.sent(t, "/webinar/token").JSON, M{"room": "WEB1", "role": "visitor", "name": "Priya Nair Rao", "email": "priya@example.com", "user_id": "guest-" + bookingID(r)})
	eq(t, moderator(t, str(guest["jwt"])), false)
	c.post("/api/kit/host/sessions/"+sid+"/join", nil)
	host := k.fake.sent(t, "/webinar/token").JSON
	_, email := host["email"]
	check(t, host["role"] == "moderator" && host["user_id"] == "host" && !email, host)
}

func TestContactsAndRecordingsComeFromMeetHour(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	c := k.client()
	c.hostLogin(code)
	eq(t, c.get("/api/kit/host/contacts").json(), M{"contacts": []any{M{"id": "7", "name": "Ada Lovelace", "email": "ada@example.com"}}})
	eq(t, c.get("/api/kit/host/recordings").json(), M{"recordings": []any{M{"name": "Visit", "date": "2026-12-30", "duration": "00:30:00", "meetingId": "MHR1"}}})
}

func TestAMissingPlanFeatureAnswersPlanRequired(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	k.setUseCase("town-hall")
	k.fake.on("POST", "/webinar/schedule", 403, M{"success": false, "code": 1181, "message": "Upgrade your plan"})
	c := k.client()
	eq(t, c.get("/api/kit/sessions").json()["sessions"], []any{}, "live mode: no sample data")
	c.hostLogin(code)
	res := c.post("/api/kit/host/sessions", M{"title": "All hands", "startsAt": "2030-03-04T15:00:00Z"})
	eq(t, res.Status, 402)
	eq(t, res.json(), M{"error": "plan_required", "plan": "webinar", "message": "This needs the Meet Hour Webinar plan."})
}

func TestOtherMeetHourErrorsAnswer502AndAnUnreachableMeetHourToo(t *testing.T) {
	k := newKit(t)
	k.live("letmein")
	k.fake.on("POST", "/meeting/schedulemeeting", 422, M{"success": false, "message": "Bad date", "code": 1001})
	c := k.client()
	res := c.post("/api/kit/bookings", M{"name": "J", "email": "j@example.com", "startsAt": c.firstFreeSlot()})
	eq(t, res.Status, 502)
	eq(t, res.json(), M{"error": "meethour", "message": "Bad date", "code": 1001})
	k.fake.drop("/meeting/schedulemeeting")
	res = c.post("/api/kit/bookings", M{"name": "J", "email": "j@example.com", "startsAt": c.firstFreeSlot()})
	check(t, res.Status == 502 && res.json()["code"] == "unreachable", res.Body)
}

func TestTheScheduleDatePartsFollowTheKitTimeZone(t *testing.T) {
	parts := func(at, tz string) []string {
		d, c, m := meethour.ScheduleParts(local(mustParse(at), tz))
		return []string{d, c, m}
	}
	eq(t, parts("2027-01-04T13:05:00Z", "UTC"), []string{"04-01-2027", "01:05", "PM"})
	eq(t, parts("2027-01-04T23:30:00Z", "Asia/Kolkata"), []string{"05-01-2027", "05:00", "AM"})
	eq(t, parts("2027-01-04T00:15:00Z", "UTC")[1], "12:15")
}

func TestTheDemoNoteIsForDemoModeOnly(t *testing.T) {
	k := newKit(t)
	c := k.client()
	check(t, strings.Contains(c.get("/visit/b_1/waiting").Body, "nothing is scheduled ahead"))
	k.live("letmein")
	check(t, !strings.Contains(c.get("/visit/b_1/waiting").Body, "nothing is scheduled ahead"))
}

func TestTheConferenceLayersReachTheToken(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	k.config(M{"conference": M{"ui": M{"TOOLBAR_BUTTONS": []any{"microphone", "hangup"}, "DISABLE_TOURS": "false"}}})
	eq(t, k.conference().Toolbar, []string{"microphone", "hangup"})
	c := k.client()
	c.hostLogin(code)
	r := c.book(nil)
	c.post("/api/kit/host/sessions/"+sessionID(r)+"/join", nil)
	ui := obj(k.fake.sent(t, "/getjwt").JSON["ui_config"])
	eq(t, ui["TOOLBAR_BUTTONS"], []string{"microphone", "hangup"})
	eq(t, ui["DISABLE_TOURS"], "false")
}
