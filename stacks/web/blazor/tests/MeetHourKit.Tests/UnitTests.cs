namespace MeetHourKit.Tests;

/** Small pieces: the kit folder's .env, times, join links, ids. */
public sealed class UnitTests
{
    [Fact]
    public void The_kit_folder_env_is_read_like_docker_compose_reads_it()
    {
        var parsed = DotEnv.Parse(string.Join("\n",
            "# The look", "KIT_THEME=my-brand", "KIT_BRAND_NAME=Bright Dental", "KIT_BRAND_PRIMARY=#0ea5e9", "KIT_BRAND_ACCENT=\"#f59e0b\"",
            "KIT_BRAND_LOGO_URL='https://example.com/l.svg'", "KIT_USE_CASE=", "HOST_ACCESS_CODE=abc # the host code", "export KIT_TIMEZONE=Europe/Berlin",
            "not a setting", "  ", "KIT_JOIN_EARLY_MINUTES = 15"));
        Assert.Equal(new Dictionary<string, string>
        {
            ["KIT_THEME"] = "my-brand", ["KIT_BRAND_NAME"] = "Bright Dental", ["KIT_BRAND_PRIMARY"] = "#0ea5e9", ["KIT_BRAND_ACCENT"] = "#f59e0b",
            ["KIT_BRAND_LOGO_URL"] = "https://example.com/l.svg", ["KIT_USE_CASE"] = "", ["HOST_ACCESS_CODE"] = "abc", ["KIT_TIMEZONE"] = "Europe/Berlin",
            ["KIT_JOIN_EARLY_MINUTES"] = "15",
        }, parsed);
    }

    [Fact]
    public void The_kit_folder_env_fills_only_what_is_not_set_and_only_in_a_kit_folder()
    {
        var kit = Directory.CreateTempSubdirectory("kit-env-").FullName;
        try
        {
            var web = Directory.CreateDirectory(Path.Combine(kit, "web")).FullName;
            var key = $"KIT_TEST_ONLY_{Guid.NewGuid():N}";
            File.WriteAllText(Path.Combine(kit, ".env"), $"{key}=from the kit folder\nPATH=/not/this\n");
            DotEnv.LoadKitFolder(web);
            Assert.Null(Environment.GetEnvironmentVariable(key)); // no docker-compose.yml: not a kit folder
            File.WriteAllText(Path.Combine(kit, "docker-compose.yml"), "services: {}\n");
            DotEnv.LoadKitFolder(web);
            Assert.Equal("from the kit folder", Environment.GetEnvironmentVariable(key));
            Assert.NotEqual("/not/this", Environment.GetEnvironmentVariable("PATH")); // what is set already wins
            Environment.SetEnvironmentVariable(key, null);
        }
        finally
        {
            Directory.Delete(kit, recursive: true);
        }
    }

    [Fact]
    public void Times_are_iso_utc_with_milliseconds()
    {
        Assert.Equal("2026-12-30T10:00:00.000Z", KitTime.Iso(DateTimeOffset.Parse("2026-12-30T10:00:00Z").ToUnixTimeMilliseconds()));
        Assert.Equal(KitTime.Ms("2026-12-30T10:00:00.000Z"), KitTime.Parse("2026-12-30T11:00:00+01:00"));
        Assert.Null(KitTime.Parse("tomorrow"));
        Assert.Null(KitTime.Parse(null));
        Assert.Null(KitTime.Date("2026-02-31"));
        Assert.NotNull(KitTime.Date("2028-02-29"));
    }

    [Fact]
    public void Wall_clock_times_in_a_zone_become_utc_instants()
    {
        var berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
        Assert.Equal("2026-07-01T07:00:00.000Z", KitTime.Iso(KitTime.Zoned(new DateOnly(2026, 7, 1), 9, 0, berlin))); // summer time
        Assert.Equal("2026-12-30T08:30:00.000Z", KitTime.Iso(KitTime.Zoned(new DateOnly(2026, 12, 30), 9, 30, berlin)));
        Assert.Equal("2026-12-30T04:00:00.000Z", KitTime.Iso(KitTime.Zoned(new DateOnly(2026, 12, 30), 9, 30, TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata"))));
    }

    [Fact]
    public void Join_links_carry_the_passcode_and_the_token()
    {
        Assert.Equal("https://meethour.io/MHR1?pcode=pw&mt=a.b-c_d", KitService.JoinUrl("meethour.io", "MHR1", "pw", "a.b-c_d"));
        Assert.Equal("https://meethour.io/MHR1?mt=jwt", KitService.JoinUrl("meethour.io", "MHR1", "", "jwt"));
    }

    [Fact]
    public void Ids_and_hashes()
    {
        Assert.Matches("^b_[A-Za-z0-9_-]{8}$", KitStore.Id("b"));
        Assert.Equal("2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae", KitStore.Hash("foo"));
        Assert.Equal("#381a6b", Kit.MixDark("#7c3aed"));
    }
}
