<?php

declare(strict_types=1);

namespace App;

/** One line per problem on stderr (docker compose logs shows it). */
final class Log
{
    /** Tests: say nothing. */
    public static bool $quiet = false;

    public static function warning(string $message): void
    {
        self::write('warning', $message);
    }

    public static function error(string $message): void
    {
        self::write('error', $message);
    }

    private static function write(string $level, string $message): void
    {
        if (! self::$quiet) {
            file_put_contents('php://stderr', sprintf("[%s] %s: %s\n", gmdate('Y-m-d H:i:s'), $level, $message));
        }
    }
}
