// Navigation between the pages (Shell routes, the same paths as the web kit's pages: book, waiting, pay, visit, host ...).
using MeetHourKit.Screens;

namespace MeetHourKit.Services;

public static class Nav
{
    static Task Go(string route, IDictionary<string, object>? query = null) =>
        MainThread.InvokeOnMainThreadAsync(() => query == null ? Shell.Current.GoToAsync(route) : Shell.Current.GoToAsync(route, query));

    public static Dictionary<string, object> Q(params (string Key, string? Value)[] values) =>
        values.Where(v => !string.IsNullOrEmpty(v.Value)).ToDictionary(v => v.Key, v => (object)v.Value!);

    /// <summary>Opens a page on top of this one.</summary>
    public static Task Push(string route, params (string Key, string? Value)[] query) => Go(route, Q(query));

    /// <summary>Opens a page in place of this one (book → waiting room, waiting room → meeting).</summary>
    public static Task Replace(string route, params (string Key, string? Value)[] query) => Go($"../{route}", Q(query));

    /// <summary>Back to the home page.</summary>
    public static Task Home() => Go(Routes.Home);

    /// <summary>Back to the host dashboard (home, then the dashboard on top).</summary>
    public static async Task HostDashboard()
    {
        await Go(Routes.Home);
        await Go(Routes.Host);
    }

    public static Task Back() => Go("..");
}
