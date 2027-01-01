// Meet Hour starter kit: ASP.NET Core web app and kit API. The pages (Pages/) render the theme and texts; the interactive
// parts (booking, waiting room, meeting, host dashboard) call the kit API (Api/KitApi.cs) from wwwroot/js/*.js.
using System.Text.Encodings.Web;
using System.Text.Unicode;
using MeetHourKit;
using Microsoft.Extensions.WebEncoders;

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && dotnet run)
// that file is read too; variables already set (Docker, the shell) win.
DotEnv.LoadKitFolder(Directory.GetCurrentDirectory());

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRazorPages();
// Page texts as written (é, ·, →), not as character references.
builder.Services.Configure<WebEncoderOptions>(o => o.TextEncoderSettings = new TextEncoderSettings(UnicodeRanges.All));
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping);
builder.Services.AddKit(builder.Environment.ContentRootPath);

var app = builder.Build();
app.UseStaticFiles();
app.UseRouting();
app.UseKitApiErrors();
app.MapKitApi();
app.MapRazorPages();
app.MapFallbackToPage("{**path}", "/NotFound");
app.Run();

/** The app's entry point (WebApplicationFactory<Program> in the tests starts it). */
public partial class Program { }
