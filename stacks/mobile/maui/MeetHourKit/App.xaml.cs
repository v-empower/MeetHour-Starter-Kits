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
        RequestedThemeChanged += (_, _) =>
        {
            ApplyTheme();
            kit.NotifySchemeChanged();
        };
    }

    void ApplyTheme() => ThemeResources.Apply(Resources, kit.Theme, kit.Scheme);

    protected override Window CreateWindow(IActivationState? activationState) => new(new AppShell(kit)) { Title = kit.AppName };

    protected override void OnStart() => _ = kit.RefreshServerAsync();

    protected override void OnResume()
    {
        // Back in the app: ask again (the server may have started, or its .env theme may have changed), and let the
        // payment step and the shop ask about anything paid in the browser meanwhile.
        _ = kit.RefreshServerAsync();
        kit.NotifyResumed();
    }
}
