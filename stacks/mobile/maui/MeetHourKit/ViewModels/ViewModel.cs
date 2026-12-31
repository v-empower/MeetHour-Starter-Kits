// The base of every page's view model: property change notifications, the app state (KitState) and a busy flag.
using System.ComponentModel;
using System.Runtime.CompilerServices;
using MeetHourKit.Services;

namespace MeetHourKit.ViewModels;

/// <summary>Property change notifications for the pages' bindings.</summary>
public abstract class Observable : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler? PropertyChanged;

    protected bool Set<T>(ref T field, T value, [CallerMemberName] string? name = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return false;
        field = value;
        Raise(name);
        return true;
    }

    protected void Raise([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));

    /// <summary>Every binding of the page reads again (after the kit or the data changed).</summary>
    protected void RaiseAll() => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(string.Empty));
}

public abstract class ViewModel(KitState kit) : Observable
{
    protected KitState Kit { get; } = kit;

    bool busy;
    public bool Busy { get => busy; set => Set(ref busy, value); }

    /// <summary>The page is on screen (start polling, listen to the kit).</summary>
    public virtual void OnAppearing() => Kit.Changed += OnKitChanged;

    /// <summary>The page left the screen (stop polling).</summary>
    public virtual void OnDisappearing() => Kit.Changed -= OnKitChanged;

    /// <summary>The kit server answered with a (maybe new) theme or use case: show it.</summary>
    protected virtual void OnKitChanged() => RaiseAll();
}

/// <summary>A command that runs an async action, ignoring taps while it runs.</summary>
public sealed class AsyncCommand(Func<object?, Task> run) : System.Windows.Input.ICommand
{
    bool running;
    public AsyncCommand(Func<Task> run) : this(_ => run()) { }
    public event EventHandler? CanExecuteChanged;
    public bool CanExecute(object? parameter) => !running;
    public async void Execute(object? parameter)
    {
        if (running) return;
        running = true;
        CanExecuteChanged?.Invoke(this, EventArgs.Empty);
        try { await run(parameter); }
        catch (Exception e) { Console.Error.WriteLine($"MeetHourKit: {e}"); }
        finally
        {
            running = false;
            CanExecuteChanged?.Invoke(this, EventArgs.Empty);
        }
    }
}
