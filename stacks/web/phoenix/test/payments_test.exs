defmodule KitTest.PaymentsTest do
  @moduledoc """
  Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments and Stripe
  Checkout (the HTTPS calls answered by KitTest.FakeHttp).
  """
  use KitTest.Case, async: false

  test "paid bookings are unpaid until paid and cannot join before" do
    use_case("paid-sessions")

    assert get("/api/kit/config").json["payments"] ==
             %{"provider" => "test", "mode" => "booking", "price" => 2500, "currency" => "USD", "label" => "Seat"}

    r = book()
    b = r["booking"]
    assert b["paymentStatus"] == "unpaid" and b["amount"] == 2500 and b["currency"] == "USD"
    bid = b["id"]
    unpaid = post("/api/kit/bookings/#{bid}/join", nil, token(r))
    assert unpaid.status == 402 and unpaid.json["error"] == "payment_required"
    assert post("/api/kit/bookings/#{bid}/pay", %{}, [{"x-booking-token", "wrong"}]).status == 404
    paid = post("/api/kit/bookings/#{bid}/pay", %{}, token(r)).json
    assert paid["booking"]["paymentStatus"] == "paid" and not Map.has_key?(paid, "checkoutUrl")
    again = post("/api/kit/bookings/#{bid}/pay", %{}, token(r)).json
    assert again["booking"]["paymentStatus"] == "paid" and not Map.has_key?(again, "checkoutUrl")
    assert post("/api/kit/bookings/#{bid}/join", nil, token(r)).status == 200
  end

  test "the price comes from KIT_PRICE and KIT_CURRENCY" do
    use_case("marketplace")
    env(KIT_PRICE: "4900", KIT_CURRENCY: "eur")
    p = get("/api/kit/config").json["payments"]
    assert p["price"] == 4900 and p["currency"] == "EUR"
    b = book()["booking"]
    assert b["amount"] == 4900 and b["currency"] == "EUR"
    env(KIT_PRICE: "lots", KIT_CURRENCY: "euros")
    p = get("/api/kit/config").json["payments"]
    assert p["price"] == Config.use_case()["payment"]["price"] and p["currency"] == "USD"
  end

  test "bookings without payments cannot be paid" do
    r = book()
    res = post("/api/kit/bookings/#{r["booking"]["id"]}/pay", %{}, token(r))
    assert res.status == 409 and res.json["error"] == "no_payment"
    assert get("/api/kit/config").json["payments"] == nil
  end

  test "Stripe Checkout for a paid booking" do
    use_case("paid-sessions")
    stripe()
    assert get("/api/kit/config").json["payments"]["provider"] == "stripe"
    r = book()
    bid = r["booking"]["id"]
    res = post("/api/kit/bookings/#{bid}/pay", %{returnUrl: "https://evil.example/steal"}, token(r)).json

    assert res["checkoutUrl"] == "https://checkout.stripe.com/c/pay/cs_test_1" and
             res["booking"]["paymentStatus"] == "unpaid"

    call = sent("api.stripe.com/v1/checkout/sessions")
    assert call.headers["authorization"] == "Bearer sk_test_kit"
    form = call.form
    assert form["mode"] == "payment"
    assert form["line_items[0][price_data][currency]"] == "usd"
    assert form["line_items[0][price_data][unit_amount]"] == "2500"
    assert String.starts_with?(form["line_items[0][price_data][product_data][name]"], "Seat: ")
    assert form["line_items[0][quantity]"] == "1"
    assert form["customer_email"] == "jordan@example.com"
    assert form["client_reference_id"] == bid and form["metadata[booking_id]"] == bid
    # A returnUrl elsewhere is not followed: the kit's own waiting room (no token in it: Stripe never sees it).
    assert form["success_url"] == "http://www.example.com/visit/#{bid}/waiting" and
             form["cancel_url"] == form["success_url"]

    # The Checkout Session id stays on the server.
    refute inspect(res["booking"]) =~ "cs_test_1"
    assert Store.get("bookings", bid)["checkout_id"] == "cs_test_1"
    # Still unpaid: joining waits; once Stripe says paid, reading the booking marks it paid (no webhook needed).
    assert post("/api/kit/bookings/#{bid}/join", nil, token(r)).status == 402
    FakeHttp.set(:paid, true)
    assert get("/api/kit/bookings/#{bid}", token(r)).json["booking"]["paymentStatus"] == "paid"
  end

  test "Stripe goes back to the return URL when it is on the kit" do
    use_case("paid-sessions")
    stripe()
    env(KIT_PUBLIC_URL: "https://kit.example.com/")
    r = book()
    back = "https://kit.example.com/visit/#{r["booking"]["id"]}?checkout=1"
    post("/api/kit/bookings/#{r["booking"]["id"]}/pay", %{returnUrl: back}, token(r))
    assert sent("checkout/sessions").form["success_url"] == back
  end

  test "Stripe is given no empty e-mail" do
    stripe()
    Kit.Stripe.create_checkout("b_1", "booking_id", "Seat", 100, "USD", 1, "", "http://localhost/")
    form = sent("checkout/sessions").form
    refute Map.has_key?(form, "customer_email")
    assert form["metadata[booking_id]"] == "b_1"
  end

  test "Stripe errors answer a payment error" do
    use_case("paid-sessions")
    stripe()
    FakeHttp.on("POST", "checkout/sessions", {400, %{error: %{message: "Invalid currency"}}})
    r = book()
    res = post("/api/kit/bookings/#{r["booking"]["id"]}/pay", %{}, token(r))
    assert res.status == 502 and res.json == %{"error" => "payment_failed", "message" => "Invalid currency"}
  end

  test "products of use cases that sell" do
    assert get("/api/kit/products").json == %{"products" => []}
    use_case("live-shopping")

    assert hd(get("/api/kit/products").json["products"]) == %{
             "id" => "p_1",
             "name" => "Linen apron",
             "description" => "Stonewashed linen, adjustable straps.",
             "price" => 3200,
             "currency" => "USD",
             "imageUrl" => ""
           }

    assert get("/api/kit/config").json["payments"] ==
             %{"provider" => "test", "mode" => "products", "price" => nil, "currency" => "USD", "label" => nil}
  end

  test "kit.config.json products replace the list and images become absolute" do
    use_case("fundraising")

    kit_config(%{
      products: [
        %{id: "gift", name: "Gift", price: 1000, currency: "gbp", image: "/themes/clinic.jpg"},
        %{id: "free", name: "Free", price: 0},
        %{name: "No id", price: 5}
      ]
    })

    assert get("/api/kit/products").json["products"] == [
             %{
               "id" => "gift",
               "name" => "Gift",
               "description" => "",
               "price" => 1000,
               "currency" => "GBP",
               "imageUrl" => "http://www.example.com/themes/clinic.jpg"
             }
           ]
  end

  test "orders with test payments" do
    use_case("live-shopping")
    assert post("/api/kit/orders", %{productId: "nope", name: "J", email: "j@example.com"}).status == 404

    for quantity <- [0, 11, true, 2.5, "two"] do
      assert post("/api/kit/orders", %{productId: "p_1", quantity: quantity, name: "J", email: "j@example.com"}).status ==
               422
    end

    assert post("/api/kit/orders", %{productId: "p_1", name: "", email: "j@example.com"}).status == 422
    assert post("/api/kit/orders", %{productId: "p_1", name: "J", email: ""}).status == 422
    res = post("/api/kit/orders", %{productId: "p_1", quantity: "3", name: "Jordan Reyes", email: "Jordan@Example.com"})
    assert res.status == 201
    o = res.json["order"]

    assert o["status"] == "paid" and o["quantity"] == 3 and o["amount"] == 9600 and o["currency"] == "USD" and
             o["paidAt"]

    assert o["buyerEmail"] == "jordan@example.com" and o["productName"] == "Linen apron"
    refute Map.has_key?(res.json, "checkoutUrl")
    assert String.length(res.json["orderToken"]) >= 43
    oid = o["id"]
    assert get("/api/kit/orders/#{oid}", [{"x-order-token", "wrong"}]).status == 404
    assert get("/api/kit/orders/#{oid}").status == 404
    assert get("/api/kit/orders/#{oid}", [{"x-order-token", res.json["orderToken"]}]).json["order"]["id"] == oid
    refute File.read!(System.get_env("KIT_STORE_PATH")) =~ res.json["orderToken"]
    host_login()
    orders = get("/api/kit/host/overview").json["orders"]
    # With the two paid sample orders of demo mode.
    assert hd(orders)["id"] == oid and length(orders) == 3
  end

  test "orders are refused when nothing is sold" do
    assert post("/api/kit/orders", %{productId: "p_1", name: "J", email: "j@example.com"}).status == 404
  end

  test "Stripe Checkout for an order" do
    use_case("live-shopping")
    stripe()
    res = post("/api/kit/orders", %{productId: "p_2", quantity: 2, name: "Jordan", email: "jordan@example.com"})
    assert res.status == 201
    j = res.json
    assert j["order"]["status"] == "unpaid" and String.starts_with?(j["checkoutUrl"], "https://checkout.stripe.com/")
    form = sent("checkout/sessions").form
    assert form["line_items[0][quantity]"] == "2" and form["line_items[0][price_data][unit_amount]"] == "1800"

    assert form["metadata[order_id]"] == j["order"]["id"] and
             form["success_url"] == "http://www.example.com/?order=#{j["order"]["id"]}"

    FakeHttp.set(:paid, true)

    assert get("/api/kit/orders/#{j["order"]["id"]}", [{"x-order-token", j["orderToken"]}]).json["order"]["status"] ==
             "paid"
  end

  test "sample bookings of paid use cases are paid" do
    use_case("paid-sessions")
    host_login()
    bookings = for u <- get("/api/kit/host/overview").json["upcoming"], b <- u["bookings"], do: b
    assert bookings != [] and Enum.all?(bookings, &(&1["paymentStatus"] == "paid" and &1["amount"] == 2500))
  end

  test "prices are written with the currency's symbol" do
    assert KitWeb.Helpers.money(320_000, "usd") == "$3,200.00"
    assert KitWeb.Helpers.money(500, "JPY") == "¥500"
    assert KitWeb.Helpers.money(1200, "CHF") == "12.00 CHF"
  end
end
