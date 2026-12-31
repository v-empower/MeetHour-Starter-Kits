// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
// Resources/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
using System.Reflection;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Components;

namespace MeetHourKit;

public static class Icons
{
    private static readonly Lazy<Dictionary<string, string>> All = new(() =>
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("feather.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string>>(stream) ?? [];
    });

    /** The icon for a Razor component (trusted markup, never user input). */
    public static MarkupString Svg(string? name, int size = 22, string? label = null) => new(Markup(name, size, label));

    /** The icon as markup text (page data "icons" for the scripts). */
    public static string Markup(string? name, int size = 22, string? label = null)
    {
        var key = name is not null && All.Value.ContainsKey(name) ? name : "circle";
        var a11y = label is not null
            ? $"aria-hidden=\"false\" focusable=\"false\" role=\"img\" aria-label=\"{HtmlEncoder.Default.Encode(label)}\""
            : "aria-hidden=\"true\" focusable=\"false\"";
        var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{size}\" height=\"{size}\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" "
            + $"stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"feather feather-{HtmlEncoder.Default.Encode(key)}\" {a11y}>{All.Value.GetValueOrDefault(key, "")}</svg>";
        return $"<span style=\"display:inline-flex;line-height:0\">{svg}</span>";
    }
}
