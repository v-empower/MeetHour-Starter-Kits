// One of the 18 use cases (catalog useCases.<key>): the flow (one_to_one, queue, group, webinar), the texts of every
// screen (copy.*), the session nouns, the conference preset and the use case features of kit API 1.1 (payment,
// products, observer, white-label, plan).
package io.meethour.starterkit.kit;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class UseCase {
    public static final String ONE_TO_ONE = "one_to_one";
    public static final String QUEUE = "queue";
    public static final String GROUP = "group";
    public static final String WEBINAR = "webinar";

    public final String key;
    public final String name;
    public final String shortName;
    public final String summary;
    /** The Meet Hour plan live mode needs: "developer" or "webinar". */
    public final String plan;
    public final String flow;
    public final String hostLabel;
    public final String guestLabel;
    public final List<String> pages;
    public final boolean admit;
    public final String noun;
    public final String nounPlural;
    public final int durationMin;
    public final int capacity;
    /** copy.* as JSON: read with text(section, key). */
    public final JSONObject copy;
    /** The conference preset's toolbar and Config Settings (what the kit server starts from). */
    public final List<String> toolbar;
    public final JSONObject conferenceConfig;
    public final Payment payment;
    public final List<CatalogProduct> products;
    public final boolean observer;
    public final boolean whiteLabel;
    public final JSONObject raw;

    /** What the use case takes payments for (contract "Payments"). Amounts in minor units (cents). */
    public static final class Payment {
        public final String mode;
        public final Integer price;
        public final String currency;
        public final String label;

        Payment(JSONObject o) {
            mode = Json.str(o, "mode");
            price = Json.intOrNull(o, "price");
            currency = Json.strOrNull(o, "currency");
            label = Json.strOrNull(o, "label");
        }
    }

    /** A product in the catalog (the API answers imageUrl instead of image). */
    public static final class CatalogProduct {
        public final String id;
        public final String name;
        public final String description;
        public final int price;
        public final String currency;
        public final String image;

        CatalogProduct(JSONObject o) {
            id = Json.str(o, "id");
            name = Json.str(o, "name");
            description = Json.str(o, "description");
            price = Json.intOr(o, "price", 0);
            currency = Json.strOr(o, "currency", "USD");
            image = Json.str(o, "image");
        }
    }

    private UseCase(JSONObject o) {
        raw = o;
        key = Json.str(o, "key");
        name = Json.str(o, "name");
        shortName = Json.strOr(o, "shortName", name);
        summary = Json.str(o, "summary");
        plan = Json.strOrNull(o, "plan");
        flow = Json.strOr(o, "flow", ONE_TO_ONE);
        hostLabel = Json.strOr(o, "hostLabel", "Host");
        guestLabel = Json.strOr(o, "guestLabel", "Guest");
        pages = Json.strings(Json.arr(o, "pages"));
        admit = Json.bool(o, "admit");
        JSONObject s = Json.objOrEmpty(o, "session");
        noun = Json.strOr(s, "noun", "meeting");
        nounPlural = Json.strOr(s, "nounPlural", noun + "s");
        durationMin = Json.intOr(s, "durationMin", 30);
        capacity = Json.intOr(s, "capacity", 1);
        copy = Json.objOrEmpty(o, "copy");
        JSONObject conf = Json.obj(o, "conference");
        toolbar = conf == null ? null : Json.strings(Json.arr(conf, "toolbar"));
        conferenceConfig = Json.objOrEmpty(conf, "config");
        JSONObject p = Json.obj(o, "payment");
        payment = p == null ? null : new Payment(p);
        List<CatalogProduct> list = new ArrayList<>();
        for (JSONObject item : Json.objects(Json.arr(o, "products"))) list.add(new CatalogProduct(item));
        products = Collections.unmodifiableList(list);
        observer = Json.bool(o, "observer");
        whiteLabel = Json.bool(o, "whiteLabel");
    }

    public static UseCase from(JSONObject o) {
        return new UseCase(o == null ? new JSONObject() : o);
    }

    /** True when the JSON looks like a usable use case. */
    public static boolean usable(JSONObject o) {
        return o != null && Json.obj(o, "copy") != null && !Json.str(o, "flow").isEmpty() && Json.obj(o, "session") != null;
    }

    /** copy.<section>.<key>, "" when missing. */
    public String text(String section, String key) {
        return Json.str(Json.obj(copy, section), key);
    }

    /** copy.<section> as JSON (empty when missing). */
    public JSONObject section(String section) {
        return Json.objOrEmpty(copy, section);
    }

    public String cta() {
        return Json.str(copy, "cta");
    }

    public List<String[]> steps() {
        return Json.pairs(Json.arr(copy, "steps"));
    }

    /** copy.waiting.tips. */
    public List<String> tips() {
        return Json.strings(Json.arr(Json.obj(copy, "waiting"), "tips"));
    }

    public boolean isGroupOrWebinar() {
        return GROUP.equals(flow) || WEBINAR.equals(flow);
    }
}
