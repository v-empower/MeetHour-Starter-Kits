// kit/catalog.json: the 22 Meet Hour dashboard themes and the 18 use cases with their texts, written by
// scripts/create-kit.mjs. The app reads it from its assets (app/build.gradle packs it in).
package io.meethour.starterkit.kit;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

public final class Catalog {
    public final String version;
    public final List<Theme> themes;
    /** Use cases by key (sorted by key, so every JSON library gives the same order). */
    public final Map<String, UseCase> useCases;
    public final JSONObject raw;

    private Catalog(JSONObject o) {
        raw = o;
        version = Json.str(o, "version");
        List<Theme> list = new ArrayList<>();
        for (JSONObject t : Json.objects(Json.arr(o, "themes"))) list.add(Theme.from(t));
        themes = Collections.unmodifiableList(list);
        Map<String, UseCase> sorted = new TreeMap<>();
        JSONObject u = Json.objOrEmpty(o, "useCases");
        for (Iterator<String> it = u.keys(); it.hasNext(); ) {
            String key = it.next();
            JSONObject value = u.optJSONObject(key);
            if (value != null) sorted.put(key, UseCase.from(value));
        }
        useCases = Collections.unmodifiableMap(new LinkedHashMap<>(sorted));
    }

    public static Catalog parse(String json) throws JSONException {
        return new Catalog(new JSONObject(json));
    }

    public static Catalog from(JSONObject o) {
        return new Catalog(o == null ? new JSONObject() : o);
    }

    public Theme theme(String key) {
        for (Theme t : themes) if (t.key.equals(key)) return t;
        return null;
    }

    public List<String> themeKeys() {
        List<String> keys = new ArrayList<>();
        for (Theme t : themes) keys.add(t.key);
        return keys;
    }
}
