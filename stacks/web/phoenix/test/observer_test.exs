defmodule KitTest.ObserverTest do
  @moduledoc "The silent observer (contract › Silent observer): quality review only; the ghost toolbar; hidden in live mode, visible in demo."
  use KitTest.Case, async: false

  @ghost Kit.Conference.ghost_toolbar()

  test "use cases without an observer answer 404" do
    r = book()
    host_login()
    assert post("/api/kit/host/sessions/#{r["session"]["id"]}/observe").status == 404
    assert get("/host/session/#{r["session"]["id"]}/observe").status == 404
  end

  test "no observer token without the host code" do
    use_case("quality-review")
    r = book()
    assert post("/api/kit/host/sessions/#{r["session"]["id"]}/observe").status == 401
  end

  test "demo: the observer is a visible guest with the ghost toolbar" do
    use_case("quality-review")
    r = book()
    host_login()
    res = post("/api/kit/host/sessions/#{r["session"]["id"]}/observe", %{name: "Supervisor"})
    assert res.status == 200
    j = res.json["join"]
    assert j["role"] == "observer" and j["observerVisible"] == true and j["displayName"] == "Supervisor (observer)"
    assert j["conference"]["toolbar"] == @ghost

    assert j["conference"]["config"]["startWithAudioMuted"] == true and
             j["conference"]["config"]["startWithVideoMuted"] == true

    flags = j["conference"]["featureFlags"]

    assert flags["invite.enabled"] == false and flags["recording.enabled"] == false and
             flags["live-streaming.enabled"] == false

    assert claims(j["jwt"])["context"]["user"]["moderator"] == false
    sent = sent("demo/token").json
    assert sent["role"] == "guest" and sent["ui_config"]["TOOLBAR_BUTTONS"] == @ghost
    # The host still gets the use case's toolbar.
    host = post("/api/kit/host/sessions/#{r["session"]["id"]}/join").json["join"]
    assert host["conference"]["toolbar"] != @ghost and "microphone" in host["conference"]["toolbar"]
  end

  test "live: the meeting has a ghost owner and the observer is a hidden moderator" do
    code = live()
    use_case("quality-review")
    r = book()
    schedule = sent("/meeting/schedulemeeting").json
    assert schedule["ghost_owner"] == 1 and not Map.has_key?(schedule, "attend")
    host_login(code)
    j = post("/api/kit/host/sessions/#{r["session"]["id"]}/observe").json["join"]
    assert j["role"] == "observer" and j["observerVisible"] == false and j["demo"] == false
    sent = sent("/getjwt").json
    assert sent["app_user_id"] == "observer" and sent["app_user_email"] == "owner@example.com"
    assert sent["role"] == "moderator" and sent["is_host"] == 1 and not Map.has_key?(sent, "contact_id")
    assert sent["ui_config"]["TOOLBAR_BUTTONS"] == @ghost and sent["ui_config"]["applyMeetingSettings"] == "true"
    assert claims(j["jwt"])["context"]["user"]["moderator"] == true
  end

  test "other use cases schedule without a ghost owner" do
    live()
    book()
    refute Map.has_key?(sent("/meeting/schedulemeeting").json, "ghost_owner")
  end

  test "the observe page shows for quality review" do
    use_case("quality-review")
    html = html("/host/session/s_1/observe")
    assert html =~ ~s("role":"observer") and html =~ "Observing" and html =~ "feather-eye-off"
  end
end
