// From a kit join answer to the Meet Hour SDK options and the meeting link: only the flags the SDK acts on, the
// pre-join choice, the observer muted and read-only.
using System.Text.Json;
using MeetHourKit.Api;
using MeetHourKit.Meeting;

namespace MeetHourKit.Tests;

public class JoinOptionsTests
{
    static Dictionary<string, JsonElement> Map(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(json)!;

    static Join MakeJoin(string role = "guest", List<string>? toolbar = null, string config = """{"prejoinPageEnabled":true,"disableEmail":true}""",
        string? flags = """{"invite.enabled":false,"recording.enabled":false,"live-streaming.enabled":false,"tile-view.enabled":true,"video-share.enabled":false,"toolbox.enabled":true,"prejoinpage.enabled":true,"welcomepage.enabled":false}""",
        bool demo = true, string? expiresAt = "2026-12-30T10:10:00Z", string? passcode = "k3Q9xT2mPa", string? joinUrl = null) => new()
    {
        Domain = "meethour.io", MeetingId = "MHR261230981", Jwt = "eyJhbGciOi.test.sig", Passcode = passcode, ApiKey = "a1b2",
        DisplayName = "Jordan Reyes", Role = role, Demo = demo, ExpiresAt = expiresAt, JoinUrl = joinUrl,
        Conference = new JoinConference
        {
            Toolbar = toolbar ?? ["microphone", "camera", "chat", "closedcaptions", "hangup"],
            Config = Map(config),
            FeatureFlags = flags == null ? null : Map(flags),
        },
    };

    [Fact]
    public void Maps_the_join_answer_onto_the_SDK_options()
    {
        var o = JoinOptions.For(MakeJoin());
        Assert.Equal("MHR261230981", o.Room);
        Assert.Equal("https://meethour.io", o.ServerUrl);
        Assert.Equal("eyJhbGciOi.test.sig", o.Token);
        Assert.Equal("k3Q9xT2mPa", o.Pcode);
        Assert.Equal("Jordan Reyes", o.DisplayName);
        Assert.Null(o.Email);
        Assert.True(o.PrejoinPageEnabled);
        Assert.True(o.DisableInviteFunctions);
        Assert.True(o.FeatureFlags["tile-view.enabled"]);
        Assert.False(o.FeatureFlags["recording.enabled"]);
        Assert.True(o.FeatureFlags["toolbox.enabled"]);
    }

    [Fact]
    public void Never_passes_the_flags_the_mobile_meeting_ignores()
    {
        var o = JoinOptions.For(MakeJoin(toolbar: ["chat", "raisehand", "closedcaptions", "hangup"],
            flags: """{"chat.enabled":true,"raise-hand.enabled":true,"close-captions.enabled":true,"tile-view.enabled":false}"""));
        foreach (var flag in JoinOptions.IgnoredFlags) Assert.False(o.FeatureFlags.ContainsKey(flag));
        Assert.False(o.FeatureFlags["tile-view.enabled"]);
        foreach (var flag in JoinOptions.IgnoredFlags) Assert.DoesNotContain(flag, JoinOptions.KnownFlags);
    }

    [Fact]
    public void Passes_the_server_feature_flags_through_booleans_only_and_keeps_welcome_page_off()
    {
        var flags = JoinOptions.FeatureFlags(MakeJoin(flags: """{"tile-view.enabled":"true","pip.enabled":true,"welcomepage.enabled":true,"bad key!":true,"odd.enabled":"maybe"}"""));
        Assert.True(flags["tile-view.enabled"]);
        Assert.True(flags["pip.enabled"]);
        Assert.False(flags["welcomepage.enabled"]);
        Assert.False(flags.ContainsKey("bad key!"));
        Assert.False(flags.ContainsKey("odd.enabled"));
    }

    [Fact]
    public void Works_out_the_flags_from_the_toolbar_when_an_older_server_sends_none()
    {
        var flags = JoinOptions.FeatureFlags(MakeJoin(toolbar: ["chat", "raisehand", "tileview", "recording", "invite"], config: "{}", flags: null));
        var expected = new Dictionary<string, bool>
        {
            ["tile-view.enabled"] = true, ["recording.enabled"] = true, ["invite.enabled"] = true, ["live-streaming.enabled"] = false,
            ["video-share.enabled"] = false, ["toolbox.enabled"] = true, ["prejoinpage.enabled"] = true, ["welcomepage.enabled"] = false,
        };
        Assert.Equal(expected.OrderBy(k => k.Key), flags.OrderBy(k => k.Key));
        foreach (var k in JoinOptions.KnownFlags) Assert.True(flags.ContainsKey(k));
        Assert.False(JoinOptions.FeatureFlags(MakeJoin(toolbar: [], flags: null))["toolbox.enabled"]);
    }

    [Fact]
    public void Turns_the_prejoin_page_off_only_when_the_Config_Settings_say_so()
    {
        Assert.False(JoinOptions.PrejoinEnabled(MakeJoin(config: """{"prejoinPageEnabled":false}""")));
        Assert.False(JoinOptions.PrejoinEnabled(MakeJoin(config: """{"prejoinPageEnabled":"false"}""")));
        Assert.True(JoinOptions.PrejoinEnabled(MakeJoin(config: "{}")));
        Assert.True(JoinOptions.PrejoinEnabled(new Join { Conference = null }));
        var o = JoinOptions.For(MakeJoin(config: """{"prejoinPageEnabled":false}""", flags: """{"prejoinpage.enabled":true}"""));
        Assert.False(o.PrejoinPageEnabled);
        Assert.False(o.FeatureFlags["prejoinpage.enabled"]);
    }

    [Fact]
    public void Allows_invite_links_only_when_the_host_turned_the_invite_button_on()
    {
        Assert.False(JoinOptions.For(MakeJoin(flags: """{"invite.enabled":true}""")).DisableInviteFunctions);
        Assert.True(JoinOptions.For(new Join { MeetingId = "x" }).DisableInviteFunctions);
    }

    [Fact]
    public void Builds_the_server_url_from_any_form_of_domain()
    {
        Assert.Equal("https://meethour.io", JoinOptions.ServerUrl("meethour.io"));
        Assert.Equal("https://meet.example.com", JoinOptions.ServerUrl("https://meet.example.com/"));
        Assert.Equal("https://meethour.io", JoinOptions.ServerUrl(""));
    }

    [Fact]
    public void Adds_e_mail_and_subject_only_when_given_and_handles_a_missing_passcode()
    {
        var o = JoinOptions.For(MakeJoin(passcode: null), email: "jordan@example.com", subject: "Video visit");
        Assert.Equal("", o.Pcode);
        Assert.Equal("jordan@example.com", o.Email);
        Assert.Equal("Video visit", o.Subject);
        Assert.Null(JoinOptions.For(MakeJoin()).Subject);
    }

    [Fact]
    public void Knows_when_a_demo_meeting_ends()
    {
        Assert.Equal(DateTimeOffset.Parse("2026-12-30T10:10:00Z"), JoinOptions.DemoEndsAt(MakeJoin()));
        Assert.Null(JoinOptions.DemoEndsAt(MakeJoin(demo: false)));
        Assert.Null(JoinOptions.DemoEndsAt(MakeJoin(expiresAt: "soon")));
    }

    [Fact]
    public void Opens_the_server_joinUrl_else_builds_the_same_link_on_meethour_io()
    {
        // The browser stays on the web conference (no "open the Meet Hour app" page).
        Assert.Equal("https://meethour.io/MHR1?pcode=p&mt=j#config.disableDeepLinking=true", JoinOptions.MeetingLink(MakeJoin(joinUrl: "https://meethour.io/MHR1?pcode=p&mt=j")));
        Assert.Equal("https://meethour.io/MHR261230981?pcode=k3Q9xT2mPa&mt=eyJhbGciOi.test.sig#config.disableDeepLinking=true", JoinOptions.MeetingLink(MakeJoin()));
        // Not an https link (an odd server): the app builds its own.
        Assert.StartsWith("https://meethour.io/MHR261230981?", JoinOptions.MeetingLink(MakeJoin(joinUrl: "javascript:alert(1)")));
    }

    static readonly List<string> Ghost = ["closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage", "stageview", "tileview", "videoquality"];

    [Fact]
    public void The_observer_gets_invite_recording_and_live_streaming_off_and_starts_muted()
    {
        var o = JoinOptions.For(MakeJoin(role: "observer", toolbar: Ghost, config: """{"prejoinPageEnabled":true}""",
            flags: """{"invite.enabled":true,"recording.enabled":true,"live-streaming.enabled":true,"tile-view.enabled":true,"chat.enabled":true}"""));
        foreach (var flag in JoinOptions.ObserverOff) Assert.False(o.FeatureFlags[flag]);
        Assert.True(o.FeatureFlags["tile-view.enabled"]);
        Assert.False(o.FeatureFlags.ContainsKey("chat.enabled"));
        Assert.True(o.DisableInviteFunctions);
        Assert.True(o.AudioMuted);
        Assert.True(o.VideoMuted);
        Assert.True(o.PrejoinPageEnabled);
        var link = JoinOptions.MeetingLink(MakeJoin(role: "observer", joinUrl: "https://meethour.io/MHR1?pcode=p&mt=j"));
        Assert.Equal("https://meethour.io/MHR1?pcode=p&mt=j#config.disableDeepLinking=true&config.startWithAudioMuted=true&config.startWithVideoMuted=true", link);
    }

    [Fact]
    public void Observer_flags_come_from_the_ghost_toolbar_of_an_older_server()
    {
        var o = JoinOptions.For(MakeJoin(role: "observer", toolbar: Ghost, flags: null));
        Assert.False(o.FeatureFlags["invite.enabled"]);
        Assert.False(o.FeatureFlags["recording.enabled"]);
        Assert.False(o.FeatureFlags["live-streaming.enabled"]);
        Assert.True(o.FeatureFlags["tile-view.enabled"]);
        Assert.True(o.FeatureFlags["toolbox.enabled"]);
    }

    [Fact]
    public void Applies_to_any_join_opened_as_observer_and_never_to_hosts_or_guests()
    {
        var forced = JoinOptions.For(MakeJoin(role: "host", flags: """{"recording.enabled":true}"""), observer: true);
        Assert.False(forced.FeatureFlags["recording.enabled"]);
        Assert.True(forced.AudioMuted);
        var host = JoinOptions.For(MakeJoin(role: "host", flags: """{"recording.enabled":true,"invite.enabled":true}"""));
        Assert.True(host.FeatureFlags["recording.enabled"]);
        Assert.False(host.DisableInviteFunctions);
        Assert.Null(host.AudioMuted);
        Assert.Null(JoinOptions.For(MakeJoin()).VideoMuted);
        Assert.DoesNotContain("startWithAudioMuted", JoinOptions.MeetingLink(MakeJoin(role: "host")));
    }
}
