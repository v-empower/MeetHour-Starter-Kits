package kit

// Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments and Stripe
// Checkout.

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"starterkit/internal/stripe"
)

func TestPaidBookingsAreUnpaidUntilPaidAndCannotJoinBefore(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	eq(t, c.get("/api/kit/config").json()["payments"], M{"provider": "test", "mode": "booking", "price": 2500, "currency": "USD", "label": "Seat"})
	r := c.book(nil)
	b := obj(r["booking"])
	check(t, b["paymentStatus"] == "unpaid" && b["amount"] == 2500.0 && b["currency"] == "USD", b)
	bid := bookingID(r)
	unpaid := c.post("/api/kit/bookings/"+bid+"/join", nil, guest(r)...)
	check(t, unpaid.Status == 402 && unpaid.json()["error"] == "payment_required", unpaid.Body)
	eq(t, c.post("/api/kit/bookings/"+bid+"/pay", nil, "X-Booking-Token", "wrong").Status, 404)
	for range 2 { // paying again answers the paid booking, no checkout
		paid := c.post("/api/kit/bookings/"+bid+"/pay", nil, guest(r)...).json()
		_, hasCheckout := paid["checkoutUrl"]
		check(t, obj(paid["booking"])["paymentStatus"] == "paid" && !hasCheckout, paid)
	}
	eq(t, c.post("/api/kit/bookings/"+bid+"/join", nil, guest(r)...).Status, 200)
}

func TestThePriceComesFromKitPriceAndKitCurrency(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("marketplace")
	k.env("KIT_PRICE", "4900", "KIT_CURRENCY", "eur")
	p := obj(c.get("/api/kit/config").json()["payments"])
	check(t, p["price"] == 4900.0 && p["currency"] == "EUR", p)
	b := obj(c.book(nil)["booking"])
	check(t, b["amount"] == 4900.0 && b["currency"] == "EUR", b)
	k.env("KIT_PRICE", "lots", "KIT_CURRENCY", "euros")
	p = obj(c.get("/api/kit/config").json()["payments"])
	eq(t, p["price"], obj(k.useCase()["payment"])["price"])
	eq(t, p["currency"], "USD")
}

func TestBookingsWithoutPaymentsCannotBePaid(t *testing.T) {
	k := newKit(t)
	c := k.client()
	r := c.book(nil)
	res := c.post("/api/kit/bookings/"+bookingID(r)+"/pay", nil, guest(r)...)
	check(t, res.Status == 409 && res.json()["error"] == "no_payment", res.Body)
	eq(t, c.get("/api/kit/config").json()["payments"], nil)
}

func TestStripeCheckoutForAPaidBooking(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	k.stripeOn()
	eq(t, obj(c.get("/api/kit/config").json()["payments"])["provider"], "stripe")
	r := c.book(nil)
	bid := bookingID(r)
	res := c.post("/api/kit/bookings/"+bid+"/pay", M{"returnUrl": "https://evil.example/steal"}, guest(r)...)
	j := res.json()
	check(t, j["checkoutUrl"] == "https://checkout.stripe.com/c/pay/cs_test_1" && obj(j["booking"])["paymentStatus"] == "unpaid", res.Body)
	call := k.fake.sent(t, "api.stripe.com/v1/checkout/sessions")
	eq(t, call.Header.Get("Authorization"), "Bearer sk_test_kit")
	f := call.Form
	eq(t, f.Get("mode"), "payment")
	eq(t, f.Get("line_items[0][price_data][currency]"), "usd")
	eq(t, f.Get("line_items[0][price_data][unit_amount]"), "2500")
	check(t, strings.HasPrefix(f.Get("line_items[0][price_data][product_data][name]"), "Seat: "), f)
	eq(t, f.Get("line_items[0][quantity]"), "1")
	eq(t, f.Get("customer_email"), "jordan@example.com")
	check(t, f.Get("client_reference_id") == bid && f.Get("metadata[booking_id]") == bid, f)
	// A returnUrl elsewhere is not followed: the kit's own waiting room (no token in it: Stripe never sees it).
	eq(t, f.Get("success_url"), "http://localhost/visit/"+bid+"/waiting")
	eq(t, f.Get("cancel_url"), f.Get("success_url"))
	raw, _ := json.Marshal(j["booking"])
	check(t, !strings.Contains(string(raw), "cs_test_1"), "the Checkout Session id stays on the server")
	b, _ := k.booking(bid)
	eq(t, b.CheckoutID, "cs_test_1")
	// Still unpaid: joining waits; once Stripe says paid, reading the booking marks it paid (no webhook needed).
	eq(t, c.post("/api/kit/bookings/"+bid+"/join", nil, guest(r)...).Status, 402)
	k.fake.paid = true
	eq(t, obj(c.get("/api/kit/bookings/"+bid, guest(r)...).json()["booking"])["paymentStatus"], "paid")
}

func TestStripeGoesBackToTheReturnURLWhenItIsOnTheKit(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	k.stripeOn()
	k.env("KIT_PUBLIC_URL", "https://kit.example.com/")
	r := c.book(nil)
	back := "https://kit.example.com/visit/" + bookingID(r) + "?checkout=1"
	c.post("/api/kit/bookings/"+bookingID(r)+"/pay", M{"returnUrl": back}, guest(r)...)
	eq(t, k.fake.sent(t, "checkout/sessions").Form.Get("success_url"), back)
}

func TestStripeIsGivenNoEmptyEmail(t *testing.T) {
	k := newKit(t)
	k.stripeOn()
	_, _, err := k.stripe().CreateCheckout(context.Background(), stripe.Checkout{Reference: "b_1", MetadataKey: "booking_id",
		Name: "Seat", UnitAmount: 100, Currency: "USD", Quantity: 1, ReturnURL: "http://localhost/"})
	if err != nil {
		t.Fatal(err)
	}
	f := k.fake.sent(t, "checkout/sessions").Form
	_, hasEmail := f["customer_email"]
	check(t, !hasEmail && f.Get("metadata[booking_id]") == "b_1", f)
}

func TestStripeErrorsAnswerAPaymentError(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	k.stripeOn()
	k.fake.on("POST", "checkout/sessions", 400, M{"error": M{"message": "Invalid currency"}})
	r := c.book(nil)
	res := c.post("/api/kit/bookings/"+bookingID(r)+"/pay", nil, guest(r)...)
	eq(t, res.Status, 502)
	eq(t, res.json(), M{"error": "payment_failed", "message": "Invalid currency"})
}

// ---- Products and orders -------------------------------------------------------------------------------------------

func TestProductsOfUseCasesThatSell(t *testing.T) {
	k := newKit(t)
	c := k.client()
	eq(t, c.get("/api/kit/products").json(), M{"products": []any{}})
	k.setUseCase("live-shopping")
	eq(t, list(c.get("/api/kit/products").json()["products"])[0], M{"id": "p_1", "name": "Linen apron",
		"description": "Stonewashed linen, adjustable straps.", "price": 3200, "currency": "USD", "imageUrl": ""})
	eq(t, c.get("/api/kit/config").json()["payments"], M{"provider": "test", "mode": "products", "price": nil, "currency": "USD", "label": nil})
}

func TestKitConfigProductsReplaceTheListAndImagesBecomeAbsolute(t *testing.T) {
	k := newKit(t)
	k.setUseCase("fundraising")
	k.config(M{"products": []any{M{"id": "gift", "name": "Gift", "price": 1000, "currency": "gbp", "image": "/themes/clinic.jpg"},
		M{"id": "free", "name": "Free", "price": 0}, M{"name": "No id", "price": 5}}})
	eq(t, k.client().get("/api/kit/products").json()["products"], []any{M{"id": "gift", "name": "Gift", "description": "",
		"price": 1000, "currency": "GBP", "imageUrl": "http://localhost/themes/clinic.jpg"}})
}

func TestOrdersWithTestPayments(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("live-shopping")
	eq(t, c.post("/api/kit/orders", M{"productId": "nope", "name": "J", "email": "j@example.com"}).Status, 404)
	for _, q := range []any{0, 11, true, 2.5, "two"} {
		eq(t, c.post("/api/kit/orders", M{"productId": "p_1", "quantity": q, "name": "J", "email": "j@example.com"}).Status, 422, q)
	}
	eq(t, c.post("/api/kit/orders", M{"productId": "p_1", "name": "", "email": "j@example.com"}).Status, 422)
	eq(t, c.post("/api/kit/orders", M{"productId": "p_1", "name": "J", "email": ""}).Status, 422)
	res := c.post("/api/kit/orders", M{"productId": "p_1", "quantity": "3", "name": "Jordan Reyes", "email": "Jordan@Example.com"})
	eq(t, res.Status, 201)
	j := res.json()
	o := obj(j["order"])
	check(t, o["status"] == "paid" && o["quantity"] == 3.0 && o["amount"] == 9600.0 && o["currency"] == "USD" && o["paidAt"] != nil, o)
	_, hasCheckout := j["checkoutUrl"]
	check(t, o["buyerEmail"] == "jordan@example.com" && o["productName"] == "Linen apron" && !hasCheckout, j)
	orderToken := str(j["orderToken"])
	check(t, len(orderToken) >= 43, orderToken)
	oid := str(o["id"])
	eq(t, c.get("/api/kit/orders/"+oid, "X-Order-Token", "wrong").Status, 404)
	eq(t, c.get("/api/kit/orders/"+oid).Status, 404)
	eq(t, obj(c.get("/api/kit/orders/"+oid, "X-Order-Token", orderToken).json()["order"])["id"], oid)
	row, _ := k.order(oid)
	eq(t, row.TokenHash, sha256Hex(orderToken))
	c.hostLogin("demo")
	orders := list(c.get("/api/kit/host/overview").json()["orders"])
	check(t, obj(orders[0])["id"] == oid && len(orders) == 3, "with the two paid sample orders of demo mode: ", orders)
}

func TestOrdersAreRefusedWhenNothingIsSold(t *testing.T) {
	eq(t, newKit(t).client().post("/api/kit/orders", M{"productId": "p_1", "name": "J", "email": "j@example.com"}).Status, 404)
}

func TestStripeCheckoutForAnOrder(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("live-shopping")
	k.stripeOn()
	res := c.post("/api/kit/orders", M{"productId": "p_2", "quantity": 2, "name": "Jordan", "email": "jordan@example.com"})
	eq(t, res.Status, 201)
	j := res.json()
	oid := str(obj(j["order"])["id"])
	check(t, obj(j["order"])["status"] == "unpaid" && strings.HasPrefix(str(j["checkoutUrl"]), "https://checkout.stripe.com/"), j)
	f := k.fake.sent(t, "checkout/sessions").Form
	check(t, f.Get("line_items[0][quantity]") == "2" && f.Get("line_items[0][price_data][unit_amount]") == "1800", f)
	check(t, f.Get("metadata[order_id]") == oid && f.Get("success_url") == "http://localhost/?order="+oid, f)
	k.fake.paid = true
	eq(t, obj(c.get("/api/kit/orders/"+oid, "X-Order-Token", str(j["orderToken"])).json()["order"])["status"], "paid")
}

func TestSampleBookingsOfPaidUseCasesArePaid(t *testing.T) {
	k := newKit(t)
	c := k.client()
	k.setUseCase("paid-sessions")
	c.hostLogin("demo")
	n := 0
	for _, u := range list(c.get("/api/kit/host/overview").json()["upcoming"]) {
		for _, b := range list(obj(u)["bookings"]) {
			n++
			check(t, obj(b)["paymentStatus"] == "paid" && obj(b)["amount"] == 2500.0, b)
		}
	}
	check(t, n > 0, "sample bookings")
}
