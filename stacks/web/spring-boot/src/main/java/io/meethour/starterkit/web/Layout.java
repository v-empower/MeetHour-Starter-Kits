package io.meethour.starterkit.web;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Theme;
import io.meethour.starterkit.kit.Times;

import org.springframework.stereotype.Component;
import org.springframework.ui.Model;

/** The page frame (src/main/resources/templates/layout.html): brand, links, theme colours (light and dark), footer. */
@Component
public class Layout {

    private final Kit kit;
    private final Icons icons;
    private final Assets assets;

    public Layout(Kit kit, Icons icons, Assets assets) {
        this.kit = kit;
        this.icons = icons;
        this.assets = assets;
    }

    /** title: the page's name ("Book"), or null for the home page; page: the #kit-data JSON for public/js, or null. */
    public void apply(Model model, String title, Object page) {
        Map<String, Object> theme = kit.theme();
        Map<String, Object> u = kit.useCase();
        Map<String, Object> texts = Json.map(theme.get("texts"));
        String description = Json.str(texts.get("text2"));
        String flow = Json.str(u.get("flow"));
        Map<String, Object> copy = Json.map(u.get("copy"));
        String appName = kit.appName();
        model.addAttribute("appName", appName);
        model.addAttribute("pageTitle", title == null || title.isEmpty() ? appName : title + " · " + appName);
        model.addAttribute("description", description.isEmpty() ? Json.str(theme.get("summary")) : description);
        model.addAttribute("themeCss", Theme.css(theme));
        model.addAttribute("kitTheme", theme);
        model.addAttribute("kitUseCase", u);
        model.addAttribute("logo", theme.get("logo") instanceof String l && !l.isEmpty() ? l : null);
        model.addAttribute("mode", kit.mode());
        model.addAttribute("demo", kit.demo());
        model.addAttribute("bookLink", Json.list(u.get("pages")).contains("book") || flow.equals("queue"));
        model.addAttribute("bookLabel", kit.fill(flow.equals("queue") ? copy.get("cta") : Json.map(copy.get("book")).get("title")));
        model.addAttribute("hostLabel", Json.str(u.get("hostLabel")));
        model.addAttribute("whiteLabel", Boolean.TRUE.equals(u.get("whiteLabel")));
        model.addAttribute("year", Instant.ofEpochMilli(Times.nowMs()).atZone(ZoneOffset.UTC).getYear());
        model.addAttribute("icons", icons);
        model.addAttribute("assets", assets);
        model.addAttribute("pageJson", page == null ? null : PageJson.write(page));
        model.addAttribute("scripts", List.of());
    }
}
