// Puts the theme tokens (MeetHourKit.Core ThemeTokens, light or dark by the system setting) into the app's resources.
// Every style and page reads them with {DynamicResource Primary}, {DynamicResource CardBrush} ..., so the whole app
// changes colour when the kit server answers with another theme or the phone switches between light and dark.
using MeetHourKit.Kit;

namespace MeetHourKit.Services;

public static class ThemeResources
{
    public static void Apply(ResourceDictionary resources, Theme theme, Scheme scheme)
    {
        var set = ThemeTokens.For(theme);
        foreach (var (key, hex) in set.For(scheme).All())
        {
            var color = Color.FromArgb(hex);
            resources[key] = color;
            resources[$"{key}Brush"] = new SolidColorBrush(color);
        }
        // The banner behind the theme photo, and its fallback when the photo cannot load.
        var (from, middle, to) = ThemeTokens.HeroGradient(theme);
        resources["HeroGradient"] = new LinearGradientBrush(
            [new GradientStop(Color.FromArgb(from), 0f), new GradientStop(Color.FromArgb(middle), 0.55f), new GradientStop(Color.FromArgb(to), 1f)],
            new Point(0, 0), new Point(1, 1));
    }
}
