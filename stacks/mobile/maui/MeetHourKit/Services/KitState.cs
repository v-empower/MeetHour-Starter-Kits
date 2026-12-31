// App-wide state: the kit (theme, use case, name), the colour scheme and its tokens, the kit API client, what the kit
// server said about itself (GET /api/kit/config) and the host's sign-in.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// packed into the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Storage;
using ApiAddress = MeetHourKit.Api.ApiBase;

namespace MeetHourKit.Services;

public enum ServerState { Loading, Ok, Unreachable, Error }

public sealed class KitState
{
    const string ApiUrlPreference = "kit.apiUrl";

    public KitState(KitStore store)
    {
        Store = store;
        Catalog = Catalog.Parse(ReadResource("kit.catalog.json") ?? "{}");
        Config = KitConfig.Parse(ReadResource("kit.config.json") ?? "{}");
        Kit = KitResolver.ResolveKit(Catalog, Config);
        ApiBase = ResolveApiBase();
        Api = new KitApiClient(ApiBase);
    }

    static string? ReadResource(string name)
    {
        using var stream = typeof(KitState).Assembly.GetManifestResourceStream(name);
        if (stream == null) return null;
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    public KitStore Store { get; }
    public Catalog Catalog { get; }
    public KitConfig Config { get; }
    public KitInfo Kit { get; private set; }
    public Theme Theme => Kit.Theme;
    public UseCase UseCase => Kit.UseCase;
    public string AppName => Kit.AppName;

    /// <summary>Where the theme and texts come from right now: the kit server, or the copy packed into the app.</summary>
    public bool FromServer { get; private set; }
    /// <summary>What the kit server said: demo or live mode (null until it answered).</summary>
    public string? Mode { get; private set; }
    public string? HostCodeHint { get; private set; }
    Payments? serverPayments;
    bool paymentsSaid;
    /// <summary>How this kit takes payments (paid bookings or a shop), null when it takes none; provider null until the server says.</summary>
    public Payments? Payments => Features.ResolvePayments(UseCase, serverPayments, paymentsSaid);
    public ServerState Server { get; private set; } = ServerState.Loading;
    public KitApiException? ServerError { get; private set; }

    public string ApiBase { get; private set; }
    public KitApiClient Api { get; private set; }
    /// <summary>The address set in the app's Settings screen (over kit.config.json), or null.</summary>
    public string? CustomApiUrl => Preferences.Default.Get(ApiUrlPreference, "") is { Length: > 0 } v ? v : null;
    /// <summary>The address from kit.config.json: apiUrl, else this computer on apiPort.</summary>
    public string DefaultApiBase => ApiAddress.Resolve(Config.ApiUrl, IsAndroid, Config.ApiPort);

    static bool IsAndroid => DeviceInfo.Current.Platform == DevicePlatform.Android;

    string ResolveApiBase() => ApiAddress.Resolve(CustomApiUrl ?? Config.ApiUrl, IsAndroid, Config.ApiPort);

    /// <summary>Fires on the main thread whenever the kit, the server state, the scheme or the sign-in changes.</summary>
    public event Action? Changed;
    /// <summary>The app came back to the front (Stripe Checkout in the browser, the meeting closed).</summary>
    public event Action? Resumed;

    /// <summary>Light or dark, as the phone is set right now.</summary>
    public Scheme Scheme => AppInfo.Current.RequestedTheme == AppTheme.Dark ? Scheme.Dark : Scheme.Light;
    public ThemeTokenSet TokenSet => ThemeTokens.For(Theme);
    public Tokens T => TokenSet.For(Scheme);

    public string F(string? text, IReadOnlyDictionary<string, string>? extra = null) => KitResolver.MakeFill(UseCase)(text, extra);

    void Raise() => MainThread.BeginInvokeOnMainThread(() => Changed?.Invoke());

    public void NotifyResumed() => MainThread.BeginInvokeOnMainThread(() => Resumed?.Invoke());
    public void NotifySchemeChanged() => Raise();

    int refreshing;

    /// <summary>What the screens show from the kit server's answer: a refresh that changes none of it changes nothing.</summary>
    string Signature() => string.Join("|", Theme.Key, Theme.Name, Theme.Colors.Primary, Theme.Texts.Text1, UseCase.Key, UseCase.Copy.Cta,
        AppName, Mode, HostCodeHint, Server, ServerError?.Code, Payments?.Provider, Payments?.Mode, Payments?.Price, FromServer);

    /// <summary>Asks the kit server for its mode, theme, use case and app name. One request at a time.</summary>
    public async Task RefreshServerAsync()
    {
        if (Interlocked.Exchange(ref refreshing, 1) == 1) return;
        var before = Signature();
        try
        {
            var config = await Api.ConfigAsync();
            var fromServer = KitResolver.KitFromServer(config.Theme, config.UseCase, config.AppName);
            if (fromServer != null)
            {
                Kit = fromServer;
                FromServer = true;
            }
            Mode = config.Mode == Modes.Live ? Modes.Live : Modes.Demo;
            HostCodeHint = config.HostCodeHint;
            serverPayments = config.Payments;
            paymentsSaid = config.PaymentsSaid;
            Server = ServerState.Ok;
            ServerError = null;
        }
        catch (KitApiException e)
        {
            Server = e.IsUnreachable ? ServerState.Unreachable : ServerState.Error;
            ServerError = e;
        }
        finally
        {
            Interlocked.Exchange(ref refreshing, 0);
            if (Signature() != before) Raise();
        }
    }

    /// <summary>Points the app at another kit server (Settings screen); null or empty goes back to kit.config.json.</summary>
    public async Task SetServerAddressAsync(string? url)
    {
        var clean = ApiAddress.Normalise(url);
        if (clean.Length == 0 || clean == DefaultApiBase) Preferences.Default.Remove(ApiUrlPreference);
        else Preferences.Default.Set(ApiUrlPreference, clean);
        ApiBase = ResolveApiBase();
        Api = new KitApiClient(ApiBase);
        Server = ServerState.Loading;
        Raise();
        await RefreshServerAsync();
    }

    // ---- Host sign-in --------------------------------------------------------------------------------------------

    bool hostLoaded;
    string? hostCode;

    /// <summary>The signed-in host code (from the keychain), or null when signed out.</summary>
    public async Task<string?> GetHostCodeAsync()
    {
        if (!hostLoaded)
        {
            hostCode = await Store.GetHostCodeAsync();
            hostLoaded = true;
        }
        return hostCode;
    }

    /// <summary>Checks the code with the kit server (401 host_auth when wrong), then keeps it in the keychain.</summary>
    public async Task SignInAsync(string code)
    {
        var clean = code.Trim();
        await Api.HostLoginAsync(clean);
        await Store.SetHostCodeAsync(clean);
        hostCode = clean;
        hostLoaded = true;
        Raise();
    }

    public void SignOut()
    {
        Store.ClearHostCode();
        hostCode = null;
        hostLoaded = true;
        Raise();
    }
}
