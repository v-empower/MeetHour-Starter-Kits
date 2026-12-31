<?php

namespace App\Support;

/** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
final class Asset
{
    public static function url(string $path): string
    {
        $file = public_path($path);

        return '/'.ltrim($path, '/').(is_file($file) ? '?v='.filemtime($file) : '');
    }
}
