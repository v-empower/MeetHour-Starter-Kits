// Runs a refresh every few seconds while a page is on screen (waiting room: 4 s, host dashboard: 5 s).
namespace MeetHourKit.Services;

public sealed class Poller(Func<Task> tick, TimeSpan every)
{
    IDispatcherTimer? timer;
    bool busy;

    public void Start()
    {
        Stop();
        var dispatcher = Application.Current?.Dispatcher ?? Dispatcher.GetForCurrentThread();
        if (dispatcher == null) return;
        timer = dispatcher.CreateTimer();
        timer.Interval = every;
        timer.Tick += async (_, _) => await Run();
        timer.Start();
        _ = Run();
    }

    async Task Run()
    {
        if (busy) return;
        busy = true;
        try { await tick(); }
        catch (Exception e) { Console.Error.WriteLine($"MeetHourKit: refresh failed: {e}"); }
        finally { busy = false; }
    }

    public void Stop()
    {
        timer?.Stop();
        timer = null;
    }
}
