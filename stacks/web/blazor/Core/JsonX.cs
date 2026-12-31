// Small helpers for the catalog and kit.config.json, which are read as JSON trees (System.Text.Json.Nodes) so every
// field of a theme or use case reaches the pages and GET /api/kit/config exactly as written.
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MeetHourKit;

public static class JsonX
{
    /** obj[key], or null when obj is not an object or has no such key. */
    public static JsonNode? Get(this JsonNode? node, string key) =>
        node is JsonObject o && o.TryGetPropertyValue(key, out var v) ? v : null;

    /** A text field: strings as they are, numbers and booleans as text (like JavaScript's String()), anything else "". */
    public static string Str(this JsonNode? node, string key) => AsString(node.Get(key));

    /** A text field, or null when it is missing or not a string. */
    public static string? StrOrNull(this JsonNode? node, string key) =>
        node.Get(key) is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;

    public static JsonObject? Obj(this JsonNode? node, string key) => node.Get(key) as JsonObject;

    public static JsonArray? Arr(this JsonNode? node, string key) => node.Get(key) as JsonArray;

    public static bool True(this JsonNode? node, string key) => node.Get(key)?.GetValueKind() == JsonValueKind.True;

    /** A bool field, or null when it is missing or not a boolean. */
    public static bool? BoolOrNull(this JsonNode? node, string key) => node.Get(key)?.GetValueKind() switch
    {
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        _ => null,
    };

    public static int Int(this JsonNode? node, string key, int fallback = 0) =>
        Number(node.Get(key)) is double d && !double.IsNaN(d) ? (int)Math.Round(d) : fallback;

    /** The strings of an array field (other items left out). */
    public static List<string> Strings(this JsonNode? node, string key) => Strings(node.Get(key));

    public static List<string> Strings(JsonNode? array) =>
        array is JsonArray a ? a.Where(IsString).Select(x => x!.GetValue<string>()).ToList() : [];

    public static bool IsString(JsonNode? node) => node is JsonValue v && v.GetValueKind() == JsonValueKind.String;

    /** Item i of an array, or null. */
    public static JsonNode? At(JsonNode? array, int i) => array is JsonArray a && i >= 0 && i < a.Count ? a[i] : null;

    public static string AsString(JsonNode? node)
    {
        if (node is not JsonValue v) return "";
        return v.GetValueKind() switch
        {
            JsonValueKind.String => v.GetValue<string>(),
            JsonValueKind.Number => v.ToJsonString(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => "",
        };
    }

    /** JavaScript's Number(): numbers, numeric text, booleans; NaN for the rest (null and "" give 0). */
    public static double Number(JsonNode? node)
    {
        if (node is null) return double.NaN;
        return node.GetValueKind() switch
        {
            JsonValueKind.Number => double.Parse(node.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture),
            JsonValueKind.True => 1,
            JsonValueKind.False => 0,
            JsonValueKind.Null => 0,
            JsonValueKind.String => node.GetValue<string>().Trim() is var s && s.Length == 0 ? 0
                : double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : double.NaN,
            _ => double.NaN,
        };
    }

    public static JsonObject Clone(this JsonObject o) => (JsonObject)o.DeepClone();

    /** Object.assign(target, source): copies of source's fields over target's. */
    public static JsonObject Assign(this JsonObject target, JsonObject? source)
    {
        if (source is null) return target;
        foreach (var (key, value) in source) target[key] = value?.DeepClone();
        return target;
    }

    /** A JSON object parsed from text, or null when the text is not one. */
    public static JsonObject? ParseObject(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        try
        {
            return JsonNode.Parse(text) as JsonObject;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
