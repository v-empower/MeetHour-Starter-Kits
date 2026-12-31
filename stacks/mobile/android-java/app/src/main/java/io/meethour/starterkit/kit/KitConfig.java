// kit.config.json: the theme and use case this kit was made with, the app name, and where the kit's web app is
// (apiUrl, or apiPort on the computer running the emulator). Written by scripts/create-kit.mjs; the Meet Hour Studio adds
// "brand" for "My brand" kits.
package io.meethour.starterkit.kit;

import org.json.JSONException;
import org.json.JSONObject;

public final class KitConfig {
    public final String theme;
    public final String useCase;
    public final String appName;
    public final String apiUrl;
    public final Integer apiPort;
    /** "My brand" kits: name, logo, texts and colours over the corporate theme (colours may be just primary and accent). */
    public final JSONObject brand;
    public final JSONObject raw;

    private KitConfig(JSONObject o) {
        raw = o;
        theme = Json.strOrNull(o, "theme");
        useCase = Json.strOrNull(o, "useCase");
        appName = Json.strOrNull(o, "appName");
        apiUrl = Json.strOrNull(o, "apiUrl");
        apiPort = Json.intOrNull(o, "apiPort");
        brand = Json.obj(o, "brand");
    }

    public static KitConfig from(JSONObject o) {
        return new KitConfig(o == null ? new JSONObject() : o);
    }

    public static KitConfig parse(String json) {
        try {
            return from(new JSONObject(json));
        } catch (JSONException | NullPointerException e) {
            return from(null);
        }
    }

    /** A config for a theme and use case (tests, and my-brand with a brand object). */
    public static KitConfig of(String theme, String useCase, JSONObject brand) {
        return from(Json.of("theme", theme, "useCase", useCase, "brand", brand));
    }
}
