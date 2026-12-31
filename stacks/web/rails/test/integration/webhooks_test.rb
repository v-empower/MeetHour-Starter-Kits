require "test_helper"

# Webhook receivers: Meet Hour (X-Signature) and Stripe (Stripe-Signature). Nothing is stored or changed without a good
# signature.
class WebhooksTest < KitIntegrationTest
  def signed(body, secret = "demo-secret")
    raw = JSON.generate(body)
    [ raw, { "X-Signature" => MeetHour.sign(raw, secret), "Content-Type" => "application/json" } ]
  end

  def send_raw(path, raw, headers)
    post path, params: raw, headers: headers
  end

  test "a signed Meet Hour webhook is stored and join_meeting marks the session live" do
    r = book
    KitSession.where(id: r["session"]["id"]).update_all(meeting_id: "MHR9")
    raw, headers = signed({ "event_type" => "join_meeting", "event_id" => "ev1", "timestamp" => 1, "data" => { "meeting_id" => "MHR9", "name" => "Jordan" } })
    send_raw("/api/webhooks/meethour", raw, headers)
    assert_equal [ 200, { "ok" => true } ], [ response.status, json ]
    assert_equal "live", KitSession.find(r["session"]["id"]).status
    host_login
    event = get_json("/api/kit/host/overview")["events"].first
    assert_equal [ "ev1", "join_meeting", "MHR9", true ], event.values_at("id", "type", "meetingId", "verified")
    assert_equal({ "meeting_id" => "MHR9", "name" => "Jordan" }, event["data"])
  end

  test "a bad or missing signature is refused and nothing is stored" do
    raw, = signed({ "event_type" => "join_meeting" })
    [ { "X-Signature" => "bad" }, {}, { "X-Signature" => MeetHour.sign(raw, "other-secret") } ].each do |headers|
      send_raw("/api/webhooks/meethour", raw, headers)
      assert_equal [ 401, "bad_signature" ], [ response.status, json["error"] ]
    end
    assert_equal 0, WebhookEvent.count
  end

  test "the signature is checked with the live secret and case does not matter" do
    env("MEETHOUR_WEBHOOK_SECRET" => "whsec_meethour")
    raw, headers = signed({ "event_type" => "exit_meeting", "data" => { "room" => "R1" } }, "whsec_meethour")
    headers["X-Signature"] = headers["X-Signature"].upcase
    send_raw("/api/webhooks/meethour", raw, headers)
    assert_equal 200, response.status
    assert_equal "R1", WebhookEvent.first.meeting_id
    raw, headers = signed({ "event_type" => "x" }) # demo-secret no longer counts
    send_raw("/api/webhooks/meethour", raw, headers)
    assert_equal 401, response.status
  end

  test "a signed body that is not JSON is refused" do
    raw = +"not json"
    send_raw("/api/webhooks/meethour", raw, { "X-Signature" => MeetHour.sign(raw, "demo-secret") })
    assert_equal 422, response.status
  end

  test "the host sends a signed test webhook to the kit" do
    host_login
    res = post_json("/api/kit/host/webhook-test")
    assert_equal 200, response.status
    event = res["event"]
    assert_equal [ "test", true, "TEST" ], [ event["type"], event["verified"], event["data"]["meeting_id"] ]
    assert_includes http.sent("/api/webhooks/meethour").url, "http://127.0.0.1:" # tried its own receiver first
  end

  test "only the latest 200 events are kept" do
    205.times do |i|
      raw, headers = signed({ "event_type" => "test", "event_id" => "e#{i}" })
      send_raw("/api/webhooks/meethour", raw, headers)
    end
    assert_equal 200, WebhookEvent.count
    assert_equal "e204", WebhookEvent.order(id: :desc).first.event_id
  end

  # ---- Stripe ----------------------------------------------------------------------------------------------------

  def stripe_event(booking_id: nil, order_id: nil, payment_status: "paid", kind: "checkout.session.completed")
    meta = { "booking_id" => booking_id, "order_id" => order_id }.compact
    JSON.generate({ "type" => kind, "data" => { "object" => { "id" => "cs_test_1", "payment_status" => payment_status, "metadata" => meta } } })
  end

  def stripe_signed(raw, secret = "whsec_kit", stamp = KitTime.now.to_i)
    { "Stripe-Signature" => StripeCheckout.signature_header(raw, secret, stamp), "Content-Type" => "application/json" }
  end

  test "a signed Stripe checkout marks the booking paid" do
    use_case "paid-sessions"
    stripe
    r = book
    raw = stripe_event(booking_id: r["booking"]["id"])
    send_raw("/api/webhooks/stripe", raw, stripe_signed(raw))
    assert_equal [ 200, { "received" => true } ], [ response.status, json ]
    assert_equal "paid", get_json("/api/kit/bookings/#{r['booking']['id']}", headers: token(r))["booking"]["paymentStatus"]
  end

  test "Stripe webhooks with a bad, old or missing signature change nothing" do
    use_case "paid-sessions"
    stripe
    travel_to Time.utc(2027, 1, 4, 8) # a frozen clock: the 300 s window does not drift on a busy machine
    r = book
    raw = stripe_event(booking_id: r["booking"]["id"])
    now = KitTime.now.to_i
    [ { "Stripe-Signature" => "t=1,v1=bad" }, stripe_signed(raw, "whsec_other", now), stripe_signed(raw, "whsec_kit", now - 301), {} ].each do |headers|
      send_raw("/api/webhooks/stripe", raw, headers)
      assert_equal [ 400, "bad_signature" ], [ response.status, json["error"] ]
    end
    assert_equal "unpaid", Booking.find(r["booking"]["id"]).payment_status
  end

  test "Stripe webhooks need the webhook secret" do
    raw = stripe_event(booking_id: "b_1")
    send_raw("/api/webhooks/stripe", raw, stripe_signed(raw, ""))
    assert_equal 400, response.status
  end

  test "an unpaid checkout leaves it unpaid and orders are marked paid too" do
    use_case "live-shopping"
    stripe
    order = post_json("/api/kit/orders", { "productId" => "p_1", "name" => "Jordan", "email" => "jordan@example.com" })
    oid = order["order"]["id"]
    raw = stripe_event(order_id: oid, payment_status: "unpaid")
    send_raw("/api/webhooks/stripe", raw, stripe_signed(raw))
    assert_equal "unpaid", Order.find(oid).status
    raw = stripe_event(order_id: oid)
    send_raw("/api/webhooks/stripe", raw, stripe_signed(raw))
    row = Order.find(oid)
    assert_equal "paid", row.status
    assert row.paid_at.present?
  end
end
