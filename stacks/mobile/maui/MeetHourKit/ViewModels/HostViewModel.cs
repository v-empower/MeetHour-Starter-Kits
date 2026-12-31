// Host dashboard: sign in with the host code (X-Host-Code, kept in the keychain), see who is waiting and admit them,
// start a session as host (moderator), watch one silently (quality review), add sessions (classes, webinars), see
// orders (use cases that sell) and who has paid (paid bookings), "Scheduled on Meet Hour" in live mode, the Webinar plan
// badge, contacts, recordings and a test webhook. Refreshes every 5 seconds while it is on screen.
using System.Collections.ObjectModel;
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;
using static MeetHourKit.Kit.Features;

namespace MeetHourKit.ViewModels;

public sealed record WaitingRow(string BookingId, string SessionId, string Name, string Subtitle);
public sealed record SessionRow(string SessionId, string Title, string Subtitle, bool Live, string? Scheduled);
public sealed record OrderLine(string Title, string Subtitle, string Amount, bool Paid, string Status);

public sealed class HostViewModel : ViewModel
{
    readonly Poller poller;
    string? code;

    public HostViewModel(KitState kit) : base(kit)
    {
        poller = new Poller(LoadAsync, TimeSpan.FromSeconds(5));
        SignIn = new AsyncCommand(SignInAsync);
        SignOutCommand = new Command(() =>
        {
            Kit.SignOut();
            code = null;
            data = null;
            poller.Stop();
            RaiseAll();
        });
        Admit = new AsyncCommand(o => o is WaitingRow row ? Act(() => Kit.Api.HostAdmitAsync(code!, row.BookingId), $"{row.Name} can join now.") : Task.CompletedTask);
        Start = new AsyncCommand(o => o is string id ? Nav.Push(Routes.HostSession, ("id", id)) : Task.CompletedTask);
        Watch = new AsyncCommand(o => o is string id ? Nav.Push(Routes.HostSession, ("id", id), ("observe", "1")) : Task.CompletedTask);
        WebhookTest = new AsyncCommand(() => Act(async () => await Kit.Api.HostWebhookTestAsync(code!), "Test webhook sent and checked."));
        Contacts = new AsyncCommand(() => Nav.Push(Routes.HostList, ("kind", "contacts")));
        Recordings = new AsyncCommand(() => Nav.Push(Routes.HostList, ("kind", "recordings")));
        Retry = new AsyncCommand(LoadAsync);
        foreach (var d in Fill.NextDays(14))
        {
            var (weekday, day) = Fill.DayLabel(d);
            NewDays.Add(new ChoiceItem(Fill.Ymd(d), day, weekday, true, $"{weekday} {day}"));
        }
        var nextHour = DateTime.Now.Hour + 1;
        NewDays[nextHour >= 21 ? 1 : 0].Selected = true;
        newMinutes = Math.Min(Math.Max(nextHour, 8), 20) * 60;
        newLength = kit.UseCase.Session.DurationMin;
        NewSeats = kit.UseCase.Session.Capacity.ToString();
        PickNewDay = new Command(o =>
        {
            if (o is not ChoiceItem day) return;
            foreach (var d in NewDays) d.Selected = d == day;
        });
        Earlier = new Command(() => NewMinutes = Math.Max(0, NewMinutes - 15));
        Later = new Command(() => NewMinutes = Math.Min(23 * 60 + 45, NewMinutes + 15));
        Shorter = new Command(() => NewLength = Math.Max(15, NewLength - 15));
        Longer = new Command(() => NewLength = Math.Min(480, NewLength + 15));
        AddSession = new AsyncCommand(AddSessionAsync);
    }

    Overview? data;
    public HostModel M => ScreenModels.Host(Kit.UseCase, Kit.Payments, data?.Mode);
    bool signedIn, checkedSignIn;
    public bool SignedIn { get => signedIn; set { Set(ref signedIn, value); Raise(nameof(SignedOut)); } }
    public bool SignedOut => checkedSignIn && !signedIn;
    public bool HasData => SignedIn && data != null;
    public bool Loading => SignedIn && data == null && LoadProblem == null;
    public string Title => M.Title;
    public string SignInText => $"Enter the host code (HOST_ACCESS_CODE in the kit server's .env).{(Kit.HostCodeHint is { Length: > 0 } hint ? $" In demo mode it is \"{hint}\"." : "")}";
    string codeInput = "", signInError = "", signInNotice = "";
    public string CodeInput { get => codeInput; set => Set(ref codeInput, value); }
    public string SignInError { get => signInError; set => Set(ref signInError, value); }
    public string SignInNotice { get => signInNotice; set => Set(ref signInNotice, value); }

    public string ModeText => data?.Mode == Modes.Live ? "Live: meetings on your Meet Hour account." : "Demo mode: sample data and 10-minute test meetings.";
    public string? ObserveHint => M.Observe is { } o ? $"{o.Button}: {o.Hint}" : null;
    public bool CanObserve => M.Observe != null;
    public string ObserveText => M.Observe?.Button ?? "";
    public bool ShowWaiting => data != null && M.ShowWaiting(data.Waiting.Count);
    public string WaitingCount => $"{data?.Waiting.Count ?? 0}";
    public bool NobodyWaiting => data is { Waiting.Count: 0 };
    public ObservableCollection<WaitingRow> Waiting { get; } = new();
    public ObservableCollection<SessionRow> Upcoming { get; } = new();
    public bool NoUpcoming => data is { Upcoming.Count: 0 };
    public bool ShowOrders => M.Orders != null;
    public ObservableCollection<OrderLine> Orders { get; } = new();
    public string OrdersCount => $"{data?.Orders?.Count ?? 0}";
    public bool NoOrders => (data?.Orders?.Count ?? 0) == 0;
    public string? PaidTotal { get; private set; }
    public bool ShowRecordings => Kit.UseCase.Pages.Contains("recordings");
    public string EventsText => data is { Events.Count: > 0 } d ? $"{d.Events.Count} recent events" : "No events yet";
    public string ShareText => $"{Kit.UseCase.GuestLabel}s book in this app or on the web page (/book). You see them here as soon as they book{(Kit.UseCase.Admit ? " or check in" : "")}.";
    public string ServerText => $"Signed in on this device. Kit server: {Kit.ApiBase}";
    Problem? loadProblem;
    public Problem? LoadProblem { get => loadProblem; set => Set(ref loadProblem, value); }
    public bool ShowProblem => SignedIn && data == null && LoadProblem != null;
    public bool StillTrying => data != null && LoadProblem != null;
    string note = "", actionError = "";
    public string Note { get => note; set => Set(ref note, value); }
    public string ActionError { get => actionError; set => Set(ref actionError, value); }

    // New class / webinar
    public bool CanAdd => M.CanAdd;
    public bool CannotAdd => !M.CanAdd;
    public string NewTitleLabel => $"New {Kit.UseCase.Session.Noun}";
    public string AddText => $"Add {Kit.UseCase.Session.Noun}";
    public ObservableCollection<ChoiceItem> NewDays { get; } = new();
    string newTitle = "", newSeats = "", newError = "";
    int newMinutes, newLength;
    public string NewTitle { get => newTitle; set => Set(ref newTitle, value); }
    public string NewSeats { get => newSeats; set => Set(ref newSeats, new string((value ?? "").Where(char.IsDigit).ToArray())); }
    public string NewError { get => newError; set => Set(ref newError, value); }
    public int NewMinutes { get => newMinutes; set { Set(ref newMinutes, value); Raise(nameof(NewClock)); } }
    public string NewClock => $"{NewMinutes / 60:00}:{NewMinutes % 60:00}";
    public int NewLength { get => newLength; set => Set(ref newLength, value); }

    public ICommand SignIn { get; }
    public ICommand SignOutCommand { get; }
    public ICommand Admit { get; }
    public ICommand Start { get; }
    public ICommand Watch { get; }
    public ICommand WebhookTest { get; }
    public ICommand Contacts { get; }
    public ICommand Recordings { get; }
    public ICommand Retry { get; }
    public ICommand PickNewDay { get; }
    public ICommand Earlier { get; }
    public ICommand Later { get; }
    public ICommand Shorter { get; }
    public ICommand Longer { get; }
    public ICommand AddSession { get; }

    public override async void OnAppearing()
    {
        base.OnAppearing();
        code = await Kit.GetHostCodeAsync();
        checkedSignIn = true;
        SignedIn = !string.IsNullOrEmpty(code);
        if (string.IsNullOrEmpty(CodeInput)) CodeInput = Kit.HostCodeHint ?? "";
        if (SignedIn) poller.Start();
        RaiseAll();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        poller.Stop();
    }

    protected override void OnKitChanged()
    {
        // Demo mode: the kit server tells the code ("demo"); fill it in when its answer comes after this page opened.
        if (string.IsNullOrEmpty(CodeInput) && Kit.HostCodeHint != null) CodeInput = Kit.HostCodeHint;
        Rebuild();
        RaiseAll();
    }

    async Task SignInAsync()
    {
        SignInError = "";
        if (string.IsNullOrWhiteSpace(CodeInput)) return;
        Busy = true;
        try
        {
            await Kit.SignInAsync(CodeInput);
            code = CodeInput.Trim();
            SignInNotice = "";
            SignedIn = true;
            poller.Start();
        }
        catch (KitApiException e)
        {
            SignInError = e.IsHostAuth ? "That host code is not right." : e.Message;
        }
        finally
        {
            Busy = false;
            RaiseAll();
        }
    }

    async Task LoadAsync()
    {
        if (string.IsNullOrEmpty(code)) return;
        try
        {
            data = await Kit.Api.HostOverviewAsync(code);
            LoadProblem = null;
            Rebuild();
        }
        catch (KitApiException e) when (e.IsHostAuth)
        {
            // The host code changed on the kit server.
            Kit.SignOut();
            code = null;
            data = null;
            SignedIn = false;
            SignInNotice = "The host code changed on the kit server. Please sign in again.";
            poller.Stop();
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit);
        }
        RaiseAll();
    }

    void Rebuild()
    {
        if (data == null) return;
        var m = M;
        Waiting.Clear();
        foreach (var w in data.Waiting)
            Waiting.Add(new WaitingRow(w.Booking.Id, w.Session.Id, w.Booking.Name,
                $"{w.Session.Title} · {Fill.FormatTime(w.Session.StartsAt)}{(string.IsNullOrWhiteSpace(w.Booking.Notes) ? "" : $"\n{w.Booking.Notes}")}"));
        Upcoming.Clear();
        foreach (var u in data.Upcoming)
        {
            var guests = u.Bookings.Count > 0 ? string.Join(", ", u.Bookings.Select(m.GuestLine)) : $"No {Kit.UseCase.GuestLabel.ToLowerInvariant()}s yet";
            Upcoming.Add(new SessionRow(u.Session.Id, u.Session.Title, $"{Fill.FormatTime(u.Session.StartsAt)} · {u.Session.DurationMin} min · {guests}",
                u.Session.Status == "live", m.Scheduled(u.Session)));
        }
        Orders.Clear();
        var orders = data.Orders ?? [];
        if (m.Orders is { } copy)
        {
            foreach (var o in orders)
                Orders.Add(new OrderLine($"{o.ProductName}{(o.Quantity > 1 ? $" × {o.Quantity}" : "")}", $"{o.BuyerName} · {o.BuyerEmail}\n{Fill.FormatTime(o.CreatedAt)}",
                    FormatMoney(o.Amount, o.Currency), o.Status == "paid", o.Status == "paid" ? copy.Paid : copy.Unpaid));
            var paid = orders.Where(o => o.Status == "paid").ToList();
            var currency = paid.FirstOrDefault()?.Currency;
            var sum = paid.Where(o => o.Currency == currency).Sum(o => o.Amount);
            PaidTotal = currency != null && sum > 0 ? $"{copy.Paid} {FormatMoney(sum, currency)}" : null;
        }
    }

    async Task Act(Func<Task> action, string done)
    {
        ActionError = "";
        Note = "";
        try
        {
            await action();
            Note = done;
            await LoadAsync();
        }
        catch (Exception e)
        {
            ActionError = ApiErrors.Message(e);
        }
    }

    async Task AddSessionAsync()
    {
        NewError = "";
        var day = DateTime.ParseExact(NewDays.First(d => d.Selected).Key, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        var startsAt = day.AddMinutes(NewMinutes);
        if (string.IsNullOrWhiteSpace(NewTitle))
        {
            NewError = "Enter a title.";
            return;
        }
        if (startsAt < DateTime.Now)
        {
            NewError = "Pick a start time in the future.";
            return;
        }
        Busy = true;
        try
        {
            var title = NewTitle.Trim();
            var seats = int.TryParse(NewSeats, out var n) ? Math.Max(1, n) : 1;
            await Kit.Api.HostCreateSessionAsync(code!, new NewSessionRequest(title, new DateTimeOffset(startsAt).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), NewLength, seats));
            NewTitle = "";
            Note = $"{title} added.";
            await LoadAsync();
        }
        catch (Exception e)
        {
            NewError = ApiErrors.Message(e);
        }
        finally
        {
            Busy = false;
        }
    }
}
