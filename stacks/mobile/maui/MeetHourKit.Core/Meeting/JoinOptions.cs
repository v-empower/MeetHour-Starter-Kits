// From the kit API's `join` answer to the meeting: the Meet Hour mobile SDK's conference options (what a .NET binding
// of the SDK takes: room, server URL, token, passcode, display name, pre-join choice and the feature flags it acts on)
// and the meeting link the app opens today (`joinUrl`, built from the same options when an older server sends none).
//
// The kit server decides how the meeting looks and behaves. The toolbar comes from the join token itself
// (ui_config.TOOLBAR_BUTTONS with applyMeetingSettings: "true", contract "Mobile rules"); only the flags the SDK acts
// on are passed, never chat / raise-hand / captions, and setInterfaceConfigOverride is never called.
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using MeetHourKit.Api;

namespace MeetHourKit.Meeting;

/// <summary>The options the Meet Hour mobile SDKs take (MeetHourConferenceOptions).</summary>
public sealed class MeetHourOptions
{
    public string Room { get; set; } = "";
    public string ServerUrl { get; set; } = "https://meethour.io";
    public string Token { get; set; } = "";
    public string Pcode { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string? Email { get; set; }
    public bool PrejoinPageEnabled { get; set; } = true;
    public bool DisableInviteFunctions { get; set; } = true;
    public Dictionary<string, bool> FeatureFlags { get; set; } = new();
    public string? Subject { get; set; }
    public bool? AudioMuted { get; set; }
    public bool? VideoMuted { get; set; }
}

public static partial class JoinOptions
{
    /// <summary>
    /// Off for the silent observer whatever the server sends. Its read-only buttons come from the token's toolbar (the
    /// ghost buttons); these flags keep inviting, recording and streaming out of its meeting too.
    /// </summary>
    public static readonly string[] ObserverOff = ["invite.enabled", "recording.enabled", "live-streaming.enabled"];

    /// <summary>The feature flags the kit API sends and the mobile SDKs act on (contract/kit-api.md › Mobile rules).</summary>
    public static readonly string[] KnownFlags =
    [
        "recording.enabled", "live-streaming.enabled", "tile-view.enabled", "invite.enabled", "video-share.enabled",
        "toolbox.enabled", "prejoinpage.enabled", "welcomepage.enabled",
    ];

    /// <summary>Flags the mobile meeting ignores (the token's toolbar decides chat, raise hand and captions): never passed on.</summary>
    public static readonly string[] IgnoredFlags = ["chat.enabled", "raise-hand.enabled", "close-captions.enabled"];

    // Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
    static readonly (string Flag, string Button)[] FromToolbar =
    [
        ("invite.enabled", "invite"),
        ("recording.enabled", "recording"),
        ("live-streaming.enabled", "livestreaming"),
        ("tile-view.enabled", "tileview"),
        ("video-share.enabled", "sharedvideo"),
    ];

    [GeneratedRegex("^[a-z0-9.-]+$", RegexOptions.IgnoreCase)]
    private static partial Regex FlagName();

    static bool? AsBool(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        JsonValueKind.String => v.GetString() switch { "true" => true, "false" => false, _ => null },
        JsonValueKind.Number => v.TryGetDouble(out var n) ? n == 1 ? true : n == 0 ? false : null : null,
        _ => null,
    };

    /// <summary>Pre-join page: on unless the kit's Config Settings turn it off.</summary>
    public static bool PrejoinEnabled(Join join) =>
        !(join.Conference?.Config is { } config && config.TryGetValue("prejoinPageEnabled", out var v) && AsBool(v) == false);

    /// <summary>
    /// The SDK feature flags: the server's conference.featureFlags (booleans only, without the flags the mobile meeting
    /// ignores), filled in from the toolbar when an older kit server sends none. The welcome page is always off (the app
    /// is the welcome page) and the pre-join flag always matches prejoinPageEnabled.
    /// </summary>
    public static Dictionary<string, bool> FeatureFlags(Join join)
    {
        var output = new Dictionary<string, bool>();
        foreach (var (key, value) in join.Conference?.FeatureFlags ?? new())
        {
            var b = AsBool(value);
            if (b != null && FlagName().IsMatch(key) && !IgnoredFlags.Contains(key)) output[key] = b.Value;
        }
        if (join.Conference?.Toolbar is { } toolbar)
        {
            foreach (var (flag, button) in FromToolbar) output.TryAdd(flag, toolbar.Contains(button));
            output.TryAdd("toolbox.enabled", toolbar.Count > 0);
        }
        output["prejoinpage.enabled"] = PrejoinEnabled(join);
        output["welcomepage.enabled"] = false;
        return output;
    }

    /// <summary>https://&lt;domain&gt;, whatever form the domain comes in ("meethour.io", "https://meethour.io/").</summary>
    public static string ServerUrl(string? domain)
    {
        var host = string.IsNullOrWhiteSpace(domain) ? "meethour.io" : domain!.Trim();
        host = Regex.Replace(host, "^https?://", "", RegexOptions.IgnoreCase).TrimEnd('/');
        return $"https://{(host.Length == 0 ? "meethour.io" : host)}";
    }

    /// <summary>
    /// SDK options for a join. The silent observer (join.role "observer", or <paramref name="observer"/>) gets the
    /// server's flags with invite, recording and live streaming off (its buttons are the token's ghost toolbar), and
    /// starts with microphone and camera off.
    /// </summary>
    public static MeetHourOptions For(Join join, string? email = null, string? subject = null, bool? observer = null)
    {
        var isObserver = observer ?? join.Role == "observer";
        var flags = FeatureFlags(join);
        if (isObserver) foreach (var flag in ObserverOff) flags[flag] = false;
        var options = new MeetHourOptions
        {
            Room = join.MeetingId,
            ServerUrl = ServerUrl(join.Domain),
            Token = join.Jwt,
            Pcode = join.Passcode ?? "",
            DisplayName = join.DisplayName,
            PrejoinPageEnabled = PrejoinEnabled(join),
            // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
            DisableInviteFunctions = !(flags.TryGetValue("invite.enabled", out var invite) && invite),
            FeatureFlags = flags,
        };
        if (isObserver)
        {
            options.AudioMuted = true;
            options.VideoMuted = true;
        }
        if (!string.IsNullOrEmpty(email)) options.Email = email;
        if (!string.IsNullOrEmpty(subject)) options.Subject = subject;
        return options;
    }

    /// <summary>
    /// The meeting link the app opens in the in-app browser (SFSafariViewController / Custom Tabs), where the Meet Hour
    /// web conference runs: the server's joinUrl (that person's own link), else https://&lt;domain&gt;/&lt;meetingId&gt;?pcode=&lt;passcode&gt;&amp;mt=&lt;jwt&gt;.
    /// The link's #config part keeps the person in the browser (no "open the Meet Hour app" page: the app is already
    /// open) and, for the silent observer, asks the conference to start with microphone and camera off.
    /// </summary>
    public static string MeetingLink(Join join, bool? observer = null)
    {
        var o = For(join, observer: observer);
        var link = join.JoinUrl is { } given && given.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            ? given
            : $"{o.ServerUrl}/{Uri.EscapeDataString(o.Room)}?pcode={Uri.EscapeDataString(o.Pcode)}&mt={Uri.EscapeDataString(o.Token)}";
        if (link.Contains('#')) return link;
        var hash = new List<string> { "config.disableDeepLinking=true" };
        if (o.AudioMuted == true) hash.AddRange(["config.startWithAudioMuted=true", "config.startWithVideoMuted=true"]);
        return $"{link}#{string.Join("&", hash)}";
    }

    /// <summary>When a demo meeting ends, or null for live meetings.</summary>
    public static DateTimeOffset? DemoEndsAt(Join join)
    {
        if (!join.Demo || string.IsNullOrEmpty(join.ExpiresAt)) return null;
        return DateTimeOffset.TryParse(join.ExpiresAt, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d) ? d : null;
    }
}
