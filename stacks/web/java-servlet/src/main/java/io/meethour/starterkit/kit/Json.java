package io.meethour.starterkit.kit;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** JSON helpers: kit/catalog.json and kit.config.json are read as plain maps and lists, like the other kit stacks. */
public final class Json {

    public static final ObjectMapper MAPPER = new ObjectMapper().configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    private Json() {}

    public static String write(Object value) {
        try {
            return MAPPER.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A JSON text as a tree; null when it is not JSON. */
    public static JsonNode tree(String text) {
        if (text == null || text.isBlank()) {
            return null;
        }
        try {
            return MAPPER.readTree(text);
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    /** A JSON object text as a map; anything else (not JSON, a list, a string) counts as {}. */
    public static Map<String, Object> object(String text) {
        JsonNode node = tree(text);
        return node != null && node.isObject() ? MAPPER.convertValue(node, new TypeReference<LinkedHashMap<String, Object>>() {}) : new LinkedHashMap<>();
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> map(Object value) {
        return value instanceof Map<?, ?> m ? (Map<String, Object>) m : new LinkedHashMap<>();
    }

    /** A map, or null when the value is not one (to tell "missing" from "empty"). */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> mapOrNull(Object value) {
        return value instanceof Map<?, ?> m ? (Map<String, Object>) m : null;
    }

    @SuppressWarnings("unchecked")
    public static List<Object> list(Object value) {
        return value instanceof List<?> l ? (List<Object>) l : new ArrayList<>();
    }

    /** A list of strings, or null when the value is not a list. */
    public static List<String> strings(Object value) {
        if (!(value instanceof List<?> l)) {
            return null;
        }
        List<String> out = new ArrayList<>();
        for (Object v : l) {
            out.add(v instanceof String s ? s : String.valueOf(v));
        }
        return out;
    }

    /** A text value: strings as they are, numbers and booleans written out, anything else "". */
    public static String str(Object value) {
        if (value instanceof String s) {
            return s;
        }
        if (value instanceof Number || value instanceof Boolean) {
            return String.valueOf(value);
        }
        return "";
    }

    public static boolean truthy(Object value) {
        if (value == null || Boolean.FALSE.equals(value)) {
            return false;
        }
        if (value instanceof String s) {
            return !s.isEmpty();
        }
        if (value instanceof Number n) {
            return n.doubleValue() != 0;
        }
        return true;
    }

    /** A number from a request (JSON number or numeric text), or null. */
    public static Double number(Object value) {
        if (value instanceof Number n) {
            return n.doubleValue();
        }
        if (value instanceof String s && !s.isBlank()) {
            try {
                return Double.parseDouble(s.trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    /** A deep copy (maps and lists), so a merge never changes the catalog itself. */
    public static Map<String, Object> copy(Map<String, Object> value) {
        return MAPPER.convertValue(value, new TypeReference<LinkedHashMap<String, Object>>() {});
    }

    /** Ordered map literal: Json.of("a", 1, "b", 2). */
    public static Map<String, Object> of(Object... pairs) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (int i = 0; i + 1 < pairs.length; i += 2) {
            out.put((String) pairs[i], pairs[i + 1]);
        }
        return out;
    }
}
