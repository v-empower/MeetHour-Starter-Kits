// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, the Meet Hour plan lacks a feature (plan_required), the booking is not paid (payment_required), it is too early
// to join, the meeting could not open. Shown by Controls/ProblemView.
using System.Globalization;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed record Problem(string Icon, string Title, string Message, string? Detail = null, string? Extra = null, string? Url = null)
{
    public static Problem From(Exception error, KitState kit, bool joining = false)
    {
        if (error is not KitApiException e) return new("alert-triangle", "Something went wrong", error.Message);
        if (e.IsUnreachable)
            return new("wifi-off", "Can't reach the kit server", "The app tried:",
                "Start the kit's web app (it serves the kit API), then try again. On a phone, set your computer's address in Settings (gear icon on the home screen) or \"apiUrl\" in mobile/kit.config.json, for example http://192.168.1.20:3000.",
                kit.FromServer ? null : "Until it answers, the app shows the theme and texts packed into it; the kit server's own (.env) win once it is reachable.",
                e.Url.Length > 0 ? e.Url : kit.ApiBase);
        if (e.IsDemoUnavailable)
            return new("video-off", "Demo meetings are not available right now", e.Message,
                "Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet Hour dashboard › Developers) and restart it. Everything else in this kit works the same.");
        if (e.IsPlanRequired)
        {
            var name = ApiErrors.PlanName(e.BodyString("plan"));
            return new("lock", name.Length > 0 ? $"Needs the Meet Hour {name} plan" : "Needs another Meet Hour plan", ApiErrors.PlanRequiredMessage(e),
                "The kit's Meet Hour account does not have this feature. Upgrade the account (Meet Hour dashboard › Plans), or try the kit in demo mode, which works without any plan.");
        }
        if (e.IsPaymentRequired) return new("credit-card", Features.PayCopyOf(kit.UseCase).Required, ApiErrors.Message(e));
        if (e.Code == "too_early")
        {
            var startsAt = e.BodyString("startsAt");
            var when = DateTimeOffset.TryParse(startsAt, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d)
                ? $"Come back a few minutes before {d.ToLocalTime():HH:mm}." : null;
            return new("clock", "It is a little early", e.Message, when);
        }
        if (e.Code == "ended") return new("alert-triangle", "This has ended", e.Message);
        return new("alert-triangle", joining ? "The meeting could not open" : "Something went wrong", e.Message);
    }
}
