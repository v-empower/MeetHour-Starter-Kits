<?php

declare(strict_types=1);

// Helpers for the templates (templates/*.php).

if (! function_exists('e')) {
    /** Escape text for HTML (text and attribute values). */
    function e(mixed $value): string
    {
        $text = htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        return str_replace('&#039;', '&#x27;', $text);
    }
}
