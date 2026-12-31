// One of the 22 Meet Hour dashboard themes (catalog themes[]), or the customer's own brand ("my-brand"): colours, the
// banner photo and the home screen texts.
package io.meethour.starterkit.kit;

import org.json.JSONObject;

import java.util.List;

public final class Theme {
    public final String key;
    public final String name;
    public final String summary;
    public final String tagline;
    public final String icon;
    public final String photo;
    public final String defaultUseCase;
    // colors
    public final String primary;
    public final String primaryHover;
    public final String dark;
    public final String accent;
    // texts
    public final String title;
    public final String text1;
    public final String text2;
    public final String featuresTitle;
    public final String featuresText;
    public final String videoTitle;
    public final String videoText;
    public final List<String[]> features;
    public final List<String[]> videoFeatures;
    public final List<String> featureIcons;
    public final List<String> videoFeatureIcons;
    /** The theme as JSON (for my-brand merging and for passing on). */
    public final JSONObject raw;

    private Theme(JSONObject o) {
        raw = o;
        key = Json.str(o, "key");
        name = Json.str(o, "name");
        summary = Json.str(o, "summary");
        tagline = Json.str(o, "tagline");
        icon = Json.strOr(o, "icon", "video");
        photo = Json.str(o, "photo");
        defaultUseCase = Json.strOrNull(o, "defaultUseCase");
        JSONObject c = Json.objOrEmpty(o, "colors");
        primary = Json.strOr(c, "primary", "#0f766e");
        primaryHover = Json.strOr(c, "primary_hover", primary);
        dark = Json.strOr(c, "dark", "#0f172a");
        accent = Json.strOr(c, "accent", primary);
        JSONObject t = Json.objOrEmpty(o, "texts");
        title = Json.str(t, "title");
        text1 = Json.str(t, "text1");
        text2 = Json.str(t, "text2");
        featuresTitle = Json.str(t, "features_title");
        featuresText = Json.str(t, "features_text");
        videoTitle = Json.str(t, "video_title");
        videoText = Json.str(t, "video_text");
        features = Json.pairs(Json.arr(t, "features"));
        videoFeatures = Json.pairs(Json.arr(t, "videofeatures"));
        featureIcons = Json.strings(Json.arr(o, "featureIcons"));
        videoFeatureIcons = Json.strings(Json.arr(o, "videoFeatureIcons"));
    }

    public static Theme from(JSONObject o) {
        return new Theme(o == null ? new JSONObject() : o);
    }

    /** True when the JSON looks like a usable theme (the kit server's answer can be anything). */
    public static boolean usable(JSONObject o) {
        return o != null && !Json.str(o, "key").isEmpty() && !Json.str(Json.obj(o, "colors"), "primary").isEmpty()
            && Json.obj(o, "texts") != null;
    }
}
