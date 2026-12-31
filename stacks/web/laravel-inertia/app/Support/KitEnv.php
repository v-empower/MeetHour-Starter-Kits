<?php

namespace App\Support;

use Illuminate\Support\Env;

/**
 * The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works
 * with and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of
 * a line or after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright
 * Dental). Values already set (the environment, this app's own .env) win.
 */
final class KitEnv
{
    /** @return array<string, string> */
    public static function parse(string $contents): array
    {
        $out = [];
        foreach (preg_split('/\r\n|\n|\r/', $contents) as $line) {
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

        return rtrim(preg_replace('/\s+#.*$/', '', $raw));
    }

    /** Add the file's values that are not set yet. */
    public static function load(string $path): void
    {
        if (! is_file($path) || ! is_readable($path)) {
            return;
        }
        $repository = Env::getRepository();
        foreach (self::parse((string) file_get_contents($path)) as $key => $value) {
            if (! $repository->has($key)) {
                $repository->set($key, $value);
            }
        }
    }
}
