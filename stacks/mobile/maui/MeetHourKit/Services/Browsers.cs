// The browsers the app opens: the meeting in the in-app browser (SFSafariViewController on iOS, Custom Tabs on
// Android), where the Meet Hour web conference runs, and Stripe Checkout in the system browser.
namespace MeetHourKit.Services;

public static class Browsers
{
    /// <summary>The meeting link in the in-app browser, in the theme's colours.</summary>
    public static Task OpenMeetingAsync(string link, Color toolbar) =>
        MainThread.InvokeOnMainThreadAsync(() => Browser.Default.OpenAsync(new Uri(link), new BrowserLaunchOptions
        {
            LaunchMode = BrowserLaunchMode.SystemPreferred,
            TitleMode = BrowserTitleMode.Show,
            PreferredToolbarColor = toolbar,
            PreferredControlColor = Colors.White,
        }));

    /// <summary>Stripe Checkout in the system browser (Safari, Chrome); the app asks again when it is back in front.</summary>
    public static Task OpenCheckoutAsync(string url) =>
        MainThread.InvokeOnMainThreadAsync(() => Browser.Default.OpenAsync(new Uri(url), BrowserLaunchMode.External));
}
