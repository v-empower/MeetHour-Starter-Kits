//! Times. Instants are milliseconds since the epoch, written as ISO-8601 UTC with milliseconds
//! (`2026-12-30T10:00:00.000Z`), the format every kit backend answers with. Wall-clock times are in `KIT_TIMEZONE`.

use chrono::{DateTime, Datelike, LocalResult, NaiveDate, TimeZone, Utc, Weekday};
use chrono_tz::Tz;
use serde_json::Value;

/// An instant as ISO-8601 UTC with milliseconds.
pub fn iso(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms).unwrap_or_default().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// The system clock in milliseconds.
pub fn system_ms() -> i64 {
    Utc::now().timestamp_millis()
}

/// A stored ISO time back to milliseconds (stored times are always valid).
pub fn ms_of(value: &str) -> i64 {
    parse_time(value).unwrap_or(0)
}

/// Reads an ISO-8601 time from a request (`2026-12-30`, `2026-12-30T10:00`, `...:00.000Z`, `...+05:30`) as
/// milliseconds; `None` when it is not one.
pub fn parse_value(value: &Value) -> Option<i64> {
    value.as_str().and_then(parse_time)
}

pub fn parse_time(value: &str) -> Option<i64> {
    let s = value.trim().as_bytes();
    let num = |from: usize, len: usize| -> Option<u32> {
        let part = s.get(from..from + len)?;
        part.iter().all(u8::is_ascii_digit).then(|| part.iter().fold(0, |n, d| n * 10 + u32::from(d - b'0')))
    };
    if s.len() < 10 || s[4] != b'-' || s[7] != b'-' {
        return None;
    }
    let (year, month, day) = (num(0, 4)?, num(5, 2)?, num(8, 2)?);
    let (mut hour, mut minute, mut second, mut micro) = (0, 0, 0, 0);
    let mut i = 10;
    if i < s.len() && matches!(s[i], b'T' | b't' | b' ') {
        hour = num(i + 1, 2)?;
        if s.get(i + 3) != Some(&b':') {
            return None;
        }
        minute = num(i + 4, 2)?;
        i += 6;
        if s.get(i) == Some(&b':') {
            second = num(i + 1, 2)?;
            i += 3;
            if s.get(i) == Some(&b'.') {
                let digits = s[i + 1..].iter().take_while(|c| c.is_ascii_digit()).count();
                if digits == 0 || digits > 9 {
                    return None;
                }
                let text: String =
                    s[i + 1..i + 1 + digits].iter().map(|&c| c as char).chain("000000".chars()).take(6).collect();
                micro = text.parse().ok()?;
                i += 1 + digits;
            }
        }
    }
    let mut offset: i64 = 0;
    match &s[i..] {
        [] | [b'Z' | b'z'] => {}
        [sign @ (b'+' | b'-'), rest @ ..] => {
            let digits: Vec<u8> = rest.iter().copied().filter(|&c| c != b':').collect();
            if digits.len() != 4 || !digits.iter().all(u8::is_ascii_digit) || rest.len() > 5 {
                return None;
            }
            let n = |a: usize| i64::from((digits[a] - b'0') * 10 + (digits[a + 1] - b'0'));
            offset = n(0) * 3600 + n(2) * 60;
            if offset >= 24 * 3600 {
                return None;
            }
            if *sign == b'-' {
                offset = -offset;
            }
        }
        _ => return None,
    }
    if hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let date = NaiveDate::from_ymd_opt(year as i32, month, day)?;
    let at = date.and_hms_micro_opt(hour, minute, second, micro)?.and_utc();
    Some(at.timestamp_millis() - offset * 1000)
}

/// `2026-12-30` and a day that exists.
pub fn valid_date(date: &str) -> bool {
    date.len() == 10 && parse_time(date).is_some()
}

/// A time zone by its IANA name (`KIT_TIMEZONE`).
pub fn zone(name: &str) -> Option<Tz> {
    name.parse::<Tz>().ok()
}

/// The wall-clock time of an instant in a time zone.
pub fn local(ms: i64, tz: &str) -> DateTime<Tz> {
    let zone = zone(tz).unwrap_or(Tz::UTC);
    zone.timestamp_millis_opt(ms).single().unwrap_or_else(|| Tz::UTC.timestamp_millis_opt(ms).unwrap())
}

/// A wall-clock time in a time zone (`2026-12-30`, 9, 30, `Europe/Berlin`) as milliseconds. A time that does not
/// exist on that day (the hour skipped when clocks go forward) moves on by the gap.
pub fn zoned(date: &str, hour: u32, minute: u32, tz: &str) -> i64 {
    let zone = zone(tz).unwrap_or(Tz::UTC);
    let day = NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap_or_default();
    let wall = day.and_hms_opt(hour, minute, 0).unwrap_or_default();
    match zone.from_local_datetime(&wall) {
        LocalResult::Single(t) | LocalResult::Ambiguous(t, _) => t.timestamp_millis(),
        LocalResult::None => zone
            .from_local_datetime(&(wall + chrono::Duration::hours(1)))
            .earliest()
            .map_or(0, |t| t.timestamp_millis()),
    }
}

/// Saturday or Sunday in the kit's time zone.
pub fn weekend(date: &str, tz: &str) -> bool {
    matches!(local(zoned(date, 12, 0, tz), tz).weekday(), Weekday::Sat | Weekday::Sun)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_and_writes_iso_times() {
        let ms = parse_time("2026-12-30T10:00:00Z").unwrap();
        assert_eq!(iso(ms), "2026-12-30T10:00:00.000Z");
        assert_eq!(parse_time("2026-12-30T10:00:00.123Z").map(iso).unwrap(), "2026-12-30T10:00:00.123Z");
        assert_eq!(parse_time("2026-12-30T15:30+05:30"), Some(ms));
        assert_eq!(parse_time("2026-12-30T05:00:00-0500"), Some(ms));
        assert_eq!(parse_time("2026-12-30"), parse_time("2026-12-30T00:00:00Z"));
        for bad in
            ["", "tomorrow", "2026-02-30", "2026-13-01", "2026-12-30T25:00", "2026-12-30T10:00:00+24:00", "2026-12-30X"]
        {
            assert_eq!(parse_time(bad), None, "{bad}");
        }
        assert!(valid_date("2026-12-30") && !valid_date("2026-12-30T10:00") && !valid_date("2026-02-30"));
    }

    #[test]
    fn wall_clock_times_follow_the_time_zone() {
        assert_eq!(iso(zoned("2026-07-01", 9, 0, "Europe/Berlin")), "2026-07-01T07:00:00.000Z");
        assert_eq!(iso(zoned("2026-12-30", 9, 0, "Europe/Berlin")), "2026-12-30T08:00:00.000Z");
        assert_eq!(iso(zoned("2026-12-30", 9, 0, "Nowhere/Unknown")), "2026-12-30T09:00:00.000Z");
        assert!(weekend("2027-01-02", "UTC") && !weekend("2027-01-04", "UTC"));
        assert_eq!(
            local(parse_time("2026-12-30T23:30:00Z").unwrap(), "Asia/Kolkata").format("%Y-%m-%d %H:%M").to_string(),
            "2026-12-31 05:00"
        );
    }
}
