// The kit API's objects (contract/kit-api.md › Objects), read from its JSON answers. Missing or odd fields read as
// empty values, so an older or newer kit server never crashes a screen.
package io.meethour.starterkit.api;

import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Json;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class Models {
    private Models() {}

    /** One meeting: a booked slot, a class, a webinar, a queue call. */
    public static final class Session {
        public final String id, title, kind, startsAt, status;
        public final int durationMin, capacity, seatsLeft;
        public final boolean hasMeeting;

        public Session(String id, String title, String kind, String startsAt, int durationMin, int capacity, int seatsLeft,
                       String status, boolean hasMeeting) {
            this.id = id; this.title = title; this.kind = kind; this.startsAt = startsAt; this.durationMin = durationMin;
            this.capacity = capacity; this.seatsLeft = seatsLeft; this.status = status; this.hasMeeting = hasMeeting;
        }

        public static Session from(JSONObject o) {
            return new Session(Json.str(o, "id"), Json.str(o, "title"), Json.str(o, "kind"), Json.str(o, "startsAt"),
                Json.intOr(o, "durationMin", 30), Json.intOr(o, "capacity", 1), Json.intOr(o, "seatsLeft", 0),
                Json.strOr(o, "status", "scheduled"), Json.bool(o, "hasMeeting"));
        }
    }

    /** One guest's place in a session. */
    public static final class Booking {
        public final String id, sessionId, name, email, notes, status;
        /** "none" | "unpaid" | "paid" ("" from a 1.0 server). */
        public final String paymentStatus;
        public final Integer amount;
        public final String currency;
        public final String createdAt, updatedAt;

        public Booking(String id, String sessionId, String name, String email, String notes, String status, String paymentStatus,
                       Integer amount, String currency, String createdAt, String updatedAt) {
            this.id = id; this.sessionId = sessionId; this.name = name; this.email = email; this.notes = notes;
            this.status = status; this.paymentStatus = paymentStatus; this.amount = amount; this.currency = currency;
            this.createdAt = createdAt; this.updatedAt = updatedAt;
        }

        public static Booking from(JSONObject o) {
            return new Booking(Json.str(o, "id"), Json.str(o, "sessionId"), Json.str(o, "name"), Json.str(o, "email"),
                Json.str(o, "notes"), Json.strOr(o, "status", "booked"), Json.str(o, "paymentStatus"), Json.intOrNull(o, "amount"),
                Json.strOrNull(o, "currency"), Json.str(o, "createdAt"), Json.str(o, "updatedAt"));
        }

        public Booking withStatus(String newStatus) {
            return new Booking(id, sessionId, name, email, notes, newStatus, paymentStatus, amount, currency, createdAt, updatedAt);
        }

        public Booking withPaymentStatus(String newPaymentStatus) {
            return new Booking(id, sessionId, name, email, notes, status, newPaymentStatus, amount, currency, createdAt, updatedAt);
        }
    }

    /** A product a use case sells (live shopping) or a gift (fundraising). Amounts in minor units (cents). */
    public static final class Product {
        public final String id, name, description, currency, imageUrl;
        public final int price;

        public Product(String id, String name, String description, int price, String currency, String imageUrl) {
            this.id = id; this.name = name; this.description = description; this.price = price; this.currency = currency;
            this.imageUrl = imageUrl;
        }

        public static Product from(JSONObject o) {
            return new Product(Json.str(o, "id"), Json.str(o, "name"), Json.str(o, "description"), Json.intOr(o, "price", 0),
                Json.strOr(o, "currency", "USD"), Json.str(o, "imageUrl"));
        }
    }

    /** One purchase of a product. */
    public static final class Order {
        public final String id, productId, productName, currency, buyerName, buyerEmail, status, createdAt, paidAt;
        public final int quantity, amount;

        public Order(String id, String productId, String productName, int quantity, int amount, String currency, String buyerName,
                     String buyerEmail, String status, String createdAt, String paidAt) {
            this.id = id; this.productId = productId; this.productName = productName; this.quantity = quantity;
            this.amount = amount; this.currency = currency; this.buyerName = buyerName; this.buyerEmail = buyerEmail;
            this.status = status; this.createdAt = createdAt; this.paidAt = paidAt;
        }

        public static Order from(JSONObject o) {
            return new Order(Json.str(o, "id"), Json.str(o, "productId"), Json.str(o, "productName"), Json.intOr(o, "quantity", 1),
                Json.intOr(o, "amount", 0), Json.strOr(o, "currency", "USD"), Json.str(o, "buyerName"), Json.str(o, "buyerEmail"),
                Json.strOr(o, "status", "unpaid"), Json.str(o, "createdAt"), Json.strOrNull(o, "paidAt"));
        }
    }

    /** What the Meet Hour SDK needs to join (the join answer). */
    public static final class Join {
        public final String domain, meetingId, jwt, passcode, apiKey, displayName, role, expiresAt, joinUrl;
        public final boolean demo;
        /** conference.toolbar (null when the server sent none), conference.config, conference.featureFlags. */
        public final List<String> toolbar;
        public final JSONObject config;
        public final JSONObject featureFlags;
        /** Observer joins in demo mode: the demo token has no ghost mode, so the observer is visible to the others. */
        public final boolean observerVisible;
        public final JSONObject raw;

        private Join(JSONObject o) {
            raw = o;
            domain = Json.str(o, "domain");
            meetingId = Json.str(o, "meetingId");
            jwt = Json.str(o, "jwt");
            passcode = Json.str(o, "passcode");
            apiKey = Json.str(o, "apiKey");
            displayName = Json.str(o, "displayName");
            role = Json.strOr(o, "role", "guest");
            demo = Json.bool(o, "demo");
            expiresAt = Json.strOrNull(o, "expiresAt");
            joinUrl = Json.strOrNull(o, "joinUrl");
            JSONObject conf = Json.obj(o, "conference");
            toolbar = conf != null && Json.arr(conf, "toolbar") != null ? Json.strings(Json.arr(conf, "toolbar")) : null;
            config = Json.objOrEmpty(conf, "config");
            featureFlags = Json.objOrEmpty(conf, "featureFlags");
            observerVisible = Json.bool(o, "observerVisible");
        }

        public static Join from(JSONObject o) {
            return new Join(o == null ? new JSONObject() : o);
        }
    }

    /** GET /api/kit/config. */
    public static final class ServerConfig {
        public final String mode;
        public final String appName;
        public final JSONObject theme;
        public final JSONObject useCase;
        public final String conferenceDomain;
        public final String hostCodeHint;
        /** 1.1 servers answer payments (null when the use case takes none); 1.0 servers leave it out. */
        public final boolean paymentsSaid;
        public final Features.KitPayments payments;
        public final JSONObject raw;

        private ServerConfig(JSONObject o) {
            raw = o;
            mode = "live".equals(Json.str(o, "mode")) ? "live" : "demo";
            appName = Json.strOrNull(o, "appName");
            theme = Json.obj(o, "theme");
            useCase = Json.obj(o, "useCase");
            conferenceDomain = Json.str(Json.obj(o, "conference"), "domain");
            hostCodeHint = Json.strOrNull(o, "hostCodeHint");
            paymentsSaid = o.has("payments");
            payments = Features.KitPayments.fromJson(Json.obj(o, "payments"));
        }

        public static ServerConfig from(JSONObject o) {
            return new ServerConfig(o == null ? new JSONObject() : o);
        }
    }

    /** A free (or taken) time for one-to-one flows. */
    public static final class Slot {
        public final String startsAt;
        public final boolean available;

        public Slot(String startsAt, boolean available) {
            this.startsAt = startsAt;
            this.available = available;
        }
    }

    public static final class Slots {
        public final String date, timezone;
        public final List<Slot> slots;

        Slots(JSONObject o) {
            date = Json.str(o, "date");
            timezone = Json.strOrNull(o, "timezone");
            List<Slot> list = new ArrayList<>();
            for (JSONObject s : Json.objects(Json.arr(o, "slots"))) list.add(new Slot(Json.str(s, "startsAt"), Json.bool(s, "available")));
            slots = list;
        }
    }

    /** 201 from POST /bookings: keep guestToken, it is the only key to the booking. */
    public static final class Booked {
        public final Booking booking;
        public final Session session;
        public final String guestToken;

        Booked(JSONObject o) {
            booking = Booking.from(Json.objOrEmpty(o, "booking"));
            session = Session.from(Json.objOrEmpty(o, "session"));
            guestToken = Json.str(o, "guestToken");
        }
    }

    /** { booking, session }. */
    public static final class BookingView {
        public final Booking booking;
        public final Session session;

        public BookingView(Booking booking, Session session) {
            this.booking = booking;
            this.session = session;
        }

        static BookingView from(JSONObject o) {
            return new BookingView(Booking.from(Json.objOrEmpty(o, "booking")), Session.from(Json.objOrEmpty(o, "session")));
        }
    }

    /** POST /bookings/{id}/pay: Stripe → checkoutUrl to open; test payments → the booking, paid at once. */
    public static final class PayAnswer {
        public final Booking booking;
        public final String checkoutUrl;

        PayAnswer(JSONObject o) {
            booking = Booking.from(Json.objOrEmpty(o, "booking"));
            checkoutUrl = Json.strOrNull(o, "checkoutUrl");
        }
    }

    /** 201 from POST /orders: keep orderToken, it is the only key to the order. */
    public static final class OrderAnswer {
        public final Order order;
        public final String orderToken;
        public final String checkoutUrl;

        OrderAnswer(JSONObject o) {
            order = Order.from(Json.objOrEmpty(o, "order"));
            orderToken = Json.str(o, "orderToken");
            checkoutUrl = Json.strOrNull(o, "checkoutUrl");
        }
    }

    public static final class WebhookEvent {
        public final String id, type, meetingId, receivedAt;
        public final boolean verified;

        WebhookEvent(JSONObject o) {
            id = Json.str(o, "id");
            type = Json.str(o, "type");
            meetingId = Json.str(o, "meetingId");
            receivedAt = Json.str(o, "receivedAt");
            verified = Json.bool(o, "verified");
        }

        public static WebhookEvent from(JSONObject o) {
            return new WebhookEvent(o == null ? new JSONObject() : o);
        }
    }

    /** GET /host/overview. */
    public static final class Overview {
        public final List<BookingView> waiting = new ArrayList<>();
        public final List<Upcoming> upcoming = new ArrayList<>();
        public final List<WebhookEvent> events = new ArrayList<>();
        /** 1.1: the latest orders (use cases that sell); empty from 1.0 servers. */
        public final List<Order> orders = new ArrayList<>();
        public final String mode;

        Overview(JSONObject o) {
            for (JSONObject w : Json.objects(Json.arr(o, "waiting"))) waiting.add(BookingView.from(w));
            for (JSONObject u : Json.objects(Json.arr(o, "upcoming"))) upcoming.add(new Upcoming(u));
            for (JSONObject e : Json.objects(Json.arr(o, "events"))) events.add(new WebhookEvent(e));
            for (JSONObject r : Json.objects(Json.arr(o, "orders"))) orders.add(Order.from(r));
            mode = "live".equals(Json.str(o, "mode")) ? "live" : "demo";
        }
    }

    public static final class Upcoming {
        public final Session session;
        public final List<Booking> bookings = new ArrayList<>();

        Upcoming(JSONObject o) {
            session = Session.from(Json.objOrEmpty(o, "session"));
            for (JSONObject b : Json.objects(Json.arr(o, "bookings"))) bookings.add(Booking.from(b));
        }
    }

    public static final class Contact {
        public final String id, name, email;

        Contact(JSONObject o) {
            id = Json.str(o, "id");
            name = Json.str(o, "name");
            email = Json.str(o, "email");
        }
    }

    public static final class Recording {
        public final String name, date, duration, meetingId;

        Recording(JSONObject o) {
            name = Json.str(o, "name");
            date = Json.str(o, "date");
            duration = o.opt("duration") == null ? "" : String.valueOf(o.opt("duration")).replace("null", "");
            meetingId = Json.str(o, "meetingId");
        }
    }
}
