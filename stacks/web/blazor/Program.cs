// Meet Hour starter kit: a Blazor Web App and the kit API. The pages (Components/Pages) are rendered on the server; the
// waiting room and the host dashboard are interactive server components that update live; the booking form, the shop
// and the meeting embed are plain scripts in wwwroot/js that call the kit API (Api/KitApi.cs).
using System.Text.Encodings.Web;
using System.Text.Unicode;
using MeetHourKit;
using MeetHourKit.Components;
using Microsoft.AspNetCore.DataProtection;

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && dotnet run)
// that file is read too; variables already set (Docker, the shell) win.
DotEnv.LoadKitFolder(Directory.GetCurrentDirectory());

var builder = WebApplication.CreateBuilder(args);
// http://localhost:5090 unless ASPNETCORE_URLS or ASPNETCORE_HTTP_PORTS say otherwise (not 5000: macOS AirPlay can hold it).
if (string.IsNullOrEmpty(builder.Configuration["urls"]) && string.IsNullOrEmpty(builder.Configuration["http_ports"]))
{
    builder.WebHost.UseUrls("http://0.0.0.0:5090");
}

// The framework's files (_framework/blazor.web.js) also when running the build output in any environment (dotnet run).
builder.WebHost.UseStaticWebAssets();

builder.Services.AddRazorComponents().AddInteractiveServerComponents();
// Page texts as written (é, ·, →), not as character references.
builder.Services.AddWebEncoders(o => o.TextEncoderSettings = new TextEncoderSettings(UnicodeRanges.All));
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping);
builder.Services.AddKit(builder.Environment.ContentRootPath);
// The keys behind the sign-in form's antiforgery token and the interactive components: kept next to the SQLite file, so
// a restart does not break pages that are open.
var dataDir = Path.GetDirectoryName(builder.Configuration["KIT_DB_PATH"] is { Length: > 0 } db ? Path.GetFullPath(db) : Path.Combine(builder.Environment.ContentRootPath, "data", "kit.sqlite"))!;
builder.Services.AddDataProtection().SetApplicationName("meethour-starter-kit").PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDir, "keys")));

var app = builder.Build();
app.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true);
app.UseStaticFiles();
app.UseAntiforgery();
app.UseKitApiErrors();
app.MapStaticAssets();
app.MapKitApi();
app.MapRazorComponents<App>().AddInteractiveServerRenderMode();
app.Run();

/** The app's entry point (WebApplicationFactory<Program> in the tests starts it). */
public partial class Program { }
