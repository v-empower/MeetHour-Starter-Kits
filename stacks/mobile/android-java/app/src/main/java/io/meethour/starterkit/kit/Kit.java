// The kit this app is: one theme × one use case, and the app's name. The bundled copy (kit.config.json + kit/catalog.json)
// renders the first screen at once; the kit server's GET /api/kit/config replaces it when it answers, so the app always
// follows the backend's theme and use case (KIT_THEME / KIT_USE_CASE in its .env included).
package io.meethour.starterkit.kit;

import org.json.JSONObject;

import java.util.Iterator;

public final class Kit {
    public final Theme theme;
    public final UseCase useCase;
    public final String appName;

    public Kit(Theme theme, UseCase useCase, String appName) {
        this.theme = theme;
        this.useCase = useCase;
        this.appName = appName;
    }

    /** A fill() bound to this kit's use case: fill("Book a {noun}") → "Book a visit". */
    public Fill.Filler fill() {
        return Fill.filler(useCase);
    }

    // ---- From the bundled files ---------------------------------------------------------------------------------

    /** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
    public static Theme resolveTheme(Catalog catalog, KitConfig config) {
        String key = config.theme == null ? "clinic" : config.theme;
        if ("my-brand".equals(key) && config.brand != null) {
            Theme base = catalog.theme("corporate");
            if (base == null) base = catalog.themes.get(0);
            return Theme.from(withBrand(base.raw, config.brand));
        }
        Theme t = catalog.theme(key);
        if (t == null) t = catalog.theme("clinic");
        return t != null ? t : catalog.themes.get(0);
    }

    /** Like the kit server: the brand over the corporate theme, its colours and texts over the corporate ones. */
    static JSONObject withBrand(JSONObject base, JSONObject brand) {
        JSONObject out = Json.copy(base);
        for (Iterator<String> it = brand.keys(); it.hasNext(); ) {
            String k = it.next();
            if (k.equals("colors") || k.equals("texts")) continue;
            Object v = brand.opt(k);
            if (v != null && v != JSONObject.NULL && !"".equals(v)) Json.put(out, k, v);
        }
        Json.put(out, "key", "my-brand");
        String brandName = Json.str(brand, "name");
        Json.put(out, "name", brandName.isEmpty() ? Json.str(base, "name") : brandName);
        Json.put(out, "colors", merge(Json.objOrEmpty(base, "colors"), Json.obj(brand, "colors")));
        Json.put(out, "texts", merge(Json.objOrEmpty(base, "texts"), Json.obj(brand, "texts")));
        return out;
    }

    private static JSONObject merge(JSONObject base, JSONObject over) {
        JSONObject out = Json.copy(base);
        if (over == null) return out;
        for (Iterator<String> it = over.keys(); it.hasNext(); ) {
            String k = it.next();
            Object v = over.opt(k);
            boolean empty = v == null || v == JSONObject.NULL || "".equals(v)
                || (v instanceof org.json.JSONArray && ((org.json.JSONArray) v).length() == 0);
            if (!empty) Json.put(out, k, v);
        }
        return out;
    }

    public static UseCase resolveUseCase(Catalog catalog, KitConfig config, Theme theme) {
        String key = config.useCase != null ? config.useCase : theme.defaultUseCase != null ? theme.defaultUseCase : "telehealth";
        UseCase u = catalog.useCases.get(key);
        return u != null ? u : catalog.useCases.get("telehealth");
    }

    public static String resolveAppName(KitConfig config, Theme theme) {
        if (config.appName != null) return config.appName;
        String brandName = Json.str(config.brand, "name");
        if ("my-brand".equals(config.theme) && !brandName.isEmpty()) return brandName;
        return theme.name;
    }

    public static Kit resolve(Catalog catalog, KitConfig config) {
        Theme theme = resolveTheme(catalog, config);
        return new Kit(theme, resolveUseCase(catalog, config, theme), resolveAppName(config, theme));
    }

    // ---- From the kit server ------------------------------------------------------------------------------------

    /**
     * The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or null when the answer is
     * not a usable kit (an older or different server). The server's answer wins over the bundled copy.
     */
    public static Kit fromServer(JSONObject config) {
        JSONObject theme = Json.obj(config, "theme");
        JSONObject useCase = Json.obj(config, "useCase");
        if (!Theme.usable(theme) || !UseCase.usable(useCase)) return null;
        Theme t = Theme.from(theme);
        String appName = Json.strOr(config, "appName", t.name.isEmpty() ? "Meet Hour" : t.name);
        return new Kit(t, UseCase.from(useCase), appName);
    }

    // ---- Small decisions ----------------------------------------------------------------------------------------

    /** Where "Book" leads: the booking screen, or the host screen for kits without public booking. */
    public static boolean hasBooking(UseCase u) {
        return UseCase.QUEUE.equals(u.flow) || u.pages.contains("book");
    }

    /** The theme photo: served by the kit's web app (<api>/themes/<key>.jpg), or a full URL from a my-brand kit. */
    public static String photoUrl(Theme theme, String apiBase) {
        String photo = theme.photo == null ? "" : theme.photo;
        if (photo.isEmpty()) return null;
        if (photo.matches("^https?://.*")) return photo;
        return apiBase.replaceAll("/+$", "") + "/" + photo.replaceAll("^/+", "");
    }
}
