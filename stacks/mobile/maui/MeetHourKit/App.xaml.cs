// The app: the theme tokens into the resources (and again when the kit server answers or the phone switches between
// light and dark), the kit server asked at start and whenever the app comes back to the front.
using MeetHourKit.Services;

namespace MeetHourKit;

public partial class App : Application
{
    readonly KitState kit;

    public App(KitState kit)
    {
        InitializeComponent();
        this.kit = kit;
        ApplyTheme();
        kit.Changed += ApplyTheme;
        RequestedThemeChanged += (_, _) => CheckScheme();
    }

    Kit.Scheme applied;
    string appliedTheme = "";

    /// <summary>The theme tokens into the resources, when the theme or the scheme changed (every page redraws).</summary>
    void ApplyTheme()
    {
        var theme = $"{kit.Theme.Key}|{kit.Theme.Colors.Primary}|{kit.Theme.Colors.Dark}|{kit.Theme.Colors.Accent}|{kit.Theme.Photo}";
        if (theme == appliedTheme && kit.Scheme == applied) return;
        appliedTheme = theme;
        applied = kit.Scheme;
        ThemeResources.Apply(Resources, kit.Theme, applied);
    }

    /// <summary>The phone switched between light and dark: the theme tokens of the other scheme.</summary>
    public void CheckScheme()
    {
        if (kit.Scheme == applied) return;
        ApplyTheme();
        kit.NotifySchemeChanged();
    }

    protected override Window CreateWindow(IActivationState? activationState)
    {
        var window = new Window(new AppShell(kit)) { Title = kit.AppName };
        // Back in front (from the browser, Stripe Checkout, another app): Android does not always report it as OnResume.
        window.Resumed += (_, _) => BackInFront();
#if IOS
        // Follow light / dark as it changes (UIKit's trait change registration, iOS 17 and up).
        window.HandlerChanged += (_, _) =>
        {
            if (window.Handler?.PlatformView is UIKit.UIWindow platform && OperatingSystem.IsIOSVersionAtLeast(17))
                platform.RegisterForTraitChanges([typeof(UIKit.UITraitUserInterfaceStyle)], (_, _) => MainThread.BeginInvokeOnMainThread(CheckScheme));
        };
#endif
        return window;
    }

    protected override void OnStart() => _ = kit.RefreshServerAsync();

    protected override void OnResume() => BackInFront();

    DateTime lastBack = DateTime.MinValue;

    /// <summary>
    /// Back in the app: ask the kit server again (it may have started, or its .env theme may have changed), and let the
    /// payment step and the shop ask about anything paid in the browser meanwhile. Once per moment, however many
    /// lifecycle events report it.
    /// </summary>
    void BackInFront()
    {
        if (DateTime.UtcNow - lastBack < TimeSpan.FromSeconds(2)) return;
        lastBack = DateTime.UtcNow;
        CheckScheme();
        _ = kit.RefreshServerAsync();
        kit.NotifyResumed();
    }
}
