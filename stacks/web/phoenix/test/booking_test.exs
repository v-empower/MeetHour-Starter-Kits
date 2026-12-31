defmodule KitTest.BookingTest do
  @moduledoc "Booking rules for every flow (contract › Public endpoints), the waiting room and joining in demo mode."
  use KitTest.Case, async: false

  @monday_8am Kit.Clock.parse("2027-01-04T08:00:00Z")

  test "slots: every duration from 9 to 17 on weekdays, in the kit's time zone" do
    now(@monday_8am)
    r = get("/api/kit/slots?date=2027-01-04").json
    assert r["date"] == "2027-01-04" and r["timezone"] == "UTC"
    assert hd(r["slots"]) == %{"startsAt" => "2027-01-04T09:00:00.000Z", "available" => true}
    assert List.last(r["slots"])["startsAt"] == "2027-01-04T16:30:00.000Z"
    # telehealth: 30 minutes
    assert length(r["slots"]) == 16
    # Saturday
    assert get("/api/kit/slots?date=2027-01-09").json["slots"] == []
    env(KIT_TIMEZONE: "Europe/Berlin")
    now(@monday_8am - 2 * 3_600_000)
    assert hd(get("/api/kit/slots?date=2027-01-04").json["slots"])["startsAt"] == "2027-01-04T08:00:00.000Z"
  end

  test "slots are future only and a bad date is refused" do
    now(Clock.parse("2027-01-04T12:10:00Z"))
    assert hd(get("/api/kit/slots?date=2027-01-04").json["slots"])["startsAt"] == "2027-01-04T12:30:00.000Z"

    for bad <- ["2027-02-30", "tomorrow", ""] do
      r = get("/api/kit/slots?date=#{bad}")
      assert r.status == 422 and r.json["error"] == "invalid_date"
    end
  end

  test "a slot is booked once and only a free time can be booked" do
    at = first_free_slot()
    r = book(startsAt: at)
    assert r["booking"]["status"] == "booked"
    assert r["session"]["kind"] == "slot" and r["session"]["startsAt"] == at and r["session"]["seatsLeft"] == 0
    again = post("/api/kit/bookings", %{name: "Sam", email: "sam@example.com", startsAt: at})
    assert again.status == 409 and again.json["error"] == "taken"

    assert %{"startsAt" => at, "available" => false} in get("/api/kit/slots?date=#{String.slice(at, 0, 10)}").json[
             "slots"
           ]

    odd =
      post("/api/kit/bookings", %{
        name: "Sam",
        email: "sam@example.com",
        startsAt: String.slice(at, 0, 11) <> "09:07:00.000Z"
      })

    assert odd.status == 422 and odd.json["error"] == "invalid_slot"
  end

  test "name and e-mail are checked" do
    at = first_free_slot()

    for {body, word} <- [{%{email: "a@example.com"}, "name"}, {%{name: "A", email: "nope"}, "e-mail"}] do
      r = post("/api/kit/bookings", Map.put(body, :startsAt, at))
      assert r.status == 422 and r.json["error"] == "invalid" and r.json["message"] =~ word
    end

    assert post("/api/kit/bookings", "not json").status == 422
  end

  test "only the hash of the guest token is kept" do
    r = book()
    assert String.length(r["guestToken"]) >= 43 and r["guestToken"] =~ ~r/^[A-Za-z0-9_-]+$/
    row = Store.get("bookings", r["booking"]["id"])
    assert row["token_hash"] == :crypto.hash(:sha256, r["guestToken"]) |> Base.encode16(case: :lower)
    refute File.read!(System.get_env("KIT_STORE_PATH")) =~ r["guestToken"]
    refute Map.has_key?(r["booking"], "token_hash") or Map.has_key?(r["booking"], "checkout_id")
  end

  test "free bookings have no amount or currency" do
    b = book()["booking"]
    assert b["paymentStatus"] == "none" and b["amount"] == nil and b["currency"] == nil
  end

  test "the booking is read with its token only" do
    r = book()
    bid = r["booking"]["id"]
    assert get("/api/kit/bookings/#{bid}", [{"x-booking-token", "wrong"}]).status == 404
    assert get("/api/kit/bookings/#{bid}").status == 404
    got = get("/api/kit/bookings/#{bid}", token(r)).json
    assert got["booking"]["id"] == bid and got["session"]["id"] == r["session"]["id"]
  end

  test "group sessions have seats and fill up" do
    use_case("classroom")
    sessions = get("/api/kit/sessions").json["sessions"]
    assert length(sessions) == 3 and hd(sessions)["kind"] == "group"
    assert Enum.map(sessions, & &1["startsAt"]) == Enum.sort(Enum.map(sessions, & &1["startsAt"]))
    host_login()

    small =
      post("/api/kit/host/sessions", %{title: "Small", startsAt: Clock.iso(Clock.now_ms() + 3_600_000), capacity: 1})

    assert small.status == 201
    sid = small.json["session"]["id"]
    book(sessionId: sid)
    full = post("/api/kit/bookings", %{name: "Sam", email: "sam@example.com", sessionId: sid})
    assert full.status == 409 and full.json["error"] == "full"
    assert post("/api/kit/bookings", %{name: "Sam", email: "sam@example.com", sessionId: "nope"}).status == 404
  end

  test "the host adds classes but not slots" do
    host_login()
    assert post("/api/kit/host/sessions", %{title: "x", startsAt: Clock.iso(Clock.now_ms() + 3_600_000)}).status == 422
    use_case("webinar")
    assert post("/api/kit/host/sessions", %{title: "", startsAt: "soon"}).status == 422

    ok =
      post("/api/kit/host/sessions", %{
        title: "Launch",
        startsAt: Clock.iso(Clock.now_ms() + 3_600_000),
        durationMin: 9999
      })

    assert ok.status == 201 and ok.json["session"]["durationMin"] == 480 and ok.json["session"]["kind"] == "webinar"
  end

  test "queue bookings wait at once and need no e-mail" do
    use_case("support")
    r = post("/api/kit/bookings", %{name: "Sam"})
    assert r.status == 201
    assert r.json["booking"]["status"] == "waiting" and r.json["session"]["kind"] == "queue"
  end

  test "admit use cases join only after the host lets them in" do
    r = book()
    bid = r["booking"]["id"]
    assert post("/api/kit/bookings/#{bid}/checkin", nil, token(r)).json["booking"]["status"] == "waiting"
    early = post("/api/kit/bookings/#{bid}/join", nil, token(r))
    assert early.status == 409 and early.json["error"] == "not_admitted"
    host_login()
    assert post("/api/kit/host/bookings/#{bid}/admit").json["booking"]["status"] == "admitted"
    joined = post("/api/kit/bookings/#{bid}/join", nil, token(r))
    assert joined.status == 200
    j = joined.json["join"]
    assert j["role"] == "guest" and j["demo"] == true and j["displayName"] == "Jordan Reyes"

    assert j["scriptUrl"] == "https://api.meethour.io/libs/v2.4.6/external_api.min.js" and
             j["apiBase"] == "https://api.meethour.io"

    assert j["joinUrl"] == "https://meethour.io/#{j["meetingId"]}?mt=#{j["jwt"]}"
    assert j["conference"]["toolbar"] != [] and Map.has_key?(j["conference"], "featureFlags")
    assert get("/api/kit/bookings/#{bid}", token(r)).json["booking"]["status"] == "joined"
  end

  test "tokens by role in demo mode" do
    # no admit: guests join at once in demo mode
    use_case("booking")
    r = book()
    guest = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]
    assert claims(guest["jwt"])["context"]["user"]["moderator"] == false
    assert sent("demo/token").json["role"] == "guest"
    # No host token without the host code.
    assert post("/api/kit/host/sessions/#{r["session"]["id"]}/join").status == 401
    host_login()
    host = post("/api/kit/host/sessions/#{r["session"]["id"]}/join", %{role: "guest"}).json["join"]
    assert host["role"] == "host" and claims(host["jwt"])["context"]["user"]["moderator"] == true
    # Host and guests share the session's demo meeting.
    assert host["meetingId"] == guest["meetingId"]
    sent = sent("demo/token").json
    assert sent["role"] == "host" and sent["meeting_id"] == guest["meetingId"]

    assert sent["ui_config"]["applyMeetingSettings"] == "true" and
             sent["ui_config"]["TOOLBAR_BUTTONS"] == host["conference"]["toolbar"]
  end

  test "an ended demo meeting is replaced by a new one" do
    use_case("booking")
    r = book()
    first = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]
    # The portal forgot it (ended), while the kit still thinks it runs.
    FakeHttp.set(:meetings, %{})
    again = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]
    assert again["meetingId"] != first["meetingId"]
  end

  test "demo_unavailable when the demo service cannot be reached" do
    use_case("booking")
    FakeHttp.on("POST", "starter-kits/demo/token", {404, nil})
    r = book()
    res = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r))
    assert res.status == 503 and res.json["error"] == "demo_unavailable"
  end

  test "the demo meeting runs on the domain the demo service answers" do
    use_case("booking")
    env(MEETHOUR_CONFERENCE_DOMAIN: "video.example.com")
    r = book()
    j = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r)).json["join"]
    assert j["domain"] == "meethour.io" and String.starts_with?(j["joinUrl"], "https://meethour.io/")
  end

  test "cancelled and unknown bookings cannot join" do
    r = book()
    Store.update(&Store.change(&1, "bookings", r["booking"]["id"], %{"status" => "cancelled"}))
    res = post("/api/kit/bookings/#{r["booking"]["id"]}/join", nil, token(r))
    assert res.status == 409 and res.json["error"] == "cancelled"
    assert post("/api/kit/bookings/nope/join", nil, token(r)).status == 404
  end

  test "demo data is seeded once" do
    host_login()
    o = get("/api/kit/host/overview").json
    assert o["mode"] == "demo" and length(o["upcoming"]) == 2 and length(o["waiting"]) == 1
    assert length(get("/api/kit/host/overview").json["upcoming"]) == 2
  end

  test "the clock reads and writes ISO-8601 like the other stacks" do
    assert Clock.iso(Clock.parse("2027-01-04T09:00:00+01:00")) == "2027-01-04T08:00:00.000Z"
    assert Clock.parse("2027-01-04") == Clock.parse("2027-01-04T00:00:00.000Z")
    assert Clock.parse("2027-13-04T09:00:00Z") == nil and Clock.parse(7) == nil
  end
end
