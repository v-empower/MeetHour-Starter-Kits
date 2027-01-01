package io.meethour.starterkit.kit;

import java.util.Map;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and, for some
 * codes, more fields (too_early: startsAt; plan_required: plan).
 */
public class KitError extends RuntimeException {

    private final String code;
    private final int status;
    private final Map<String, Object> extra;

    public KitError(String code, String message, int status) {
        this(code, message, status, Map.of());
    }

    public KitError(String code, String message, int status, Map<String, Object> extra) {
        super(message);
        this.code = code;
        this.status = status;
        this.extra = extra;
    }

    public String code() {
        return code;
    }

    public int status() {
        return status;
    }

    public Map<String, Object> extra() {
        return extra;
    }
}
