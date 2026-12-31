require "test_helper"

# Booking rules for every flow (contract › Public endpoints), the waiting room and joining in demo mode.
class BookingTest < KitIntegrationTest
  MONDAY_8AM = Time.utc(2027, 1, 4, 8)

  test "slots every duration from 9 to 17 on weekdays in the kit time zone" do
    travel_to MONDAY_8AM
    r = get_json("/api/kit/slots?date=2027-01-04")
    assert_equal [ "2027-01-04", "UTC" ], [ r["date"], r["timezone"] ]
    assert_equal({ "startsAt" => "2027-01-04T09:00:00.000Z", "available" => true }, r["slots"].first)
    assert_equal "2027-01-04T16:30:00.000Z", r["slots"].last["startsAt"]
    assert_equal 16, r["slots"].size # telehealth: 30 minutes
    assert_equal [], get_json("/api/kit/slots?date=2027-01-09")["slots"] # Saturday
    env("KIT_TIMEZONE" => "Europe/Berlin")
    travel_to MONDAY_8AM - 2.hours
    assert_equal "2027-01-04T08:00:00.000Z", get_json("/api/kit/slots?date=2027-01-04")["slots"].first["startsAt"]
  end

  test "slots are future only and a bad date is refused" do
    travel_to Time.utc(2027, 1, 4, 12, 10)
    assert_equal "2027-01-04T12:30:00.000Z", get_json("/api/kit/slots?date=2027-01-04")["slots"].first["startsAt"]
    [ "2027-02-30", "tomorrow", "" ].each do |bad|
      r = get_json("/api/kit/slots?date=#{bad}")
      assert_equal [ 422, "invalid_date" ], [ response.status, r["error"] ], bad
    end
  end

  test "a slot is booked once and only a free time can be booked" do
    at = first_free_slot
    r = book("startsAt" => at)
    assert_equal "booked", r["booking"]["status"]
    assert_equal [ "slot", at, 0 ], r["session"].values_at("kind", "startsAt", "seatsLeft")
    again = post_json("/api/kit/bookings", { "name" => "Sam", "email" => "sam@example.com", "startsAt" => at })
    assert_equal [ 409, "taken" ], [ response.status, again["error"] ]
    assert_includes get_json("/api/kit/slots?date=#{at[0, 10]}")["slots"], { "startsAt" => at, "available" => false }
    odd = post_json("/api/kit/bookings", { "name" => "Sam", "email" => "sam@example.com", "startsAt" => "#{at[0, 11]}09:07:00.000Z" })
    assert_equal [ 422, "invalid_slot" ], [ response.status, odd["error"] ]
  end

  test "name and email are checked" do
    at = first_free_slot
    [ [ { "email" => "a@example.com" }, "name" ], [ { "name" => "A", "email" => "nope" }, "e-mail" ] ].each do |body, word|
      r = post_json("/api/kit/bookings", body.merge("startsAt" => at))
      assert_equal [ 422, "invalid" ], [ response.status, r["error"] ]
      assert_includes r["message"], word
    end
    post "/api/kit/bookings", params: +"not json", headers: { "Content-Type" => "application/json" }
    assert_equal 422, response.status
  end

  test "only the hash of the guest token is kept" do
    r = book
    assert_operator r["guestToken"].length, :>=, 43
    assert_match(/\A[A-Za-z0-9_-]+\z/, r["guestToken"])
    row = Booking.find(r["booking"]["id"])
    assert_equal Digest::SHA256.hexdigest(r["guestToken"]), row.token_hash
    refute_includes Booking.all.map(&:attributes).to_s, r["guestToken"]
    refute r["booking"].key?("token_hash") || r["booking"].key?("checkout_id") || r["booking"].key?("tokenHash")
  end

  test "free bookings have no amount or currency" do
    b = book["booking"]
    assert_equal [ "none", nil, nil ], b.values_at("paymentStatus", "amount", "currency")
  end

  test "the booking is read with its token only" do
    r = book
    bid = r["booking"]["id"]
    get_json("/api/kit/bookings/#{bid}", headers: { "X-Booking-Token" => "wrong" })
    assert_equal 404, response.status
    get_json("/api/kit/bookings/#{bid}")
    assert_equal 404, response.status
    got = get_json("/api/kit/bookings/#{bid}", headers: token(r))
    assert_equal [ bid, r["session"]["id"] ], [ got["booking"]["id"], got["session"]["id"] ]
  end

  test "group sessions have seats and fill up" do
    use_case "classroom"
    sessions = get_json("/api/kit/sessions")["sessions"]
    assert_equal [ 3, "group" ], [ sessions.size, sessions.first["kind"] ]
    assert_equal sessions.map { |s| s["startsAt"] }.sort, sessions.map { |s| s["startsAt"] }
    host_login
    small = post_json("/api/kit/host/sessions", { "title" => "Small", "startsAt" => KitTime.iso(KitTime.now + 1.hour), "capacity" => 1 })
    assert_equal 201, response.status
    sid = small["session"]["id"]
    book("sessionId" => sid)
    full = post_json("/api/kit/bookings", { "name" => "Sam", "email" => "sam@example.com", "sessionId" => sid })
    assert_equal [ 409, "full" ], [ response.status, full["error"] ]
    post_json("/api/kit/bookings", { "name" => "Sam", "email" => "sam@example.com", "sessionId" => "nope" })
    assert_equal 404, response.status
  end

  test "the host adds classes but not slots" do
    host_login
    post_json("/api/kit/host/sessions", { "title" => "x", "startsAt" => KitTime.iso(KitTime.now + 1.hour) })
    assert_equal 422, response.status
    use_case "webinar"
    post_json("/api/kit/host/sessions", { "title" => "", "startsAt" => "soon" })
    assert_equal 422, response.status
    ok = post_json("/api/kit/host/sessions", { "title" => "Launch", "startsAt" => KitTime.iso(KitTime.now + 1.hour), "durationMin" => 9999 })
    assert_equal [ 201, 480, "webinar" ], [ response.status, ok["session"]["durationMin"], ok["session"]["kind"] ]
  end

  test "queue bookings wait at once and need no email" do
    use_case "support"
    r = post_json("/api/kit/bookings", { "name" => "Sam" })
    assert_equal 201, response.status
    assert_equal [ "waiting", "queue" ], [ r["booking"]["status"], r["session"]["kind"] ]
  end

  test "admit use cases join only after the host lets them in" do
    r = book
    bid = r["booking"]["id"]
    assert_equal "waiting", post_json("/api/kit/bookings/#{bid}/checkin", {}, headers: token(r))["booking"]["status"]
    early = post_json("/api/kit/bookings/#{bid}/join", {}, headers: token(r))
    assert_equal [ 409, "not_admitted" ], [ response.status, early["error"] ]
    host_login
    assert_equal "admitted", post_json("/api/kit/host/bookings/#{bid}/admit")["booking"]["status"]
    joined = post_json("/api/kit/bookings/#{bid}/join", {}, headers: token(r))
    assert_equal 200, response.status
    j = joined["join"]
    assert_equal [ "guest", true, "Jordan Reyes" ], j.values_at("role", "demo", "displayName")
    assert_equal [ "https://api.meethour.io/libs/v2.4.6/external_api.min.js", "https://api.meethour.io" ], j.values_at("scriptUrl", "apiBase")
    assert_equal "https://meethour.io/#{j['meetingId']}?mt=#{j['jwt']}", j["joinUrl"]
    assert j["conference"]["toolbar"].any? && j["conference"].key?("featureFlags")
    assert_equal "joined", get_json("/api/kit/bookings/#{bid}", headers: token(r))["booking"]["status"]
  end

  test "tokens by role in demo mode" do
    use_case "booking" # no admit: guests join at once in demo mode
    r = book
    guest = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    assert_equal false, claims(guest["jwt"])["context"]["user"]["moderator"]
    assert_equal "guest", http.sent("demo/token").json["role"]
    # No host token without the host code.
    post_json("/api/kit/host/sessions/#{r['session']['id']}/join")
    assert_equal 401, response.status
    host_login
    host = post_json("/api/kit/host/sessions/#{r['session']['id']}/join", { "role" => "guest" })["join"]
    assert_equal "host", host["role"]
    assert_equal true, claims(host["jwt"])["context"]["user"]["moderator"]
    assert_equal guest["meetingId"], host["meetingId"] # host and guests share the session's demo meeting
    sent = http.sent("demo/token").json
    assert_equal [ "host", guest["meetingId"] ], sent.values_at("role", "meeting_id")
    assert_equal "true", sent["ui_config"]["applyMeetingSettings"]
    assert_equal host["conference"]["toolbar"], sent["ui_config"]["TOOLBAR_BUTTONS"]
  end

  test "an ended demo meeting is replaced by a new one" do
    use_case "booking"
    r = book
    first = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    http.demo.meetings.clear # the portal forgot it (ended)
    KitSession.update_all(demo_expires_at: KitTime.now + 10.minutes)
    again = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    refute_equal first["meetingId"], again["meetingId"]
  end

  test "demo unavailable when the demo service cannot be reached" do
    use_case "booking"
    http.on("POST", "starter-kits/demo/token", [ 404, nil ])
    r = book
    res = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))
    assert_equal [ 503, "demo_unavailable" ], [ response.status, res["error"] ]
  end

  test "the demo meeting runs on the domain the demo service answers" do
    use_case "booking"
    env("MEETHOUR_CONFERENCE_DOMAIN" => "video.example.com")
    r = book
    j = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))["join"]
    assert_equal "meethour.io", j["domain"]
    assert j["joinUrl"].start_with?("https://meethour.io/")
  end

  test "cancelled and unknown bookings cannot join" do
    r = book
    Booking.update_all(status: "cancelled")
    res = post_json("/api/kit/bookings/#{r['booking']['id']}/join", {}, headers: token(r))
    assert_equal [ 409, "cancelled" ], [ response.status, res["error"] ]
    post_json("/api/kit/bookings/nope/join", {}, headers: token(r))
    assert_equal 404, response.status
  end

  test "demo data is seeded once" do
    use_case "telehealth"
    host_login
    o = get_json("/api/kit/host/overview")
    assert_equal [ "demo", 2, 1 ], [ o["mode"], o["upcoming"].size, o["waiting"].size ]
    assert_equal 2, get_json("/api/kit/host/overview")["upcoming"].size
  end
end
