// The meeting: asks the kit API for a join answer, then opens the meeting link in the in-app browser
// (SFSafariViewController / Custom Tabs), where the Meet Hour web conference runs (the pre-join page first, when the
// kit's Config Settings have it). There are no .NET bindings of the Meet Hour mobile SDKs yet; the SDK options a binding
// would take are worked out all the same (MeetHourKit.Core JoinOptions) and the link carries the same meeting, token and
// passcode. The page stays behind the browser with the title, Open again, Leave, and the shop for use cases that sell.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Meeting;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public abstract class MeetingPageModel : ViewModel
{
    bool opened;

    protected MeetingPageModel(KitState kit) : base(kit)
    {
        Open = new AsyncCommand(OpenAsync);
        Leave = new AsyncCommand(LeaveAsync);
        Retry = new AsyncCommand(LoadAsync);
    }

    Join? join;
    public Join? Join { get => join; private set { Set(ref join, value); RaiseAll(); } }
    public bool HasJoin => Join != null;
    public bool Loading => Join == null && LoadProblem == null;
    Problem? problem;
    public Problem? LoadProblem { get => problem; set { Set(ref problem, value); Raise(nameof(Loading)); Raise(nameof(HasProblem)); } }
    public bool HasProblem => LoadProblem != null;

    public abstract string Title { get; }
    public abstract string LoadingText { get; }
    /// <summary>One line under the title: the observer's notice.</summary>
    public virtual string? Notice => null;
    protected virtual bool Observer => false;
    public string Explain => $"The {Kit.UseCase.Session.Noun} opens in the Meet Hour web conference, in the browser inside this app. Close the browser to come back here.";
    public string? DemoEnds => Join != null && JoinOptions.DemoEndsAt(Join) is { } end ? $"Demo meeting: it ends at {end.ToLocalTime():HH:mm}." : null;
    public string? Link => Join == null ? null : JoinOptions.MeetingLink(Join, Observer);
    public string LeaveText => Kit.F(Kit.UseCase.Copy.Visit.Get("leave") ?? "Leave");
    public virtual string BackText => "Back to home";

    public ICommand Open { get; }
    public ICommand Leave { get; }
    public ICommand Retry { get; }
    public abstract ICommand Back { get; }

    public override void OnAppearing()
    {
        base.OnAppearing();
        if (Join == null && LoadProblem == null) _ = LoadAsync();
    }

    /// <summary>The kit API's join answer for this page (guest, host or observer).</summary>
    protected abstract Task<Join> RequestJoinAsync();

    /// <summary>A join error this page handles itself (not admitted, not paid, signed out); true when handled.</summary>
    protected virtual Task<bool> HandleAsync(KitApiException e) => Task.FromResult(false);

    protected abstract Task LeaveAsync();

    async Task LoadAsync()
    {
        LoadProblem = null;
        try
        {
            Join = await RequestJoinAsync();
            if (!opened)
            {
                opened = true;
                await OpenAsync();
            }
        }
        catch (KitApiException e)
        {
            if (!await HandleAsync(e)) LoadProblem = Problem.From(e, Kit, joining: true);
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit, joining: true);
        }
    }

    async Task OpenAsync()
    {
        if (Link == null) return;
        try
        {
            await Browsers.OpenMeetingAsync(Link, Color.FromArgb(Kit.T.Primary));
        }
        catch (Exception e)
        {
            LoadProblem = new Problem("alert-triangle", "The meeting could not open", e.Message);
        }
    }
}
