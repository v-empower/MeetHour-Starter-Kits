// The host's Meet Hour contacts (live: the account's contacts; demo: samples) or recordings (live only).
using System.Collections.ObjectModel;
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

public sealed record ListRow(string Title, string Subtitle);

public sealed class HostListViewModel : ViewModel, IQueryAttributable
{
    string kind = "contacts";

    public HostListViewModel(KitState kit) : base(kit) => Retry = new AsyncCommand(LoadAsync);

    public void ApplyQueryAttributes(IDictionary<string, object> query) =>
        kind = query.TryGetValue("kind", out var k) && k is "recordings" ? "recordings" : "contacts";

    public string Title => kind == "recordings" ? "Recordings" : "Contacts";
    public ObservableCollection<ListRow> Rows { get; } = new();
    bool loaded;
    public bool Loading => !loaded && LoadProblem == null;
    public bool Empty => loaded && Rows.Count == 0;
    public string EmptyText => kind == "recordings" ? "No recordings yet. Demo mode has none; live mode lists your Meet Hour recordings." : "No contacts yet.";
    Problem? problem;
    public Problem? LoadProblem { get => problem; set => Set(ref problem, value); }
    public ICommand Retry { get; }

    public override void OnAppearing()
    {
        base.OnAppearing();
        _ = LoadAsync();
    }

    async Task LoadAsync()
    {
        LoadProblem = null;
        var code = await Kit.GetHostCodeAsync();
        try
        {
            if (string.IsNullOrEmpty(code)) throw new KitApiException("Sign in with the host code.", "host_auth", 401, "");
            Rows.Clear();
            if (kind == "recordings")
                foreach (var r in (await Kit.Api.HostRecordingsAsync(code)).Recordings) Rows.Add(new ListRow(r.Name, $"{r.Date} · {r.Duration}"));
            else
                foreach (var c in (await Kit.Api.HostContactsAsync(code)).Contacts) Rows.Add(new ListRow(c.Name, c.Email));
            loaded = true;
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit);
        }
        RaiseAll();
    }
}
