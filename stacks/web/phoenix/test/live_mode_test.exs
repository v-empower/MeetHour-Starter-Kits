defmodule KitTest.LiveModeTest do
  @moduledoc "Live mode: the Meet Hour API v1.2 calls and their bodies (contract › Meet Hour calls), with Meet Hour faked."
  use KitTest.Case, async: false

  alias Kit.{Conference, MeetHour}

  test "booking schedules the meeting and the host joins as an app user moderator" do
    code = live()
    r = book()
    assert r["session"]["hasMeeting"] == true
    s = sent("/meeting/schedulemeeting")

    assert s.url == "https://api.meethour.io/api/v1.2/meeting/schedulemeeting" and
             s.headers["authorization"] == "Bearer at"

    body = s.json
    assert body["options"] == Config.use_case()["conference"]["meeting_options"]
    assert body["meeting_date"] =~ ~r/^\d{2}-\d{2}-\d{4}$/ and body["meeting_time"] =~ ~r/^\d{2}:\d{2}$/
    assert body["meeting_meridiem"] in ["AM", "PM"] and body["timezone"] == "UTC"

    assert {body["duration_hr"], body["duration_min"], body["is_show_portal"], body["send_calendar_invite"]} ==
             {0, 30, 0, 0}

    assert body["meeting_name"] == "Telehealth" and body["passcode"] =~ ~r/^[A-Za-z0-9]{8}$/
    refute Map.has_key?(body, "attend")

    assert sent("/oauth/token").json == %{
             "grant_type" => "password",
             "client_id" => "cid",
             "client_secret" => "secret",
             "username" => "owner@example.com",
             "password" => "pw",
             "scope" => ""
           }

    host_login(code)
    host = post("/api/kit/host/sessions/#{r["session"]["id"]}/join").json["join"]

    assert host["meetingId"] == "MHR1" and host["passcode"] == "pw" and host["apiKey"] == "key" and
             host["demo"] == false

    assert host["joinUrl"] == "https://meethour.io/MHR1?pcode=pw&mt=#{host["jwt"]}"
    assert claims(host["jwt"])["context"]["user"]["moderator"] == true
    jwt = sent("/getjwt").json
    assert jwt["meeting_id"] == "MHR1" and jwt["is_host"] == 1 and jwt["role"] == "moderator"
    assert jwt["app_user_id"] == "host" and jwt["app_user_name"] == Config.use_case()["hostLabel"]
    refute Map.has_key?(jwt, "contact_id")
    assert jwt["ui_config"]["TOOLBAR_BUTTONS"] == Config.use_case()["conference"]["toolbar"]
    assert jwt["ui_config"]["applyMeetingSettings"] == "true"
    # The account's Config Settings apply.
    refute Map.has_key?(jwt, "config")
    # The access token is kept.
    assert FakeHttp.count("/oauth/token") == 1
    overview = get("/api/kit/host/overview").json
    assert overview["mode"] == "live" and Enum.any?(overview["upcoming"], & &1["session"]["hasMeeting"])
  end

  test "guests are participants and cannot ask for more" do
    code = live()
    r = book()
    host_login(code)
    post("/api/kit/host/bookings/#{r["booking"]["id"]}/admit")
    res = post("/api/kit/bookings/#{r["booking"]["id"]}/join", %{role: "host", userId: "host", is_host: 1}, token(r))
    assert res.status == 200
    jwt = sent("/getjwt").json
    assert jwt["is_host"] == 0 and jwt["role"] == "participant"
    assert jwt["app_user_id"] == "guest-#{r["booking"]["id"]}" and jwt["app_user_email"] == "jordan@example.com"
    assert claims(res.json["join"]["jwt"])["context"]["user"]["moderator"] == false
  end

  test "config is sent when the host picks the kit's Config Settings" do
    code = live()
    host_login(code)
    post("/api/kit/host/conference", %{configSource: "kit", config: %{customResolution: "1080"}})
    r = book()
    post("/api/kit/host/bookings/#{r["booking"]["id"]}/admit")
    post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r))
    assert sent("/getjwt").json["config"]["customResolution"] == "1080"
  end

  test "live joins keep to the time window" do
    live()
    # no admit
    use_case("booking")
    at = first_free_slot()
    r = book(startsAt: at)
    start = Clock.ms(at)
    now(start - 11 * 60_000)
    early = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r))

    assert early.status == 409 and
             early.json == %{"error" => "too_early", "message" => "It is too early to join.", "startsAt" => at}

    now(start - 9 * 60_000)
    assert post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).status == 200
    now(start + 31 * 60_000)
    assert post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["error"] == "ended"
  end

  test "webinars schedule, register and use webinar tokens" do
    code = live()
    use_case("webinar")
    host_login(code)
    created = post("/api/kit/host/sessions", %{title: "Launch", startsAt: "2030-03-04T15:00:00Z", durationMin: 90})
    assert created.status == 201 and created.json["session"]["hasMeeting"] == true

    assert sent("/webinar/schedule").json ==
             %{
               "title" => "Launch",
               "topic" => "Launch",
               "startAt" => "2030-03-04 15:00",
               "endAt" => "2030-03-04 16:30",
               "timezone" => "UTC"
             }

    sid = created.json["session"]["id"]
    r = book(sessionId: sid, name: "Priya Nair Rao", email: "priya@example.com")

    assert sent("/webinar/registrants/create").json ==
             %{
               "meeting_id" => "WEB1",
               "first_name" => "Priya",
               "last_name" => "Nair Rao",
               "email" => "priya@example.com"
             }

    now(Clock.ms("2030-03-04T14:55:00Z"))
    guest = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]

    assert sent("/webinar/token").json ==
             %{
               "room" => "WEB1",
               "role" => "visitor",
               "name" => "Priya Nair Rao",
               "email" => "priya@example.com",
               "user_id" => "guest-#{r["booking"]["id"]}"
             }

    assert claims(guest["jwt"])["context"]["user"]["moderator"] == false
    post("/api/kit/host/sessions/#{sid}/join")
    host = sent("/webinar/token").json
    assert host["role"] == "moderator" and host["user_id"] == "host"
    refute Map.has_key?(host, "email")
  end

  test "contacts and recordings come from Meet Hour" do
    code = live()
    host_login(code)

    assert get("/api/kit/host/contacts").json == %{
             "contacts" => [%{"id" => "7", "name" => "Ada Lovelace", "email" => "ada@example.com"}]
           }

    assert get("/api/kit/host/recordings").json == %{
             "recordings" => [
               %{"name" => "Visit", "date" => "2026-12-30", "duration" => "00:30:00", "meetingId" => "MHR1"}
             ]
           }
  end

  test "a missing plan feature answers plan_required" do
    code = live()
    use_case("town-hall")
    FakeHttp.on("POST", "/webinar/schedule", {403, %{success: false, code: 1181, message: "Upgrade your plan"}})
    # Live mode: no sample data.
    assert get("/api/kit/sessions").json["sessions"] == []
    host_login(code)
    res = post("/api/kit/host/sessions", %{title: "All hands", startsAt: "2030-03-04T15:00:00Z"})
    assert res.status == 402

    assert res.json == %{
             "error" => "plan_required",
             "plan" => "webinar",
             "message" => "This needs the Meet Hour Webinar plan."
           }
  end

  test "other Meet Hour errors answer 502, and an unreachable Meet Hour too" do
    live()
    FakeHttp.on("POST", "/meeting/schedulemeeting", {422, %{success: false, message: "Bad date", code: 1001}})
    res = post("/api/kit/bookings", %{name: "J", email: "j@example.com", startsAt: first_free_slot()})
    assert res.status == 502 and res.json == %{"error" => "meethour", "message" => "Bad date", "code" => 1001}
    FakeHttp.off("/meeting/schedulemeeting")
    res = post("/api/kit/bookings", %{name: "J", email: "j@example.com", startsAt: first_free_slot()})
    assert res.status == 502 and res.json["code"] == "unreachable"
  end

  test "the schedule date parts follow the kit's time zone" do
    assert MeetHour.schedule_parts(Clock.ms("2027-01-04T13:05:00Z"), "UTC") ==
             %{meeting_date: "04-01-2027", meeting_time: "01:05", meeting_meridiem: "PM"}

    assert MeetHour.schedule_parts(Clock.ms("2027-01-04T23:30:00Z"), "Asia/Kolkata") ==
             %{meeting_date: "05-01-2027", meeting_time: "05:00", meeting_meridiem: "AM"}

    assert MeetHour.schedule_parts(Clock.ms("2027-01-04T00:15:00Z"), "UTC").meeting_time == "12:15"
  end

  test "the demo note is for demo mode only" do
    assert html("/visit/b_1/waiting") =~ "nothing is scheduled ahead"
    live()
    refute html("/visit/b_1/waiting") =~ "nothing is scheduled ahead"
  end

  test "the conference layers reach the token" do
    code = live()
    kit_config(%{conference: %{ui: %{TOOLBAR_BUTTONS: ["microphone", "hangup"], DISABLE_TOURS: "false"}}})
    assert Conference.settings()["toolbar"] == ["microphone", "hangup"]
    host_login(code)
    r = book()
    post("/api/kit/host/sessions/#{r["session"]["id"]}/join")
    ui = sent("/getjwt").json["ui_config"]
    assert ui["TOOLBAR_BUTTONS"] == ["microphone", "hangup"] and ui["DISABLE_TOURS"] == "false"
  end
end
