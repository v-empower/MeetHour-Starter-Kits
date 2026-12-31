defmodule KitTest.ConferenceTest do
  @moduledoc "Meeting look and behaviour (contract › Conference UI Settings + Config Settings): the layers and the host's Meeting settings."
  use KitTest.Case, async: false

  alias Kit.Conference

  test "the use case preset with the theme colours" do
    theme("legal")
    s = Conference.settings()
    preset = Config.use_case()["conference"]
    colors = Config.theme()["colors"]
    assert s["toolbar"] == preset["toolbar"] and s["meetingOptions"] == preset["meeting_options"]
    assert s["ui"]["APP_NAME"] == Config.app_name() and s["ui"]["ACCENT1_COLOR"] == colors["primary"]
    assert s["ui"]["SECONDARY_COLOR"] == colors["dark"] and s["ui"]["ACCENT2_COLOR"] == colors["accent"]
    refute Map.has_key?(s["ui"], "TOOLBAR_BUTTONS")
    assert s["configSource"] == "kit" and s["themeColors"] == true
    ui = Conference.ui_config(s)
    assert ui["applyMeetingSettings"] == "true" and ui["TOOLBAR_BUTTONS"] == preset["toolbar"]
  end

  test "kit.config.json layers over the preset" do
    kit_config(%{
      conference: %{
        account: %{ui: %{TOOLBAR_BUTTONS: ["chat"], DEFAULT_BACKGROUND: "#000000"}, config: %{startAudioMuted: 3}},
        ui: %{DEFAULT_BACKGROUND: "#111111"},
        config: %{customResolution: "1080"},
        themeColors: false
      }
    })

    s = Conference.settings()
    assert s["toolbar"] == ["chat"] and s["ui"]["DEFAULT_BACKGROUND"] == "#111111"
    refute Map.has_key?(s["ui"], "ACCENT1_COLOR")
    assert s["config"]["startAudioMuted"] == 3 and s["config"]["customResolution"] == "1080"
  end

  test "live mode uses the account's Config Settings unless the kit has its own" do
    live()
    assert Conference.settings()["configSource"] == "account" and Conference.config_for() == nil
    kit_config(%{conference: %{config: %{customResolution: "1080"}}})
    assert Conference.settings()["configSource"] == "kit" and Conference.config_for()["customResolution"] == "1080"
  end

  test "the host saves Meeting settings and unknown values are dropped" do
    host_login()
    got = get("/api/kit/host/conference").json
    assert length(got["toolbar"]) > 40 and got["configOptions"] != [] and got["mode"] == "demo"
    assert got["settings"]["toolbar"] == Config.use_case()["conference"]["toolbar"]

    saved =
      post("/api/kit/host/conference", %{
        toolbar: ["microphone", "camera", "nope", 7, "hangup"],
        themeColors: false,
        configSource: "nonsense",
        config: %{prejoinPageEnabled: "true", startAudioMuted: 9999, customResolution: "4320", notAnOption: 1}
      }).json["settings"]

    assert saved["toolbar"] == ["microphone", "camera", "hangup"] and saved["themeColors"] == false
    assert saved["config"]["prejoinPageEnabled"] == true and not Map.has_key?(saved["config"], "notAnOption")
    option = Enum.find(Config.catalog()["conference"]["configOptions"], &(&1["key"] == "startAudioMuted"))
    assert saved["config"]["startAudioMuted"] == (option["max"] || 100)
    assert saved["config"]["customResolution"] == Config.use_case()["conference"]["config"]["customResolution"]
    reset = post("/api/kit/host/conference/reset").json["settings"]
    assert reset["toolbar"] == Config.use_case()["conference"]["toolbar"] and reset["themeColors"] == true
  end

  test "the host's choice reaches every join" do
    use_case("booking")
    host_login()

    post("/api/kit/host/conference", %{
      toolbar: ["microphone", "hangup", "tileview", "invite"],
      config: %{prejoinPageEnabled: false}
    })

    r = book()
    j = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]
    assert j["conference"]["toolbar"] == ["microphone", "hangup", "tileview", "invite"]
    assert j["conference"]["config"]["prejoinPageEnabled"] == false

    assert j["conference"]["featureFlags"] == %{
             "invite.enabled" => true,
             "recording.enabled" => false,
             "live-streaming.enabled" => false,
             "tile-view.enabled" => true,
             "video-share.enabled" => false,
             "toolbox.enabled" => true,
             "prejoinpage.enabled" => false,
             "welcomepage.enabled" => false
           }
  end

  test "white-label turns off Meet Hour branding" do
    use_case("white-label")
    s = Conference.settings()

    assert s["ui"]["SHOW_MEET_HOUR_WATERMARK"] == "false" and s["ui"]["SHOW_POWERED_BY"] == "true" and
             s["ui"]["HIDE_DEEP_LINKING_LOGO"] == "true"

    assert s["config"]["prejoinPageEnabled"] == false and "ENABLE_EMBEED_MEETING" in s["meetingOptions"]
    refute html("/") =~ "Video meetings by"
    use_case("telehealth")
    assert html("/") =~ "Video meetings by"
  end

  test "the brand logo goes into the meeting" do
    theme("my-brand")
    env(KIT_BRAND_NAME: "Acme", KIT_BRAND_LOGO_URL: "https://cdn.example/logo.png")
    ui = Conference.settings()["ui"]
    assert ui["APP_NAME"] == "Acme" and ui["DEFAULT_LOGO_URL"] == "https://cdn.example/logo.png"
  end
end
