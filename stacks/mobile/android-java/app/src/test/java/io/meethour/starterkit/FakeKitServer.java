// A kit server in memory for the screen tests: answers the kit API (contract/kit-api.md 1.1) for one theme × use case in
// demo mode with test payments, the way the web stacks do: slots, sessions, bookings (unpaid for paid bookings), check-in,
// join, pay, products, orders and the host endpoints.
package io.meethour.starterkit;

import io.meethour.starterkit.api.Transport;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.UseCase;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class FakeKitServer implements Transport {
    final Kit kit;
    final Features.KitPayments payments;
    final Map<String, JSONObject> bookings = new LinkedHashMap<>();
    final Map<String, JSONObject> orders = new LinkedHashMap<>();
    final List<String> requests = new ArrayList<>();
    private int next = 1;

    FakeKitServer(Kit kit) {
        this.kit = kit;
        this.payments = TestKit.serverPayments(kit.useCase);
    }

    /** A booking as the app reads it. */
    io.meethour.starterkit.api.Models.Booking bookingsAsModel(String id) {
        return io.meethour.starterkit.api.Models.Booking.from(bookings.get(id));
    }

    private static Response ok(Object json) {
        return new Response(200, json.toString());
    }

    private static Response error(int status, String code, String message) {
        return new Response(status, Json.of("error", code, "message", message).toString());
    }

    private JSONObject session(String id, String title, String kind, int seatsLeft) {
        UseCase u = kit.useCase;
        return Json.of("id", id, "title", title, "kind", kind, "startsAt", "2030-01-07T10:00:00Z", "durationMin", u.durationMin,
            "capacity", u.capacity, "seatsLeft", seatsLeft, "status", "scheduled", "hasMeeting", false);
    }

    private JSONObject sessionFor(JSONObject booking) {
        UseCase u = kit.useCase;
        String kind = UseCase.ONE_TO_ONE.equals(u.flow) ? "slot" : UseCase.QUEUE.equals(u.flow) ? "queue" : u.flow;
        return session(Json.str(booking, "sessionId"), u.isGroupOrWebinar() ? "Morning " + u.noun : "Video " + u.noun, kind, 2);
    }

    private JSONObject join(String role, String name) {
        UseCase u = kit.useCase;
        JSONObject conference = Json.of("toolbar", Json.array(u.toolbar == null ? new ArrayList<String>() : u.toolbar),
            "config", Json.copy(u.conferenceConfig), "featureFlags", Json.of("recording.enabled", true));
        JSONObject j = Json.of("domain", "meethour.io", "meetingId", "KitTest1", "jwt", "eyJ.stand-in.sig", "passcode", "",
            "displayName", name, "role", role, "demo", true, "expiresAt", "2030-01-07T10:10:00Z", "conference", conference);
        if ("observer".equals(role)) Json.put(j, "observerVisible", true);
        return Json.of("join", j);
    }

    @Override
    public Response send(String method, String url, Map<String, String> headers, String body, int timeoutMs) {
        String path = url.replaceFirst("^https?://[^/]+", "");
        requests.add(method + " " + path);
        JSONObject in;
        try {
            in = body == null ? new JSONObject() : new JSONObject(body);
        } catch (Exception e) {
            in = new JSONObject();
        }
        UseCase u = kit.useCase;
        String host = headers.get("X-Host-Code");
        if (path.startsWith("/api/kit/host/") && !path.equals("/api/kit/host/login") && !"demo".equals(host)) {
            return error(401, "host_auth", "Sign in with the host code.");
        }
        if (path.equals("/api/kit/config")) {
            JSONObject pay = payments == null ? null : Json.of("provider", payments.provider, "mode", payments.mode, "price", payments.price,
                "currency", payments.currency, "label", payments.label);
            JSONObject c = Json.of("mode", "demo", "appName", kit.appName, "theme", kit.theme.raw, "useCase", u.raw,
                "conference", Json.of("domain", "meethour.io"), "hostCodeHint", "demo");
            Json.put(c, "payments", pay);
            return ok(c);
        }
        if (path.startsWith("/api/kit/slots")) {
            JSONArray slots = new JSONArray();
            slots.put(Json.of("startsAt", "2030-01-07T09:00:00Z", "available", false));
            slots.put(Json.of("startsAt", "2030-01-07T09:30:00Z", "available", true));
            slots.put(Json.of("startsAt", "2030-01-07T10:00:00Z", "available", true));
            return ok(Json.of("date", "2030-01-07", "timezone", "UTC", "slots", slots));
        }
        if (path.equals("/api/kit/sessions")) {
            JSONArray list = new JSONArray();
            list.put(session("s_1", "Morning " + u.noun, u.flow, 3));
            list.put(session("s_2", "Evening " + u.noun, u.flow, 0));
            return ok(Json.of("sessions", list));
        }
        if (path.equals("/api/kit/bookings") && "POST".equals(method)) {
            String id = "b_" + next++;
            boolean paid = Features.sellsBookings(payments);
            JSONObject b = Json.of("id", id, "sessionId", in.has("sessionId") ? Json.str(in, "sessionId") : "s_" + id, "name", Json.str(in, "name"),
                "email", Json.str(in, "email"), "notes", Json.str(in, "notes"), "status", UseCase.QUEUE.equals(u.flow) ? "waiting" : "booked",
                "paymentStatus", paid ? "unpaid" : "none", "createdAt", "2030-01-06T09:00:00Z", "updatedAt", "2030-01-06T09:00:00Z");
            if (paid) {
                Json.put(b, "amount", payments.price);
                Json.put(b, "currency", payments.currency);
            }
            bookings.put(id, b);
            return new Response(201, Json.of("booking", b, "session", sessionFor(b), "guestToken", "tok-" + id).toString());
        }
        if (path.startsWith("/api/kit/bookings/")) {
            String[] parts = path.substring("/api/kit/bookings/".length()).split("/");
            JSONObject b = bookings.get(parts[0]);
            if (b == null || !("tok-" + parts[0]).equals(headers.get("X-Booking-Token"))) return error(404, "not_found", "No such booking.");
            String action = parts.length > 1 ? parts[1] : "";
            switch (action) {
                case "":
                    return ok(Json.of("booking", b, "session", sessionFor(b)));
                case "checkin":
                    Json.put(b, "status", "waiting");
                    return ok(Json.of("booking", b));
                case "pay":
                    if (Json.str(b, "paymentStatus").equals("unpaid")) Json.put(b, "paymentStatus", "paid");
                    return ok(Json.of("booking", b));
                case "join":
                    if ("unpaid".equals(Json.str(b, "paymentStatus"))) return error(402, "payment_required", "Please pay to join.");
                    if (u.admit && !"admitted".equals(Json.str(b, "status")) && !"joined".equals(Json.str(b, "status"))) {
                        return error(409, "not_admitted", "Wait for the host to let you in.");
                    }
                    Json.put(b, "status", "joined");
                    return ok(join("guest", Json.str(b, "name")));
                default:
                    return error(404, "not_found", "No such route.");
            }
        }
        if (path.equals("/api/kit/products")) {
            JSONArray list = new JSONArray();
            if (Features.sellsProducts(payments)) {
                for (UseCase.CatalogProduct p : u.products) {
                    list.put(Json.of("id", p.id, "name", p.name, "description", p.description, "price", p.price, "currency", p.currency, "imageUrl", ""));
                }
            }
            return ok(Json.of("products", list));
        }
        if (path.equals("/api/kit/orders") && "POST".equals(method)) {
            UseCase.CatalogProduct product = null;
            for (UseCase.CatalogProduct p : u.products) if (p.id.equals(Json.str(in, "productId"))) product = p;
            if (product == null) return error(404, "not_found", "No such product.");
            int quantity = Json.intOr(in, "quantity", 1);
            String id = "o_" + next++;
            JSONObject o = Json.of("id", id, "productId", product.id, "productName", product.name, "quantity", quantity,
                "amount", product.price * quantity, "currency", product.currency, "buyerName", Json.str(in, "name"),
                "buyerEmail", Json.str(in, "email"), "status", "paid", "createdAt", "2030-01-06T09:00:00Z", "paidAt", "2030-01-06T09:00:00Z");
            orders.put(id, o);
            return new Response(201, Json.of("order", o, "orderToken", "otok-" + id).toString());
        }
        if (path.startsWith("/api/kit/orders/")) {
            JSONObject o = orders.get(path.substring("/api/kit/orders/".length()));
            return o == null ? error(404, "not_found", "No such order.") : ok(Json.of("order", o));
        }
        if (path.equals("/api/kit/host/login")) {
            return "demo".equals(Json.str(in, "code")) ? ok(Json.of("ok", true)) : error(401, "host_auth", "That host code is not right.");
        }
        if (path.equals("/api/kit/host/overview")) {
            JSONArray waiting = new JSONArray();
            JSONArray upcoming = new JSONArray();
            JSONArray guests = new JSONArray();
            for (JSONObject b : bookings.values()) {
                guests.put(b);
                if ("waiting".equals(Json.str(b, "status"))) waiting.put(Json.of("booking", b, "session", sessionFor(b)));
            }
            upcoming.put(Json.of("session", session("s_1", "Morning " + u.noun, u.flow, 3), "bookings", guests));
            JSONArray orderList = new JSONArray();
            for (JSONObject o : orders.values()) orderList.put(o);
            return ok(Json.of("waiting", waiting, "upcoming", upcoming, "events", new JSONArray(), "orders", orderList, "mode", "demo"));
        }
        if (path.startsWith("/api/kit/host/bookings/") && path.endsWith("/admit")) {
            String id = path.substring("/api/kit/host/bookings/".length(), path.length() - "/admit".length());
            JSONObject b = bookings.get(id);
            if (b == null) return error(404, "not_found", "No such booking.");
            Json.put(b, "status", "admitted");
            return ok(Json.of("booking", b));
        }
        if (path.startsWith("/api/kit/host/sessions/") && path.endsWith("/join")) return ok(join("host", u.hostLabel));
        if (path.startsWith("/api/kit/host/sessions/") && path.endsWith("/observe")) {
            return u.observer ? ok(join("observer", "Quality reviewer (observer)")) : error(404, "not_found", "No observer for this use case.");
        }
        return error(404, "not_found", "No such kit API route.");
    }
}
