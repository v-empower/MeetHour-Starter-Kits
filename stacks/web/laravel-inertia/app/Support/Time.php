<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z),
 * the format every kit backend answers with. Now comes from Carbon, so tests can travel in time.
 */
final class Time
{
    private const INPUT = '/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i';

    public static function nowMs(): int
    {
        return (int) Carbon::now()->getTimestampMs();
    }

    public static function iso(int $ms): string
    {
        return Carbon::createFromTimestampMs($ms, 'UTC')->format('Y-m-d\TH:i:s.v\Z');
    }

    public static function now(): string
    {
        return self::iso(self::nowMs());
    }

    /** The wall-clock time of an instant in a time zone. */
    public static function local(int $ms, string $timeZone): CarbonImmutable
    {
        return CarbonImmutable::createFromTimestampMs($ms, 'UTC')->setTimezone($timeZone);
    }

    /** A wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as milliseconds. */
    public static function zoned(string $date, int $hour, int $minute, string $timeZone): int
    {
        [$y, $m, $d] = array_map('intval', explode('-', $date));

        return (int) CarbonImmutable::create($y, $m, $d, $hour, $minute, 0, $timeZone)->getTimestampMs();
    }

    /** A stored ISO time back to milliseconds. */
    public static function ms(string $iso): int
    {
        return (int) Carbon::parse($iso)->getTimestampMs();
    }

    /** An ISO-8601 time from a request, as milliseconds; null when it is not one. */
    public static function parse(mixed $value): ?int
    {
        if (! is_string($value) || ! preg_match(self::INPUT, trim($value))) {
            return null;
        }
        try {
            return (int) Carbon::parse(trim($value), 'UTC')->getTimestampMs();
        } catch (Throwable) {
            return null;
        }
    }
}
