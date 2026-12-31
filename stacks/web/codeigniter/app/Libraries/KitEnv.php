<?php

declare(strict_types=1);

namespace App\Libraries;

/**
 * The kit's settings (contract/kit-api.md › Environment). A value comes from the process environment (docker compose
 * passes the kit folder's .env; CodeIgniter itself loads this app's own .env into it), else this app's .env, else the
 * kit folder's .env one level up (next to docker-compose.yml). The kit folder's .env is read the way docker compose
 * reads it: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or after a
 * space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental). (CodeIgniter's
 * own loader wants quotes around values with spaces in web/.env.)
 */
final class KitEnv
{
    /** @var array<string, string>|null values from the .env files (the first file that has a key wins) */
    private static ?array $files = null;

    /** @var array<string, string|null> values set by the tests; they win over everything */
    private static array $overrides = [];

    /** Read the .env files of the app folder $base (web/ in a kit) and of the kit folder above it. */
    public static function boot(string $base): void
    {
        self::$files = [];
        self::loadFile($base . DIRECTORY_SEPARATOR . '.env');
        $kitFolder = dirname($base);
        if (is_file($kitFolder . DIRECTORY_SEPARATOR . 'docker-compose.yml')) {
            self::loadFile($kitFolder . DIRECTORY_SEPARATOR . '.env');
        }
    }

    /** Add the file's values that are not known yet. */
    public static function loadFile(string $path): void
    {
        if (! is_file($path) || ! is_readable($path)) {
            return;
        }
        foreach (self::parse((string) file_get_contents($path)) as $key => $value) {
            self::$files[$key] ??= $value;
        }
    }

    /** A setting, trimmed; '' when it is not set anywhere. */
    public static function get(string $key): string
    {
        if (array_key_exists($key, self::$overrides)) {
            return trim((string) self::$overrides[$key]);
        }
        $value = getenv($key);
        if ($value !== false) {
            return trim($value);
        }

        if (self::$files === null) {
            self::boot(Kit::base());
        }

        return trim(self::$files[$key] ?? '');
    }

    /** Tests: set values that win over the environment and the files. */
    public static function set(array $values): void
    {
        self::$overrides = array_merge(self::$overrides, $values);
    }

    public static function reset(): void
    {
        self::$overrides = [];
    }

    /** @return array<string, string> */
    public static function parse(string $contents): array
    {
        $out = [];
        foreach (preg_split('/\r\n|\n|\r/', $contents) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#') {
                continue;
            }
            if (str_starts_with($line, 'export ')) {
                $line = ltrim(substr($line, 7));
            }
            $eq = strpos($line, '=');
            if ($eq === false) {
                continue;
            }
            $key = trim(substr($line, 0, $eq));
            if (! preg_match('/^[A-Za-z_][A-Za-z0-9_.]*$/', $key)) {
                continue;
            }
            $out[$key] = self::value(ltrim(substr($line, $eq + 1)));
        }

        return $out;
    }

    private static function value(string $raw): string
    {
        $quote = $raw[0] ?? '';
        if (($quote === '"' || $quote === "'") && ($end = strpos($raw, $quote, 1)) !== false) {
            $inner = substr($raw, 1, $end - 1);

            return $quote === '"' ? strtr($inner, ['\\n' => "\n", '\\"' => '"', '\\\\' => '\\']) : $inner;
        }

        return rtrim((string) preg_replace('/\s+#.*$/', '', $raw));
    }
}
