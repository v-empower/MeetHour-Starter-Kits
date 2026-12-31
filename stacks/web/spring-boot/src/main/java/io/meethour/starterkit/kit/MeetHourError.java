package io.meethour.starterkit.kit;

/**
 * Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode and
 * 503 { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account); a missing plan
 * feature (code 1181) answers 402 { error: "plan_required" }.
 */
public class MeetHourError extends RuntimeException {

    private final int status;
    private final Object code;
    private final Object body;

    public MeetHourError(String message, int status) {
        this(message, status, null, null);
    }

    public MeetHourError(String message, int status, Object code, Object body) {
        super(message);
        this.status = status;
        this.code = code;
        this.body = body;
    }

    public int status() {
        return status;
    }

    /** Meet Hour's own code (a number from the API, a reason text from the demo token endpoint), or null. */
    public Object code() {
        return code;
    }

    public Object body() {
        return body;
    }

    /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
    public boolean planMissing() {
        return status == 403 && code != null && String.valueOf(code).equals("1181");
    }
}
