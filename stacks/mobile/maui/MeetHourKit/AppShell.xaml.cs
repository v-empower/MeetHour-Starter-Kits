using MeetHourKit.Screens;
using MeetHourKit.Services;
using MeetHourKit.Views;

namespace MeetHourKit;

public partial class AppShell : Shell
{
    public AppShell(KitState kit)
    {
        InitializeComponent();
        Title = kit.AppName;
        Routing.RegisterRoute(Routes.Book, typeof(BookPage));
        Routing.RegisterRoute(Routes.Waiting, typeof(WaitingPage));
        Routing.RegisterRoute(Routes.Pay, typeof(PayPage));
        Routing.RegisterRoute(Routes.Visit, typeof(VisitPage));
        Routing.RegisterRoute(Routes.Ended, typeof(EndedPage));
        Routing.RegisterRoute(Routes.Host, typeof(HostPage));
        Routing.RegisterRoute(Routes.HostSession, typeof(HostSessionPage));
        Routing.RegisterRoute(Routes.HostList, typeof(HostListPage));
        Routing.RegisterRoute(Routes.Settings, typeof(SettingsPage));
    }
}
