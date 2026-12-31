"""
Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z), the
format every kit backend answers with. Tests replace now_ms() to travel in time.
"""
import re
import time
from datetime import datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

_INPUT = re.compile(
    r'^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$', re.I
)
_EPOCH = datetime(1970, 1, 1, tzinfo=dt_timezone.utc)


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def iso(ms: int) -> str:
    d = _EPOCH + timedelta(milliseconds=ms)
    return d.strftime('%Y-%m-%dT%H:%M:%S.') + f'{d.microsecond // 1000:03d}Z'


def now() -> str:
    return iso(now_ms())


def _to_ms(d: datetime) -> int:
    return (d - _EPOCH) // timedelta(milliseconds=1)


def local(ms: int, tz: str) -> datetime:
    """The wall-clock time of an instant in a time zone."""
    return (_EPOCH + timedelta(milliseconds=ms)).astimezone(ZoneInfo(tz))


def zoned(date: str, hour: int, minute: int, tz: str) -> int:
    """A wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as milliseconds."""
    y, m, d = (int(x) for x in date.split('-'))
    return _to_ms(datetime(y, m, d, hour, minute, tzinfo=ZoneInfo(tz)))


def ms(value: str) -> int:
    """A stored ISO time back to milliseconds."""
    parsed = parse(value)
    if parsed is None:
        raise ValueError(f'Not an ISO-8601 time: {value!r}')
    return parsed


def parse(value) -> int | None:
    """An ISO-8601 time from a request, as milliseconds; None when it is not one."""
    if not isinstance(value, str):
        return None
    m = _INPUT.match(value.strip())
    if not m:
        return None
    y, mo, d, h, mi, s, frac, zone = m.groups()
    try:
        tz = dt_timezone.utc
        if zone and zone.upper() != 'Z':
            sign = 1 if zone[0] == '+' else -1
            digits = zone[1:].replace(':', '')
            tz = dt_timezone(sign * timedelta(hours=int(digits[:2]), minutes=int(digits[2:])))
        micro = int((frac or '0').ljust(6, '0')[:6])
        return _to_ms(datetime(int(y), int(mo), int(d), int(h or 0), int(mi or 0), int(s or 0), micro, tzinfo=tz))
    except ValueError:
        return None
