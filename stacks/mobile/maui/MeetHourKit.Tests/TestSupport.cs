using System.Net;
using System.Text;
using MeetHourKit.Kit;

namespace MeetHourKit.Tests;

/// <summary>The kit's catalog (kit/catalog.json next to the test assembly).</summary>
public static class TestCatalog
{
    static readonly Lazy<Catalog> catalog = new(() =>
    {
        var path = Path.Combine(AppContext.BaseDirectory, "kit", "catalog.json");
        if (!File.Exists(path))
            throw new FileNotFoundException("kit/catalog.json is missing: in the starter kits repository run `node scripts/create-kit.mjs --in-place --stack maui` first.", path);
        return Catalog.Parse(File.ReadAllText(path));
    });

    public static Catalog Value => catalog.Value;
    public static UseCase UseCase(string key) => Value.UseCases[key];
}

/// <summary>One recorded request.</summary>
public sealed record Call(HttpMethod Method, string Url, IReadOnlyDictionary<string, string> Headers, string? Body, string? ContentType);

/// <summary>An HTTP handler that answers from a table (path → status + body) and records what it was asked.</summary>
public sealed class FakeHandler : HttpMessageHandler
{
    readonly List<(string Path, Func<HttpResponseMessage> Answer)> answers = new();
    public List<Call> Calls { get; } = new();

    public FakeHandler On(string path, int status, string body)
    {
        answers.Add((path, () => new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(body, Encoding.UTF8, "application/json") }));
        return this;
    }

    public FakeHandler Throw(string path, Exception e)
    {
        answers.Add((path, () => throw e));
        return this;
    }

    public FakeHandler Hang(string path)
    {
        answers.Add((path, () => throw new HangException()));
        return this;
    }

    sealed class HangException : Exception;

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var headers = request.Headers.ToDictionary(h => h.Key, h => string.Join(",", h.Value));
        var body = request.Content == null ? null : await request.Content.ReadAsStringAsync(ct);
        var url = request.RequestUri!.AbsoluteUri;
        Calls.Add(new Call(request.Method, url, headers, body, request.Content?.Headers.ContentType?.MediaType));
        var path = request.RequestUri.AbsolutePath;
        var match = answers.LastOrDefault(a => a.Path == path || a.Path == request.RequestUri.PathAndQuery);
        if (match.Answer == null)
            return new HttpResponseMessage(HttpStatusCode.NotFound) { Content = new StringContent("{\"error\":\"not_found\",\"message\":\"No such kit API route.\"}") };
        try
        {
            return match.Answer();
        }
        catch (HangException)
        {
            await Task.Delay(Timeout.Infinite, ct);
            throw;
        }
    }
}
