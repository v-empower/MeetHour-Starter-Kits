require "test_helper"

# The silent observer (contract › Silent observer): quality review only; the ghost toolbar; hidden in live mode,
# visible in demo.
class ObserverTest < KitIntegrationTest
  test "use cases without an observer answer 404" do
    r = book
    host_login
    post_json("/api/kit/host/sessions/#{r['session']['id']}/observe")
    assert_equal 404, response.status
    get "/host/session/#{r['session']['id']}/observe"
    assert_equal 404, response.status
  end

  test "no observer token without the host code" do
    use_case "quality-review"
    r = book
    post_json("/api/kit/host/sessions/#{r['session']['id']}/observe")
    assert_equal 401, response.status
  end

  test "demo: the observer is a visible guest with the ghost toolbar" do
    use_case "quality-review"
    r = book
    host_login
    res = post_json("/api/kit/host/sessions/#{r['session']['id']}/observe", { "name" => "Supervisor" })
    assert_equal 200, response.status
    j = res["join"]
    assert_equal [ "observer", true, "Supervisor (observer)" ], j.values_at("role", "observerVisible", "displayName")
    assert_equal Conference::GHOST_TOOLBAR, j["conference"]["toolbar"]
    assert_equal [ true, true ], j["conference"]["config"].values_at("startWithAudioMuted", "startWithVideoMuted")
    assert_equal [ false, false, false ], j["conference"]["featureFlags"].values_at("invite.enabled", "recording.enabled", "live-streaming.enabled")
    assert_equal false, claims(j["jwt"])["context"]["user"]["moderator"]
    sent = http.sent("demo/token").json
    assert_equal [ "guest", Conference::GHOST_TOOLBAR ], [ sent["role"], sent["ui_config"]["TOOLBAR_BUTTONS"] ]
    # The host still gets the use case's toolbar.
    host = post_json("/api/kit/host/sessions/#{r['session']['id']}/join")["join"]
    refute_equal Conference::GHOST_TOOLBAR, host["conference"]["toolbar"]
    assert_includes host["conference"]["toolbar"], "microphone"
  end

  test "live: the meeting has a ghost owner and the observer is a hidden moderator" do
    code = live
    use_case "quality-review"
    r = book
    schedule = http.sent("/meeting/schedulemeeting").json
    assert_equal 1, schedule["ghost_owner"]
    refute schedule.key?("attend")
    host_login(code)
    j = post_json("/api/kit/host/sessions/#{r['session']['id']}/observe")["join"]
    assert_equal [ "observer", false, false ], j.values_at("role", "observerVisible", "demo")
    sent = http.sent("/getjwt").json
    assert_equal [ "observer", "owner@example.com", "moderator", 1 ], sent.values_at("app_user_id", "app_user_email", "role", "is_host")
    refute sent.key?("contact_id")
    assert_equal [ Conference::GHOST_TOOLBAR, "true" ], sent["ui_config"].values_at("TOOLBAR_BUTTONS", "applyMeetingSettings")
    assert_equal true, claims(j["jwt"])["context"]["user"]["moderator"]
  end

  test "other use cases schedule without a ghost owner" do
    live
    book
    refute http.sent("/meeting/schedulemeeting").json.key?("ghost_owner")
  end

  test "the observe page shows for quality review" do
    use_case "quality-review"
    get "/host/session/s_1/observe"
    assert_equal "observer", page_data["role"]
    assert_includes html, "Observing"
    assert_includes page_data["icons"]["observer"], "feather-eye-off"
  end
end
