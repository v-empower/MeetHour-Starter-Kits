// Every failed kit API call: the API's own error code ("not_admitted", "payment_required", "plan_required",
// "demo_unavailable", "host_auth" ...), "network" / "timeout" when the server could not be reached (with the URL that
// was tried), "bad_response" when it did not answer JSON, or "http_<status>".
package io.meethour.starterkit.api;

import io.meethour.starterkit.kit.Json;

import org.json.JSONObject;

import java.util.Locale;

public final class KitApiError extends Exception {
    public final String code;
    /** HTTP status; 0 when the server was not reached. */
    public final int status;
    /** The full URL that was requested. */
    public final String url;
    /** The parsed error body (extra fields such as startsAt for "too_early"). */
    public final JSONObject body;

    public KitApiError(String message, String code, int status, String url, JSONObject body) {
        super(message);
        this.code = code;
        this.status = status;
        this.url = url;
        this.body = body == null ? new JSONObject() : body;
    }

    public boolean isUnreachable() {
        return "network".equals(code) || "timeout".equals(code);
    }

    public boolean isDemoUnavailable() {
        return "demo_unavailable".equals(code);
    }

    public boolean isHostAuth() {
        return "host_auth".equals(code) || status == 401;
    }

    /** 402 payment_required: the booking must be paid before joining. */
    public boolean isPaymentRequired() {
        return "payment_required".equals(code) || (status == 402 && !"plan_required".equals(code));
    }

    /** 402 plan_required (live mode): the Meet Hour account lacks the plan this use case needs (body.plan). */
    public boolean isPlanRequired() {
        return "plan_required".equals(code);
    }

    /** "Webinar" from "webinar": the plan's name as Meet Hour writes it. */
    public static String planName(Object plan) {
        if (!(plan instanceof String) || ((String) plan).isEmpty()) return "";
        String p = (String) plan;
        return p.substring(0, 1).toUpperCase(Locale.ROOT) + p.substring(1);
    }

    private boolean ownMessage() {
        String m = getMessage();
        return m != null && !m.isEmpty() && !m.startsWith("The kit server answered");
    }

    /** A clear sentence for plan_required, whatever the server put in message. */
    public String planRequiredMessage() {
        String name = planName(body.opt("plan"));
        if (ownMessage()) return getMessage();
        return name.isEmpty() ? "This needs a Meet Hour plan with this feature." : "This needs the Meet Hour " + name + " plan.";
    }

    /** The text to show: plan_required and payment_required get clear sentences. */
    public String userMessage() {
        if (isPlanRequired()) return planRequiredMessage();
        if (isPaymentRequired()) return ownMessage() ? getMessage() : "Please pay to join.";
        return getMessage();
    }

    /** The text to show for any failure. */
    public static String messageOf(Throwable e) {
        if (e instanceof KitApiError) return ((KitApiError) e).userMessage();
        return e == null ? "" : e.getMessage() == null ? e.toString() : e.getMessage();
    }

    /** startsAt of a too_early answer, or null. */
    public String startsAt() {
        return Json.strOrNull(body, "startsAt");
    }
}
