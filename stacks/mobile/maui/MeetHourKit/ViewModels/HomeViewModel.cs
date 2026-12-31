// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, this
// device's bookings, the shop (live shopping, fundraising), the theme's two feature sections and "How it works".
using System.Collections.ObjectModel;
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed record SavedRow(string Id, string Title, string When);
public sealed record StepRow(string Number, string Title, string Text);

public sealed class HomeViewModel : ViewModel
{
    public HomeViewModel(KitState kit, ShopViewModel shop) : base(kit)
    {
        Shop = shop;
        Cta = new AsyncCommand(() => Nav.Push(M.CtaTarget));
        Host = new AsyncCommand(() => Nav.Push(Routes.Host));
        Settings = new AsyncCommand(() => Nav.Push(Routes.Settings));
        Retry = new AsyncCommand(kit.RefreshServerAsync);
        OpenSaved = new AsyncCommand(o => o is SavedRow row ? Nav.Push(Routes.Waiting, ("id", row.Id)) : Task.CompletedTask);
    }

    public ShopViewModel Shop { get; }
    HomeModel? model;
    IReadOnlyList<StepRow>? steps;
    /// <summary>Built once per kit (the lists keep their identity, so the page does not redraw them on every change).</summary>
    public HomeModel M => model ??= ScreenModels.Home(Kit.Kit, Kit.Payments);
    public string AppName => Kit.AppName;
    public IReadOnlyList<StepRow> Steps => steps ??= M.Steps.Select((s, i) => new StepRow($"{i + 1}", s.Title, s.Text)).ToList();
    public string? PhotoUrl => KitResolver.PhotoUrl(Kit.Theme, Kit.ApiBase);
    public bool DemoRibbon => Kit.Mode == Modes.Demo;
    public Problem? ServerProblem => Kit.Server is ServerState.Unreachable or ServerState.Error && Kit.ServerError != null ? Problem.From(Kit.ServerError, Kit) : null;
    public bool HasServerProblem => ServerProblem != null;
    public ObservableCollection<SavedRow> Recent { get; } = new();
    public bool HasRecent => Recent.Count > 0;
    public string RecentTitle => $"Your {Kit.UseCase.Session.NounPlural}";
    public bool ShowTopSection => HasServerProblem || HasRecent;
    public string Footer => $"© {DateTime.Now.Year} {Kit.AppName}{(Kit.Mode == Modes.Demo ? " · Demo mode" : "")}";

    public ICommand Cta { get; }
    public ICommand Host { get; }
    public ICommand Settings { get; }
    public ICommand Retry { get; }
    public ICommand OpenSaved { get; }

    public override void OnAppearing()
    {
        base.OnAppearing();
        _ = LoadSavedAsync();
        StartShop();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        if (shopOn) Shop.OnDisappearing();
        shopOn = false;
    }

    bool shopOn;

    void StartShop()
    {
        if (!M.Shop || shopOn) return;
        shopOn = true;
        Shop.OnAppearing();
    }

    protected override void OnKitChanged()
    {
        model = null;
        steps = null;
        // The server may say "products" only now (or a new use case): start the shop when it appears.
        StartShop();
        RaiseAll();
    }

    async Task LoadSavedAsync()
    {
        var saved = await Kit.Store.ListBookingsAsync();
        Recent.Clear();
        foreach (var b in saved.Where(b => b.IsRecent(DateTimeOffset.UtcNow)))
            Recent.Add(new SavedRow(b.Id, b.Title, Fill.FormatTime(b.StartsAt)));
        // The shop's order form starts with the name and e-mail of the latest booking on this device.
        var buyer = saved.FirstOrDefault(b => !string.IsNullOrWhiteSpace(b.Name) || !string.IsNullOrWhiteSpace(b.Email));
        if (buyer != null) Shop.Prefill(buyer.Name, buyer.Email);
        RaiseAll();
    }
}
