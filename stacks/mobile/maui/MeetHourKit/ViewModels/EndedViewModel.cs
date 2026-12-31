// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
using System.Windows.Input;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class EndedViewModel : ViewModel, IQueryAttributable
{
    string who = "guest", id = "";
    string? token;

    public EndedViewModel(KitState kit) : base(kit)
    {
        Home = new AsyncCommand(Nav.Home);
        Dashboard = new AsyncCommand(Nav.HostDashboard);
        Rejoin = new AsyncCommand(() => Nav.Replace(Routes.Visit, ("id", id), ("t", token)));
        BookAgain = new AsyncCommand(() => Nav.Replace(Routes.Book));
    }

    public void ApplyQueryAttributes(IDictionary<string, object> query)
    {
        who = query.TryGetValue("who", out var w) ? w as string ?? "guest" : "guest";
        id = query.TryGetValue("id", out var i) ? i as string ?? "" : "";
        token = query.TryGetValue("t", out var t) ? t as string : null;
        RaiseAll();
    }

    public bool IsHost => who == "host";
    public bool IsGuest => !IsHost;
    public bool CanRejoin => IsGuest && id.Length > 0;
    public bool CanBook => IsGuest && KitResolver.HasBooking(Kit.UseCase);
    public string Title => Kit.F(Kit.UseCase.Copy.Visit.Get("ended"));
    public string Text => IsHost
        ? $"You left the {Kit.UseCase.Session.Noun}. {Kit.UseCase.GuestLabel}s who are still in it can carry on until it ends."
        : $"You can close the app, or book another {Kit.UseCase.Session.Noun}.";
    public string BookText => Kit.F(Kit.UseCase.Copy.Cta);

    public ICommand Home { get; }
    public ICommand Dashboard { get; }
    public ICommand Rejoin { get; }
    public ICommand BookAgain { get; }
}
