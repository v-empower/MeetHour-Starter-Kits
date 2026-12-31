<?php

declare(strict_types=1);

// The kit's view helpers (loaded for every request: app/Config/Autoload.php › $helpers).

if (! function_exists('e')) {
    /** Escape text for HTML (text and attribute values); quotes as &quot; and &#x27;. */
    function e(mixed $value): string
    {
        $text = htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        return str_replace('&#039;', '&#x27;', $text);
    }
}

if (! function_exists('kit_asset')) {
    /** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
    function kit_asset(string $path): string
    {
        $file = FCPATH . ltrim($path, '/');

        return '/' . ltrim($path, '/') . (is_file($file) ? '?v=' . filemtime($file) : '');
    }
}

if (! function_exists('kit_json')) {
    /** Data for a <script type="application/json"> element (safe inside HTML: <, >, & and quotes are escaped). */
    function kit_json(mixed $data): string
    {
        return json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
}
