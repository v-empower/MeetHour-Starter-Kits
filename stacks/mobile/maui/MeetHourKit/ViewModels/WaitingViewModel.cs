// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Paid bookings that are not paid yet go to the payment
// step. Asks the kit server every 4 seconds while it is on screen.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class WaitingViewModel : BookingPageModel
{
    readonly Poller poller;
    bool opened;

    public WaitingViewModel(KitState kit) : base(kit)
    {
        poller = new Poller(RefreshAsync, TimeSpan.FromSeconds(4));
        Act = new AsyncCommand(ActAsync);
        Retry = new AsyncCommand(RefreshAsync);
    }

    BookingAnswer? data;
    public override bool HasData => data != null && !NotOnDevice && !NotFound;
    public bool Loading => data == null && LoadProblem == null && !NotOnDevice && !NotFound;
    public bool ShowProblem => data == null && LoadProblem != null;
    public WaitingModel? M => data == null ? null : ScreenModels.Waiting(Kit.UseCase, data.Booking, data.Session, Kit.Payments, Kit.Mode);
    public string SessionTitle => data?.Session.Title ?? "";
    public bool StillTrying => data != null && LoadProblem != null;
    public bool IsPay => M?.Action == WaitingAction.Pay;
    string actionError = "";
    public string ActionError { get => actionError; set => Set(ref actionError, value); }

    public ICommand Act { get; }
    public ICommand Retry { get; }

    public override void OnAppearing()
    {
        base.OnAppearing();
        opened = false;
        poller.Start();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        poller.Stop();
    }

    async Task RefreshAsync()
    {
        var r = await ReadBookingAsync();
        if (r != null)
        {
            data = r;
            // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
            if (M!.AutoOpen) await OpenMeetingAsync();
        }
        RaiseAll();
    }

    async Task OpenMeetingAsync()
    {
        if (opened) return;
        opened = true;
        poller.Stop();
        try
        {
            await Nav.Replace(Routes.Visit, ("id", Id), ("t", Token));
        }
        catch
        {
            opened = false;
            poller.Start();
            throw;
        }
    }

    async Task ActAsync()
    {
        ActionError = "";
        switch (M?.Action)
        {
            case WaitingAction.Pay:
                await Nav.Push(Routes.Pay, ("id", Id), ("t", Token));
                break;
            case WaitingAction.Checkin:
                Busy = true;
                try
                {
                    await Kit.Api.CheckinAsync(Id, await TokenAsync());
                    await RefreshAsync();
                }
                catch (Exception e)
                {
                    ActionError = ApiErrors.Message(e);
                }
                finally
                {
                    Busy = false;
                }
                break;
            case WaitingAction.Open:
                await OpenMeetingAsync();
                break;
        }
    }
}
