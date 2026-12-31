require "test_helper"

# Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments and Stripe
# Checkout.
class PaymentsTest < KitIntegrationTest
  test "paid bookings are unpaid until paid and cannot join before" do
    use_case "paid-sessions"
    assert_equal({ "provider" => "test", "mode" => "booking", "price" => 2500, "currency" => "USD", "label" => "Seat" }, get_json("/api/kit/config")["payments"])
    r = book
    b = r["booking"]
    assert_equal [ "unpaid", 2500, "USD" ], b.values_at("paymentStatus", "amount", "currency")
    bid = b["id"]
    unpaid = post_json("/api/kit/bookings/#{bid}/join", {}, headers: token(r))
    assert_equal [ 402, "payment_required" ], [ response.status, unpaid["error"] ]
    post_json("/api/kit/bookings/#{bid}/pay", {}, headers: { "X-Booking-Token" => "wrong" })
    assert_equal 404, response.status
    paid = post_json("/api/kit/bookings/#{bid}/pay", {}, headers: token(r))
    assert_equal "paid", paid["booking"]["paymentStatus"]
    refute paid.key?("checkoutUrl")
    again = post_json("/api/kit/bookings/#{bid}/pay", {}, headers: token(r))
    assert_equal "paid", again["booking"]["paymentStatus"]
    refute again.key?("checkoutUrl")
    post_json("/api/kit/bookings/#{bid}/join", {}, headers: token(r))
    assert_equal 200, response.status
  end

  test "the price comes from KIT_PRICE and KIT_CURRENCY" do
    use_case "marketplace"
    env("KIT_PRICE" => "4900", "KIT_CURRENCY" => "eur")
    p = get_json("/api/kit/config")["payments"]
    assert_equal [ 4900, "EUR" ], p.values_at("price", "currency")
    b = book["booking"]
    assert_equal [ 4900, "EUR" ], b.values_at("amount", "currency")
    env("KIT_PRICE" => "lots", "KIT_CURRENCY" => "euros")
    p = get_json("/api/kit/config")["payments"]
    assert_equal [ KitConfig.use_case["payment"]["price"], "USD" ], p.values_at("price", "currency")
  end

  test "bookings without payments cannot be paid" do
    r = book
    res = post_json("/api/kit/bookings/#{r['booking']['id']}/pay", {}, headers: token(r))
    assert_equal [ 409, "no_payment" ], [ response.status, res["error"] ]
    assert_nil get_json("/api/kit/config")["payments"]
  end

  test "Stripe Checkout for a paid booking" do
    use_case "paid-sessions"
    stripe
    assert_equal "stripe", get_json("/api/kit/config")["payments"]["provider"]
    r = book
    bid = r["booking"]["id"]
    res = post_json("/api/kit/bookings/#{bid}/pay", { "returnUrl" => "https://evil.example/steal" }, headers: token(r))
    assert_equal [ "https://checkout.stripe.com/c/pay/cs_test_1", "unpaid" ], [ res["checkoutUrl"], res["booking"]["paymentStatus"] ]
    call = http.sent("api.stripe.com/v1/checkout/sessions")
    assert_equal "Bearer sk_test_kit", call.headers["Authorization"]
    form = call.form
    assert_equal "payment", form["mode"]
    assert_equal "usd", form["line_items[0][price_data][currency]"]
    assert_equal "2500", form["line_items[0][price_data][unit_amount]"]
    assert form["line_items[0][price_data][product_data][name]"].start_with?("Seat: ")
    assert_equal "1", form["line_items[0][quantity]"]
    assert_equal "jordan@example.com", form["customer_email"]
    assert_equal [ bid, bid ], form.values_at("client_reference_id", "metadata[booking_id]")
    # A returnUrl elsewhere is not followed: the kit's own waiting room (no token in it: Stripe never sees it).
    assert_equal [ "http://localhost/visit/#{bid}/waiting" ] * 2, form.values_at("success_url", "cancel_url")
    refute_includes res["booking"].to_s, "cs_test_1" # the Checkout Session id stays on the server
    assert_equal "cs_test_1", Booking.find(bid).checkout_id
    # Still unpaid: joining waits; once Stripe says paid, reading the booking marks it paid (no webhook needed).
    post_json("/api/kit/bookings/#{bid}/join", {}, headers: token(r))
    assert_equal 402, response.status
    stripe_paid!
    assert_equal "paid", get_json("/api/kit/bookings/#{bid}", headers: token(r))["booking"]["paymentStatus"]
  end

  test "Stripe goes back to the return URL when it is on the kit" do
    use_case "paid-sessions"
    stripe
    env("KIT_PUBLIC_URL" => "https://kit.example.com/")
    r = book
    back = "https://kit.example.com/visit/#{r['booking']['id']}?checkout=1"
    post_json("/api/kit/bookings/#{r['booking']['id']}/pay", { "returnUrl" => back }, headers: token(r))
    assert_equal back, http.sent("checkout/sessions").form["success_url"]
  end

  test "Stripe is given no empty email" do
    stripe
    StripeCheckout.create_checkout(reference: "b_1", metadata_key: "booking_id", name: "Seat", unit_amount: 100, currency: "USD",
                                   quantity: 1, email: "", return_url: "http://localhost/")
    form = http.sent("checkout/sessions").form
    refute form.key?("customer_email")
    assert_equal "b_1", form["metadata[booking_id]"]
  end

  test "Stripe errors answer a payment error" do
    use_case "paid-sessions"
    stripe
    http.on("POST", "checkout/sessions", [ 400, { "error" => { "message" => "Invalid currency" } } ])
    r = book
    res = post_json("/api/kit/bookings/#{r['booking']['id']}/pay", {}, headers: token(r))
    assert_equal [ 502, { "error" => "payment_failed", "message" => "Invalid currency" } ], [ response.status, res ]
  end

  # ---- Products and orders ---------------------------------------------------------------------------------------

  test "products of use cases that sell" do
    assert_equal({ "products" => [] }, get_json("/api/kit/products"))
    use_case "live-shopping"
    assert_equal({ "id" => "p_1", "name" => "Linen apron", "description" => "Stonewashed linen, adjustable straps.", "price" => 3200,
                   "currency" => "USD", "imageUrl" => "" }, get_json("/api/kit/products")["products"].first)
    assert_equal({ "provider" => "test", "mode" => "products", "price" => nil, "currency" => "USD", "label" => nil }, get_json("/api/kit/config")["payments"])
  end

  test "kit.config.json products replace the list and images become absolute" do
    use_case "fundraising"
    kit_config("products" => [ { "id" => "gift", "name" => "Gift", "price" => 1000, "currency" => "gbp", "image" => "/themes/clinic.jpg" },
                               { "id" => "free", "name" => "Free", "price" => 0 }, { "name" => "No id", "price" => 5 } ])
    assert_equal [ { "id" => "gift", "name" => "Gift", "description" => "", "price" => 1000, "currency" => "GBP", "imageUrl" => "http://localhost/themes/clinic.jpg" } ],
                 get_json("/api/kit/products")["products"]
  end

  test "orders with test payments" do
    use_case "live-shopping"
    post_json("/api/kit/orders", { "productId" => "nope", "name" => "J", "email" => "j@example.com" })
    assert_equal 404, response.status
    [ 0, 11, true, 2.5, "two" ].each do |quantity|
      post_json("/api/kit/orders", { "productId" => "p_1", "quantity" => quantity, "name" => "J", "email" => "j@example.com" })
      assert_equal 422, response.status, quantity.inspect
    end
    post_json("/api/kit/orders", { "productId" => "p_1", "name" => "", "email" => "j@example.com" })
    assert_equal 422, response.status
    post_json("/api/kit/orders", { "productId" => "p_1", "name" => "J", "email" => "" })
    assert_equal 422, response.status
    j = post_json("/api/kit/orders", { "productId" => "p_1", "quantity" => "3", "name" => "Jordan Reyes", "email" => "Jordan@Example.com" })
    assert_equal 201, response.status
    o = j["order"]
    assert_equal [ "paid", 3, 9600, "USD" ], o.values_at("status", "quantity", "amount", "currency")
    assert o["paidAt"].present?
    assert_equal [ "jordan@example.com", "Linen apron" ], o.values_at("buyerEmail", "productName")
    refute j.key?("checkoutUrl")
    assert_operator j["orderToken"].length, :>=, 43
    oid = o["id"]
    get_json("/api/kit/orders/#{oid}", headers: { "X-Order-Token" => "wrong" })
    assert_equal 404, response.status
    get_json("/api/kit/orders/#{oid}")
    assert_equal 404, response.status
    assert_equal oid, get_json("/api/kit/orders/#{oid}", headers: { "X-Order-Token" => j["orderToken"] })["order"]["id"]
    refute_includes Order.all.map(&:attributes).to_s, j["orderToken"]
    host_login
    orders = get_json("/api/kit/host/overview")["orders"]
    assert_equal [ oid, 3 ], [ orders.first["id"], orders.size ] # with the two paid sample orders of demo mode
  end

  test "orders are refused when nothing is sold" do
    post_json("/api/kit/orders", { "productId" => "p_1", "name" => "J", "email" => "j@example.com" })
    assert_equal 404, response.status
  end

  test "Stripe Checkout for an order" do
    use_case "live-shopping"
    stripe
    j = post_json("/api/kit/orders", { "productId" => "p_2", "quantity" => 2, "name" => "Jordan", "email" => "jordan@example.com" })
    assert_equal 201, response.status
    assert_equal "unpaid", j["order"]["status"]
    assert j["checkoutUrl"].start_with?("https://checkout.stripe.com/")
    form = http.sent("checkout/sessions").form
    assert_equal [ "2", "1800" ], form.values_at("line_items[0][quantity]", "line_items[0][price_data][unit_amount]")
    assert_equal [ j["order"]["id"], "http://localhost/?order=#{j['order']['id']}" ], form.values_at("metadata[order_id]", "success_url")
    stripe_paid!
    assert_equal "paid", get_json("/api/kit/orders/#{j['order']['id']}", headers: { "X-Order-Token" => j["orderToken"] })["order"]["status"]
  end

  test "sample bookings of paid use cases are paid" do
    use_case "paid-sessions"
    host_login
    bookings = get_json("/api/kit/host/overview")["upcoming"].flat_map { |u| u["bookings"] }
    assert bookings.any?
    assert(bookings.all? { |b| b["paymentStatus"] == "paid" && b["amount"] == 2500 })
  end
end
