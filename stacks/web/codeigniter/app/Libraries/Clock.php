<?php

declare(strict_types=1);

namespace App\Libraries;

use DateTimeImmutable;
use DateTimeZone;
use Throwable;

/**
 * Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z),
 * the format every kit backend answers with. Tests can set the clock (Clock::$frozen).
 */
final class Clock
{
    private const INPUT = '/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i';

    /** Tests: "now" in milliseconds (null: the system clock). */
    public static ?int $frozen = null;

    public static function nowMs(): int
    {
        return self::$frozen ?? (int) floor(microtime(true) * 1000);
    }

    public static function iso(int $ms): string
    {
        $seconds = intdiv($ms, 1000);
        $millis = $ms % 1000;
        if ($millis < 0) {
            $seconds--;
            $millis += 1000;
        }

        return gmdate('Y-m-d\TH:i:s', $seconds) . sprintf('.%03dZ', $millis);
    }

    public static function now(): string
    {
        return self::iso(self::nowMs());
    }

    /** The wall-clock time of an instant in a time zone. */
    public static function local(int $ms, string $timeZone): DateTimeImmutable
    {
        return (new DateTimeImmutable('@' . intdiv($ms, 1000)))->setTimezone(new DateTimeZone($timeZone));
    }

    /** A wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as milliseconds. */
    public static function zoned(string $date, int $hour, int $minute, string $timeZone): int
    {
        $t = new DateTimeImmutable(sprintf('%s %02d:%02d:00', $date, $hour, $minute), new DateTimeZone($timeZone));

        return $t->getTimestamp() * 1000;
    }

    /** A stored ISO time back to milliseconds. */
    public static function ms(string $iso): int
    {
        $t = new DateTimeImmutable($iso);

        return $t->getTimestamp() * 1000 + (int) $t->format('v');
    }

    /** An ISO-8601 time from a request, as milliseconds; null when it is not one. */
    public static function parse(mixed $value): ?int
    {
        if (! is_string($value) || ! preg_match(self::INPUT, trim($value))) {
            return null;
        }
        try {
            $t = new DateTimeImmutable(trim($value), new DateTimeZone('UTC'));

            return $t->getTimestamp() * 1000 + (int) $t->format('v');
        } catch (Throwable) {
            return null;
        }
    }
}
