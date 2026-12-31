// Settings: the kit server's address. kit.config.json "apiUrl", else this computer on "apiPort" (the iOS Simulator
// shares the Mac's network; the Android emulator reaches it at 10.0.2.2). On a phone, put your computer's address here.
// Saving checks the address with GET /api/kit/health.
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed class SettingsViewModel : ViewModel
{
    public SettingsViewModel(KitState kit) : base(kit)
    {
        address = kit.ApiBase;
        Save = new AsyncCommand(SaveAsync);
        Reset = new AsyncCommand(async () =>
        {
            Address = Kit.DefaultApiBase;
            await SaveAsync();
        });
    }

    string address, result = "", error = "";
    public string Address { get => address; set => Set(ref address, value); }
    public string Result { get => result; set => Set(ref result, value); }
    public string Error { get => error; set => Set(ref error, value); }
    public string DefaultText => $"From kit.config.json: {Kit.DefaultApiBase}";
    public string Current => $"Now: {Kit.ApiBase}{(Kit.CustomApiUrl != null ? " (set here)" : "")}";
    public string KitText => $"{Kit.Theme.Name} · {Kit.UseCase.Name} · {(Kit.Mode ?? "not connected")}{(Kit.FromServer ? "" : " · theme packed into the app")}";

    public ICommand Save { get; }
    public ICommand Reset { get; }

    async Task SaveAsync()
    {
        Result = "";
        Error = "";
        Busy = true;
        try
        {
            await Kit.SetServerAddressAsync(Address);
            Address = Kit.ApiBase;
            var health = await Kit.Api.HealthAsync();
            Result = $"The kit server answers: {health.Mode} mode, {health.Theme} × {health.UseCase}.";
        }
        catch (Exception e)
        {
            Error = ApiErrors.Message(e);
        }
        finally
        {
            Busy = false;
            RaiseAll();
        }
    }
}
