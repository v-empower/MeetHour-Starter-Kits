// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
// Paid bookings go on to the payment step; the rest to the waiting room. In demo mode the page says that nothing is
// scheduled ahead (copy.demo.booked).
using System.Collections.ObjectModel;
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;
using MeetHourKit.Storage;
using PickerKind = MeetHourKit.Screens.Picker;

namespace MeetHourKit.ViewModels;

public sealed class ChoiceItem(string key, string label, string? sub, bool enabled, string description) : Observable
{
    public string Key { get; } = key;
    public string Label { get; } = label;
    public string? Sub { get; } = sub;
    public string Text => Sub == null ? Label : $"{Sub}\n{Label}";
    public bool Enabled { get; } = enabled;
    public string Description { get; } = description;
    bool selected;
    public bool Selected { get => selected; set => Set(ref selected, value); }
}

public sealed class SessionItem(Session session, string when, string seats, bool live) : Observable
{
    public Session Session { get; } = session;
    public string When { get; } = when;
    public string Seats { get; } = seats;
    public bool Live { get; } = live;
    public bool Full => Session.SeatsLeft <= 0;
    public bool Open => !Full;
    public string Badge => Live ? $"Live · {Seats}" : Seats;
    public string Description => $"{Session.Title}, {When}, {Seats}";
    bool selected;
    public bool Selected { get => selected; set => Set(ref selected, value); }
}

public sealed class BookViewModel : ViewModel
{
    public BookViewModel(KitState kit) : base(kit)
    {
        foreach (var d in Fill.NextWeekdays(7))
        {
            var (weekday, day) = Fill.DayLabel(d);
            Days.Add(new ChoiceItem(Fill.Ymd(d), day, weekday, true, $"{weekday} {day}"));
        }
        Days[0].Selected = true;
        PickDay = new AsyncCommand(async o =>
        {
            if (o is not ChoiceItem day) return;
            foreach (var d in Days) d.Selected = d == day;
            pick = "";
            await LoadAsync();
        });
        PickSlot = new Command(o =>
        {
            if (o is not ChoiceItem { Enabled: true } slot) return;
            foreach (var s in Slots) s.Selected = s == slot;
            pick = slot.Key;
        });
        PickSession = new Command(o =>
        {
            if (o is not SessionItem { Open: true } item) return;
            foreach (var s in Sessions) s.Selected = s == item;
            pick = item.Session.Id;
        });
        Submit = new AsyncCommand(SubmitAsync);
        Retry = new AsyncCommand(LoadAsync);
    }

    public BookModel M => ScreenModels.Book(Kit.UseCase);
    string Flow => Kit.UseCase.Flow;
    public bool ShowSlots => M.Picker == PickerKind.Slots;
    public bool ShowSessions => M.Picker == PickerKind.Sessions;
    public bool HasNotes => M.Notes != null;
    public string? DemoNote => Features.DemoBookedNote(Kit.UseCase, Kit.Mode);

    public ObservableCollection<ChoiceItem> Days { get; } = new();
    public ObservableCollection<ChoiceItem> Slots { get; } = new();
    public ObservableCollection<SessionItem> Sessions { get; } = new();
    string pick = "";

    bool loading = true;
    public bool Loading { get => loading; set => Set(ref loading, value); }
    public bool NoSlots => ShowSlots && !Loading && LoadProblem == null && Slots.Count == 0;
    public bool NoSessions => ShowSessions && !Loading && LoadProblem == null && Sessions.Count == 0;
    string zoneNote = "";
    public string ZoneNote { get => zoneNote; set => Set(ref zoneNote, value); }

    Problem? loadProblem;
    public Problem? LoadProblem { get => loadProblem; set => Set(ref loadProblem, value); }
    string name = "", email = "", notes = "", error = "";
    public string Name { get => name; set => Set(ref name, value); }
    public string Email { get => email; set => Set(ref email, value); }
    public string Notes { get => notes; set => Set(ref notes, value); }
    public string Error { get => error; set => Set(ref error, value); }
    public string SubmitText => Busy ? "Please wait…" : M.Submit;

    public ICommand PickDay { get; }
    public ICommand PickSlot { get; }
    public ICommand PickSession { get; }
    public ICommand Submit { get; }
    public ICommand Retry { get; }

    bool loaded;

    public override void OnAppearing()
    {
        base.OnAppearing();
        if (!loaded) _ = LoadAsync();
        loaded = true;
    }

    async Task LoadAsync()
    {
        LoadProblem = null;
        Loading = true;
        RaiseAll();
        try
        {
            if (Flow == Flows.OneToOne)
            {
                var day = Days.First(d => d.Selected).Key;
                var r = await Kit.Api.SlotsAsync(day);
                Slots.Clear();
                foreach (var s in r.Slots)
                {
                    var clock = Fill.FormatClock(s.StartsAt);
                    Slots.Add(new ChoiceItem(s.StartsAt, clock, null, s.Available, s.Available ? clock : $"{clock}, taken") { Selected = s.StartsAt == pick });
                }
                var device = TimeZoneInfo.Local.Id;
                ZoneNote = $"Times in your time zone ({device}).{(r.Timezone != device ? $" The {Kit.UseCase.HostLabel.ToLowerInvariant()} works in {r.Timezone}." : "")}";
            }
            else if (Flow is Flows.Group or Flows.Webinar)
            {
                var r = await Kit.Api.SessionsAsync();
                Sessions.Clear();
                if (pick.Length == 0) pick = r.Sessions.FirstOrDefault(s => s.SeatsLeft > 0)?.Id ?? "";
                foreach (var s in r.Sessions)
                    Sessions.Add(new SessionItem(s, $"{Fill.FormatTime(s.StartsAt)} · {s.DurationMin} min", ScreenModels.SeatsLabel(Kit.UseCase, s.SeatsLeft), s.Status == "live") { Selected = s.Id == pick });
            }
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit);
        }
        Loading = false;
        RaiseAll();
    }

    async Task SubmitAsync()
    {
        Error = "";
        if (Flow != Flows.Queue && pick.Length == 0)
        {
            Error = Flow == Flows.OneToOne ? "Please pick a time." : "Please pick a session.";
            return;
        }
        if (string.IsNullOrWhiteSpace(Name))
        {
            Error = "Please enter your name.";
            return;
        }
        if ((Flow != Flows.Queue || !string.IsNullOrWhiteSpace(Email)) && !Features.Email().IsMatch(Email.Trim()))
        {
            Error = "Please enter a valid e-mail address.";
            return;
        }
        Busy = true;
        Raise(nameof(SubmitText));
        try
        {
            var r = await Kit.Api.BookAsync(new BookRequest(Name.Trim(), Email.Trim(), Notes.Trim(),
                StartsAt: Flow == Flows.OneToOne ? pick : null,
                SessionId: Flow is Flows.Group or Flows.Webinar ? pick : null));
            await Kit.Store.SaveBookingAsync(new SavedBooking
            {
                Id = r.Booking.Id, Title = r.Session.Title, StartsAt = r.Session.StartsAt, DurationMin = r.Session.DurationMin,
                Name = r.Booking.Name, Email = r.Booking.Email,
            }, r.GuestToken);
            // Paid bookings: the payment step first (the seat is held meanwhile).
            await Nav.Replace(M.Next(r.Booking), ("id", r.Booking.Id), ("t", r.GuestToken));
        }
        catch (KitApiException e)
        {
            if (e.IsUnreachable) LoadProblem = Problem.From(e, Kit);
            else Error = ApiErrors.Message(e);
            // A taken slot or a full session: show the fresh picture.
            if (e.Code is "taken" or "full") await LoadAsync();
        }
        finally
        {
            Busy = false;
            Raise(nameof(SubmitText));
        }
    }
}
