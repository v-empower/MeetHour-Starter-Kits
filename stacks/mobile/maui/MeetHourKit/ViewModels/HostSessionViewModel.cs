// The host's side of a session: joins as moderator (POST /host/sessions/{id}/join), or, with observe=1 (quality
// review), as the silent observer (POST /host/sessions/{id}/observe): the token's read-only (ghost) toolbar, and the
// link asks for microphone and camera off. In demo mode the observer is visible (join.observerVisible) and the page
// says so.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class HostSessionViewModel : MeetingPageModel, IQueryAttributable
{
    string id = "";
    bool observing;

    public HostSessionViewModel(KitState kit) : base(kit)
    {
        Back = new AsyncCommand(Nav.HostDashboard);
    }

    public void ApplyQueryAttributes(IDictionary<string, object> query)
    {
        id = query.TryGetValue("id", out var v) ? v as string ?? "" : "";
        observing = query.TryGetValue("observe", out var o) && o is "1" or "true";
    }

    protected override bool Observer => observing;
    public override string Title => observing ? Features.ObserverCopyOf(Kit.UseCase).Title : $"{Kit.UseCase.HostLabel} view";
    public override string LoadingText => observing ? $"{Features.ObserverCopyOf(Kit.UseCase).Title}…" : "Starting…";
    public override string? Notice => observing && Join != null ? ScreenModels.Observe(Kit.UseCase, Join).Notice : null;
    public override string BackText => "Back to the dashboard";
    public override ICommand Back { get; }

    protected override async Task<Join> RequestJoinAsync()
    {
        var code = await Kit.GetHostCodeAsync();
        if (string.IsNullOrEmpty(code)) throw new KitApiException("Sign in with the host code.", "host_auth", 401, "");
        // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
        var r = observing ? await Kit.Api.HostObserveAsync(code, id) : await Kit.Api.HostJoinAsync(code, id, Kit.UseCase.HostLabel);
        return r.Join;
    }

    protected override async Task<bool> HandleAsync(KitApiException e)
    {
        if (!e.IsHostAuth) return false;
        Kit.SignOut();
        await Nav.HostDashboard();
        return true;
    }

    protected override Task LeaveAsync() => Nav.Replace(Routes.Ended, ("who", "host"));
}
