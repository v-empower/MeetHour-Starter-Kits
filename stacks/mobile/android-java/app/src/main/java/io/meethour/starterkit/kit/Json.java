// Small helpers over org.json: missing keys, JSON null and values of the wrong type read as "nothing", so a kit server
// that is older or newer than this app never crashes a screen.
package io.meethour.starterkit.kit;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class Json {
    private Json() {}

    /** The string at key, or "" when it is missing, null or not a string. */
    public static String str(JSONObject o, String key) {
        Object v = o == null ? null : o.opt(key);
        return v instanceof String ? (String) v : "";
    }

    /** The string at key, or the fallback when it is missing or empty. */
    public static String strOr(JSONObject o, String key, String fallback) {
        String s = str(o, key);
        return s.isEmpty() ? fallback : s;
    }

    /** The string at key, or null when it is missing, null or empty. */
    public static String strOrNull(JSONObject o, String key) {
        String s = str(o, key);
        return s.isEmpty() ? null : s;
    }

    /** A whole number at key (a number, or a string holding one), else null. */
    public static Integer intOrNull(JSONObject o, String key) {
        Object v = o == null ? null : o.opt(key);
        if (v instanceof Number) return ((Number) v).intValue();
        if (v instanceof String) {
            try {
                return Integer.parseInt(((String) v).trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    public static int intOr(JSONObject o, String key, int fallback) {
        Integer v = intOrNull(o, key);
        return v == null ? fallback : v;
    }

    /** true only for JSON true (or the string "true"). */
    public static boolean bool(JSONObject o, String key) {
        Object v = o == null ? null : o.opt(key);
        return Boolean.TRUE.equals(v) || "true".equals(v);
    }

    public static JSONObject obj(JSONObject o, String key) {
        return o == null ? null : o.optJSONObject(key);
    }

    public static JSONObject objOrEmpty(JSONObject o, String key) {
        JSONObject v = obj(o, key);
        return v == null ? new JSONObject() : v;
    }

    public static JSONArray arr(JSONObject o, String key) {
        return o == null ? null : o.optJSONArray(key);
    }

    /** The strings of an array (other values skipped); empty for null. */
    public static List<String> strings(JSONArray a) {
        if (a == null) return Collections.emptyList();
        List<String> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            Object v = a.opt(i);
            if (v instanceof String) out.add((String) v);
        }
        return out;
    }

    /** [["title", "text"], ...] as pairs; entries that are not two strings are skipped. */
    public static List<String[]> pairs(JSONArray a) {
        if (a == null) return Collections.emptyList();
        List<String[]> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            JSONArray p = a.optJSONArray(i);
            if (p != null && p.length() >= 2 && p.opt(0) instanceof String && p.opt(1) instanceof String) {
                out.add(new String[] {p.optString(0), p.optString(1)});
            }
        }
        return out;
    }

    /** The objects of an array (other values skipped); empty for null. */
    public static List<JSONObject> objects(JSONArray a) {
        if (a == null) return Collections.emptyList();
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject v = a.optJSONObject(i);
            if (v != null) out.add(v);
        }
        return out;
    }

    /** A deep copy. */
    public static JSONObject copy(JSONObject o) {
        if (o == null) return new JSONObject();
        try {
            return new JSONObject(o.toString());
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** put() without the checked exception (keys are never null here). */
    public static JSONObject put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value == null ? JSONObject.NULL : value);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        return o;
    }

    /** A JSON object from key, value, key, value ... (null values are left out). */
    public static JSONObject of(Object... keyValues) {
        JSONObject o = new JSONObject();
        for (int i = 0; i + 1 < keyValues.length; i += 2) {
            if (keyValues[i + 1] != null) put(o, String.valueOf(keyValues[i]), keyValues[i + 1]);
        }
        return o;
    }

    public static JSONArray array(List<?> values) {
        JSONArray a = new JSONArray();
        for (Object v : values) a.put(v);
        return a;
    }
}
