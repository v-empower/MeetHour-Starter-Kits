require "test_helper"

# Live mode: the Meet Hour API v1.2 calls and their bodies (contract › Meet Hour calls), with Meet Hour faked.
class LiveModeTest < KitIntegrationTest
  test "booking schedules the meeting and the host joins as an app user moderator" do
    code = live
    r = book
    assert_equal true, r["session"]["hasMeeting"]
    s = http.sent("/meeting/schedulemeeting")
    assert_equal "https://api.meethour.io/api/v1.2/meeting/schedulemeeting", s.url
    assert_equal "Bearer at", s.headers["Authorization"]
    body = s.json
    assert_equal KitConfig.use_case["conference"]["meeting_options"], body["options"]
    assert_match(/\A\d{2}-\d{2}-\d{4}\z/, body["meeting_date"])
    assert_match(/\A\d{2}:\d{2}\z/, body["meeting_time"])
    assert_includes %w[AM PM], body["meeting_meridiem"]
    assert_equal "UTC", body["timezone"]
    assert_equal [ 0, 30, 0, 0 ], body.values_at("duration_hr", "duration_min", "is_show_portal", "send_calendar_invite")
    assert_equal "Telehealth", body["meeting_name"]
    assert_match(/\A[A-Za-z0-9]{8}\z/, body["passcode"])
    refute body.key?("attend")
    assert_equal({ "grant_type" => "password", "client_id" => "cid", "client_secret" => "secret", "username" => "owner@example.com",
                   "password" => "pw", "scope" => "" }, http.sent("/oauth/token").json)

    host_login(code)
    host = post_json("/api/kit/host/sessions/#{r['session']['id']}/join")["join"]
    assert_equal [ "MHR1", "pw", "key", false ], host.values_at("meetingId", "passcode", "apiKey", "demo")
    assert_equal "https://meethour.io/MHR1?pcode=pw&mt=#{host['jwt']}", host["joinUrl"]
    assert_equal true, claims(host["jwt"])["context"]["user"]["moderator"]
    jwt = http.sent("/getjwt").json
    assert_equal [ "MHR1", 1, "moderator" ], jwt.values_at("meeting_id", "is_host", "role")
    assert_equal [ "host", KitConfig.use_case["hostLabel"] ], jwt.values_at("app_user_id", "app_user_name")
    refute jwt.key?("contact_id")
    assert_equal KitConfig.use_case["conference"]["toolbar"], jwt["ui_config"]["TOOLBAR_BUTTONS"]
    assert_equal "true", jwt["ui_config"]["applyMeetingSettings"]
    refute jwt.key?("config") # the account's Config Settings apply
    assert_equal 1, http.count("/oauth/token") # the access token is kept

    overview = get_json("/api/kit/host/overview")
    assert_equal "live", overview["mode"]
    assert overview["upcoming"].any? { |u| u["session"]["hasMeeting"] }
  end

  test "guests are participants and cannot ask for more" do
    code = live
    r = book
    host_login(code)
    post_json("/api/kit/host/bookings/#{r['booking']['id']}/admit")
    res = post_json("/api/kit/bookings/#{r['booking']['id']}/join", { "role" => "host", "userId" => "host", "is_host" => 1 }, headers: token(r))
    assert_equal 200, response.status
    jwt = http.sent("/getjwt").json
    assert_equal [ 0, "participant" ], jwt.values_at("is_host", "role")
    assert_equal [ "guest-#{r['booking']['id']}", "jordan@example.com" ], jwt.values_at("app_user_id", "app_user_email")
    assert_equal false, claims(res["join"]["jwt"])["context"]["user"]["moderator"]
  end

  test "config is sent when the host picks the kit's config settings" do
    code = live
    host_login(code)
    post_json("/api/kit/host/conference", { "configSource" => "kit", "config" => { "customResolution" => "1080" } })
    r = book
    post_json("/api/kit/host/bookings/#{r['booking']['id']}/admit")
    post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))
    assert_equal "1080", http.sent("/getjwt").json["config"]["customResolution"]
  end

  test "live joins keep to the time window" do
    live
    use_case "booking" # no admit
    at = first_free_slot
    r = book("startsAt" => at)
    start = KitTime.parse(at)
    travel_to start - 11.minutes
    early = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))
    assert_equal({ "error" => "too_early", "message" => "It is too early to join.", "startsAt" => at }, early)
    assert_equal 409, response.status
    travel_to start - 9.minutes
    post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))
    assert_equal 200, response.status
    travel_to start + 31.minutes
    assert_equal "ended", post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["error"]
  end

  test "webinars schedule, register and use webinar tokens" do
    code = live
    use_case "webinar"
    host_login(code)
    created = post_json("/api/kit/host/sessions", { "title" => "Launch", "startsAt" => "2030-03-04T15:00:00Z", "durationMin" => 90 })
    assert_equal [ 201, true ], [ response.status, created["session"]["hasMeeting"] ]
    assert_equal({ "title" => "Launch", "topic" => "Launch", "startAt" => "2030-03-04 15:00", "endAt" => "2030-03-04 16:30", "timezone" => "UTC" },
                 http.sent("/webinar/schedule").json)
    sid = created["session"]["id"]
    r = book("sessionId" => sid, "name" => "Priya Nair Rao", "email" => "priya@example.com")
    assert_equal({ "meeting_id" => "WEB1", "first_name" => "Priya", "last_name" => "Nair Rao", "email" => "priya@example.com" },
                 http.sent("/webinar/registrants/create").json)
    travel_to Time.utc(2030, 3, 4, 14, 55)
    guest = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    assert_equal({ "room" => "WEB1", "role" => "visitor", "name" => "Priya Nair Rao", "email" => "priya@example.com",
                   "user_id" => "guest-#{r['booking']['id']}" }, http.sent("/webinar/token").json)
    assert_equal false, claims(guest["jwt"])["context"]["user"]["moderator"]
    host_login(code) # four years on: the sign-in cookie of 2026 has expired
    post_json("/api/kit/host/sessions/#{sid}/join")
    host = http.sent("/webinar/token").json
    assert_equal [ "moderator", "host" ], host.values_at("role", "user_id")
    refute host.key?("email")
  end

  test "contacts and recordings come from Meet Hour" do
    code = live
    host_login(code)
    assert_equal({ "contacts" => [ { "id" => "7", "name" => "Ada Lovelace", "email" => "ada@example.com" } ] }, get_json("/api/kit/host/contacts"))
    assert_equal({ "recordings" => [ { "name" => "Visit", "date" => "2026-12-30", "duration" => "00:30:00", "meetingId" => "MHR1" } ] },
                 get_json("/api/kit/host/recordings"))
  end

  test "a missing plan feature answers plan_required" do
    live
    use_case "town-hall"
    http.on("POST", "/webinar/schedule", [ 403, { "success" => false, "code" => 1181, "message" => "Upgrade your plan" } ])
    assert_equal [], get_json("/api/kit/sessions")["sessions"] # live mode: no sample data
    host_login("letmein")
    res = post_json("/api/kit/host/sessions", { "title" => "All hands", "startsAt" => "2030-03-04T15:00:00Z" })
    assert_equal 402, response.status
    assert_equal({ "error" => "plan_required", "plan" => "webinar", "message" => "This needs the Meet Hour Webinar plan." }, res)
  end

  test "other Meet Hour errors answer 502 and an unreachable Meet Hour too" do
    live
    http.on("POST", "/meeting/schedulemeeting", [ 422, { "success" => false, "message" => "Bad date", "code" => 1001 } ])
    res = post_json("/api/kit/bookings", { "name" => "J", "email" => "j@example.com", "startsAt" => first_free_slot })
    assert_equal [ 502, { "error" => "meethour", "message" => "Bad date", "code" => 1001 } ], [ response.status, res ]
    http.routes.reject! { |r| r[1].include?("/meeting/schedulemeeting") }
    res = post_json("/api/kit/bookings", { "name" => "J", "email" => "j@example.com", "startsAt" => first_free_slot })
    assert_equal [ 502, "unreachable" ], [ response.status, res["code"] ]
  end

  test "the schedule date parts follow the kit time zone" do
    assert_equal({ "meeting_date" => "04-01-2027", "meeting_time" => "01:05", "meeting_meridiem" => "PM" },
                 MeetHour.schedule_parts(Time.utc(2027, 1, 4, 13, 5), "UTC"))
    assert_equal({ "meeting_date" => "05-01-2027", "meeting_time" => "05:00", "meeting_meridiem" => "AM" },
                 MeetHour.schedule_parts(Time.utc(2027, 1, 4, 23, 30), "Asia/Kolkata"))
    assert_equal "12:15", MeetHour.schedule_parts(Time.utc(2027, 1, 4, 0, 15), "UTC")["meeting_time"]
  end

  test "the demo note is for demo mode only" do
    get "/visit/b_1/waiting"
    assert_includes html, "nothing is scheduled ahead"
    live
    get "/visit/b_1/waiting"
    refute_includes html, "nothing is scheduled ahead"
  end

  test "the conference layers reach the token" do
    code = live
    kit_config("conference" => { "ui" => { "TOOLBAR_BUTTONS" => %w[microphone hangup], "DISABLE_TOURS" => "false" } })
    assert_equal %w[microphone hangup], Conference.settings["toolbar"]
    host_login(code)
    r = book
    post_json("/api/kit/host/sessions/#{r['session']['id']}/join")
    ui = http.sent("/getjwt").json["ui_config"]
    assert_equal [ %w[microphone hangup], "false" ], ui.values_at("TOOLBAR_BUTTONS", "DISABLE_TOURS")
  end
end
