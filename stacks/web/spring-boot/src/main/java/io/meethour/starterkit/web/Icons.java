package io.meethour.starterkit.web;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

import com.fasterxml.jackson.core.type.TypeReference;

import io.meethour.starterkit.kit.Json;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;

/**
 * Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
 * src/main/resources/icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
 */
@Component("icons")
public class Icons {

    private final Map<String, String> icons;

    public Icons() {
        try (InputStream in = new ClassPathResource("icons/feather.json").getInputStream()) {
            icons = Json.MAPPER.readValue(in, new TypeReference<Map<String, String>>() {});
        } catch (IOException e) {
            throw new IllegalStateException("icons/feather.json is missing", e);
        }
    }

    public String svg(Object name) {
        return svg(name, 22, null);
    }

    public String svg(Object name, int size) {
        return svg(name, size, null);
    }

    public String svg(Object name, int size, String label) {
        String key = name instanceof String s && icons.containsKey(s) ? s : "circle";
        String a11y = label != null
                ? "aria-hidden=\"false\" focusable=\"false\" role=\"img\" aria-label=\"" + HtmlUtils.htmlEscape(label) + "\""
                : "aria-hidden=\"true\" focusable=\"false\"";
        String svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" + size + "\" height=\"" + size + "\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" "
                + "stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"feather feather-" + HtmlUtils.htmlEscape(key) + "\" " + a11y + ">"
                + icons.getOrDefault(key, "") + "</svg>";
        return "<span style=\"display:inline-flex;line-height:0\">" + svg + "</span>";
    }
}
