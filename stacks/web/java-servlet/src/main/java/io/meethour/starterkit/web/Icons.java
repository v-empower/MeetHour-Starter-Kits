package io.meethour.starterkit.web;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

import com.fasterxml.jackson.core.type.TypeReference;

import io.meethour.starterkit.kit.Json;

/**
 * Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
 * src/main/resources/icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
 */
public final class Icons {

    private static final Map<String, String> ICONS = load();

    private Icons() {}

    private static Map<String, String> load() {
        try (InputStream in = Icons.class.getResourceAsStream("/icons/feather.json")) {
            if (in == null) {
                throw new IllegalStateException("icons/feather.json is missing");
            }
            return Json.MAPPER.readValue(in, new TypeReference<Map<String, String>>() {});
        } catch (IOException e) {
            throw new IllegalStateException("icons/feather.json cannot be read", e);
        }
    }

    /** An icon as inline SVG markup (trusted: it comes from feather.json, never from user input); unknown names: a circle. */
    public static String svg(Object name, int size) {
        String key = name instanceof String s && ICONS.containsKey(s) ? s : "circle";
        String svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" + size + "\" height=\"" + size + "\" viewBox=\"0 0 24 24\" fill=\"none\" "
                + "stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"feather feather-" + key + "\" "
                + "aria-hidden=\"true\" focusable=\"false\">" + ICONS.get(key) + "</svg>";
        return "<span style=\"display:inline-flex;line-height:0\">" + svg + "</span>";
    }

    public static String svg(Object name) {
        return svg(name, 22);
    }
}
