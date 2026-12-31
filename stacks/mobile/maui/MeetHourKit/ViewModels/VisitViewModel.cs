// The guest's meeting (POST /bookings/{id}/join). Not admitted yet: back to the waiting room; not paid yet (402): the
// payment step. Use cases that sell (live shopping, fundraising) have the shop on this page too.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Screens;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class VisitViewModel : MeetingPageModel, IQueryAttributable
{
    string id = "";
    string? token;

    public VisitViewModel(KitState kit, ShopViewModel shop) : base(kit)
    {
        Shop = shop;
        ToggleShop = new Command(() =>
        {
            ShopOpen = !ShopOpen;
            if (ShopOpen) Shop.OnAppearing();
            else Shop.OnDisappearing();
        });
        Back = new AsyncCommand(Nav.Home);
    }

    public void ApplyQueryAttributes(IDictionary<string, object> query)
    {
        id = query.TryGetValue("id", out var v) ? v as string ?? "" : "";
        token = query.TryGetValue("t", out var t) && t is string s && s.Length > 0 ? s : null;
    }

    public VisitModel M => ScreenModels.Visit(Kit.UseCase, Kit.Payments);
    public override string Title => M.Title;
    public override string LoadingText => $"Getting your {Kit.UseCase.Session.Noun} ready…";
    public ShopViewModel Shop { get; }
    public bool Sells => M.ShopButton != null;
    bool shopOpen;
    public bool ShopOpen { get => shopOpen; set => Set(ref shopOpen, value); }
    public ICommand ToggleShop { get; }
    public override ICommand Back { get; }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        if (ShopOpen) Shop.OnDisappearing();
    }

    public override void OnAppearing()
    {
        base.OnAppearing();
        if (ShopOpen) Shop.OnAppearing();
    }

    async Task<string> TokenAsync() => token ??= await Kit.Store.GetBookingTokenAsync(id) ?? "";

    protected override async Task<Join> RequestJoinAsync()
    {
        var t = await TokenAsync();
        var r = await Kit.Api.JoinAsync(id, t);
        if (Sells)
        {
            // The shop's order form starts with the booking's name and e-mail.
            try
            {
                var b = await Kit.Api.BookingAsync(id, t);
                Shop.Prefill(b.Booking.Name, b.Booking.Email);
            }
            catch (KitApiException) { /* the form stays empty */ }
        }
        return r.Join;
    }

    protected override async Task<bool> HandleAsync(KitApiException e)
    {
        if (e.Code == "not_admitted")
        {
            await Nav.Replace(Routes.Waiting, ("id", id), ("t", token));
            return true;
        }
        if (e.IsPaymentRequired)
        {
            // Paid bookings: not paid yet, so the payment step.
            await Nav.Replace(Routes.Pay, ("id", id), ("t", token));
            return true;
        }
        return false;
    }

    protected override Task LeaveAsync() => Nav.Replace(Routes.Ended, ("who", "guest"), ("id", id), ("t", token));
}
