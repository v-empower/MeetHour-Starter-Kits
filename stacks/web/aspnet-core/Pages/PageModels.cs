// The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard, with
// the use case's features: the payment step (paid bookings), the shop (products, gifts), Observe silently (quality review).
// Each page gets its texts here (the #kit-data JSON for wwwroot/js/*.js); the scripts do the rest with the kit API.
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace MeetHourKit.Pages;

public abstract class KitPage(Kit kit, KitEnv env) : PageModel
{
    protected Kit Kit => kit;
    protected KitEnv Env => env;
    public JsonObject Theme => kit.Theme();
    public JsonObject UseCase => kit.UseCase();
    public JsonObject Copy => UseCase.Obj("copy") ?? new JsonObject();
    public bool Demo => env.Demo;
    public string Fill(string? text, IReadOnlyDictionary<string, string>? extra = null) => kit.Fill(text, extra);

    /** The page's data for its script (rendered as <script type="application/json" id="kit-data">). */
    public object? Data { get; protected set; }

    /** #kit-data as JSON that is safe inside a <script> element (<, >, & and quotes escaped). */
    public static string DataJson(object data) => JsonSerializer.Serialize(data, DataOptions);

    private static readonly JsonSerializerOptions DataOptions = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    /** The shop (payment.mode "products": live shopping, gifts for fundraising): its texts for wwwroot/js/shop.js, or null. */
    public object? ShopData()
    {
        var p = Kit.Payments();
        if (p?.Mode != "products") return null;
        return new
        {
            copy = Copy.Obj("shop") ?? new JsonObject(), pay = Copy.Obj("pay") ?? new JsonObject(), provider = p.Provider,
            icon = Icons.Markup(UseCase.Str("key") == "fundraising" ? "heart" : "shopping-bag"),
        };
    }
}

public sealed class IndexModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public string Cta { get; private set; } = "/book";
    public object? Shop { get; private set; }

    public void OnGet()
    {
        var u = UseCase;
        Cta = u.Str("flow") == "queue" || u.Strings("pages").Contains("book") ? "/book" : "/host";
        Shop = ShopData();
    }
}

public sealed class BookModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public string Flow => UseCase.Str("flow");
    public JsonObject BookCopy => Copy.Obj("book") ?? new JsonObject();
    public string Heading => Fill(Flow == "queue" ? Copy.Str("cta") : BookCopy.Str("title"));
    public string Timezone => Env.Timezone;
    public Dictionary<string, string> Vars => Kit.Vars();

    public void OnGet() => Data = new { flow = Flow, copy = BookCopy, vars = Vars, timezone = Timezone };
}

public sealed class WaitingModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public void OnGet(string id)
    {
        var copy = (Copy.Obj("waiting") ?? new JsonObject()).Clone();
        copy["done"] = Copy.Obj("book").Str("done");
        copy["doneText"] = Copy.Obj("book").Str("doneText");
        Data = new { id, admit = UseCase.True("admit"), flow = UseCase.Str("flow"), copy, vars = Kit.Vars(), timezone = Env.Timezone,
            payments = Kit.Payments(), payCopy = Copy.Obj("pay") ?? new JsonObject(),
            // Demo mode schedules nothing ahead: the room is made at the first join (copy.demo.booked says so).
            demoNote = Env.Demo ? Copy.Obj("demo").StrOrNull("booked") : null };
    }
}

public sealed class VisitModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public string Noun => Kit.Vars()["noun"];
    public bool Sells { get; private set; }

    public void OnGet(string id)
    {
        var shop = ShopData();
        Sells = shop is not null;
        Data = new { id, role = "guest", copy = Copy.Obj("visit") ?? new JsonObject(), vars = Kit.Vars(), shop };
    }
}

public sealed class HostModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public void OnGet()
    {
        var u = UseCase;
        var c = Theme.Obj("colors");
        Data = new
        {
            title = Fill(Copy.Obj("host").Str("title")), flow = u.Str("flow"), admit = u.True("admit"), copy = Copy.Obj("host") ?? new JsonObject(),
            vars = Kit.Vars(), timezone = Env.Timezone, hint = Env.Demo ? Env.HostCode : null,
            hostLabel = u.Str("hostLabel"), guestLabel = u.Str("guestLabel"), session = u.Obj("session"), live = !Env.Demo,
            colors = new { primary = c.Str("primary"), dark = c.Str("dark"), accent = c.Str("accent") },
            // Use case features: the Orders tab, Observe silently, the plan badge (use cases that need the Webinar plan).
            sells = Kit.Payments()?.Mode == "products", observer = u.True("observer"),
            planBadge = u.Str("plan") == "webinar" ? Copy.Obj("plan").StrOrNull("webinar") : null,
            shopCopy = Copy.Obj("shop"), payCopy = Copy.Obj("pay"), observerCopy = Copy.Obj("observer"),
            scheduledLabel = Copy.Obj("demo").StrOrNull("scheduled"),
        };
    }
}

public sealed class HostSessionModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public void OnGet(string id) => Data = new { id, role = "host", hostLabel = UseCase.Str("hostLabel"), vars = Kit.Vars(), copy = new { }, observerCopy = Copy.Obj("observer") };
}

public sealed class NotFoundModel(Kit kit, KitEnv env) : KitPage(kit, env)
{
    public void OnGet() => Response.StatusCode = StatusCodes.Status404NotFound;
}
