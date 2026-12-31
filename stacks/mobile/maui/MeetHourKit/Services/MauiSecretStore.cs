// The keychain (iOS) / Android keystore behind MAUI SecureStorage, for the host code, booking tokens and order tokens.
using MeetHourKit.Storage;

namespace MeetHourKit.Services;

public sealed class MauiSecretStore : ISecretStore
{
    public Task<string?> GetAsync(string key) => SecureStorage.Default.GetAsync(key);
    public Task SetAsync(string key, string value) => SecureStorage.Default.SetAsync(key, value);
    public void Remove(string key) => SecureStorage.Default.Remove(key);
}
