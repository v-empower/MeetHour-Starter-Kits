// The keychain (iOS) / Android keystore behind MAUI SecureStorage, for the host code, booking tokens and order tokens.
// Every call runs off the main thread: the Android keystore can take seconds (first use, a busy device), and the
// screens must not freeze meanwhile.
using MeetHourKit.Storage;

namespace MeetHourKit.Services;

public sealed class MauiSecretStore : ISecretStore
{
    public Task<string?> GetAsync(string key) => Task.Run(() => SecureStorage.Default.GetAsync(key));
    public Task SetAsync(string key, string value) => Task.Run(() => SecureStorage.Default.SetAsync(key, value));
    public void Remove(string key) => _ = Task.Run(() => SecureStorage.Default.Remove(key));
}
