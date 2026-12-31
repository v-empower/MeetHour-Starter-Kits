// The catalog, "My brand", the server's kit winning over the bundled one, texts and times, the icons, and the store.
using System.Text.Json;
using MeetHourKit.Kit;
using MeetHourKit.Storage;

namespace MeetHourKit.Tests;

public class KitTests
{
    static Catalog Cat => TestCatalog.Value;

    [Fact]
    public void Resolves_the_theme_and_use_case_from_kit_config()
    {
        var kit = KitResolver.ResolveKit(Cat, new KitConfig { Theme = "education", UseCase = "classroom" });
        Assert.Equal("education", kit.Theme.Key);
        Assert.Equal("classroom", kit.UseCase.Key);
        Assert.Equal(kit.Theme.Name, kit.AppName);
        // Unknown keys fall back to clinic / the theme's own use case / telehealth.
        var fallback = KitResolver.ResolveKit(Cat, new KitConfig { Theme = "nope" });
        Assert.Equal("clinic", fallback.Theme.Key);
        Assert.Equal(fallback.Theme.DefaultUseCase ?? "telehealth", fallback.UseCase.Key);
        Assert.Equal("telehealth", KitResolver.ResolveKit(Cat, new KitConfig { Theme = "clinic", UseCase = "nope" }).UseCase.Key);
        Assert.Equal("My Clinic", KitResolver.ResolveKit(Cat, new KitConfig { Theme = "clinic", AppName = "My Clinic" }).AppName);
    }

    [Fact]
    public void My_brand_puts_the_brand_over_the_corporate_theme()
    {
        var config = KitConfig.Parse("""
            { "theme": "my-brand", "useCase": "telehealth", "apiPort": 4130,
              "brand": { "name": "Acme Health", "colors": { "primary": "#1f6feb", "accent": "#f59e0b", "dark": "" }, "texts": { "text1": "Care at Acme", "title": "" } } }
            """);
        var corporate = Cat.Themes.Single(t => t.Key == "corporate");
        var kit = KitResolver.ResolveKit(Cat, config);
        Assert.Equal("my-brand", kit.Theme.Key);
        Assert.Equal("Acme Health", kit.Theme.Name);
        Assert.Equal("Acme Health", kit.AppName);
        Assert.Equal("#1f6feb", kit.Theme.Colors.Primary);
        Assert.Equal(corporate.Colors.Dark, kit.Theme.Colors.Dark);
        Assert.Equal("Care at Acme", kit.Theme.Texts.Text1);
        Assert.Equal(corporate.Texts.Title, kit.Theme.Texts.Title);
        Assert.Equal(4130, config.ApiPort);
        // The catalog's corporate theme itself is untouched.
        Assert.NotEqual("#1f6feb", corporate.Colors.Primary);
    }

    [Fact]
    public void The_server_kit_wins_only_when_it_is_a_usable_kit()
    {
        var theme = Cat.Themes[3];
        var u = Cat.UseCases["support"];
        var kit = KitResolver.KitFromServer(theme, u, "Help desk");
        Assert.NotNull(kit);
        Assert.Equal("Help desk", kit!.AppName);
        Assert.Equal(theme.Name, KitResolver.KitFromServer(theme, u, null)!.AppName);
        Assert.Null(KitResolver.KitFromServer(null, u, null));
        Assert.Null(KitResolver.KitFromServer(new Theme { Key = "x", Colors = new ThemeColors { Primary = "" } }, u, null));
        Assert.Null(KitResolver.KitFromServer(theme, new UseCase { Flow = "" }, null));
    }

    [Fact]
    public void Fills_texts_like_the_web_kit()
    {
        var u = Cat.UseCases["telehealth"];
        var f = KitResolver.MakeFill(u);
        Assert.Equal($"Book a {u.Session.Noun}", f("book a {noun}", null));
        Assert.Equal("Hello {unknown}", f("hello {unknown}", null));
        Assert.Equal("3 seats left", f("{count} seats left", new Dictionary<string, string> { ["count"] = "3" }));
        Assert.Equal("", Fill.With(null, new Dictionary<string, string>()));
    }

    [Fact]
    public void Formats_times_and_picks_days()
    {
        var utc = TimeZoneInfo.Utc;
        Assert.Equal("Wed 30 Dec, 10:00", Fill.FormatTime("2026-12-30T10:00:00Z", utc));
        Assert.Equal("10:30", Fill.FormatClock("2026-12-30T10:30:00Z", utc));
        Assert.Equal("", Fill.FormatTime("not a time"));
        var friday = new DateTime(2027, 1, 1);
        var weekdays = Fill.NextWeekdays(3, friday);
        Assert.Equal([new DateTime(2027, 1, 1), new DateTime(2027, 1, 4), new DateTime(2027, 1, 5)], weekdays);
        Assert.Equal(14, Fill.NextDays(14, friday).Count);
        Assert.Equal("2027-01-04", Fill.Ymd(weekdays[1]));
        Assert.Equal(("Mon", "4 Jan"), Fill.DayLabel(weekdays[1]));
    }

    [Fact]
    public void Knows_where_Book_leads_and_where_the_photo_is()
    {
        Assert.True(KitResolver.HasBooking(Cat.UseCases["telehealth"]));
        Assert.True(KitResolver.HasBooking(Cat.UseCases["support"]));
        var theme = Cat.Themes.Single(t => t.Key == "clinic");
        Assert.Equal("http://10.0.2.2:4130/themes/clinic.jpg", KitResolver.PhotoUrl(theme, "http://10.0.2.2:4130/"));
        Assert.Equal("https://cdn.example.com/a.jpg", KitResolver.PhotoUrl(new Theme { Photo = "https://cdn.example.com/a.jpg" }, "http://localhost:4130"));
        Assert.Null(KitResolver.PhotoUrl(new Theme { Photo = "" }, "http://localhost:4130"));
    }

    [Fact]
    public void Every_icon_the_catalog_names_is_in_the_icon_font()
    {
        foreach (var t in Cat.Themes)
        {
            Assert.True(FeatherIcons.Has(t.Icon), $"{t.Key}: icon {t.Icon}");
            foreach (var i in t.FeatureIcons.Concat(t.VideoFeatureIcons)) Assert.True(FeatherIcons.Has(i), $"{t.Key}: icon {i}");
        }
        foreach (var i in new[] { "arrow-right", "chevron-right", "settings", "wifi-off", "video", "lock", "credit-card", "clock", "alert-triangle", "refresh-cw", "eye", "check", "users", "film", "zap", "server", "shopping-bag", "x" })
            Assert.True(FeatherIcons.Has(i), i);
        Assert.Equal(FeatherIcons.Glyph("circle"), FeatherIcons.Glyph("no-such-icon"));
    }

    [Fact]
    public void Reads_the_catalog_texts_with_their_lists()
    {
        foreach (var u in Cat.UseCases.Values)
        {
            Assert.False(string.IsNullOrWhiteSpace(u.Copy.Cta), u.Key);
            Assert.NotEmpty(u.Copy.Steps);
            Assert.All(u.Copy.Waiting.List("tips"), tip => Assert.False(string.IsNullOrWhiteSpace(tip)));
        }
        Assert.Equal(18, Cat.UseCases.Count);
        Assert.NotEmpty(Cat.Conference.Toolbar);
    }

    [Fact]
    public async Task Keeps_tokens_and_recent_bookings_and_orders_in_the_secret_store()
    {
        var secrets = new MemorySecretStore();
        var store = new KitStore(secrets);
        Assert.Null(await store.GetHostCodeAsync());
        await store.SetHostCodeAsync("demo");
        Assert.Equal("demo", await store.GetHostCodeAsync());
        store.ClearHostCode();
        Assert.Null(await store.GetHostCodeAsync());

        for (var i = 1; i <= 7; i++)
            await store.SaveBookingAsync(new SavedBooking { Id = $"b_{i}", Title = "Visit", StartsAt = "2026-12-31T10:00:00Z", DurationMin = 30, Name = "Jordan" }, $"tok{i}");
        var saved = await store.ListBookingsAsync();
        Assert.Equal(KitStore.MaxSaved, saved.Count);
        Assert.Equal("b_7", saved[0].Id);
        Assert.Equal("tok7", await store.GetBookingTokenAsync("b_7"));
        Assert.Null(await store.GetBookingTokenAsync("b_1"));
        await store.ForgetBookingAsync("b_7");
        Assert.Null(await store.GetBookingTokenAsync("b_7"));
        Assert.DoesNotContain(await store.ListBookingsAsync(), b => b.Id == "b_7");

        await store.SaveOrderAsync(new SavedOrder { Id = "o/1", ProductName = "Linen apron", Amount = 3200 }, "otok");
        Assert.Equal("otok", await store.GetOrderTokenAsync("o/1"));
        Assert.Contains("kit.order.o_1", secrets.Keys);
        var updated = await store.UpdateOrderStatusAsync("o/1", "paid");
        Assert.Equal("paid", updated.Single().Status);
        await store.ForgetOrderAsync("o/1");
        Assert.Empty(await store.ListOrdersAsync());

        await secrets.SetAsync("kit.bookings", "not json");
        Assert.Empty(await store.ListBookingsAsync());
    }

    [Fact]
    public void A_booking_stays_on_the_home_screen_until_an_hour_after_it_ended()
    {
        var b = new SavedBooking { StartsAt = "2026-12-31T10:00:00Z", DurationMin = 30 };
        Assert.True(b.IsRecent(DateTimeOffset.Parse("2026-12-31T11:20:00Z")));
        Assert.False(b.IsRecent(DateTimeOffset.Parse("2026-12-31T11:40:00Z")));
    }

    [Fact]
    public void Reads_a_kit_config_written_by_the_generator()
    {
        var c = KitConfig.Parse("""{ "theme": "clinic", "useCase": "telehealth", "stacks": { "web": "nextjs", "mobile": "maui" }, "apiPort": 4130 }""");
        Assert.Equal("clinic", c.Theme);
        Assert.Equal(4130, c.ApiPort);
        Assert.Null(c.ApiUrl);
        Assert.Throws<JsonException>(() => KitConfig.Parse("{ nope"));
    }
}
