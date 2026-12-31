package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Store;
import io.meethour.starterkit.kit.Stripe;
import io.meethour.starterkit.kit.Times;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;

/** Payments (contract › Use case features › Payments): test payments, Stripe Checkout (HTTP mocked), the Stripe webhook, products and orders. */
class PaymentsTest extends KitTestBase {

    private Map<String, Object> bookPaidSession() {
        useCase("paid-sessions");
        Map<String, Object> s = map(list(service.sessions().get("sessions")).get(0));
        Res r = post("/api/kit/bookings", Json.of("name", "Jordan Reyes", "email", "jordan@example.com", "sessionId", s.get("id")));
        assertThat(r.status()).isEqualTo(201);
        return r.json();
    }

    private static Map<String, String> form(String body) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String pair : body.split("&")) {
            String[] kv = pair.split("=", 2);
            out.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8), URLDecoder.decode(kv[1], StandardCharsets.UTF_8));
        }
        return out;
    }

    private void stripeMode() {
        env.set("STRIPE_SECRET_KEY", "sk_test_kit");
        env.set("STRIPE_WEBHOOK_SECRET", "whsec_kit");
    }

    private Res stripeWebhook(String body, String signature) {
        return call(HttpMethod.POST, "/api/webhooks/stripe", body, signature == null ? Map.of() : Map.of("Stripe-Signature", signature));
    }

    @Test
    void config_says_how_payments_work_for_the_use_case() {
        assertThat(get("/api/kit/config").json()).containsEntry("payments", null);
        useCase("paid-sessions");
        assertThat(get("/api/kit/config").at("payments")).isEqualTo(Json.of("provider", "test", "mode", "booking", "price", 2500, "currency", "USD", "label", "Seat"));
        env.set("KIT_PRICE", "1999");
        env.set("KIT_CURRENCY", "eur");
        stripeMode();
        assertThat(get("/api/kit/config").at("payments")).isEqualTo(Json.of("provider", "stripe", "mode", "booking", "price", 1999, "currency", "EUR", "label", "Seat"));
        env.set("KIT_PRICE", "0"); // not above 0: the use case's price
        assertThat(get("/api/kit/config").at("payments.price")).isEqualTo(2500);
        useCase("live-shopping");
        env.set("KIT_CURRENCY", "");
        assertThat(get("/api/kit/config").at("payments")).isEqualTo(Json.of("provider", "stripe", "mode", "products", "price", null, "currency", "USD", "label", null));
    }

    @Test
    void paid_bookings_hold_their_seat_cannot_join_until_paid_and_test_payments_mark_them_paid() {
        fakeDemo();
        Map<String, Object> r = bookPaidSession();
        Map<String, Object> booking = map(r.get("booking"));
        String id = (String) booking.get("id");
        Map<String, String> token = Map.of("X-Booking-Token", (String) r.get("guestToken"));
        assertThat(booking).containsEntry("paymentStatus", "unpaid").containsEntry("amount", 2500).containsEntry("currency", "USD");
        assertThat(booking).containsOnlyKeys("id", "sessionId", "name", "email", "notes", "status", "paymentStatus", "amount", "currency", "createdAt", "updatedAt");
        assertThat(booking).doesNotContainKey("paidAt");
        Res unpaid = post("/api/kit/bookings/" + id + "/join", null, token);
        assertThat(unpaid.status()).isEqualTo(402);
        assertThat(unpaid.json()).containsEntry("error", "payment_required").containsEntry("message", "Please pay to join.");
        assertThat(post("/api/kit/bookings/" + id + "/pay", Map.of(), Map.of("X-Booking-Token", "wrong")).status()).isEqualTo(404);

        Res paid = post("/api/kit/bookings/" + id + "/pay", Map.of(), token);
        assertThat(paid.status()).isEqualTo(200);
        assertThat(paid.at("booking.paymentStatus")).isEqualTo("paid");
        assertThat(paid.at("booking.paidAt")).isNotNull();
        assertThat(paid.json()).doesNotContainKey("checkoutUrl");
        assertThat(post("/api/kit/bookings/" + id + "/join", null, token).status()).isEqualTo(200);
        assertThat(fake.count("stripe.com")).isZero();
    }

    @Test
    void bookings_of_use_cases_without_payments_need_none() {
        Map<String, Object> r = service.createBooking(Json.of("name", "Jo", "email", "jo@example.com", "startsAt", firstFreeSlot()));
        Map<String, Object> booking = map(r.get("booking"));
        assertThat(booking).containsEntry("paymentStatus", "none").doesNotContainKeys("amount", "currency");
        Res pay = post("/api/kit/bookings/" + booking.get("id") + "/pay", Map.of(), Map.of("X-Booking-Token", (String) r.get("guestToken")));
        assertThat(pay.status()).isEqualTo(409);
        assertThat(pay.json()).containsEntry("error", "no_payment").containsEntry("message", "This booking has nothing to pay.");
    }

    @Test
    void kit_price_and_kit_currency_override_the_use_case_price() {
        env.set("KIT_PRICE", "4200");
        env.set("KIT_CURRENCY", "gbp");
        Map<String, Object> booking = map(bookPaidSession().get("booking"));
        assertThat(booking).containsEntry("amount", 4200).containsEntry("currency", "GBP");
    }

    @Test
    void stripe_checkout_is_created_with_the_contract_fields_and_the_session_id_stays_on_the_server() {
        stripeMode();
        fake.on("api.stripe.com/v1/checkout/sessions", 200, Map.of("id", "cs_test_1", "url", "https://checkout.stripe.com/c/pay/cs_test_1", "payment_status", "unpaid"));
        Map<String, Object> r = bookPaidSession();
        String id = (String) map(r.get("booking")).get("id");
        String guestToken = (String) r.get("guestToken");
        Map<String, String> token = Map.of("X-Booking-Token", guestToken);
        Res pay = post("/api/kit/bookings/" + id + "/pay", Map.of("returnUrl", "http://kit.test/visit/" + id + "/waiting?paid=1"), token);
        assertThat(pay.status()).isEqualTo(200);
        assertThat(pay.json()).containsEntry("checkoutUrl", "https://checkout.stripe.com/c/pay/cs_test_1");
        assertThat(pay.at("booking.paymentStatus")).isEqualTo("unpaid");
        assertThat(map(pay.at("booking"))).doesNotContainKey("checkoutSessionId");
        assertThat(pay.text().replace("https://checkout.stripe.com/c/pay/cs_test_1", "")).doesNotContain("cs_test_1");
        Sent sent = fake.last("checkout/sessions");
        assertThat(sent.method()).isEqualTo("POST");
        assertThat(sent.headers()).containsEntry("Authorization", "Bearer sk_test_kit").containsEntry("Content-Type", "application/x-www-form-urlencoded");
        Map<String, String> f = form(sent.body());
        assertThat(f).containsEntry("mode", "payment").containsEntry("line_items[0][price_data][currency]", "usd")
                .containsEntry("line_items[0][price_data][unit_amount]", "2500").containsEntry("line_items[0][quantity]", "1")
                .containsEntry("customer_email", "jordan@example.com").containsEntry("client_reference_id", id).containsEntry("metadata[booking_id]", id)
                .containsEntry("success_url", "http://kit.test/visit/" + id + "/waiting?paid=1").containsEntry("cancel_url", "http://kit.test/visit/" + id + "/waiting?paid=1");
        assertThat(f.get("line_items[0][price_data][product_data][name]")).startsWith("Seat: ");
        assertThat(store.load().bookings.stream().filter(b -> b.id.equals(id)).findFirst().orElseThrow().checkoutSessionId).isEqualTo("cs_test_1");

        // A returnUrl on another site is not used: the kit's own waiting room instead (paid=1 on success).
        String page = "http://kit.test/visit/" + id + "/waiting?t=" + guestToken;
        post("/api/kit/bookings/" + id + "/pay", Map.of("returnUrl", "https://evil.example.com/x"), token);
        assertThat(form(fake.last("checkout/sessions").body())).containsEntry("success_url", page + "&paid=1").containsEntry("cancel_url", page);
        post("/api/kit/bookings/" + id + "/pay", Map.of("returnUrl", "http://kit.test.evil.com/x"), token);
        assertThat(form(fake.last("checkout/sessions").body())).containsEntry("success_url", page + "&paid=1");

        // Without webhooks: reading the booking asks Stripe and marks it paid; then no new checkout.
        fake.on("api.stripe.com/v1/checkout/sessions/cs_test_1", 200, Map.of("id", "cs_test_1", "payment_status", "paid"));
        Res read = get("/api/kit/bookings/" + id, token);
        assertThat(read.at("booking.paymentStatus")).isEqualTo("paid");
        assertThat(fake.last("checkout/sessions/cs_test_1").method()).isEqualTo("GET");
        long creates = fake.sent.stream().filter(s -> s.method().equals("POST")).count();
        Res again = post("/api/kit/bookings/" + id + "/pay", Map.of(), token);
        assertThat(again.json()).doesNotContainKey("checkoutUrl");
        assertThat(fake.sent.stream().filter(s -> s.method().equals("POST")).count()).isEqualTo(creates);
    }

    @Test
    void stripe_errors_answer_502_payment_failed() {
        stripeMode();
        fake.on("api.stripe.com", r -> new Http.Response(400, Json.write(Map.of("error", Map.of("message", "Invalid API Key provided")))));
        Map<String, Object> r = bookPaidSession();
        Res pay = post("/api/kit/bookings/" + map(r.get("booking")).get("id") + "/pay", Map.of(), Map.of("X-Booking-Token", (String) r.get("guestToken")));
        assertThat(pay.status()).isEqualTo(502);
        assertThat(pay.json()).containsEntry("error", "payment_provider").containsEntry("message", "Invalid API Key provided");
    }

    @Test
    void the_stripe_webhook_checks_the_signature_and_marks_bookings_and_orders_paid() {
        stripeMode();
        Map<String, Object> r = bookPaidSession();
        String id = (String) map(r.get("booking")).get("id");
        String body = Json.write(Json.of("id", "evt_1", "type", "checkout.session.completed",
                "data", Map.of("object", Json.of("id", "cs_1", "payment_status", "paid", "metadata", Map.of("booking_id", id)))));
        long now = Times.nowMs() / 1000;
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        assertThat(stripeWebhook(body, null).status()).isEqualTo(400);
        assertThat(stripeWebhook(body, "t=" + now + ",v1=bad").status()).isEqualTo(400);
        assertThat(stripeWebhook(body, Stripe.signatureHeader(raw, "another", now)).status()).isEqualTo(400);
        assertThat(stripeWebhook(body, Stripe.signatureHeader(raw, "whsec_kit", now - 301)).status()).isEqualTo(400); // too old
        assertThat(stripeWebhook(body + " ", Stripe.signatureHeader(raw, "whsec_kit", now)).status()).isEqualTo(400); // other bytes
        assertThat(store.load().bookings.stream().filter(b -> b.id.equals(id)).findFirst().orElseThrow().paymentStatus).isEqualTo("unpaid");
        Res ok = stripeWebhook(body, "t=" + now + ",v1=0000," + Stripe.signatureHeader(raw, "whsec_kit", now).split(",")[1]);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.json()).isEqualTo(Map.of("received", true));
        assertThat(store.load().bookings.stream().filter(b -> b.id.equals(id)).findFirst().orElseThrow().paymentStatus).isEqualTo("paid");

        // Not completed, or not paid: nothing changes.
        useCase("live-shopping");
        fake.on("api.stripe.com/v1/checkout/sessions", 200, Map.of("id", "cs_2", "url", "https://checkout.stripe.com/c/pay/cs_2"));
        Res order = post("/api/kit/orders", Json.of("productId", "p_1", "name", "Ada", "email", "ada@example.com"));
        String orderId = (String) order.at("order.id");
        assertThat(order.at("order.status")).isEqualTo("unpaid");
        String pending = Json.write(Json.of("type", "checkout.session.completed", "data", Map.of("object", Json.of("payment_status", "unpaid", "metadata", Map.of("order_id", orderId)))));
        stripeWebhook(pending, Stripe.signatureHeader(pending.getBytes(StandardCharsets.UTF_8), "whsec_kit", now));
        assertThat(store.load().orders.get(0).status).isEqualTo("unpaid");
        String done = pending.replace("\"unpaid\"", "\"paid\"");
        assertThat(stripeWebhook(done, Stripe.signatureHeader(done.getBytes(StandardCharsets.UTF_8), "whsec_kit", now)).status()).isEqualTo(200);
        assertThat(store.load().orders.get(0).status).isEqualTo("paid");
        assertThat(store.load().orders.get(0).paidAt).isNotNull();
    }

    @Test
    void without_a_webhook_secret_stripe_webhooks_are_refused() {
        String body = "{\"type\":\"checkout.session.completed\"}";
        assertThat(stripeWebhook(body, Stripe.signatureHeader(body.getBytes(StandardCharsets.UTF_8), "", Times.nowMs() / 1000)).status()).isEqualTo(400);
        assertThat(stripeWebhook(body, "t=1,v1=bad").json()).containsEntry("error", "bad_signature");
    }

    @Test
    void products_come_from_the_use_case_or_kit_config() throws Exception {
        assertThat(get("/api/kit/products").json()).isEqualTo(Map.of("products", List.of()));
        useCase("live-shopping");
        List<Object> products = list(get("/api/kit/products").at("products"));
        assertThat(products).hasSize(4);
        assertThat(map(products.get(0))).containsExactlyEntriesOf(Json.of("id", "p_1", "name", "Linen apron", "description", "Stonewashed linen, adjustable straps.",
                "price", 3200, "currency", "USD", "imageUrl", ""));
        writeKitConfig(Json.of("theme", "clinic", "useCase", "live-shopping", "products", List.of(
                Json.of("id", "x1", "name", "Poster", "description", "", "price", 900, "currency", "eur", "image", "themes/clinic.jpg"),
                Json.of("id", "x2", "name", "Print", "price", 1500, "currency", "EUR", "image", "https://cdn.example.com/p.png"),
                Json.of("id", "x3", "name", "Free", "price", 0, "currency", "EUR"))));
        products = list(get("/api/kit/products").at("products"));
        assertThat(products).hasSize(2); // a product needs an id, a name and a price above 0
        assertThat(map(products.get(0))).containsEntry("currency", "EUR").containsEntry("imageUrl", "http://kit.test/themes/clinic.jpg");
        assertThat(map(products.get(1))).containsEntry("imageUrl", "https://cdn.example.com/p.png");
    }

    @Test
    void orders_validate_the_product_quantity_and_buyer_and_test_payments_pay_them_at_once() {
        useCase("live-shopping");
        assertThat(post("/api/kit/orders", Json.of("productId", "nope", "name", "Ada", "email", "ada@example.com")).json())
                .containsEntry("error", "not_found").containsEntry("message", "This product is not available.");
        assertThat(post("/api/kit/orders", Json.of("productId", "p_1", "quantity", 99, "name", "Ada", "email", "ada@example.com")).at("order.quantity")).isEqualTo(10);
        assertThat(post("/api/kit/orders", Json.of("productId", "p_1", "quantity", 0, "name", "Ada", "email", "ada@example.com")).at("order.quantity")).isEqualTo(1);
        assertThat(post("/api/kit/orders", Json.of("productId", "p_1", "name", "", "email", "ada@example.com")).json()).containsEntry("error", "invalid");
        assertThat(post("/api/kit/orders", Json.of("productId", "p_1", "name", "Ada", "email", "nope")).json()).containsEntry("error", "invalid");

        Res order = post("/api/kit/orders", Json.of("productId", "p_2", "quantity", 3, "name", "Ada Lovelace", "email", "ADA@example.com"));
        assertThat(order.status()).isEqualTo(201);
        Map<String, Object> o = map(order.at("order"));
        assertThat(o).containsOnlyKeys("id", "productId", "productName", "quantity", "amount", "currency", "buyerName", "buyerEmail", "status", "createdAt", "paidAt");
        assertThat(o).containsEntry("productId", "p_2").containsEntry("productName", "Ceramic mug").containsEntry("quantity", 3).containsEntry("amount", 5400)
                .containsEntry("currency", "USD").containsEntry("buyerEmail", "ada@example.com").containsEntry("status", "paid");
        assertThat(o.get("paidAt")).isNotNull();
        String orderToken = (String) order.json().get("orderToken");
        assertThat(orderToken).matches("^[A-Za-z0-9_-]{43,}$");
        assertThat(order.json()).doesNotContainKey("checkoutUrl");
        Store.Order stored = store.load().orders.get(store.load().orders.size() - 1);
        assertThat(stored.tokenHash).isNotEqualTo(orderToken);

        assertThat(get("/api/kit/orders/" + o.get("id"), Map.of("X-Order-Token", "wrong")).status()).isEqualTo(404);
        assertThat(get("/api/kit/orders/" + o.get("id")).status()).isEqualTo(404);
        assertThat(get("/api/kit/orders/" + o.get("id"), Map.of("X-Order-Token", orderToken)).at("order.id")).isEqualTo(o.get("id"));
        assertThat(get("/api/kit/orders/" + o.get("id") + "?order_token=" + orderToken).at("order.id")).isEqualTo(o.get("id"));
        List<Object> orders = list(get("/api/kit/host/overview", host()).at("orders"));
        assertThat(map(orders.get(0)).get("id")).isEqualTo(o.get("id"));
    }

    @Test
    void orders_with_stripe_get_a_checkout_and_are_paid_by_stripe() {
        useCase("fundraising");
        stripeMode();
        fake.on("api.stripe.com/v1/checkout/sessions/cs_o1", 200, Map.of("id", "cs_o1", "payment_status", "paid"));
        fake.on("api.stripe.com/v1/checkout/sessions", 200, Map.of("id", "cs_o1", "url", "https://checkout.stripe.com/c/pay/cs_o1"));
        String productId = (String) map(list(get("/api/kit/products").at("products")).get(0)).get("id");
        Res order = post("/api/kit/orders", Json.of("productId", productId, "quantity", 2, "name", "Ada", "email", "ada@example.com"));
        assertThat(order.status()).isEqualTo(201);
        assertThat(order.json()).containsEntry("checkoutUrl", "https://checkout.stripe.com/c/pay/cs_o1");
        assertThat(order.at("order.status")).isEqualTo("unpaid");
        Map<String, String> f = form(fake.last("checkout/sessions").body());
        String orderId = (String) order.at("order.id");
        assertThat(f).containsEntry("line_items[0][quantity]", "2").containsEntry("line_items[0][price_data][unit_amount]", "1000")
                .containsEntry("metadata[order_id]", orderId).containsEntry("client_reference_id", orderId)
                .containsEntry("success_url", "http://kit.test/?order=" + orderId + "&paid=1").containsEntry("cancel_url", "http://kit.test/");
        Res read = get("/api/kit/orders/" + orderId, Map.of("X-Order-Token", (String) order.json().get("orderToken")));
        assertThat(read.at("order.status")).isEqualTo("paid");
    }

    @Test
    void sample_bookings_of_paid_use_cases_are_paid() {
        useCase("paid-sessions");
        Map<String, Object> first = map(list(map(list(service.overview().get("upcoming")).get(0)).get("bookings")).get(0));
        assertThat(first).containsEntry("paymentStatus", "paid").containsEntry("amount", 2500L).containsKey("paidAt");
    }

    @Test
    void stripe_api_base_points_at_a_stand_in() {
        stripeMode();
        env.set("STRIPE_API_BASE", "http://stripe.local/");
        fake.on("http://stripe.local/v1/checkout/sessions", 200, Map.of("id", "cs_local", "url", "https://checkout.example/cs_local"));
        Map<String, Object> r = bookPaidSession();
        Res pay = post("/api/kit/bookings/" + map(r.get("booking")).get("id") + "/pay", Map.of(), Map.of("X-Booking-Token", (String) r.get("guestToken")));
        assertThat(pay.json()).containsEntry("checkoutUrl", "https://checkout.example/cs_local");
        assertThat(fake.last("checkout/sessions").url()).isEqualTo("http://stripe.local/v1/checkout/sessions");
    }
}
