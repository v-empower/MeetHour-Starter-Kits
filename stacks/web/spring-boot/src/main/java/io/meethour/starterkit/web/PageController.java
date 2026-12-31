package io.meethour.starterkit.web;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard.
 * Each page gets its texts here (the #kit-data JSON); src/main/resources/static/js/*.js does the rest with the kit API.
 */
@Controller
public class PageController {

    private static final String ID = "{id:[A-Za-z0-9_-]+}";

    private final Kit kit;
    private final Layout layout;
    private final Icons icons;

    public PageController(Kit kit, Layout layout, Icons icons) {
        this.kit = kit;
        this.layout = layout;
        this.icons = icons;
    }

    /** The shop's data (use cases that sell products or take gifts) for static/js/kit.js, or null. */
    private Map<String, Object> shop() {
        Map<String, Object> p = kit.payments();
        if (p == null || !"products".equals(p.get("mode"))) {
            return null;
        }
        String icon = "fundraising".equals(kit.useCase().get("key")) ? "heart" : "shopping-bag";
        return Json.of("copy", copy("shop"), "pay", copy("pay"), "provider", p.get("provider"), "icon", icons.svg(icon));
    }

    private Map<String, Object> copy(String part) {
        return Json.map(Json.map(kit.useCase().get("copy")).get(part));
    }

    @GetMapping("/")
    public String home(Model model) {
        Map<String, Object> u = kit.useCase();
        Map<String, Object> t = kit.theme();
        String photo = Json.str(t.get("photo"));
        Map<String, Object> shop = shop();
        layout.apply(model, null, shop == null ? null : Json.of("shop", shop));
        model.addAttribute("shop", shop != null);
        model.addAttribute("t", t);
        model.addAttribute("texts", Json.map(t.get("texts")));
        model.addAttribute("u", u);
        model.addAttribute("photo", photo.matches("^https?://.*") ? photo : "/" + photo.replaceFirst("^/", ""));
        model.addAttribute("cta", "queue".equals(u.get("flow")) || Json.list(u.get("pages")).contains("book") ? "/book" : "/host");
        model.addAttribute("ctaText", kit.fill(Json.map(u.get("copy")).get("cta")));
        Map<String, Object> texts = Json.map(t.get("texts"));
        model.addAttribute("features", items(texts.get("features"), t.get("featureIcons"), "check", false));
        model.addAttribute("steps", items(Json.map(u.get("copy")).get("steps"), null, null, true));
        model.addAttribute("videoFeatures", items(texts.get("videofeatures"), t.get("videoFeatureIcons"), "video", false));
        return "home";
    }

    /** [title, text] pairs as { icon, title, text } for the template (fill: the use case's texts with {noun} ...). */
    private List<Map<String, Object>> items(Object pairs, Object icons, String fallbackIcon, boolean fill) {
        List<Object> iconList = Json.list(icons);
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        List<Object> list = Json.list(pairs);
        for (int i = 0; i < list.size(); i++) {
            List<Object> pair = Json.list(list.get(i));
            Object title = pair.size() > 0 ? pair.get(0) : "";
            Object text = pair.size() > 1 ? pair.get(1) : "";
            out.add(Json.of("no", i + 1, "icon", i < iconList.size() ? iconList.get(i) : fallbackIcon,
                    "title", fill ? kit.fill(title) : Json.str(title), "text", fill ? kit.fill(text) : Json.str(text)));
        }
        return out;
    }

    @GetMapping("/book")
    public String book(Model model) {
        Map<String, Object> u = kit.useCase();
        String flow = Json.str(u.get("flow"));
        Map<String, Object> copy = copy("book");
        Map<String, Object> page = Json.of("flow", flow, "copy", copy, "vars", kit.vars(), "timezone", kit.timezone());
        layout.apply(model, "Book", page);
        model.addAttribute("flow", flow);
        model.addAttribute("copy", copy);
        model.addAttribute("heading", kit.fill(flow.equals("queue") ? Json.map(u.get("copy")).get("cta") : copy.get("title")));
        model.addAttribute("picker", List.of("one_to_one", "group", "webinar").contains(flow));
        model.addAttribute("timezone", kit.timezone());
        model.addAttribute("intro", kit.fill(copy.get("intro") != null ? copy.get("intro") : ""));
        model.addAttribute("slotsTitle", kit.fill(copy.get("slots") != null ? copy.get("slots") : ""));
        model.addAttribute("sessionsTitle", kit.fill(kit.vars().get("nounPlural")));
        model.addAttribute("nameLabel", kit.fill(copy.get("name") != null ? copy.get("name") : "Your name"));
        model.addAttribute("emailLabel", kit.fill(copy.get("email") != null ? copy.get("email") : "E-mail"));
        model.addAttribute("notesLabel", Json.truthy(copy.get("notes")) ? kit.fill(copy.get("notes")) : null);
        model.addAttribute("submitLabel", kit.fill(copy.get("submit") != null ? copy.get("submit") : "Book"));
        model.addAttribute("scripts", List.of("js/book.js"));
        return "book";
    }

    @GetMapping("/visit/" + ID + "/waiting")
    public String waiting(@PathVariable String id, Model model) {
        Map<String, Object> u = kit.useCase();
        Map<String, Object> book = copy("book");
        Map<String, Object> copy = new LinkedHashMap<>(copy("waiting"));
        copy.put("done", book.get("done") != null ? book.get("done") : "");
        copy.put("doneText", book.get("doneText") != null ? book.get("doneText") : "");
        layout.apply(model, "Waiting room", Json.of("id", id, "admit", Boolean.TRUE.equals(u.get("admit")), "flow", u.get("flow"), "copy", copy,
                "vars", kit.vars(), "timezone", kit.timezone(), "payments", kit.payments(), "payCopy", copy("pay"),
                "demoNote", kit.demo() ? copy("demo").get("booked") : null));
        model.addAttribute("scripts", List.of("js/waiting.js"));
        return "waiting";
    }

    @GetMapping("/visit/" + ID)
    public String visit(@PathVariable String id, Model model) {
        layout.apply(model, "Video call", Json.of("id", id, "role", "guest", "copy", copy("visit"), "vars", kit.vars(), "shop", shop()));
        model.addAttribute("noun", kit.vars().get("noun"));
        model.addAttribute("scripts", List.of("js/visit.js"));
        return "visit";
    }

    @GetMapping("/host")
    public String host(Model model) {
        Map<String, Object> u = kit.useCase();
        Map<String, Object> c = Json.map(kit.theme().get("colors"));
        Map<String, Object> page = Json.of("title", kit.fill(copy("host").get("title")), "flow", u.get("flow"), "admit", Boolean.TRUE.equals(u.get("admit")),
                "copy", copy("host"), "vars", kit.vars(), "timezone", kit.timezone(), "hint", kit.demo() ? kit.hostCode() : null,
                "hostLabel", u.get("hostLabel"), "guestLabel", u.get("guestLabel"), "session", u.get("session"), "live", !kit.demo(),
                "colors", Json.of("primary", c.get("primary"), "dark", c.get("dark"), "accent", c.get("accent")));
        Map<String, Object> p = kit.payments();
        page.put("sells", p != null && "products".equals(p.get("mode")));
        page.put("observer", Boolean.TRUE.equals(u.get("observer")));
        page.put("planBadge", "webinar".equals(u.get("plan")) ? copy("plan").get("webinar") : null);
        page.put("shopCopy", copy("shop"));
        page.put("payCopy", copy("pay"));
        page.put("observerCopy", copy("observer"));
        page.put("scheduledLabel", copy("demo").get("scheduled"));
        layout.apply(model, "Host dashboard", page);
        model.addAttribute("scripts", List.of("js/host.js"));
        return "host";
    }

    @GetMapping("/host/session/" + ID)
    public String hostSession(@PathVariable String id, Model model) {
        layout.apply(model, "Host", Json.of("id", id, "role", "host", "hostLabel", kit.useCase().get("hostLabel"), "vars", kit.vars(), "copy", Map.of(),
                "observerCopy", copy("observer")));
        model.addAttribute("scripts", List.of("js/visit.js"));
        return "host-session";
    }
}
