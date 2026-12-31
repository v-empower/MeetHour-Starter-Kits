using System.Text.Json.Nodes;

namespace MeetHourKit;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and, for some
 * codes, more fields (too_early: startsAt).
 */
public sealed class KitError(string code, string message, int status = 400, IReadOnlyDictionary<string, object?>? extra = null) : Exception(message)
{
    public string Code { get; } = code;
    public int Status { get; } = status;
    public IReadOnlyDictionary<string, object?> Extra { get; } = extra ?? new Dictionary<string, object?>();
}

/**
 * Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode and 503
 * { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
 */
public sealed class MeetHourError(string message, int status = 502, JsonNode? code = null, JsonNode? body = null) : Exception(message)
{
    public int Status { get; } = status;
    /** Meet Hour's own code (a number), or the demo token's reason (unavailable, unknown_meeting, ...). */
    public JsonNode? Code { get; } = code;
    public JsonNode? Body { get; } = body;

    public string CodeText => JsonX.AsString(Code);

    /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
    public bool PlanMissing => Status == 403 && CodeText == "1181";
}

/** Stripe refused or could not be reached (502 { error: "payment_provider" }). */
public sealed class StripeError(string message, int status = 502) : Exception(message)
{
    public int Status { get; } = status;
}
