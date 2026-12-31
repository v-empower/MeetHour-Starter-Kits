package kit

// Meeting look and behaviour (contract › Conference UI Settings + Config Settings): the layers and the host's Meeting
// settings.

import (
	"slices"
	"strings"
	"testing"
)

func TestTheUseCasePresetWithTheThemeColours(t *testing.T) {
	k := newKit(t)
	k.setTheme("legal")
	s := k.conference()
	preset := obj(k.useCase()["conference"])
	colors := obj(k.theme()["colors"])
	eq(t, s.Toolbar, preset["toolbar"])
	eq(t, s.MeetingOptions, preset["meeting_options"])
	check(t, s.UI["APP_NAME"] == k.appName() && s.UI["ACCENT1_COLOR"] == colors["primary"], s.UI)
	check(t, s.UI["SECONDARY_COLOR"] == colors["dark"] && s.UI["ACCENT2_COLOR"] == colors["accent"], s.UI)
	_, toolbarInUI := s.UI["TOOLBAR_BUTTONS"]
	check(t, !toolbarInUI && s.ConfigSource == "kit" && s.ThemeColors, s)
	ui := uiConfig(s)
	eq(t, ui["applyMeetingSettings"], "true")
	eq(t, ui["TOOLBAR_BUTTONS"], preset["toolbar"])
}

func TestKitConfigLayersOverThePreset(t *testing.T) {
	k := newKit(t)
	k.config(M{"conference": M{
		"account": M{"ui": M{"TOOLBAR_BUTTONS": []any{"chat"}, "DEFAULT_BACKGROUND": "#000000"}, "config": M{"startAudioMuted": 3}},
		"ui":      M{"DEFAULT_BACKGROUND": "#111111"}, "config": M{"customResolution": "1080"}, "themeColors": false,
	}})
	s := k.conference()
	_, accent := s.UI["ACCENT1_COLOR"]
	check(t, slices.Equal(s.Toolbar, []string{"chat"}) && s.UI["DEFAULT_BACKGROUND"] == "#111111" && !accent, s)
	check(t, s.Config["startAudioMuted"] == 3.0 && s.Config["customResolution"] == "1080", s.Config)
}

func TestLiveModeUsesTheAccountsConfigSettingsUnlessTheKitHasItsOwn(t *testing.T) {
	k := newKit(t)
	k.live("letmein")
	check(t, k.conference().ConfigSource == "account" && configFor(k.conference()) == nil)
	k.config(M{"conference": M{"config": M{"customResolution": "1080"}}})
	check(t, k.conference().ConfigSource == "kit" && configFor(k.conference())["customResolution"] == "1080")
}

func TestTheHostSavesMeetingSettingsAndUnknownValuesAreDropped(t *testing.T) {
	k := newKit(t)
	c := k.client()
	c.hostLogin("demo")
	got := c.get("/api/kit/host/conference").json()
	check(t, len(list(got["toolbar"])) > 40 && len(list(got["configOptions"])) > 0 && got["mode"] == "demo", got)
	eq(t, obj(got["settings"])["toolbar"], obj(k.useCase()["conference"])["toolbar"])
	saved := obj(c.post("/api/kit/host/conference", M{
		"toolbar": []any{"microphone", "camera", "nope", 7, "hangup"}, "themeColors": false, "configSource": "nonsense",
		"config": M{"prejoinPageEnabled": "true", "startAudioMuted": 9999, "customResolution": "4320", "notAnOption": 1},
	}).json()["settings"])
	eq(t, saved["toolbar"], []string{"microphone", "camera", "hangup"})
	eq(t, saved["themeColors"], false)
	config := obj(saved["config"])
	_, odd := config["notAnOption"]
	check(t, config["prejoinPageEnabled"] == true && !odd, config)
	maxMuted := 100.0
	for _, o := range list(obj(k.catalog()["conference"])["configOptions"]) {
		if obj(o)["key"] == "startAudioMuted" {
			if n, ok := number(obj(o)["max"]); ok {
				maxMuted = n
			}
		}
	}
	eq(t, config["startAudioMuted"], maxMuted)
	eq(t, config["customResolution"], obj(obj(k.useCase()["conference"])["config"])["customResolution"])
	reset := obj(c.post("/api/kit/host/conference/reset", nil).json()["settings"])
	check(t, reset["themeColors"] == true, reset)
	eq(t, reset["toolbar"], obj(k.useCase()["conference"])["toolbar"])
}

func TestTheHostChoiceReachesEveryJoin(t *testing.T) {
	k := newKit(t)
	k.setUseCase("booking")
	c := k.client()
	c.hostLogin("demo")
	c.post("/api/kit/host/conference", M{"toolbar": []any{"microphone", "hangup", "tileview", "invite"}, "config": M{"prejoinPageEnabled": false}})
	r := c.book(nil)
	j := obj(c.post("/api/kit/bookings/"+bookingID(r)+"/join", nil, guest(r)...).json()["join"])
	conf := obj(j["conference"])
	eq(t, conf["toolbar"], []string{"microphone", "hangup", "tileview", "invite"})
	eq(t, obj(conf["config"])["prejoinPageEnabled"], false)
	eq(t, conf["featureFlags"], M{"invite.enabled": true, "recording.enabled": false, "live-streaming.enabled": false,
		"tile-view.enabled": true, "video-share.enabled": false, "toolbox.enabled": true, "prejoinpage.enabled": false,
		"welcomepage.enabled": false})
}

func TestWhiteLabelTurnsOffMeetHourBranding(t *testing.T) {
	k := newKit(t)
	k.setUseCase("white-label")
	s := k.conference()
	check(t, s.UI["SHOW_MEET_HOUR_WATERMARK"] == "false" && s.UI["SHOW_POWERED_BY"] == "true" && s.UI["HIDE_DEEP_LINKING_LOGO"] == "true", s.UI)
	check(t, s.Config["prejoinPageEnabled"] == false && slices.Contains(s.MeetingOptions, "ENABLE_EMBEED_MEETING"), s)
	c := k.client()
	check(t, !strings.Contains(c.get("/").Body, "Video meetings by"))
	k.setUseCase("telehealth")
	check(t, strings.Contains(c.get("/").Body, "Video meetings by"))
}

func TestTheBrandLogoGoesIntoTheMeeting(t *testing.T) {
	k := newKit(t)
	k.setTheme("my-brand")
	k.env("KIT_BRAND_NAME", "Acme", "KIT_BRAND_LOGO_URL", "https://cdn.example/logo.png")
	ui := k.conference().UI
	check(t, ui["APP_NAME"] == "Acme" && ui["DEFAULT_LOGO_URL"] == "https://cdn.example/logo.png", ui)
}
