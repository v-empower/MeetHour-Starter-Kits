require "test_helper"

# Meeting look and behaviour (contract › Conference UI Settings + Config Settings): the layers and the host's Meeting
# settings.
class ConferenceTest < KitIntegrationTest
  test "the use case preset with the theme colours" do
    theme "legal"
    s = Conference.settings
    preset = KitConfig.use_case["conference"]
    colors = KitConfig.theme["colors"]
    assert_equal [ preset["toolbar"], preset["meeting_options"] ], s.values_at("toolbar", "meetingOptions")
    assert_equal [ KitConfig.app_name, colors["primary"] ], s["ui"].values_at("APP_NAME", "ACCENT1_COLOR")
    assert_equal [ colors["dark"], colors["accent"] ], s["ui"].values_at("SECONDARY_COLOR", "ACCENT2_COLOR")
    refute s["ui"].key?("TOOLBAR_BUTTONS")
    assert_equal [ "kit", true ], s.values_at("configSource", "themeColors")
    ui = Conference.ui_config(s)
    assert_equal [ "true", preset["toolbar"] ], ui.values_at("applyMeetingSettings", "TOOLBAR_BUTTONS")
  end

  test "kit.config.json layers over the preset" do
    kit_config("conference" => { "account" => { "ui" => { "TOOLBAR_BUTTONS" => [ "chat" ], "DEFAULT_BACKGROUND" => "#000000" }, "config" => { "startAudioMuted" => 3 } },
                                 "ui" => { "DEFAULT_BACKGROUND" => "#111111" }, "config" => { "customResolution" => "1080" }, "themeColors" => false })
    s = Conference.settings
    assert_equal [ "chat" ], s["toolbar"]
    assert_equal "#111111", s["ui"]["DEFAULT_BACKGROUND"]
    refute s["ui"].key?("ACCENT1_COLOR")
    assert_equal [ 3, "1080" ], s["config"].values_at("startAudioMuted", "customResolution")
  end

  test "live mode uses the account's config settings unless the kit has its own" do
    live
    assert_equal "account", Conference.settings["configSource"]
    assert_nil Conference.config_for
    kit_config("conference" => { "config" => { "customResolution" => "1080" } })
    assert_equal "kit", Conference.settings["configSource"]
    assert_equal "1080", Conference.config_for["customResolution"]
  end

  test "the host saves meeting settings and unknown values are dropped" do
    host_login
    got = get_json("/api/kit/host/conference")
    assert_operator got["toolbar"].size, :>, 40
    assert got["configOptions"].any?
    assert_equal "demo", got["mode"]
    assert_equal KitConfig.use_case["conference"]["toolbar"], got["settings"]["toolbar"]
    saved = post_json("/api/kit/host/conference", {
      "toolbar" => [ "microphone", "camera", "nope", 7, "hangup" ], "themeColors" => false, "configSource" => "nonsense",
      "config" => { "prejoinPageEnabled" => "true", "startAudioMuted" => 9999, "customResolution" => "4320", "notAnOption" => 1 }
    })["settings"]
    assert_equal [ [ "microphone", "camera", "hangup" ], false ], saved.values_at("toolbar", "themeColors")
    assert_equal true, saved["config"]["prejoinPageEnabled"]
    refute saved["config"].key?("notAnOption")
    option = KitConfig.catalog["conference"]["configOptions"].find { |o| o["key"] == "startAudioMuted" }
    assert_equal option.fetch("max", 100), saved["config"]["startAudioMuted"]
    assert_equal KitConfig.use_case["conference"]["config"]["customResolution"], saved["config"]["customResolution"]
    reset = post_json("/api/kit/host/conference/reset")["settings"]
    assert_equal [ KitConfig.use_case["conference"]["toolbar"], true ], reset.values_at("toolbar", "themeColors")
  end

  test "the host choice reaches every join" do
    use_case "booking"
    host_login
    post_json("/api/kit/host/conference", { "toolbar" => %w[microphone hangup tileview invite], "config" => { "prejoinPageEnabled" => false } })
    r = book
    j = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    assert_equal %w[microphone hangup tileview invite], j["conference"]["toolbar"]
    assert_equal false, j["conference"]["config"]["prejoinPageEnabled"]
    assert_equal({ "invite.enabled" => true, "recording.enabled" => false, "live-streaming.enabled" => false, "tile-view.enabled" => true,
                   "video-share.enabled" => false, "toolbox.enabled" => true, "prejoinpage.enabled" => false, "welcomepage.enabled" => false },
                 j["conference"]["featureFlags"])
  end

  test "white-label turns off Meet Hour branding" do
    use_case "white-label"
    s = Conference.settings
    assert_equal [ "false", "true", "true" ], s["ui"].values_at("SHOW_MEET_HOUR_WATERMARK", "SHOW_POWERED_BY", "HIDE_DEEP_LINKING_LOGO")
    assert_equal false, s["config"]["prejoinPageEnabled"]
    assert_includes s["meetingOptions"], "ENABLE_EMBEED_MEETING"
    get "/"
    refute_includes html, "Video meetings by"
    use_case "telehealth"
    get "/"
    assert_includes html, "Video meetings by"
  end

  test "the brand logo goes into the meeting" do
    theme "my-brand"
    env("KIT_BRAND_NAME" => "Acme", "KIT_BRAND_LOGO_URL" => "https://cdn.example/logo.png")
    ui = Conference.settings["ui"]
    assert_equal [ "Acme", "https://cdn.example/logo.png" ], ui.values_at("APP_NAME", "DEFAULT_LOGO_URL")
  end
end
