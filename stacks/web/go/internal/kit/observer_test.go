package kit

// The silent observer (contract › Silent observer): quality review only; the ghost toolbar; hidden in live mode,
// visible in demo.

import (
	"slices"
	"strings"
	"testing"
)

func TestUseCasesWithoutAnObserverAnswer404(t *testing.T) {
	c := newKit(t).client()
	r := c.book(nil)
	c.hostLogin("demo")
	eq(t, c.post("/api/kit/host/sessions/"+sessionID(r)+"/observe", nil).Status, 404)
	eq(t, c.get("/host/session/"+sessionID(r)+"/observe").Status, 404)
}

func TestNoObserverTokenWithoutTheHostCode(t *testing.T) {
	k := newKit(t)
	k.setUseCase("quality-review")
	c := k.client()
	r := c.book(nil)
	eq(t, c.post("/api/kit/host/sessions/"+sessionID(r)+"/observe", nil).Status, 401)
}

func TestDemoTheObserverIsAVisibleGuestWithTheGhostToolbar(t *testing.T) {
	k := newKit(t)
	k.setUseCase("quality-review")
	c := k.client()
	r := c.book(nil)
	c.hostLogin("demo")
	res := c.post("/api/kit/host/sessions/"+sessionID(r)+"/observe", M{"name": "Supervisor"})
	eq(t, res.Status, 200)
	j := obj(res.json()["join"])
	check(t, j["role"] == "observer" && j["observerVisible"] == true && j["displayName"] == "Supervisor (observer)", j)
	conf := obj(j["conference"])
	eq(t, conf["toolbar"], GhostToolbar)
	check(t, obj(conf["config"])["startWithAudioMuted"] == true && obj(conf["config"])["startWithVideoMuted"] == true, conf)
	flags := obj(conf["featureFlags"])
	check(t, flags["invite.enabled"] == false && flags["recording.enabled"] == false && flags["live-streaming.enabled"] == false, flags)
	eq(t, moderator(t, str(j["jwt"])), false)
	sent := k.fake.sent(t, "demo/token").JSON
	eq(t, sent["role"], "guest")
	eq(t, obj(sent["ui_config"])["TOOLBAR_BUTTONS"], GhostToolbar)
	// The host still gets the use case's toolbar.
	host := obj(c.post("/api/kit/host/sessions/"+sessionID(r)+"/join", nil).json()["join"])
	toolbar := stringList(obj(host["conference"])["toolbar"])
	check(t, !slices.Equal(toolbar, GhostToolbar) && slices.Contains(toolbar, "microphone"), toolbar)
}

func TestLiveTheMeetingHasAGhostOwnerAndTheObserverIsAHiddenModerator(t *testing.T) {
	k := newKit(t)
	code := k.live("letmein")
	k.setUseCase("quality-review")
	c := k.client()
	r := c.book(nil)
	schedule := k.fake.sent(t, "/meeting/schedulemeeting").JSON
	_, attend := schedule["attend"]
	check(t, schedule["ghost_owner"] == 1.0 && !attend, schedule)
	c.hostLogin(code)
	j := obj(c.post("/api/kit/host/sessions/"+sessionID(r)+"/observe", nil).json()["join"])
	check(t, j["role"] == "observer" && j["observerVisible"] == false && j["demo"] == false, j)
	sent := k.fake.sent(t, "/getjwt").JSON
	_, contact := sent["contact_id"]
	check(t, sent["app_user_id"] == "observer" && sent["app_user_email"] == "owner@example.com", sent)
	check(t, sent["role"] == "moderator" && sent["is_host"] == 1.0 && !contact, sent)
	eq(t, obj(sent["ui_config"])["TOOLBAR_BUTTONS"], GhostToolbar)
	eq(t, obj(sent["ui_config"])["applyMeetingSettings"], "true")
	eq(t, moderator(t, str(j["jwt"])), true)
}

func TestOtherUseCasesScheduleWithoutAGhostOwner(t *testing.T) {
	k := newKit(t)
	k.live("letmein")
	k.client().book(nil)
	_, ghost := k.fake.sent(t, "/meeting/schedulemeeting").JSON["ghost_owner"]
	check(t, !ghost)
}

func TestTheObservePageShowsForQualityReview(t *testing.T) {
	k := newKit(t)
	k.setUseCase("quality-review")
	html := k.client().get("/host/session/s_1/observe").Body
	check(t, strings.Contains(html, `"role":"observer"`) && strings.Contains(html, "<title>Observing · ") && strings.Contains(html, "feather-eye-off"), html)
}
