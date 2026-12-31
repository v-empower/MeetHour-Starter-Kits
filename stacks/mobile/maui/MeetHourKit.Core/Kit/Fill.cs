// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times.
using System.Globalization;
using System.Text.RegularExpressions;

namespace MeetHourKit.Kit;

public static partial class Fill
{
    [GeneratedRegex(@"\{(\w+)\}")]
    private static partial Regex Placeholder();

    /// <summary>Replaces {key} with its value (unknown keys stay) and capitalises the first letter.</summary>
    public static string With(string? text, IReadOnlyDictionary<string, string> vars)
    {
        var output = Placeholder().Replace(text ?? "", m => vars.TryGetValue(m.Groups[1].Value, out var v) ? v : m.Value);
        return output.Length == 0 ? output : char.ToUpperInvariant(output[0]) + output[1..];
    }

    static readonly CultureInfo En = CultureInfo.GetCultureInfo("en-GB");

    static DateTimeOffset? Parse(string? iso) =>
        DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d) ? d : null;

    static DateTimeOffset InZone(DateTimeOffset d, TimeZoneInfo? zone) => TimeZoneInfo.ConvertTime(d, zone ?? TimeZoneInfo.Local);

    /// <summary>"Wed 30 Dec, 10:00" on the device's clock (or the given time zone).</summary>
    public static string FormatTime(string? isoTime, TimeZoneInfo? zone = null)
    {
        var d = Parse(isoTime);
        return d is null ? "" : InZone(d.Value, zone).ToString("ddd d MMM, HH:mm", En);
    }

    /// <summary>"10:30" on the device's clock (or the given time zone).</summary>
    public static string FormatClock(string? isoTime, TimeZoneInfo? zone = null)
    {
        var d = Parse(isoTime);
        return d is null ? "" : InZone(d.Value, zone).ToString("HH:mm", En);
    }

    /// <summary>The next <paramref name="count"/> weekdays (Monday to Friday) from <paramref name="from"/>, as local dates.</summary>
    public static List<DateTime> NextWeekdays(int count, DateTime? from = null)
    {
        var d = (from ?? DateTime.Now).Date;
        var output = new List<DateTime>();
        while (output.Count < count)
        {
            if (d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)) output.Add(d);
            d = d.AddDays(1);
        }
        return output;
    }

    /// <summary>The next <paramref name="count"/> days from <paramref name="from"/> (any weekday), as local dates.</summary>
    public static List<DateTime> NextDays(int count, DateTime? from = null)
    {
        var d = (from ?? DateTime.Now).Date;
        return Enumerable.Range(0, count).Select(i => d.AddDays(i)).ToList();
    }

    public static string Ymd(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>"Wed" / "30 Dec" for a day chip.</summary>
    public static (string Weekday, string Day) DayLabel(DateTime d) => (d.ToString("ddd", En), d.ToString("d MMM", En));
}
