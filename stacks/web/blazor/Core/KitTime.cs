// Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z), the
// format every kit backend answers with.
using System.Globalization;
using System.Text.RegularExpressions;

namespace MeetHourKit;

public static partial class KitTime
{
    public static string Iso(long ms) =>
        DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    /** A stored ISO time back to milliseconds. */
    public static long Ms(string iso) =>
        DateTimeOffset.Parse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal).ToUnixTimeMilliseconds();

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?)?(?:Z|[+-]\d{2}:?\d{2})?$", RegexOptions.IgnoreCase)]
    private static partial Regex Input();

    /** An ISO-8601 time from a request, as milliseconds; null when it is not one. */
    public static long? Parse(string? value)
    {
        var s = (value ?? "").Trim();
        if (!Input().IsMatch(s)) return null;
        return DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var t)
            ? t.ToUnixTimeMilliseconds() : null;
    }

    /** The wall-clock time of an instant in a time zone. */
    public static DateTime Local(long ms, TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime, zone);

    /** A wall-clock time in a time zone ("2026-12-30", 9, 30, Europe/Berlin) → the UTC instant, in milliseconds. */
    public static long Zoned(DateOnly date, int hour, int minute, TimeZoneInfo zone)
    {
        var wanted = new DateTimeOffset(date.Year, date.Month, date.Day, 0, 0, 0, TimeSpan.Zero).AddHours(hour).AddMinutes(minute).ToUnixTimeMilliseconds();
        var guess = wanted;
        for (var i = 0; i < 2; i++)
        {
            var shown = Local(guess, zone);
            var shownMs = new DateTimeOffset(shown.Year, shown.Month, shown.Day, shown.Hour, shown.Minute, 0, TimeSpan.Zero).ToUnixTimeMilliseconds();
            guess -= shownMs - wanted;
        }
        return guess;
    }

    /** An instant as the pages show it, in the kit's time zone: "Wed 30 Dec, 10:00" (the browser scripts' formatTime). */
    public static string Display(string iso, TimeZoneInfo zone) =>
        Local(Ms(iso), zone).ToString("ddd d MMM, HH:mm", CultureInfo.InvariantCulture);

    /** "2026-12-30" as a date, or null (also for dates that do not exist, like 2026-02-31). */
    public static DateOnly? Date(string? value) =>
        value is not null && DateFormat().IsMatch(value) && DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")]
    private static partial Regex DateFormat();
}
