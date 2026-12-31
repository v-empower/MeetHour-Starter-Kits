defmodule KitTest.WebhooksTest do
  @moduledoc "Webhook receivers: Meet Hour (X-Signature) and Stripe (Stripe-Signature). Nothing changes without a good signature."
  use KitTest.Case, async: false

  alias Kit.{MeetHour, Stripe}

  defp signed(body, secret \\ "demo-secret") do
    raw = Jason.encode!(body)
    {raw, [{"x-signature", MeetHour.sign(raw, secret)}]}
  end

  test "a signed Meet Hour webhook is stored and join_meeting marks the session live" do
    r = book()
    Store.update(&Store.change(&1, "sessions", r["session"]["id"], %{"meeting_id" => "MHR9"}))

    {raw, headers} =
      signed(%{event_type: "join_meeting", event_id: "ev1", timestamp: 1, data: %{meeting_id: "MHR9", name: "Jordan"}})

    res = post("/api/webhooks/meethour", raw, headers)
    assert res.status == 200 and res.json == %{"ok" => true}
    assert Store.get("sessions", r["session"]["id"])["status"] == "live"
    host_login()
    event = hd(get("/api/kit/host/overview").json["events"])

    assert event["id"] == "ev1" and event["type"] == "join_meeting" and event["meetingId"] == "MHR9" and
             event["verified"] == true

    assert event["data"] == %{"meeting_id" => "MHR9", "name" => "Jordan"}
  end

  test "a bad or missing signature is refused and nothing is stored" do
    {raw, _} = signed(%{event_type: "join_meeting"})

    for headers <- [[{"x-signature", "bad"}], [], [{"x-signature", MeetHour.sign(raw, "other-secret")}]] do
      res = post("/api/webhooks/meethour", raw, headers)
      assert res.status == 401 and res.json["error"] == "bad_signature"
    end

    assert Store.all()["events"] == []
  end

  test "the signature is checked with the live secret and its case does not matter" do
    env(MEETHOUR_WEBHOOK_SECRET: "whsec_meethour")
    {raw, [{name, sig}]} = signed(%{event_type: "exit_meeting", data: %{room: "R1"}}, "whsec_meethour")
    assert post("/api/webhooks/meethour", raw, [{name, String.upcase(sig)}]).status == 200
    assert hd(Store.all()["events"])["meeting_id"] == "R1"
    # demo-secret no longer counts
    {raw, headers} = signed(%{event_type: "x"})
    assert post("/api/webhooks/meethour", raw, headers).status == 401
  end

  test "a signed body that is not JSON is refused" do
    assert post("/api/webhooks/meethour", "not json", [{"x-signature", MeetHour.sign("not json", "demo-secret")}]).status ==
             422
  end

  test "the host sends a signed test webhook to the kit" do
    host_login()
    res = post("/api/kit/host/webhook-test")
    assert res.status == 200
    event = res.json["event"]
    assert event["type"] == "test" and event["verified"] == true and event["data"]["meeting_id"] == "TEST"
  end

  test "only the latest 200 events are kept" do
    for i <- 0..204 do
      {raw, headers} = signed(%{event_type: "test", event_id: "e#{i}"})
      post("/api/webhooks/meethour", raw, headers)
    end

    events = Store.all()["events"]
    assert length(events) == 200 and List.last(events)["event_id"] == "e204"
  end

  defp stripe_event(meta, payment_status \\ "paid", kind \\ "checkout.session.completed") do
    Jason.encode!(%{type: kind, data: %{object: %{id: "cs_test_1", payment_status: payment_status, metadata: meta}}})
  end

  defp stripe_sig(raw, secret \\ "whsec_kit", at \\ nil),
    do: [{"stripe-signature", Stripe.signature_header(raw, secret, at || div(Clock.now_ms(), 1000))}]

  test "a signed Stripe checkout marks the booking paid" do
    use_case("paid-sessions")
    stripe()
    r = book()
    raw = stripe_event(%{booking_id: r["booking"]["id"]})
    res = post("/api/webhooks/stripe", raw, stripe_sig(raw))
    assert res.status == 200 and res.json == %{"received" => true}
    assert get("/api/kit/bookings/#{r["booking"]["id"]}", token(r)).json["booking"]["paymentStatus"] == "paid"
  end

  test "Stripe webhooks with a bad, old or missing signature change nothing" do
    use_case("paid-sessions")
    stripe()
    r = book()
    raw = stripe_event(%{booking_id: r["booking"]["id"]})
    now = div(Clock.now_ms(), 1000)

    for headers <- [
          [{"stripe-signature", "t=1,v1=bad"}],
          stripe_sig(raw, "whsec_other"),
          stripe_sig(raw, "whsec_kit", now - 301),
          []
        ] do
      res = post("/api/webhooks/stripe", raw, headers)
      assert res.status == 400 and res.json["error"] == "bad_signature"
    end

    assert Store.get("bookings", r["booking"]["id"])["payment_status"] == "unpaid"
  end

  test "Stripe webhooks need the webhook secret" do
    raw = stripe_event(%{booking_id: "b_1"})
    assert post("/api/webhooks/stripe", raw, stripe_sig(raw, "")).status == 400
  end

  test "an unpaid checkout leaves it unpaid and orders are marked paid too" do
    use_case("live-shopping")
    stripe()
    oid = post("/api/kit/orders", %{productId: "p_1", name: "Jordan", email: "jordan@example.com"}).json["order"]["id"]
    raw = stripe_event(%{order_id: oid}, "unpaid")
    post("/api/webhooks/stripe", raw, stripe_sig(raw))
    assert Store.get("orders", oid)["status"] == "unpaid"
    raw = stripe_event(%{order_id: oid})
    post("/api/webhooks/stripe", raw, stripe_sig(raw))
    row = Store.get("orders", oid)
    assert row["status"] == "paid" and row["paid_at"]
  end

  test "the Stripe signature check" do
    raw = ~s({"a":1})
    good = Stripe.signature_header(raw, "k", 1000)
    assert Stripe.verify_signature(raw, good, "k", 1100)
    assert Stripe.verify_signature(raw, "t=1000,v1=bad," <> (good |> String.split(",") |> Enum.at(1)), "k", 1000)
    refute Stripe.verify_signature(raw, good, "k", 1301)
    refute Stripe.verify_signature(raw, good, "", 1000)
    refute Stripe.verify_signature(raw <> " ", good, "k", 1000)
  end
end
