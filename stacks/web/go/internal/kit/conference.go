package kit

import (
	"slices"
	"strings"
)

// How this kit's meetings look and behave, in Meet Hour's own terms:
//   - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
//     Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
//   - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
//     Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
//     account's saved Config Settings for that token. With "account" the account's Config Settings apply.
//   - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
//
// Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
// → the host dashboard's Meeting settings (kept in the store's settings table).

// GhostToolbar is the silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat
// or sharing.
var GhostToolbar = []string{"closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage", "stageview", "tileview", "videoquality"}

// Conference is the effective settings for the next join (GET /api/kit/host/conference › settings).
type Conference struct {
	Toolbar        []string `json:"toolbar"`
	UI             M        `json:"ui"`
	Config         M        `json:"config"`
	MeetingOptions []string `json:"meetingOptions"`
	ThemeColors    bool     `json:"themeColors"`
	ConfigSource   string   `json:"configSource"`
}

// JoinConference is what the SDKs and the mobile apps get with a join.
type JoinConference struct {
	Toolbar      []string        `json:"toolbar"`
	Config       M               `json:"config"`
	FeatureFlags map[string]bool `json:"featureFlags"`
}

// themeUI is the theme's colours as Conference UI Settings.
func (k *Kit) themeUI() M {
	c := obj(k.theme()["colors"])
	out := M{"THEME_STYLE": "solid"}
	if p := str(c["primary"]); hex6.MatchString(p) {
		out["BRAND_WATERMARK_BACKGROUND"], out["ACCENT1_COLOR"] = p, p
	}
	if d := str(c["dark"]); hex6.MatchString(d) {
		out["SECONDARY_COLOR"] = d
	}
	if a := str(c["accent"]); hex6.MatchString(a) {
		out["ACCENT2_COLOR"] = a
	}
	return out
}

func merge(layers ...M) M {
	out := M{}
	for _, l := range layers {
		for key, v := range l {
			out[key] = v
		}
	}
	return out
}

// conference is the effective settings: the layers above, last wins.
func (k *Kit) conference() Conference {
	preset := obj(k.useCase()["conference"])
	own := obj(k.kitConfig()["conference"])
	account := obj(own["account"])
	host := obj(k.setting("conference"))

	themeColors := true
	for _, v := range []any{host["themeColors"], own["themeColors"]} {
		if v != nil {
			themeColors = truthy(v)
			break
		}
	}
	ui := merge(obj(preset["ui"]), M{"APP_NAME": cut(k.appName(), 60)})
	if themeColors {
		ui = merge(ui, k.themeUI())
	}
	if logo := str(k.theme()["logo"]); strings.HasPrefix(logo, "https://") {
		ui["DEFAULT_LOGO_URL"] = logo
	}
	ui = merge(ui, obj(account["ui"]), obj(own["ui"]))

	toolbar := stringList(preset["toolbar"])
	for _, v := range []any{host["toolbar"], obj(own["ui"])["TOOLBAR_BUTTONS"], obj(account["ui"])["TOOLBAR_BUTTONS"]} {
		if l, ok := v.([]any); ok {
			toolbar = stringList(l)
			break
		}
	}
	delete(ui, "TOOLBAR_BUTTONS")

	config := merge(obj(preset["config"]), obj(account["config"]), obj(own["config"]), obj(host["config"]))

	// Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
	// when kit.config.json sets any, else the account's saved Config Settings).
	source := "kit"
	if !k.demo() {
		source = str(host["configSource"])
		if source == "" {
			source = "account"
			if own["config"] != nil || account["config"] != nil {
				source = "kit"
			}
		}
	}
	return Conference{
		Toolbar:        k.knownButtons(toolbar),
		UI:             ui,
		Config:         config,
		MeetingOptions: stringList(preset["meeting_options"]),
		ThemeColors:    themeColors,
		ConfigSource:   source,
	}
}

// forObserver is the settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too).
func forObserver(c Conference) Conference {
	c.Toolbar = slices.Clone(GhostToolbar)
	return c
}

// uiConfig is ui_config for Generate JWT, the observer's token and the demo token. applyMeetingSettings "true": the
// meeting applies the token's settings (TOOLBAR_BUTTONS among them); native apps take their toolbar only from the
// token, and only with it.
func uiConfig(c Conference) M {
	return merge(c.UI, M{"applyMeetingSettings": "true", "TOOLBAR_BUTTONS": c.Toolbar})
}

// configFor is config for Generate JWT, or nil to keep the account's Config Settings.
func configFor(c Conference) M {
	if c.ConfigSource == "kit" && len(c.Config) > 0 {
		return c.Config
	}
	return nil
}

// featureFlags are for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
// raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
// token's ui_config.TOOLBAR_BUTTONS instead).
func featureFlags(c Conference) map[string]bool {
	has := func(b string) bool { return slices.Contains(c.Toolbar, b) }
	return map[string]bool{
		"invite.enabled":         has("invite"),
		"recording.enabled":      has("recording"),
		"live-streaming.enabled": has("livestreaming"),
		"tile-view.enabled":      has("tileview"),
		"video-share.enabled":    has("sharedvideo"),
		"toolbox.enabled":        len(c.Toolbar) > 0,
		"prejoinpage.enabled":    c.Config["prejoinPageEnabled"] != false,
		"welcomepage.enabled":    false,
	}
}

func forJoin(c Conference) JoinConference {
	return JoinConference{Toolbar: c.Toolbar, Config: merge(c.Config), FeatureFlags: featureFlags(c)}
}

// knownButtons keeps only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order.
func (k *Kit) knownButtons(toolbar []string) []string {
	known := map[string]bool{}
	for _, t := range list(obj(k.catalog()["conference"])["toolbar"]) {
		known[str(obj(t)["value"])] = true
	}
	out := []string{}
	for _, v := range toolbar {
		if known[v] {
			out = append(out, v)
		}
	}
	return out
}

// saveHostChoice keeps the host's Meeting settings; unknown buttons, options and values are dropped.
func (k *Kit) saveHostChoice(data M) (Conference, error) {
	clean := M{}
	if l, ok := data["toolbar"].([]any); ok {
		clean["toolbar"] = k.knownButtons(stringList(l))
	}
	if b, ok := data["themeColors"].(bool); ok {
		clean["themeColors"] = b
	}
	if s := str(data["configSource"]); s == "kit" || s == "account" {
		clean["configSource"] = s
	}
	if given, ok := data["config"].(map[string]any); ok {
		config := M{}
		for _, o := range list(obj(k.catalog()["conference"])["configOptions"]) {
			opt := obj(o)
			key := str(opt["key"])
			v, present := given[key]
			if !present {
				continue
			}
			switch opt["kind"] {
			case "bool":
				config[key] = v == true || v == "true"
			case "int":
				lo, hi := 0.0, 100.0
				if n, ok := number(opt["min"]); ok {
					lo = n
				}
				if n, ok := number(opt["max"]); ok {
					hi = n
				}
				n, _ := number(v)
				if _, isBool := v.(bool); isBool {
					n = 0
				}
				config[key] = int(max(lo, min(hi, n)))
			case "enum":
				if _, isBool := v.(bool); !isBool {
					if s := textOf(v); s != "" && slices.Contains(stringList(opt["values"]), s) {
						config[key] = s
					}
				}
			}
		}
		clean["config"] = config
	}
	if err := k.setSetting("conference", clean); err != nil {
		return Conference{}, err
	}
	return k.conference(), nil
}

// resetHostChoice goes back to the use case preset (and kit.config.json).
func (k *Kit) resetHostChoice() (Conference, error) {
	if err := k.forgetSetting("conference"); err != nil {
		return Conference{}, err
	}
	return k.conference(), nil
}
