// What the waiting room and the payment step share: the booking id and its private guest token (from the page
// address, else the keychain), and the "not on this device" / "not found" states.
using MeetHourKit.Api;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public abstract class BookingPageModel(KitState kit) : ViewModel(kit), IQueryAttributable
{
    protected string Id { get; private set; } = "";
    /// <summary>The guest token: null while it is read from the keychain, "" when this device does not have it.</summary>
    protected string? Token { get; private set; }

    public void ApplyQueryAttributes(IDictionary<string, object> query)
    {
        Id = query.TryGetValue("id", out var id) ? id as string ?? "" : "";
        Token = query.TryGetValue("t", out var t) && t is string s && s.Length > 0 ? s : null;
    }

    protected async Task<string> TokenAsync()
    {
        Token ??= await Kit.Store.GetBookingTokenAsync(Id) ?? "";
        return Token;
    }

    bool notOnDevice, notFound;
    /// <summary>This booking's token is not on this device.</summary>
    public bool NotOnDevice { get => notOnDevice; set { Set(ref notOnDevice, value); Raise(nameof(HasData)); } }
    /// <summary>The kit server does not know the booking (a fresh store).</summary>
    public bool NotFound { get => notFound; set { Set(ref notFound, value); Raise(nameof(HasData)); } }
    public abstract bool HasData { get; }
    public string NotOnDeviceTitle => $"This {Kit.UseCase.Session.Noun} is not on this device";
    public string NotOnDeviceText => $"Book again, or open the {Kit.UseCase.Session.Noun} on the device you booked it with.";
    public string SavedNote => $"This {Kit.UseCase.Session.Noun} is saved on this device: open it again from the home screen.";

    Problem? problem;
    public Problem? LoadProblem { get => problem; set { Set(ref problem, value); Raise(nameof(HasData)); } }

    public System.Windows.Input.ICommand GoHome { get; } = new AsyncCommand(Nav.Home);

    /// <summary>GET /bookings/{id} with the token; sets the error states. Null when it could not be read.</summary>
    protected async Task<BookingAnswer?> ReadBookingAsync()
    {
        var token = await TokenAsync();
        if (token.Length == 0)
        {
            NotOnDevice = true;
            return null;
        }
        try
        {
            var r = await Kit.Api.BookingAsync(Id, token);
            LoadProblem = null;
            return r;
        }
        catch (KitApiException e) when (e.Status == 404)
        {
            NotFound = true;
            await Kit.Store.ForgetBookingAsync(Id);
            return null;
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit);
            return null;
        }
    }
}
