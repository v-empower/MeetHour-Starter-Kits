// What the main screens show for a kit (one theme × one use case), as plain data the screens render: texts filled in,
// which buttons and sections appear, what a tap does. Keeping these decisions out of the activities lets the tests go
// through every theme with every use case (ScreenMatrixTest), pay, shop and observe included. Same decisions as the
// React Native app's src/screens.ts.
package io.meethour.starterkit.kit;

import io.meethour.starterkit.api.Models.Booking;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.api.Models.Product;
import io.meethour.starterkit.api.Models.Session;
import io.meethour.starterkit.kit.Features.KitPayments;
import io.meethour.starterkit.kit.Features.Price;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public final class Screens {
    private Screens() {}

    /** A titled text with an icon name (feature cards). */
    public static final class Item {
        public final String title, text, icon;

        Item(String title, String text, String icon) {
            this.title = title;
            this.text = text;
            this.icon = icon;
        }
    }

    // ---- Home -----------------------------------------------------------------------------------------------------

    public static final class HomeModel {
        public String kicker, title, lead, cta;
        /** "book" or "host": where the call to action leads. */
        public String ctaTarget;
        public String featuresTitle, featuresText;
        public List<Item> features;
        public String howText;
        public List<String[]> steps;
        public String videoTitle, videoText;
        public List<Item> videoFeatures;
        public String summary;
        /** Live shopping, fundraising: the shop section. */
        public boolean shop;
        /** The footer credit line: no Meet Hour credit for white-label kits. */
        public String credit;
        public String hostLink;
    }

    public static HomeModel home(Kit kit, KitPayments payments) {
        Theme theme = kit.theme;
        UseCase u = kit.useCase;
        Fill.Filler f = Fill.filler(u);
        HomeModel m = new HomeModel();
        m.kicker = theme.title.toUpperCase(Locale.ROOT);
        m.title = theme.text1;
        m.lead = theme.text2;
        m.cta = f.f(u.cta());
        m.ctaTarget = Kit.hasBooking(u) ? "book" : "host";
        m.featuresTitle = theme.featuresTitle;
        m.featuresText = theme.featuresText;
        m.features = items(theme.features, theme.featureIcons, "check");
        m.howText = u.summary;
        m.steps = new ArrayList<>();
        for (String[] s : u.steps()) m.steps.add(new String[] {f.f(s[0]), f.f(s[1])});
        m.videoTitle = theme.videoTitle;
        m.videoText = theme.videoText;
        m.videoFeatures = items(theme.videoFeatures, theme.videoFeatureIcons, "video");
        m.summary = theme.summary;
        m.shop = Features.sellsProducts(payments);
        m.credit = Features.isWhiteLabel(u) ? "Photo: Unsplash" : "Video meetings by Meet Hour · Photo: Unsplash";
        m.hostLink = u.hostLabel + "? Open the " + u.hostLabel.toLowerCase(Locale.ROOT) + " dashboard";
        return m;
    }

    private static List<Item> items(List<String[]> pairs, List<String> icons, String fallbackIcon) {
        List<Item> out = new ArrayList<>();
        for (int i = 0; i < pairs.size(); i++) {
            out.add(new Item(pairs.get(i)[0], pairs.get(i)[1], i < icons.size() ? icons.get(i) : fallbackIcon));
        }
        return out;
    }

    // ---- Booking --------------------------------------------------------------------------------------------------

    public static final class BookModel {
        /** The header: the use case's booking title, or its call to action for queues. */
        public String title, intro;
        /** "slots" (one-to-one), "sessions" (a timetable with seats: classes, webinars) or "none" (queue). */
        public String picker;
        public String pickerTitle, noSlots, name, email;
        /** The notes field's label, or null when the use case has none. */
        public String notes;
        public String submit;

        /** Where a new booking goes next: "pay" (paid bookings) or "waiting". */
        public String next(String paymentStatus) {
            return Features.needsPayment(paymentStatus) ? "pay" : "waiting";
        }
    }

    public static BookModel book(UseCase u) {
        Fill.Filler f = Fill.filler(u);
        JSONObject c = u.section("book");
        String picker = UseCase.ONE_TO_ONE.equals(u.flow) ? "slots" : u.isGroupOrWebinar() ? "sessions" : "none";
        BookModel m = new BookModel();
        String title = Json.str(c, "title");
        m.title = f.f(UseCase.QUEUE.equals(u.flow) || title.isEmpty() ? u.cta() : title);
        m.intro = f.f(Json.str(c, "intro"));
        m.picker = picker;
        m.pickerTitle = "slots".equals(picker) ? f.f(Json.strOr(c, "slots", "Choose a time")) : f.f(u.nounPlural);
        m.noSlots = f.f(Json.strOr(c, "noSlots", "No free times on this day. Try another day."));
        m.name = f.f(Json.strOr(c, "name", "Your name"));
        m.email = f.f(Json.strOr(c, "email", "E-mail"));
        String notes = Json.str(c, "notes");
        m.notes = notes.isEmpty() ? null : f.f(notes);
        m.submit = f.f(Json.strOr(c, "submit", u.cta()));
        return m;
    }

    /** "3 seats left" / "Full" for a session in the timetable. */
    public static String seatsLabel(UseCase u, int seatsLeft) {
        Fill.Filler f = Fill.filler(u);
        JSONObject c = u.section("book");
        return seatsLeft > 0 ? f.f(Json.strOr(c, "seats", "{count} seats left"), "count", String.valueOf(seatsLeft)) : f.f(Json.strOr(c, "full", "Full"));
    }

    // ---- Waiting room ---------------------------------------------------------------------------------------------

    /** PAY: the payment step first; CHECKIN: "I'm here"; WAIT: wait to be let in; OPEN: join (or join again). */
    public enum WaitingAction { PAY, CHECKIN, WAIT, OPEN }

    public static final class WaitingModel {
        public String title, text;
        public WaitingAction action;
        public String button, badge;
        /** Pulse while waiting to be let in. */
        public boolean pulse, live;
        public String testNotice;
        public List<String[]> rows;
        public List<String> tips;
        /** Admitted and paid: open the meeting by itself. */
        public boolean autoOpen;
        /** Demo mode: nothing is scheduled ahead, the room is made at the first join. */
        public String demoNote;
    }

    public static WaitingModel waiting(UseCase u, Booking booking, Session session, KitPayments payments, String mode) {
        Fill.Filler f = Fill.filler(u);
        String time = Fill.formatTime(session.startsAt);
        String[] extra = {"time", time, "title", session.title};
        JSONObject w = u.section("waiting");
        Map<String, String> pay = Features.payCopy(u);
        String status = booking.status;
        Price price = Features.bookingPrice(booking.amount, booking.currency, payments);
        WaitingModel m = new WaitingModel();
        m.rows = new ArrayList<>();
        m.rows.add(new String[] {"When", time});
        m.rows.add(new String[] {"Length", session.durationMin + " min"});
        m.rows.add(new String[] {"Name", booking.name});
        boolean needsPayment = Features.needsPayment(booking.paymentStatus);
        if (Features.isPaid(booking.paymentStatus) || needsPayment) {
            String amount = price == null ? "" : Features.formatMoney(price.amount, price.currency) + " · ";
            m.rows.add(new String[] {pay.get("title"), amount + (needsPayment ? pay.get("unpaid") : pay.get("paid"))});
        }
        m.live = "live".equals(session.status);
        m.tips = u.tips();
        m.demoNote = Features.demoBookedNote(u, mode);
        String done = u.text("book", "done");
        String doneText = u.text("book", "doneText");
        if (needsPayment) {
            m.title = f.f(done, extra);
            m.text = pay.get("required");
            m.action = WaitingAction.PAY;
            m.button = Features.payLabel(pay, price);
            m.badge = pay.get("unpaid");
            m.live = false;
            m.testNotice = Features.isTestPayments(payments) ? pay.get("test") : null;
            return m;
        }
        if (!u.admit) {
            m.title = f.f(done, extra);
            m.text = f.f(doneText, extra);
            m.action = WaitingAction.OPEN;
            m.button = f.f(Json.str(w, "checkin"), extra);
            return m;
        }
        if ("admitted".equals(status) || "joined".equals(status)) {
            m.title = f.f(Json.str(w, "title"), extra);
            m.action = WaitingAction.OPEN;
            m.autoOpen = "admitted".equals(status);
            m.text = "joined".equals(status) ? "You joined this " + u.noun + " earlier." : f.f(Json.str(w, "admitted"), extra);
            m.button = "joined".equals(status) ? "Join again" : f.f(Json.str(w, "admitted"), extra);
            return m;
        }
        if ("waiting".equals(status)) {
            m.title = f.f(Json.str(w, "title"), extra);
            m.text = f.f(Json.str(w, "text"), extra);
            m.action = WaitingAction.WAIT;
            m.badge = f.f(Json.str(w, "title"), extra);
            m.pulse = true;
            return m;
        }
        m.title = f.f(Json.str(w, "title"), extra);
        m.text = f.f(doneText, extra);
        m.action = WaitingAction.CHECKIN;
        m.button = f.f(Json.str(w, "checkin"), extra);
        return m;
    }

    // ---- Payment step ---------------------------------------------------------------------------------------------

    public static final class PayModel {
        public String title, amount, label;
        public boolean paid;
        public String status, required, button, testNotice, redirect, back;
        /** Demo mode: nothing is scheduled ahead, the room is made at the first join. */
        public String demoNote;
    }

    public static PayModel pay(UseCase u, Booking booking, KitPayments payments, String mode) {
        Map<String, String> pay = Features.payCopy(u);
        Price price = Features.bookingPrice(booking.amount, booking.currency, payments);
        PayModel m = new PayModel();
        m.paid = Features.isPaid(booking.paymentStatus) || "none".equals(booking.paymentStatus);
        m.title = pay.get("title");
        m.amount = price == null ? null : Features.formatMoney(price.amount, price.currency);
        m.label = payments == null ? null : payments.label;
        m.status = m.paid ? pay.get("paid") : pay.get("unpaid");
        m.required = pay.get("required");
        m.button = Features.payLabel(pay, price);
        m.testNotice = Features.isTestPayments(payments) ? pay.get("test") : null;
        m.redirect = pay.get("redirect");
        m.back = pay.get("back");
        m.demoNote = Features.demoBookedNote(u, mode);
        return m;
    }

    // ---- Shop -----------------------------------------------------------------------------------------------------

    public static final class ShopItem {
        public final String id, name, description, price, buyLabel;

        ShopItem(String id, String name, String description, String price, String buyLabel) {
            this.id = id;
            this.name = name;
            this.description = description;
            this.price = price;
            this.buyLabel = buyLabel;
        }
    }

    public static final class ShopModel {
        public String title, buy, quantity, ordered, ordersTitle, testNotice, paid, unpaid, redirect, back, nameLabel, emailLabel;
        public List<ShopItem> items;

        /** "Give · $50.00": the order button for a quantity. */
        public String orderButton(int price, String currency, int quantity) {
            return buy + " · " + Features.formatMoney(Features.orderTotal(price, quantity), currency);
        }
    }

    public static ShopModel shop(UseCase u, KitPayments payments, List<Product> products) {
        Fill.Filler f = Fill.filler(u);
        Map<String, String> shop = Features.shopCopy(u);
        Map<String, String> pay = Features.payCopy(u);
        ShopModel m = new ShopModel();
        m.title = f.f(shop.get("title"));
        m.buy = shop.get("buy");
        m.quantity = shop.get("quantity");
        m.ordered = shop.get("ordered");
        m.ordersTitle = shop.get("orders");
        m.testNotice = Features.isTestPayments(payments) ? pay.get("test") : null;
        m.paid = pay.get("paid");
        m.unpaid = pay.get("unpaid");
        m.redirect = pay.get("redirect");
        m.back = pay.get("back");
        m.nameLabel = f.f(Json.strOr(u.section("book"), "name", "Your name"));
        m.emailLabel = f.f(Json.strOr(u.section("book"), "email", "E-mail"));
        m.items = new ArrayList<>();
        for (Product p : products) {
            m.items.add(new ShopItem(p.id, p.name, p.description == null ? "" : p.description, Features.formatMoney(p.price, p.currency),
                shop.get("buy") + ": " + p.name));
        }
        return m;
    }

    /** The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case). */
    public static List<Product> catalogProducts(UseCase u) {
        List<Product> out = new ArrayList<>();
        for (UseCase.CatalogProduct p : u.products) out.add(new Product(p.id, p.name, p.description, p.price, p.currency, p.image));
        return out;
    }

    // ---- Host dashboard -------------------------------------------------------------------------------------------

    public static final class OrdersCopy {
        public final String title, empty, paid, unpaid;

        OrdersCopy(String title, String empty, String paid, String unpaid) {
            this.title = title;
            this.empty = empty;
            this.paid = paid;
            this.unpaid = unpaid;
        }
    }

    public static final class HostModel {
        public String title, waitingTitle, upcomingTitle, admit, join, empty;
        /** Webinar plan use cases: the plan badge. */
        public String planBadge;
        /** Quality review: "Observe silently" on each session (null otherwise) and its hint. */
        public String observeButton, observeHint;
        /** Use cases that sell: the orders card (null otherwise). */
        public OrdersCopy orders;
        /** Classes and webinars: the host adds sessions. */
        public boolean canAdd;
        boolean admitFlow;
        String paid, unpaid, mode;
        UseCase useCase;

        public boolean showWaiting(int waitingCount) {
            return admitFlow || waitingCount > 0;
        }

        /** "Jordan Reyes (Paid)": a guest with the booking's payment status. */
        public String guestLine(String name, String paymentStatus) {
            if ("paid".equals(paymentStatus)) return name + " (" + paid + ")";
            if ("unpaid".equals(paymentStatus)) return name + " (" + unpaid + ")";
            return name;
        }

        /** Live mode: "Scheduled on Meet Hour" for a session whose meeting exists (null otherwise). */
        public String scheduled(boolean hasMeeting) {
            return Features.scheduledLabel(useCase, mode, hasMeeting);
        }
    }

    public static HostModel host(UseCase u, KitPayments payments, String mode) {
        Fill.Filler f = Fill.filler(u);
        Map<String, String> pay = Features.payCopy(u);
        Map<String, String> shop = Features.shopCopy(u);
        Map<String, String> obs = Features.observerCopy(u);
        JSONObject h = u.section("host");
        HostModel m = new HostModel();
        m.title = f.f(Json.str(h, "title"));
        m.waitingTitle = f.f(Json.str(h, "waiting"));
        m.upcomingTitle = f.f(Json.str(h, "upcoming"));
        m.admit = f.f(Json.str(h, "admit"));
        m.join = f.f(Json.str(h, "join"));
        m.empty = f.f(Json.str(h, "empty"));
        m.planBadge = Features.planBadge(u);
        if (Features.hasObserver(u)) {
            m.observeButton = obs.get("button");
            m.observeHint = obs.get("hint");
        }
        m.orders = Features.sellsProducts(payments) ? new OrdersCopy(shop.get("orders"), shop.get("empty"), pay.get("paid"), pay.get("unpaid")) : null;
        m.canAdd = u.isGroupOrWebinar();
        m.admitFlow = u.admit;
        m.paid = pay.get("paid");
        m.unpaid = pay.get("unpaid");
        m.mode = mode;
        m.useCase = u;
        return m;
    }

    // ---- Meetings -------------------------------------------------------------------------------------------------

    public static final class VisitModel {
        public String title, leave, ended;
        /** Use cases that sell: the shop button in the meeting bar (null otherwise). */
        public String shopButton;
    }

    public static VisitModel visit(UseCase u, KitPayments payments) {
        Fill.Filler f = Fill.filler(u);
        VisitModel m = new VisitModel();
        m.title = f.f(u.text("visit", "title"));
        String leave = u.text("visit", "leave");
        m.leave = f.f(leave.isEmpty() ? "Leave" : leave);
        m.ended = f.f(u.text("visit", "ended"));
        m.shopButton = Features.sellsProducts(payments) ? f.f(Features.shopCopy(u).get("title")) : null;
        return m;
    }

    public static final class ObserveModel {
        public String title, notice, loading;
        public Conference.MeetHourOptions options;
    }

    /** The silent observer's meeting: its title, the bar's notice (visible in demo mode) and the SDK options. */
    public static ObserveModel observe(UseCase u, Join join) {
        Map<String, String> obs = Features.observerCopy(u);
        ObserveModel m = new ObserveModel();
        m.title = obs.get("title");
        m.notice = join.observerVisible ? obs.get("visible") : obs.get("hint");
        m.loading = obs.get("title") + "…";
        m.options = Conference.meetHourOptions(join, null, null, true);
        return m;
    }

    /** Empty list helper for screens. */
    public static <T> List<T> none() {
        return Collections.emptyList();
    }
}
