// What the app keeps on the device, in the system keychain / keystore (the app's ISecretStore is MAUI SecureStorage):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status.
using System.Text.Json;
using System.Text.RegularExpressions;
using MeetHourKit.Kit;

namespace MeetHourKit.Storage;

/// <summary>A small key-value store for secrets (MAUI SecureStorage in the app, a dictionary in the tests).</summary>
public interface ISecretStore
{
    Task<string?> GetAsync(string key);
    Task SetAsync(string key, string value);
    void Remove(string key);
}

public sealed class MemorySecretStore : ISecretStore
{
    readonly Dictionary<string, string> values = new();
    public Task<string?> GetAsync(string key) => Task.FromResult(values.TryGetValue(key, out var v) ? v : null);
    public Task SetAsync(string key, string value) { values[key] = value; return Task.CompletedTask; }
    public void Remove(string key) => values.Remove(key);
    public IReadOnlyCollection<string> Keys => values.Keys;
}

public sealed class SavedBooking
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string StartsAt { get; set; } = "";
    public int DurationMin { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }

    /// <summary>Still worth showing on the home screen: not ended more than an hour ago.</summary>
    public bool IsRecent(DateTimeOffset now) =>
        DateTimeOffset.TryParse(StartsAt, out var start) && start.AddMinutes(DurationMin) > now.AddHours(-1);
}

public sealed class SavedOrder
{
    public string Id { get; set; } = "";
    public string ProductName { get; set; } = "";
    public int Quantity { get; set; } = 1;
    public int Amount { get; set; }
    public string Currency { get; set; } = "USD";
    public string Status { get; set; } = "unpaid";
    public string CreatedAt { get; set; } = "";
    public string? BuyerName { get; set; }
    public string? BuyerEmail { get; set; }
}

public sealed partial class KitStore(ISecretStore store)
{
    const string HostCodeKey = "kit.hostCode";
    const string BookingsKey = "kit.bookings";
    const string OrdersKey = "kit.orders";
    public const int MaxSaved = 5;
    public const int MaxOrders = 10;

    [GeneratedRegex("[^A-Za-z0-9._-]")]
    private static partial Regex Unsafe();

    static string TokenKey(string bookingId) => $"kit.booking.{Unsafe().Replace(bookingId, "_")}";
    static string OrderKey(string orderId) => $"kit.order.{Unsafe().Replace(orderId, "_")}";

    async Task<string?> Get(string key)
    {
        try { return await store.GetAsync(key).ConfigureAwait(false); }
        catch { return null; } // a locked keychain: as if nothing were saved
    }

    async Task Set(string key, string value)
    {
        try { await store.SetAsync(key, value).ConfigureAwait(false); }
        catch { /* the keychain can refuse writes (locked device, simulator quirks); the app keeps working for this run */ }
    }

    void Remove(string key)
    {
        try { store.Remove(key); } catch { /* nothing to remove */ }
    }

    public Task<string?> GetHostCodeAsync() => Get(HostCodeKey);
    public Task SetHostCodeAsync(string code) => Set(HostCodeKey, code);
    public void ClearHostCode() => Remove(HostCodeKey);

    public Task<string?> GetBookingTokenAsync(string bookingId) => Get(TokenKey(bookingId));
    public Task<string?> GetOrderTokenAsync(string orderId) => Get(OrderKey(orderId));

    async Task<List<T>> ReadList<T>(string key, Func<T, string> id)
    {
        var raw = await Get(key).ConfigureAwait(false);
        if (string.IsNullOrEmpty(raw)) return [];
        try
        {
            return (JsonSerializer.Deserialize<List<T>>(raw, KitJson.Options) ?? []).Where(x => x != null && !string.IsNullOrEmpty(id(x))).ToList();
        }
        catch (JsonException) { return []; }
    }

    public Task<List<SavedBooking>> ListBookingsAsync() => ReadList<SavedBooking>(BookingsKey, b => b.Id);
    public Task<List<SavedOrder>> ListOrdersAsync() => ReadList<SavedOrder>(OrdersKey, o => o.Id);

    /// <summary>Remember a booking and its guest token (newest first, the last few only).</summary>
    public async Task SaveBookingAsync(SavedBooking booking, string token)
    {
        await Set(TokenKey(booking.Id), token).ConfigureAwait(false);
        var list = (await ListBookingsAsync().ConfigureAwait(false)).Where(b => b.Id != booking.Id).ToList();
        foreach (var dropped in list.Skip(MaxSaved - 1)) Remove(TokenKey(dropped.Id));
        var keep = new[] { booking }.Concat(list).Take(MaxSaved).ToList();
        await Set(BookingsKey, JsonSerializer.Serialize(keep, KitJson.Options)).ConfigureAwait(false);
    }

    public async Task ForgetBookingAsync(string bookingId)
    {
        Remove(TokenKey(bookingId));
        var list = (await ListBookingsAsync().ConfigureAwait(false)).Where(b => b.Id != bookingId).ToList();
        await Set(BookingsKey, JsonSerializer.Serialize(list, KitJson.Options)).ConfigureAwait(false);
    }

    /// <summary>Remember an order and its token (newest first, the last few only).</summary>
    public async Task SaveOrderAsync(SavedOrder order, string token)
    {
        await Set(OrderKey(order.Id), token).ConfigureAwait(false);
        var list = (await ListOrdersAsync().ConfigureAwait(false)).Where(o => o.Id != order.Id).ToList();
        foreach (var dropped in list.Skip(MaxOrders - 1)) Remove(OrderKey(dropped.Id));
        var keep = new[] { order }.Concat(list).Take(MaxOrders).ToList();
        await Set(OrdersKey, JsonSerializer.Serialize(keep, KitJson.Options)).ConfigureAwait(false);
    }

    /// <summary>A fresh status from GET /orders/{id}.</summary>
    public async Task<List<SavedOrder>> UpdateOrderStatusAsync(string orderId, string status)
    {
        var list = await ListOrdersAsync().ConfigureAwait(false);
        foreach (var o in list.Where(o => o.Id == orderId)) o.Status = status;
        await Set(OrdersKey, JsonSerializer.Serialize(list, KitJson.Options)).ConfigureAwait(false);
        return list;
    }

    public async Task ForgetOrderAsync(string orderId)
    {
        Remove(OrderKey(orderId));
        var list = (await ListOrdersAsync().ConfigureAwait(false)).Where(o => o.Id != orderId).ToList();
        await Set(OrdersKey, JsonSerializer.Serialize(list, KitJson.Options)).ConfigureAwait(false);
    }
}
