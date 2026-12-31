package io.meethour.starterkit.web;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitService;
import io.meethour.starterkit.kit.Money;
import io.meethour.starterkit.kit.Theme;
import io.meethour.starterkit.kit.Times;

/**
 * What each page shows: home (theme photo and texts), booking, waiting room, the embedded meeting and the host
 * dashboard, with the use case's features: the payment step (paid bookings), the shop (products), Observe silently
 * (quality review). Each method sets the request attributes its JSP (src/main/webapp/WEB-INF/jsp) uses, and the page's
 * #kit-data JSON for src/main/webapp/js, which does the rest with the kit API. Returns the JSP's name.
 */
final class Pages {

    private final Kit kit;
    private final KitService service;

    Pages(Kit kit, KitService service) {
        this.kit = kit;
        this.service = service;
    }

    private Map<String, Object> useCase() {
        return kit.useCase();
    }

    private Map<String, Object> copy() {
        return Json.map(useCase().get("copy"));
    }

    private Map<String, Object> copy(String part) {
        return Json.map(copy().get(part));
    }

    /** A copy group (copy.pay, copy.shop ...) or null when the use case has none. */
    private Map<String, Object> copyOrNull(String part) {
        return Json.mapOrNull(copy().get(part));
    }

    private boolean demo() {
        return kit.demo();
    }

    /**
     * The page frame (WEB-INF/tags/layout.tag): brand, links, theme colours (light and dark), footer. title: the
     * page's name ("Book"), or null on the home page; page: the #kit-data JSON for the scripts, or null.
     */
    private void layout(HttpServletRequest req, String title, Object page, String... scripts) {
        Map<String, Object> theme = kit.theme();
        Map<String, Object> u = useCase();
        String flow = Json.str(u.get("flow"));
        String appName = kit.appName();
        String description = Json.str(Json.map(theme.get("texts")).get("text2"));
        req.setAttribute("appName", appName);
        req.setAttribute("pageTitle", title == null || title.isEmpty() ? appName : title + " · " + appName);
        req.setAttribute("description", description.isEmpty() ? Json.str(theme.get("summary")) : description);
        req.setAttribute("themeCss", Theme.css(theme));
        req.setAttribute("logo", theme.get("logo") instanceof String l && !l.isEmpty() ? l : null);
        req.setAttribute("brandIcon", Icons.svg(theme.get("icon") instanceof String i && !i.isEmpty() ? i : "video", 20));
        req.setAttribute("demo", demo());
        req.setAttribute("bookLink", Json.list(u.get("pages")).contains("book") || flow.equals("queue"));
        req.setAttribute("bookLabel", kit.fill(flow.equals("queue") ? copy().get("cta") : copy("book").get("title")));
        req.setAttribute("hostLabel", Json.str(u.get("hostLabel")));
        // White-label kits name no video provider on their own pages.
        req.setAttribute("whiteLabel", Boolean.TRUE.equals(u.get("whiteLabel")));
        int year = Instant.ofEpochMilli(Times.nowMs()).atZone(ZoneOffset.UTC).getYear();
        req.setAttribute("copyright", "© " + year + " " + appName + (demo() ? " · Demo mode" : ""));
        req.setAttribute("pageJson", page == null ? null : PageJson.write(page));
        List<String> all = new ArrayList<>(List.of(scripts));
        if (req.getAttribute("shop") != null) {
            all.add("js/shop.js");
        }
        req.setAttribute("scripts", all);
    }

    /** KIT_PUBLIC_URL, or the address the request came in on. */
    static String origin(Kit kit, HttpServletRequest req) {
        String publicUrl = kit.publicUrl();
        if (!publicUrl.isEmpty()) {
            return publicUrl;
        }
        String scheme = req.getScheme();
        int port = req.getServerPort();
        boolean defaultPort = (scheme.equals("http") && port == 80) || (scheme.equals("https") && port == 443) || port <= 0;
        return scheme + "://" + req.getServerName() + (defaultPort ? "" : ":" + port);
    }

    /** [[title, text], ...] from the catalog as [{ title, text, icon }] (texts filled with {noun}, {host} ... when fill). */
    private List<Map<String, Object>> cards(Object pairs, Object icons, String fallbackIcon, boolean fill) {
        List<Object> iconList = Json.list(icons);
        List<Map<String, Object>> out = new ArrayList<>();
        List<Object> list = Json.list(pairs);
        for (int i = 0; i < list.size(); i++) {
            List<Object> pair = Json.list(list.get(i));
            String title = pair.isEmpty() ? "" : Json.str(pair.get(0));
            String text = pair.size() < 2 ? "" : Json.str(pair.get(1));
            Object icon = i < iconList.size() ? iconList.get(i) : fallbackIcon;
            out.add(Json.of("no", i + 1, "title", fill ? kit.fill(title) : title, "text", fill ? kit.fill(text) : text, "icon", Icons.svg(icon, 22)));
        }
        return out;
    }

    // ---- Pages -----------------------------------------------------------------------------------------------------

    /** Home: the theme's banner photo and texts, the call to action, the shop, the feature sections, How it works. */
    String home(HttpServletRequest req) {
        Map<String, Object> t = kit.theme();
        Map<String, Object> u = useCase();
        Map<String, Object> texts = Json.map(t.get("texts"));
        String photo = Json.str(t.get("photo"));
        boolean book = Json.str(u.get("flow")).equals("queue") || Json.list(u.get("pages")).contains("book");
        req.setAttribute("texts", texts);
        req.setAttribute("photo", photo.matches("^https?://.*") ? photo : "/" + photo.replaceFirst("^/+", ""));
        req.setAttribute("cta", book ? "/book" : "/host");
        req.setAttribute("ctaText", kit.fill(copy().get("cta")));
        req.setAttribute("themeSummary", Json.str(t.get("summary")));
        req.setAttribute("useCaseSummary", Json.str(u.get("summary")));
        req.setAttribute("features", cards(texts.get("features"), t.get("featureIcons"), "check", false));
        req.setAttribute("steps", cards(copy().get("steps"), null, "check", true));
        req.setAttribute("videoFeatures", cards(texts.get("videofeatures"), t.get("videoFeatureIcons"), "video", false));
        req.setAttribute("shop", shop(req));
        layout(req, null, null);
        return "home";
    }

    /** Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). */
    String book(HttpServletRequest req) {
        Map<String, Object> u = useCase();
        String flow = Json.str(u.get("flow"));
        Map<String, Object> c = copy("book");
        Map<String, Object> vars = kit.vars();
        req.setAttribute("flow", flow);
        req.setAttribute("picker", List.of("one_to_one", "group", "webinar").contains(flow));
        req.setAttribute("heading", kit.fill(flow.equals("queue") ? copy().get("cta") : c.get("title")));
        req.setAttribute("intro", kit.fill(c.get("intro")));
        req.setAttribute("slotsTitle", kit.fill(c.get("slots")));
        req.setAttribute("sessionsTitle", kit.fill(vars.get("nounPlural")));
        req.setAttribute("timezone", kit.timezone());
        req.setAttribute("nameLabel", kit.fill(Json.truthy(c.get("name")) ? c.get("name") : "Your name"));
        req.setAttribute("emailLabel", kit.fill(Json.truthy(c.get("email")) ? c.get("email") : "E-mail"));
        req.setAttribute("notesLabel", Json.truthy(c.get("notes")) ? kit.fill(c.get("notes")) : null);
        req.setAttribute("submitLabel", kit.fill(Json.truthy(c.get("submit")) ? c.get("submit") : "Book"));
        layout(req, "Book", Json.of("flow", flow, "copy", c, "vars", vars, "timezone", kit.timezone()), "js/book.js");
        return "book";
    }

    /** Waiting room: shows the booking, checks the guest in, opens the meeting when admitted or when it is time. */
    String waiting(HttpServletRequest req, String id) {
        Map<String, Object> u = useCase();
        Map<String, Object> c = new LinkedHashMap<>(copy("waiting"));
        c.put("done", Json.str(copy("book").get("done")));
        c.put("doneText", Json.str(copy("book").get("doneText")));
        // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
        Object demoNote = demo() ? copy("demo").get("booked") : null;
        Map<String, Object> page = Json.of("id", id, "admit", Boolean.TRUE.equals(u.get("admit")), "flow", u.get("flow"), "copy", c, "vars", kit.vars(),
                "timezone", kit.timezone(), "demoNote", demoNote);
        page.putAll(payPage());
        layout(req, "Waiting room", page, "js/waiting.js");
        return "waiting";
    }

    /** The guest's meeting (and the shop under it for use cases that sell). */
    String visit(HttpServletRequest req, String id) {
        Map<String, Object> page = Json.of("id", id, "role", "guest", "copy", copy("visit"), "vars", kit.vars(), "timezone", kit.timezone());
        page.putAll(payPage());
        req.setAttribute("noun", Json.str(kit.vars().get("noun")));
        req.setAttribute("shop", shop(req));
        layout(req, "Video call", page, "js/visit.js");
        return "visit";
    }

    /** Host dashboard: sign in with the host code, waiting and upcoming, Meeting settings, orders, webhooks ... */
    String host(HttpServletRequest req) {
        Map<String, Object> u = useCase();
        Map<String, Object> colors = Json.map(kit.theme().get("colors"));
        String plan = u.get("plan") instanceof String p && !p.isEmpty() ? p : "developer";
        Map<String, Object> page = Json.of(
                "title", kit.fill(copy("host").get("title")), "flow", u.get("flow"), "admit", Boolean.TRUE.equals(u.get("admit")), "copy", copy("host"),
                "vars", kit.vars(), "timezone", kit.timezone(), "hint", demo() ? kit.hostCode() : null,
                "hostLabel", u.get("hostLabel"), "guestLabel", u.get("guestLabel"), "session", u.get("session"), "live", !demo(),
                "colors", Json.of("primary", colors.get("primary"), "dark", colors.get("dark"), "accent", colors.get("accent")),
                // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
                "plan", plan, "planBadge", plan.equals("webinar") ? copy("plan").get("webinar") : null,
                "paidBookings", paidBookings(), "pay", copyOrNull("pay"), "payProvider", kit.paymentMode() != null ? kit.paymentProvider() : null,
                "shop", kit.products().isEmpty() ? null : copyOrNull("shop"),
                "observer", Boolean.TRUE.equals(u.get("observer")) ? copyOrNull("observer") : null,
                // Live mode: sessions whose Meet Hour meeting is scheduled say so.
                "scheduledLabel", copy("demo").get("scheduled") instanceof String s ? s : "Scheduled on Meet Hour");
        layout(req, "Host dashboard", page, "js/host.js");
        return "host";
    }

    /** The host's side of a session: joins as moderator. */
    String hostSession(HttpServletRequest req, String id) {
        layout(req, "Host", Json.of("id", id, "role", "host", "hostLabel", useCase().get("hostLabel"), "vars", kit.vars(), "copy", Map.of()), "js/visit.js");
        return "host-session";
    }

    /** The silent observer's view of a session (use cases with observer: true); null for the others (404). */
    String observe(HttpServletRequest req, String id) {
        Map<String, Object> u = useCase();
        if (!Boolean.TRUE.equals(u.get("observer"))) {
            return null;
        }
        Map<String, Object> observer = copy("observer");
        Map<String, Object> page = Json.of("id", id, "role", "observer", "hostLabel", u.get("hostLabel"), "vars", kit.vars(), "copy", Map.of(),
                "observer", observer, "icons", Json.of("observer", Icons.svg("eye-off", 20)));
        layout(req, observer.get("title") instanceof String s ? s : "Observing", page, "js/visit.js");
        return "host-session";
    }

    /** A plain message page (not found, something went wrong). */
    String message(HttpServletRequest req, String title, String heading, String text) {
        req.setAttribute("heading", heading);
        req.setAttribute("text", text);
        layout(req, title, null);
        return "message";
    }

    // ---- Use case features -----------------------------------------------------------------------------------------

    /** Paid bookings: a new booking is unpaid until the guest pays. */
    private boolean paidBookings() {
        return "booking".equals(kit.paymentMode()) && kit.price() > 0;
    }

    /** What the waiting room and the meeting page need for the payment step (paid bookings). */
    private Map<String, Object> payPage() {
        if (!paidBookings()) {
            return Json.of("pay", null, "payments", null);
        }
        return Json.of("pay", copy("pay"), "payments", kit.payments(), "icons", Json.of("pay", Icons.svg("credit-card", 22)));
    }

    /** The shop panel (payment mode "products": live shopping, fundraising), or null. */
    private Map<String, Object> shop(HttpServletRequest req) {
        List<Map<String, Object>> products = service.productList(origin(kit, req));
        if (products.isEmpty()) {
            return null;
        }
        Map<String, Object> c = copy("shop");
        Map<String, Object> pay = copy("pay");
        String provider = kit.paymentProvider();
        List<Map<String, Object>> cards = new ArrayList<>();
        for (Map<String, Object> p : products) {
            Map<String, Object> card = new LinkedHashMap<>(p);
            card.put("priceText", Money.format(p.get("price"), p.get("currency")));
            cards.add(card);
        }
        String quantity = kit.fill(Json.truthy(c.get("quantity")) ? c.get("quantity") : "Quantity");
        return Json.of("products", cards, "title", kit.fill(Json.truthy(c.get("title")) ? c.get("title") : "Shop"),
                "buy", kit.fill(Json.truthy(c.get("buy")) ? c.get("buy") : "Buy"), "quantity", quantity, "quantities", List.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10),
                "test", provider.equals("test") ? (Json.truthy(pay.get("test")) ? Json.str(pay.get("test")) : "Test payment: no money is taken.") : null,
                "infoIcon", Icons.svg("info", 16), "giftIcon", Icons.svg("gift", 22),
                "json", PageJson.write(Json.of("copy", c, "pay", pay, "provider", provider, "vars", kit.vars())));
    }
}
