// Feather icons (feathericons.com, MIT): the icon names the catalog uses (theme icons, feature icons) and the app's own,
// mapped to their glyphs in Resources/Fonts/feather.ttf (the font of the feather_icons package, MIT).
namespace MeetHourKit.Kit;

public static class FeatherIcons
{
    public const string FontFamily = "Feather";

    static readonly Dictionary<string, string> Glyphs = new()
    {
        ["activity"] = "\ue900", ["airplay"] = "\ue901", ["alert-circle"] = "\ue902", ["alert-octagon"] = "\ue903", ["alert-triangle"] = "\ue904", ["align-center"] = "\ue905",
        ["align-justify"] = "\ue906", ["align-left"] = "\ue907", ["align-right"] = "\ue908", ["anchor"] = "\ue909", ["aperture"] = "\ue90a", ["archive"] = "\ue90b",
        ["arrow-down"] = "\ue90c", ["arrow-down-circle"] = "\ue90d", ["arrow-down-left"] = "\ue90e", ["arrow-down-right"] = "\ue90f", ["arrow-left"] = "\ue910", ["arrow-left-circle"] = "\ue911",
        ["arrow-right"] = "\ue912", ["arrow-right-circle"] = "\ue913", ["arrow-up"] = "\ue914", ["arrow-up-circle"] = "\ue915", ["arrow-up-left"] = "\ue916", ["arrow-up-right"] = "\ue917",
        ["at-sign"] = "\ue918", ["award"] = "\ue919", ["bar-chart"] = "\ue91a", ["bar-chart-2"] = "\ue91b", ["battery"] = "\ue91c", ["battery-charging"] = "\ue91d",
        ["bell"] = "\ue91e", ["bell-off"] = "\ue91f", ["bluetooth"] = "\ue920", ["bold"] = "\ue921", ["book"] = "\ue922", ["book-open"] = "\ue923",
        ["bookmark"] = "\ue924", ["box"] = "\ue925", ["briefcase"] = "\ue926", ["calendar"] = "\ue927", ["camera"] = "\ue928", ["camera-off"] = "\ue929",
        ["cast"] = "\ue92a", ["check"] = "\ue92b", ["check-circle"] = "\ue92c", ["check-square"] = "\ue92d", ["chevron-down"] = "\ue92e", ["chevron-left"] = "\ue92f",
        ["chevron-right"] = "\ue930", ["chevron-up"] = "\ue931", ["chevrons-down"] = "\ue932", ["chevrons-left"] = "\ue933", ["chevrons-right"] = "\ue934", ["chevrons-up"] = "\ue935",
        ["chrome"] = "\ue936", ["circle"] = "\ue937", ["clipboard"] = "\ue938", ["clock"] = "\ue939", ["cloud"] = "\ue93a", ["cloud-drizzle"] = "\ue93b",
        ["cloud-lightning"] = "\ue93c", ["cloud-off"] = "\ue93d", ["cloud-rain"] = "\ue93e", ["cloud-snow"] = "\ue93f", ["code"] = "\ue940", ["codepen"] = "\ue941",
        ["codesandbox"] = "\ue942", ["coffee"] = "\ue943", ["columns"] = "\ue944", ["command"] = "\ue945", ["compass"] = "\ue946", ["copy"] = "\ue947",
        ["corner-down-left"] = "\ue948", ["corner-down-right"] = "\ue949", ["corner-left-down"] = "\ue94a", ["corner-left-up"] = "\ue94b", ["corner-right-down"] = "\ue94c", ["corner-right-up"] = "\ue94d",
        ["corner-up-left"] = "\ue94e", ["corner-up-right"] = "\ue94f", ["cpu"] = "\ue950", ["credit-card"] = "\ue951", ["crop"] = "\ue952", ["crosshair"] = "\ue953",
        ["database"] = "\ue954", ["delete"] = "\ue955", ["disc"] = "\ue956", ["dollar-sign"] = "\ue957", ["download"] = "\ue958", ["download-cloud"] = "\ue959",
        ["droplet"] = "\ue95a", ["edit"] = "\ue95b", ["edit-2"] = "\ue95c", ["edit-3"] = "\ue95d", ["external-link"] = "\ue95e", ["eye"] = "\ue95f",
        ["eye-off"] = "\ue960", ["facebook"] = "\ue961", ["fast-forward"] = "\ue962", ["feather"] = "\ue963", ["figma"] = "\ue964", ["file"] = "\ue965",
        ["file-minus"] = "\ue966", ["file-plus"] = "\ue967", ["file-text"] = "\ue968", ["film"] = "\ue969", ["filter"] = "\ue96a", ["flag"] = "\ue96b",
        ["folder"] = "\ue96c", ["folder-minus"] = "\ue96d", ["folder-plus"] = "\ue96e", ["framer"] = "\ue96f", ["frown"] = "\ue970", ["gift"] = "\ue971",
        ["git-branch"] = "\ue972", ["git-commit"] = "\ue973", ["git-merge"] = "\ue974", ["git-pull-request"] = "\ue975", ["github"] = "\ue976", ["gitlab"] = "\ue977",
        ["globe"] = "\ue978", ["grid"] = "\ue979", ["hard-drive"] = "\ue97a", ["hash"] = "\ue97b", ["headphones"] = "\ue97c", ["heart"] = "\ue97d",
        ["help-circle"] = "\ue97e", ["hexagon"] = "\ue97f", ["home"] = "\ue980", ["image"] = "\ue981", ["inbox"] = "\ue982", ["info"] = "\ue983",
        ["instagram"] = "\ue984", ["italic"] = "\ue985", ["key"] = "\ue986", ["layers"] = "\ue987", ["layout"] = "\ue988", ["life-buoy"] = "\ue989",
        ["link"] = "\ue98a", ["link-2"] = "\ue98b", ["linkedin"] = "\ue98c", ["list"] = "\ue98d", ["loader"] = "\ue98e", ["lock"] = "\ue98f",
        ["log-in"] = "\ue990", ["log-out"] = "\ue991", ["mail"] = "\ue992", ["map"] = "\ue993", ["map-pin"] = "\ue994", ["maximize"] = "\ue995",
        ["maximize-2"] = "\ue996", ["meh"] = "\ue997", ["menu"] = "\ue998", ["message-circle"] = "\ue999", ["message-square"] = "\ue99a", ["mic"] = "\ue99b",
        ["mic-off"] = "\ue99c", ["minimize"] = "\ue99d", ["minimize-2"] = "\ue99e", ["minus"] = "\ue99f", ["minus-circle"] = "\ue9a0", ["minus-square"] = "\ue9a1",
        ["monitor"] = "\ue9a2", ["moon"] = "\ue9a3", ["more-horizontal"] = "\ue9a4", ["more-vertical"] = "\ue9a5", ["mouse-pointer"] = "\ue9a6", ["move"] = "\ue9a7",
        ["music"] = "\ue9a8", ["navigation"] = "\ue9a9", ["navigation-2"] = "\ue9aa", ["octagon"] = "\ue9ab", ["package"] = "\ue9ac", ["paperclip"] = "\ue9ad",
        ["pause"] = "\ue9ae", ["pause-circle"] = "\ue9af", ["pen-tool"] = "\ue9b0", ["percent"] = "\ue9b1", ["phone"] = "\ue9b2", ["phone-call"] = "\ue9b3",
        ["phone-forwarded"] = "\ue9b4", ["phone-incoming"] = "\ue9b5", ["phone-missed"] = "\ue9b6", ["phone-off"] = "\ue9b7", ["phone-outgoing"] = "\ue9b8", ["pie-chart"] = "\ue9b9",
        ["play"] = "\ue9ba", ["play-circle"] = "\ue9bb", ["plus"] = "\ue9bc", ["plus-circle"] = "\ue9bd", ["plus-square"] = "\ue9be", ["pocket"] = "\ue9bf",
        ["power"] = "\ue9c0", ["printer"] = "\ue9c1", ["radio"] = "\ue9c2", ["refresh-ccw"] = "\ue9c3", ["refresh-cw"] = "\ue9c4", ["repeat"] = "\ue9c5",
        ["rewind"] = "\ue9c6", ["rotate-ccw"] = "\ue9c7", ["rotate-cw"] = "\ue9c8", ["rss"] = "\ue9c9", ["save"] = "\ue9ca", ["scissors"] = "\ue9cb",
        ["search"] = "\ue9cc", ["send"] = "\ue9cd", ["server"] = "\ue9ce", ["settings"] = "\ue9cf", ["share"] = "\ue9d0", ["share-2"] = "\ue9d1",
        ["shield"] = "\ue9d2", ["shield-off"] = "\ue9d3", ["shopping-bag"] = "\ue9d4", ["shopping-cart"] = "\ue9d5", ["shuffle"] = "\ue9d6", ["sidebar"] = "\ue9d7",
        ["skip-back"] = "\ue9d8", ["skip-forward"] = "\ue9d9", ["slack"] = "\ue9da", ["slash"] = "\ue9db", ["sliders"] = "\ue9dc", ["smartphone"] = "\ue9dd",
        ["smile"] = "\ue9de", ["speaker"] = "\ue9df", ["square"] = "\ue9e0", ["star"] = "\ue9e1", ["stop-circle"] = "\ue9e2", ["sun"] = "\ue9e3",
        ["sunrise"] = "\ue9e4", ["sunset"] = "\ue9e5", ["tablet"] = "\ue9e6", ["tag"] = "\ue9e7", ["target"] = "\ue9e8", ["terminal"] = "\ue9e9",
        ["thermometer"] = "\ue9ea", ["thumbs-down"] = "\ue9eb", ["thumbs-up"] = "\ue9ec", ["toggle-left"] = "\ue9ed", ["toggle-right"] = "\ue9ee", ["tool"] = "\ue9ef",
        ["trash"] = "\ue9f0", ["trash-2"] = "\ue9f1", ["trello"] = "\ue9f2", ["trending-down"] = "\ue9f3", ["trending-up"] = "\ue9f4", ["triangle"] = "\ue9f5",
        ["truck"] = "\ue9f6", ["tv"] = "\ue9f7", ["twitch"] = "\ue9f8", ["twitter"] = "\ue9f9", ["type"] = "\ue9fa", ["umbrella"] = "\ue9fb",
        ["underline"] = "\ue9fc", ["unlock"] = "\ue9fd", ["upload"] = "\ue9fe", ["upload-cloud"] = "\ue9ff", ["user"] = "\uea00", ["user-check"] = "\uea01",
        ["user-minus"] = "\uea02", ["user-plus"] = "\uea03", ["user-x"] = "\uea04", ["users"] = "\uea05", ["video"] = "\uea06", ["video-off"] = "\uea07",
        ["voicemail"] = "\uea08", ["volume"] = "\uea09", ["volume-1"] = "\uea0a", ["volume-2"] = "\uea0b", ["volume-x"] = "\uea0c", ["watch"] = "\uea0d",
        ["wifi"] = "\uea0e", ["wifi-off"] = "\uea0f", ["wind"] = "\uea10", ["x"] = "\uea11", ["x-circle"] = "\uea12", ["x-octagon"] = "\uea13",
        ["x-square"] = "\uea14", ["youtube"] = "\uea15", ["zap"] = "\uea16", ["zap-off"] = "\uea17", ["zoom-in"] = "\uea18", ["zoom-out"] = "\uea19",
    };

    public static bool Has(string? name) => name != null && Glyphs.ContainsKey(name);

    /// <summary>The glyph for an icon name, or the "circle" glyph for a name the font does not have.</summary>
    public static string Glyph(string? name) => name != null && Glyphs.TryGetValue(name, out var g) ? g : Glyphs["circle"];
}
