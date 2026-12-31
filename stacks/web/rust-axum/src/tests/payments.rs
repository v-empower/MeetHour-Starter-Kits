//! Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments and Stripe
//! Checkout.

use std::sync::atomic::Ordering;

use serde_json::json;

use super::*;
use crate::service::sha256_hex;
use crate::stripe::Checkout;

#[tokio::test]
async fn paid_bookings_are_unpaid_until_paid_and_cannot_join_before() {
    let k = new_kit();
    k.use_case("paid-sessions");
    assert_eq!(
        k.get("/api/kit/config").await.json()["payments"],
        json!({ "provider": "test", "mode": "booking", "price": 2500, "currency": "USD", "label": "Seat" })
    );
    let r = k.book(json!({})).await;
    let b = &r["booking"];
    assert!(b["paymentStatus"] == "unpaid" && b["amount"] == 2500 && b["currency"] == "USD", "{b}");
    let id = booking_id(&r);
    let unpaid = k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await;
    assert!(unpaid.status == 402 && unpaid.json()["error"] == "payment_required", "{}", unpaid.body);
    assert_eq!(
        k.post_with(&format!("/api/kit/bookings/{id}/pay"), json!({}), &[("X-Booking-Token", "wrong")]).await.status,
        404
    );
    for _ in 0..2 {
        // Paying again answers the paid booking, no checkout.
        let paid = k.as_guest("POST", &format!("/api/kit/bookings/{id}/pay"), &r, json!({})).await.json();
        assert!(paid["booking"]["paymentStatus"] == "paid" && paid.get("checkoutUrl").is_none(), "{paid}");
    }
    assert_eq!(k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await.status, 200);
}

#[tokio::test]
async fn the_price_comes_from_kit_price_and_kit_currency() {
    let k = new_kit();
    k.use_case("marketplace");
    k.env(&[("KIT_PRICE", "4900"), ("KIT_CURRENCY", "eur")]);
    let p = k.get("/api/kit/config").await.json()["payments"].clone();
    assert!(p["price"] == 4900 && p["currency"] == "EUR", "{p}");
    let b = k.book(json!({})).await["booking"].clone();
    assert!(b["amount"] == 4900 && b["currency"] == "EUR", "{b}");
    k.env(&[("KIT_PRICE", "lots"), ("KIT_CURRENCY", "euros")]);
    let p = k.get("/api/kit/config").await.json()["payments"].clone();
    assert_eq!(p["price"], k.kit.use_case()["payment"]["price"]);
    assert_eq!(p["currency"], "USD");
}

#[tokio::test]
async fn bookings_without_payments_cannot_be_paid() {
    let k = new_kit();
    let r = k.book(json!({})).await;
    let res = k.as_guest("POST", &format!("/api/kit/bookings/{}/pay", booking_id(&r)), &r, json!({})).await;
    assert!(res.status == 409 && res.json()["error"] == "no_payment", "{}", res.body);
    assert!(k.get("/api/kit/config").await.json()["payments"].is_null());
}

#[tokio::test]
async fn stripe_checkout_for_a_paid_booking() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.stripe_on();
    assert_eq!(k.get("/api/kit/config").await.json()["payments"]["provider"], "stripe");
    let r = k.book(json!({})).await;
    let id = booking_id(&r);
    let res = k
        .as_guest(
            "POST",
            &format!("/api/kit/bookings/{id}/pay"),
            &r,
            json!({ "returnUrl": "https://evil.example/steal" }),
        )
        .await;
    let j = res.json();
    assert!(
        j["checkoutUrl"] == "https://checkout.stripe.com/c/pay/cs_test_1" && j["booking"]["paymentStatus"] == "unpaid",
        "{}",
        res.body
    );
    let call = k.fake.sent("api.stripe.com/v1/checkout/sessions");
    assert_eq!(call.headers["Authorization"], "Bearer sk_test_kit");
    let f = &call.form;
    assert_eq!(f["mode"], "payment");
    assert_eq!(f["line_items[0][price_data][currency]"], "usd");
    assert_eq!(f["line_items[0][price_data][unit_amount]"], "2500");
    assert!(f["line_items[0][price_data][product_data][name]"].starts_with("Seat: "), "{f:?}");
    assert_eq!(f["line_items[0][quantity]"], "1");
    assert_eq!(f["customer_email"], "jordan@example.com");
    assert!(f["client_reference_id"] == id && f["metadata[booking_id]"] == id, "{f:?}");
    // A returnUrl elsewhere is not followed: the kit's own waiting room (no token in it: Stripe never sees it).
    assert_eq!(f["success_url"], format!("http://localhost/visit/{id}/waiting"));
    assert_eq!(f["cancel_url"], f["success_url"]);
    assert!(!j["booking"].to_string().contains("cs_test_1"), "the Checkout Session id stays on the server");
    assert_eq!(k.kit.store.read(|d| d.booking(&id).unwrap().checkout_id.clone()), "cs_test_1");
    // Still unpaid: joining waits; once Stripe says paid, reading the booking marks it paid (no webhook needed).
    assert_eq!(k.as_guest("POST", &format!("/api/kit/bookings/{id}/join"), &r, json!({})).await.status, 402);
    k.fake.paid.store(true, Ordering::Relaxed);
    assert_eq!(
        k.as_guest("GET", &format!("/api/kit/bookings/{id}"), &r, json!(null)).await.json()["booking"]["paymentStatus"],
        "paid"
    );
}

#[tokio::test]
async fn stripe_goes_back_to_the_return_url_when_it_is_on_the_kit() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.stripe_on();
    k.env(&[("KIT_PUBLIC_URL", "https://kit.example.com/")]);
    let r = k.book(json!({})).await;
    let back = format!("https://kit.example.com/visit/{}?checkout=1", booking_id(&r));
    k.as_guest("POST", &format!("/api/kit/bookings/{}/pay", booking_id(&r)), &r, json!({ "returnUrl": back })).await;
    assert_eq!(k.fake.sent("checkout/sessions").form["success_url"], back);
}

#[tokio::test]
async fn stripe_is_given_no_empty_email() {
    let k = new_kit();
    k.stripe_on();
    let checkout = Checkout {
        reference: "b_1",
        metadata_key: "booking_id",
        name: "Seat",
        unit_amount: 100,
        currency: "USD",
        quantity: 1,
        email: "",
        return_url: "http://localhost/",
    };
    k.kit.stripe().create_checkout(&checkout).await.unwrap();
    let f = k.fake.sent("checkout/sessions").form;
    assert!(!f.contains_key("customer_email") && f["metadata[booking_id]"] == "b_1", "{f:?}");
}

#[tokio::test]
async fn stripe_errors_answer_a_payment_error() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.stripe_on();
    k.fake.on("POST", "checkout/sessions", 400, json!({ "error": { "message": "Invalid currency" } }));
    let r = k.book(json!({})).await;
    let res = k.as_guest("POST", &format!("/api/kit/bookings/{}/pay", booking_id(&r)), &r, json!({})).await;
    assert_eq!(res.status, 502);
    assert_eq!(res.json(), json!({ "error": "payment_failed", "message": "Invalid currency" }));
    k.fake.drop_route("checkout/sessions");
    k.fake.drop_route("api.stripe.com/v1/checkout/sessions");
    let res = k.as_guest("POST", &format!("/api/kit/bookings/{}/pay", booking_id(&r)), &r, json!({})).await;
    assert!(res.status == 503 && res.json()["error"] == "payment_unavailable", "{}", res.body);
}

// ---- Products and orders ------------------------------------------------------------------------------------------

#[tokio::test]
async fn products_of_use_cases_that_sell() {
    let k = new_kit();
    assert_eq!(k.get("/api/kit/products").await.json(), json!({ "products": [] }));
    k.use_case("live-shopping");
    assert_eq!(
        k.get("/api/kit/products").await.json()["products"][0],
        json!({ "id": "p_1", "name": "Linen apron", "description": "Stonewashed linen, adjustable straps.", "price": 3200, "currency": "USD", "imageUrl": "" })
    );
    assert_eq!(
        k.get("/api/kit/config").await.json()["payments"],
        json!({ "provider": "test", "mode": "products", "price": null, "currency": "USD", "label": null })
    );
}

#[tokio::test]
async fn kit_config_products_replace_the_list_and_images_become_absolute() {
    let k = new_kit();
    k.use_case("fundraising");
    k.config(json!({ "products": [
        { "id": "gift", "name": "Gift", "price": 1000, "currency": "gbp", "image": "/themes/clinic.jpg" },
        { "id": "free", "name": "Free", "price": 0 }, { "name": "No id", "price": 5 },
    ] }));
    assert_eq!(
        k.get("/api/kit/products").await.json()["products"],
        json!([{ "id": "gift", "name": "Gift", "description": "", "price": 1000, "currency": "GBP", "imageUrl": "http://localhost/themes/clinic.jpg" }])
    );
}

#[tokio::test]
async fn orders_with_test_payments() {
    let k = new_kit();
    k.use_case("live-shopping");
    assert_eq!(
        k.post("/api/kit/orders", json!({ "productId": "nope", "name": "J", "email": "j@example.com" })).await.status,
        404
    );
    for q in [json!(0), json!(11), json!(true), json!(2.5), json!("two")] {
        assert_eq!(
            k.post(
                "/api/kit/orders",
                json!({ "productId": "p_1", "quantity": q, "name": "J", "email": "j@example.com" })
            )
            .await
            .status,
            422,
            "{q}"
        );
    }
    assert_eq!(
        k.post("/api/kit/orders", json!({ "productId": "p_1", "name": "", "email": "j@example.com" })).await.status,
        422
    );
    assert_eq!(k.post("/api/kit/orders", json!({ "productId": "p_1", "name": "J", "email": "" })).await.status, 422);
    let res = k
        .post(
            "/api/kit/orders",
            json!({ "productId": "p_1", "quantity": "3", "name": "Jordan Reyes", "email": "Jordan@Example.com" }),
        )
        .await;
    assert_eq!(res.status, 201);
    let j = res.json();
    let o = &j["order"];
    assert!(
        o["status"] == "paid"
            && o["quantity"] == 3
            && o["amount"] == 9600
            && o["currency"] == "USD"
            && o["paidAt"].is_string(),
        "{o}"
    );
    assert!(
        o["buyerEmail"] == "jordan@example.com" && o["productName"] == "Linen apron" && j.get("checkoutUrl").is_none(),
        "{j}"
    );
    let token = j["orderToken"].as_str().unwrap();
    assert!(token.len() >= 43, "{token}");
    let id = o["id"].as_str().unwrap();
    assert_eq!(k.get_with(&format!("/api/kit/orders/{id}"), &[("X-Order-Token", "wrong")]).await.status, 404);
    assert_eq!(k.get(&format!("/api/kit/orders/{id}")).await.status, 404);
    assert_eq!(
        k.get_with(&format!("/api/kit/orders/{id}"), &[("X-Order-Token", token)]).await.json()["order"]["id"],
        id
    );
    assert_eq!(k.kit.store.read(|d| d.order(id).unwrap().token_hash.clone()), sha256_hex(token));
    k.host_login("demo").await;
    let orders = k.get("/api/kit/host/overview").await.json()["orders"].clone();
    assert!(
        orders[0]["id"] == id && orders.as_array().unwrap().len() == 3,
        "with the two paid sample orders of demo mode: {orders}"
    );
}

#[tokio::test]
async fn orders_are_refused_when_nothing_is_sold() {
    let k = new_kit();
    assert_eq!(
        k.post("/api/kit/orders", json!({ "productId": "p_1", "name": "J", "email": "j@example.com" })).await.status,
        404
    );
}

#[tokio::test]
async fn stripe_checkout_for_an_order() {
    let k = new_kit();
    k.use_case("live-shopping");
    k.stripe_on();
    let res = k
        .post(
            "/api/kit/orders",
            json!({ "productId": "p_2", "quantity": 2, "name": "Jordan", "email": "jordan@example.com" }),
        )
        .await;
    assert_eq!(res.status, 201);
    let j = res.json();
    let id = j["order"]["id"].as_str().unwrap().to_string();
    assert!(
        j["order"]["status"] == "unpaid"
            && j["checkoutUrl"].as_str().unwrap().starts_with("https://checkout.stripe.com/"),
        "{j}"
    );
    let f = k.fake.sent("checkout/sessions").form;
    assert!(f["line_items[0][quantity]"] == "2" && f["line_items[0][price_data][unit_amount]"] == "1800", "{f:?}");
    assert!(f["metadata[order_id]"] == id && f["success_url"] == format!("http://localhost/?order={id}"), "{f:?}");
    k.fake.paid.store(true, Ordering::Relaxed);
    let token = j["orderToken"].as_str().unwrap();
    assert_eq!(
        k.get_with(&format!("/api/kit/orders/{id}"), &[("X-Order-Token", token)]).await.json()["order"]["status"],
        "paid"
    );
}

#[tokio::test]
async fn sample_bookings_of_paid_use_cases_are_paid() {
    let k = new_kit();
    k.use_case("paid-sessions");
    k.host_login("demo").await;
    let overview = k.get("/api/kit/host/overview").await.json();
    let bookings: Vec<&Value> =
        overview["upcoming"].as_array().unwrap().iter().flat_map(|u| u["bookings"].as_array().unwrap()).collect();
    assert!(!bookings.is_empty(), "sample bookings");
    for b in bookings {
        assert!(b["paymentStatus"] == "paid" && b["amount"] == 2500, "{b}");
    }
}
