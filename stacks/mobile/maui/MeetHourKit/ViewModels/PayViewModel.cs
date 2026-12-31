// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when it comes back to the front. Once paid, on to
// the waiting room, where the person joins.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class PayViewModel : BookingPageModel
{
    bool away;

    public PayViewModel(KitState kit) : base(kit)
    {
        PayNow = new AsyncCommand(PayAsync);
        Continue = new AsyncCommand(() => Nav.Replace(Routes.Waiting, ("id", Id), ("t", Token)));
        Check = new AsyncCommand(async () =>
        {
            Checking = true;
            await RefreshAsync();
            Checking = false;
        });
        Retry = new AsyncCommand(RefreshAsync);
    }

    BookingAnswer? data;
    public override bool HasData => data != null && !NotOnDevice && !NotFound;
    public bool Loading => data == null && LoadProblem == null && !NotOnDevice && !NotFound;
    public bool ShowProblem => data == null && LoadProblem != null;
    public PayModel? M => data == null ? null : ScreenModels.Pay(Kit.UseCase, data.Booking, Kit.Payments, Kit.Mode);
    public bool Paid => M?.Paid == true;
    public bool Unpaid => M != null && !M.Paid;
    public string SessionTitle => data?.Session.Title ?? "";
    public string When => data == null ? "" : $"{Fill.FormatTime(data.Session.StartsAt)} · {data.Session.DurationMin} min";
    public string BuyerName => data?.Booking.Name ?? "";
    public string BuyerEmail => data?.Booking.Email ?? "";
    public bool HasEmail => !string.IsNullOrWhiteSpace(BuyerEmail);
    public string HeldNote => $"Your place is held while you pay. This {Kit.UseCase.Session.Noun} is saved on this device.";
    string note = "", actionError = "";
    public string Note { get => note; set => Set(ref note, value); }
    public string ActionError { get => actionError; set => Set(ref actionError, value); }
    bool awaiting, checking;
    /// <summary>Stripe Checkout is open in the browser: offer Refresh.</summary>
    public bool Awaiting { get => awaiting; set => Set(ref awaiting, value); }
    public bool Checking { get => checking; set => Set(ref checking, value); }
    public bool ShowRefresh => Unpaid && Awaiting;

    public ICommand PayNow { get; }
    public ICommand Continue { get; }
    public ICommand Check { get; }
    public ICommand Retry { get; }

    public override void OnAppearing()
    {
        base.OnAppearing();
        Kit.Resumed += OnResumed;
        _ = RefreshAsync();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        Kit.Resumed -= OnResumed;
    }

    void OnResumed()
    {
        if (away) _ = RefreshAsync();
    }

    async Task RefreshAsync()
    {
        var r = await ReadBookingAsync();
        if (r != null)
        {
            data = r;
            if (Features.IsPaid(r.Booking))
            {
                away = false;
                Awaiting = false;
                Note = "";
            }
        }
        RaiseAll();
    }

    async Task PayAsync()
    {
        ActionError = "";
        Note = "";
        Busy = true;
        try
        {
            var r = await Kit.Api.PayAsync(Id, await TokenAsync());
            var outcome = Features.PayOutcome(r);
            if (data != null) data.Booking = outcome.Value;
            if (outcome.Kind == OutcomeKind.Checkout)
            {
                var m = ScreenModels.Pay(Kit.UseCase, outcome.Value, Kit.Payments);
                Note = m.Redirect;
                away = true;
                Awaiting = true;
                await Browsers.OpenCheckoutAsync(outcome.Url!);
                Note = m.Back;
            }
        }
        catch (Exception e)
        {
            ActionError = ApiErrors.Message(e);
            // Nothing to pay after all (paid elsewhere, or the kit stopped taking payments): show the fresh booking.
            if (e is KitApiException { Code: "no_payment" }) await RefreshAsync();
        }
        finally
        {
            Busy = false;
            RaiseAll();
        }
    }
}
