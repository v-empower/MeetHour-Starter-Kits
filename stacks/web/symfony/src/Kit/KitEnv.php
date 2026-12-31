<?php

declare(strict_types=1);

namespace App\Kit;

/**
 * The kit's settings (contract/kit-api.md › Environment). A value comes from the process environment (docker compose
 * passes the kit folder's .env), else this app's own .env, else the kit folder's .env one level up (next to
 * docker-compose.yml). The .env files are read the way docker compose reads them: KEY=value lines, values unquoted or
 * in quotes, "#" starts a comment only at the start of a line or after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a
 * colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental). Symfony's own .env loading is off for that reason.
 */
final class KitEnv
{
    /** @var array<string, string> values from the .env files (the first file that has a key wins) */
    private array $files = [];

    /** @var array<string, string|null> values set by the tests; they win over everything */
    private static array $overrides = [];

    public function __construct(string $projectDir)
    {
        $this->boot($projectDir);
    }

    /** Read the app's .env and, inside a kit, the kit folder's .env. */
    public function boot(string $base): void
    {
        $this->files = [];
        $this->loadFile($base.DIRECTORY_SEPARATOR.'.env');
        $kitFolder = dirname($base);
        if (is_file($kitFolder.DIRECTORY_SEPARATOR.'docker-compose.yml')) {
            $this->loadFile($kitFolder.DIRECTORY_SEPARATOR.'.env');
        }
    }

    /** Add the file's values that are not known yet. */
    private function loadFile(string $path): void
    {
        if (! is_file($path) || ! is_readable($path)) {
            return;
        }
        foreach (self::parse((string) file_get_contents($path)) as $key => $value) {
            $this->files[$key] ??= $value;
        }
    }

    /** A setting, trimmed; '' when it is not set anywhere. */
    public function get(string $key): string
    {
        if (array_key_exists($key, self::$overrides)) {
            return trim((string) self::$overrides[$key]);
        }
        $value = getenv($key);
        if ($value !== false) {
            return trim($value);
        }

        return trim($this->files[$key] ?? '');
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
