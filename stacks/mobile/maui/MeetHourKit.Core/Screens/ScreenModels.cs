// What the main screens show for a kit (one theme × one use case), as plain data the pages bind to: texts filled in,
// which buttons and sections appear, what a tap does. Keeping these decisions out of the pages lets the tests go through
// every theme with every use case (MeetHourKit.Tests/ScreenMatrixTests.cs), pay, shop and observe included.
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Meeting;
using static MeetHourKit.Kit.Features;

namespace MeetHourKit.Screens;

public sealed record IconText(string Title, string Text, string Icon);
public sealed record TitleText(string Title, string Text);
public sealed record Row(string Label, string Value);

public static class Routes
{
    public const string Home = "//home";
    public const string Book = "book";
    public const string Waiting = "waiting";
    public const string Pay = "pay";
    public const string Visit = "visit";
    public const string Ended = "ended";
    public const string Host = "host";
    public const string HostSession = "hostsession";
    public const string HostList = "hostlist";
    public const string Settings = "settings";
}

// ---- Home -----------------------------------------------------------------------------------------------------------

public sealed record HomeModel(
    string Kicker, string Title, string Lead, string Cta, string CtaTarget,
    string FeaturesTitle, string FeaturesText, IReadOnlyList<IconText> Features,
    string HowText, IReadOnlyList<TitleText> Steps,
    string VideoTitle, string VideoText, IReadOnlyList<IconText> VideoFeatures, string Summary,
    /* Live shopping, fundraising: the shop section. */ bool Shop,
    /* The footer credit line: no Meet Hour credit for white-label kits. */ string Credit,
    string HostLink);

// ---- Booking --------------------------------------------------------------------------------------------------------

public enum Picker { Slots, Sessions, None }

public sealed record BookModel(
    string Title, string Intro, Picker Picker, string PickerTitle, string NoSlots,
    string Name, string Email, string? Notes, string Submit)
{
    /// <summary>Where a new booking goes next: the payment step for unpaid paid bookings, else the waiting room.</summary>
    public string Next(Booking booking) => NeedsPayment(booking) ? Routes.Pay : Routes.Waiting;
}

// ---- Waiting room ---------------------------------------------------------------------------------------------------

/// <summary>Pay: the payment step first; Checkin: "I'm here"; Wait: wait to be let in; Open: join (or join again).</summary>
public enum WaitingAction { Pay, Checkin, Wait, Open }

public sealed record WaitingModel(
    string Title, string Text, WaitingAction Action, string? Button, string? Badge,
    /* Pulse while waiting to be let in. */ bool Pulse, bool Live, string? TestNotice,
    IReadOnlyList<Row> Rows, IReadOnlyList<string> Tips,
    /* Admitted and paid: open the meeting by itself. */ bool AutoOpen,
    /* Demo mode: nothing is scheduled ahead, the room is made at the first join. */ string? DemoNote);

// ---- Payment step ---------------------------------------------------------------------------------------------------

public sealed record PayModel(
    string Title, string? Amount, string? Label, bool Paid, string Status, string Required,
    string Button, string? TestNotice, string Redirect, string Back, string? DemoNote);

// ---- Shop -----------------------------------------------------------------------------------------------------------

public sealed record ShopItem(string Id, string Name, string Description, string Price, string BuyLabel);

public sealed record ShopModel(
    string Title, string Buy, string Quantity, string Ordered, string OrdersTitle, string? TestNotice,
    string Paid, string Unpaid, string Redirect, string Back, string NameLabel, string EmailLabel,
    IReadOnlyList<ShopItem> Items)
{
    /// <summary>"Give · $50.00": the order button for a quantity.</summary>
    public string OrderButton(Product product, int quantity) => $"{Buy} · {FormatMoney(OrderTotal(product.Price, quantity), product.Currency)}";
}

// ---- Host dashboard -------------------------------------------------------------------------------------------------

public sealed record ObserveButton(string Button, string Hint);
public sealed record OrdersCopy(string Title, string Empty, string Paid, string Unpaid);

public sealed record HostModel(
    string Title, string WaitingTitle, string UpcomingTitle, string Admit, string Join, string Empty,
    /* Webinar plan use cases: the plan badge. */ string? PlanBadge,
    /* Quality review: "Observe silently" on each session. */ ObserveButton? Observe,
    /* Use cases that sell: the orders card. */ OrdersCopy? Orders,
    /* Classes and webinars: the host adds sessions. */ bool CanAdd,
    bool Admits, string? Mode, PayCopy PayText, DemoCopy DemoText)
{
    public bool ShowWaiting(int waitingCount) => Admits || waitingCount > 0;

    /// <summary>"Jordan Reyes (Paid)": a guest with the booking's payment status.</summary>
    public string GuestLine(Booking b) =>
        b.PaymentStatus == "paid" ? $"{b.Name} ({PayText.Paid})" : b.PaymentStatus == "unpaid" ? $"{b.Name} ({PayText.Unpaid})" : b.Name;

    /// <summary>Live mode: "Scheduled on Meet Hour" for a session whose meeting exists.</summary>
    public string? Scheduled(Session session) => Mode == Modes.Live && session.HasMeeting ? DemoText.Scheduled : null;
}

// ---- Meetings -------------------------------------------------------------------------------------------------------

public sealed record VisitModel(string Title, string Leave, string Ended, string? ShopButton);

public sealed record ObserveModel(string Title, string Notice, string Loading, MeetHourOptions Options);

public static class ScreenModels
{
    static Func<string?, IReadOnlyDictionary<string, string>?, string> FillFor(UseCase u) => KitResolver.MakeFill(u);

    public static HomeModel Home(KitInfo kit, Payments? payments)
    {
        var (theme, u) = (kit.Theme, kit.UseCase);
        var f = FillFor(u);
        return new HomeModel(
            Kicker: theme.Texts.Title.ToUpperInvariant(),
            Title: theme.Texts.Text1,
            Lead: theme.Texts.Text2,
            Cta: f(u.Copy.Cta, null),
            CtaTarget: KitResolver.HasBooking(u) ? Routes.Book : Routes.Host,
            FeaturesTitle: theme.Texts.FeaturesTitle,
            FeaturesText: theme.Texts.FeaturesText,
            Features: theme.Texts.Features.Select((p, i) => new IconText(At(p, 0), At(p, 1), theme.FeatureIcons.ElementAtOrDefault(i) ?? "check")).ToList(),
            HowText: u.Summary,
            Steps: u.Copy.Steps.Select(p => new TitleText(f(At(p, 0), null), f(At(p, 1), null))).ToList(),
            VideoTitle: theme.Texts.VideoTitle,
            VideoText: theme.Texts.VideoText,
            VideoFeatures: theme.Texts.Videofeatures.Select((p, i) => new IconText(At(p, 0), At(p, 1), theme.VideoFeatureIcons.ElementAtOrDefault(i) ?? "video")).ToList(),
            Summary: theme.Summary,
            Shop: SellsProducts(payments),
            Credit: IsWhiteLabel(u) ? "Photo: Unsplash" : "Video meetings by Meet Hour · Photo: Unsplash",
            HostLink: $"{u.HostLabel}? Open the {u.HostLabel.ToLowerInvariant()} dashboard");
    }

    static string At(List<string> pair, int i) => pair.ElementAtOrDefault(i) ?? "";

    public static BookModel Book(UseCase u)
    {
        var f = FillFor(u);
        var c = u.Copy.Book;
        var picker = u.Flow == Flows.OneToOne ? Picker.Slots : u.Flow is Flows.Group or Flows.Webinar ? Picker.Sessions : Picker.None;
        return new BookModel(
            Title: f(u.Flow == Flows.Queue ? u.Copy.Cta : c.Get("title") ?? u.Copy.Cta, null),
            Intro: f(c.Get("intro"), null),
            Picker: picker,
            PickerTitle: picker == Picker.Slots ? f(c.Get("slots") ?? "Choose a time", null) : f(u.Session.NounPlural, null),
            NoSlots: f(c.Get("noSlots") ?? "No free times on this day. Try another day.", null),
            Name: f(c.Get("name") ?? "Your name", null),
            Email: f(c.Get("email") ?? "E-mail", null),
            Notes: c.Get("notes") is { } notes ? f(notes, null) : null,
            Submit: f(c.Get("submit") ?? u.Copy.Cta, null));
    }

    /// <summary>"3 seats left" / "Full" for a session in the timetable.</summary>
    public static string SeatsLabel(UseCase u, int seatsLeft)
    {
        var f = FillFor(u);
        return seatsLeft > 0
            ? f(u.Copy.Book.Get("seats") ?? "{count} seats left", new Dictionary<string, string> { ["count"] = seatsLeft.ToString() })
            : f(u.Copy.Book.Get("full") ?? "Full", null);
    }

    public static WaitingModel Waiting(UseCase u, Booking booking, Session session, Payments? payments, string? mode = null)
    {
        var f = FillFor(u);
        var vars = new Dictionary<string, string> { ["time"] = Fill.FormatTime(session.StartsAt), ["title"] = session.Title };
        string F(string? s) => f(s ?? "", vars);
        var w = u.Copy.Waiting;
        var pay = PayCopyOf(u);
        var status = booking.Status;
        var price = BookingPrice(booking, payments);
        var rows = new List<Row>
        {
            new("When", Fill.FormatTime(session.StartsAt)),
            new("Length", $"{session.DurationMin} min"),
            new("Name", booking.Name),
        };
        if (IsPaid(booking) || NeedsPayment(booking))
            rows.Add(new(pay.Title, $"{(price != null ? $"{FormatMoney(price.Amount, price.Currency)} · " : "")}{(NeedsPayment(booking) ? pay.Unpaid : pay.Paid)}"));
        var live = session.Status == "live";
        var tips = w.List("tips");
        var demoNote = DemoBookedNote(u, mode);
        WaitingModel Make(string title, string text, WaitingAction action, string? button, string? badge = null, bool pulse = false,
            bool? liveNow = null, string? testNotice = null, bool autoOpen = false) =>
            new(title, text, action, button, badge, pulse, liveNow ?? live, testNotice, rows, tips, autoOpen, demoNote);

        if (NeedsPayment(booking))
            return Make(F(u.Copy.Book.Get("done")), pay.Required, WaitingAction.Pay, PayLabel(pay, price), badge: pay.Unpaid,
                liveNow: false, testNotice: IsTestPayments(payments) ? pay.Test : null);
        if (!u.Admit)
            return Make(F(u.Copy.Book.Get("done")), F(u.Copy.Book.Get("doneText")), WaitingAction.Open, F(w.Get("checkin")));
        if (status is "admitted" or "joined")
            return Make(F(w.Get("title")), status == "joined" ? $"You joined this {u.Session.Noun} earlier." : F(w.Get("admitted")),
                WaitingAction.Open, status == "joined" ? "Join again" : F(w.Get("admitted")), autoOpen: status == "admitted");
        if (status == "waiting")
            return Make(F(w.Get("title")), F(w.Get("text")), WaitingAction.Wait, null, badge: F(w.Get("title")), pulse: true);
        return Make(F(w.Get("title")), F(u.Copy.Book.Get("doneText")), WaitingAction.Checkin, F(w.Get("checkin")));
    }

    public static PayModel Pay(UseCase u, Booking booking, Payments? payments, string? mode = null)
    {
        var pay = PayCopyOf(u);
        var price = BookingPrice(booking, payments);
        var paid = IsPaid(booking) || booking.PaymentStatus == "none";
        return new PayModel(
            Title: pay.Title,
            Amount: price != null ? FormatMoney(price.Amount, price.Currency) : null,
            Label: payments?.Label,
            Paid: paid,
            Status: paid ? pay.Paid : pay.Unpaid,
            Required: pay.Required,
            Button: PayLabel(pay, price),
            TestNotice: IsTestPayments(payments) ? pay.Test : null,
            Redirect: pay.Redirect,
            Back: pay.Back,
            DemoNote: DemoBookedNote(u, mode));
    }

    public static ShopModel Shop(UseCase u, Payments? payments, IEnumerable<Product> products)
    {
        var f = FillFor(u);
        var shop = ShopCopyOf(u);
        var pay = PayCopyOf(u);
        return new ShopModel(
            Title: f(shop.Title, null),
            Buy: shop.Buy,
            Quantity: shop.Quantity,
            Ordered: shop.Ordered,
            OrdersTitle: shop.Orders,
            TestNotice: IsTestPayments(payments) ? pay.Test : null,
            Paid: pay.Paid,
            Unpaid: pay.Unpaid,
            Redirect: pay.Redirect,
            Back: pay.Back,
            NameLabel: f(u.Copy.Book.Get("name") ?? "Your name", null),
            EmailLabel: f(u.Copy.Book.Get("email") ?? "E-mail", null),
            Items: products.Select(p => new ShopItem(p.Id, p.Name, p.Description ?? "", FormatMoney(p.Price, p.Currency), $"{shop.Buy}: {p.Name}")).ToList());
    }

    /// <summary>The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case).</summary>
    public static List<Product> CatalogProducts(UseCase u) =>
        (u.Products ?? []).Select(p => new Product { Id = p.Id, Name = p.Name, Description = p.Description ?? "", Price = p.Price, Currency = p.Currency, ImageUrl = p.Image ?? "" }).ToList();

    public static HostModel Host(UseCase u, Payments? payments, string? mode = null)
    {
        var f = FillFor(u);
        var pay = PayCopyOf(u);
        var shop = ShopCopyOf(u);
        var obs = ObserverCopyOf(u);
        var h = u.Copy.Host;
        return new HostModel(
            Title: f(h.Get("title"), null),
            WaitingTitle: f(h.Get("waiting"), null),
            UpcomingTitle: f(h.Get("upcoming"), null),
            Admit: f(h.Get("admit"), null),
            Join: f(h.Get("join"), null),
            Empty: f(h.Get("empty"), null),
            PlanBadge: PlanBadge(u),
            Observe: HasObserver(u) ? new ObserveButton(obs.Button, obs.Hint) : null,
            Orders: SellsProducts(payments) ? new OrdersCopy(shop.Orders, shop.Empty, pay.Paid, pay.Unpaid) : null,
            CanAdd: u.Flow is Flows.Group or Flows.Webinar,
            Admits: u.Admit,
            Mode: mode,
            PayText: pay,
            DemoText: DemoCopyOf(u));
    }

    public static VisitModel Visit(UseCase u, Payments? payments)
    {
        var f = FillFor(u);
        return new VisitModel(
            Title: f(u.Copy.Visit.Get("title"), null),
            Leave: f(u.Copy.Visit.Get("leave") ?? "Leave", null),
            Ended: f(u.Copy.Visit.Get("ended"), null),
            ShopButton: SellsProducts(payments) ? f(ShopCopyOf(u).Title, null) : null);
    }

    /// <summary>The silent observer's meeting: its title, the notice (visible in demo mode) and the SDK options.</summary>
    public static ObserveModel Observe(UseCase u, Join join)
    {
        var obs = ObserverCopyOf(u);
        return new ObserveModel(obs.Title, join.ObserverVisible == true ? obs.Visible : obs.Hint, $"{obs.Title}…", JoinOptions.For(join, observer: true));
    }
}
