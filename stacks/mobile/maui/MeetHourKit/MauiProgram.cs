// Start-up: fonts (Feather icons), the app state and the pages with their view models (dependency injection; Shell
// creates the pages of its routes through it).
using MeetHourKit.Kit;
using MeetHourKit.Services;
using MeetHourKit.Storage;
using MeetHourKit.ViewModels;
using MeetHourKit.Views;

namespace MeetHourKit;

public static class MauiProgram
{
    public static MauiApp CreateMauiApp()
    {
        var builder = MauiApp.CreateBuilder();
        builder
            .UseMauiApp<App>()
            .ConfigureFonts(fonts => fonts.AddFont("feather.ttf", FeatherIcons.FontFamily));

        // Text fields sit in the theme's own field box (Styles.xaml "Field"): no platform border or underline.
        Microsoft.Maui.Handlers.EntryHandler.Mapper.AppendToMapping("KitField", (handler, _) =>
        {
#if IOS
            handler.PlatformView.BorderStyle = UIKit.UITextBorderStyle.None;
#elif ANDROID
            handler.PlatformView.Background = null;
#endif
        });
        Microsoft.Maui.Handlers.EditorHandler.Mapper.AppendToMapping("KitField", (handler, _) =>
        {
#if ANDROID
            handler.PlatformView.Background = null;
#endif
        });

        builder.Services.AddSingleton(new KitStore(new MauiSecretStore()));
        builder.Services.AddSingleton<KitState>();

        builder.Services.AddTransient<HomePage>().AddTransient<HomeViewModel>();
        builder.Services.AddTransient<BookPage>().AddTransient<BookViewModel>();
        builder.Services.AddTransient<WaitingPage>().AddTransient<WaitingViewModel>();
        builder.Services.AddTransient<PayPage>().AddTransient<PayViewModel>();
        builder.Services.AddTransient<VisitPage>().AddTransient<VisitViewModel>();
        builder.Services.AddTransient<EndedPage>().AddTransient<EndedViewModel>();
        builder.Services.AddTransient<HostPage>().AddTransient<HostViewModel>();
        builder.Services.AddTransient<HostSessionPage>().AddTransient<HostSessionViewModel>();
        builder.Services.AddTransient<HostListPage>().AddTransient<HostListViewModel>();
        builder.Services.AddTransient<SettingsPage>().AddTransient<SettingsViewModel>();
        builder.Services.AddTransient<ShopViewModel>();

        return builder.Build();
    }
}
