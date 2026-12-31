<?php

declare(strict_types=1);

namespace App\Libraries;

/**
 * Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by app/Views/layout.php.
 * The same colour maths as the other kit stacks (web/lib/theme.ts, mobile/src/theme.ts, mobile/lib/theme.dart), so
 * web and mobile look alike.
 */
final class Theme
{
    /** @return array{0:int,1:int,2:int} */
    public static function hexToRgb(?string $hex): array
    {
        $h = trim((string) preg_replace('/#/', '', (string) $hex, 1));
        if (strlen($h) === 3) {
            $h = $h[0] . $h[0] . $h[1] . $h[1] . $h[2] . $h[2];
        }
        // Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
        if (! preg_match('/^[0-9a-f]+/i', substr($h, 0, 6), $m)) {
            return [0, 0, 0];
        }
        $n = hexdec($m[0]);

        return [($n >> 16) & 255, ($n >> 8) & 255, $n & 255];
    }

    public static function rgbToHex(array $rgb): string
    {
        return '#' . implode('', array_map(fn ($v) => sprintf('%02x', (int) max(0, min(255, floor($v + 0.5)))), $rgb));
    }

    /** Mix colour a with b; amount 0 = a, 1 = b. */
    public static function mix(string $a, string $b, float $amount): string
    {
        $x = self::hexToRgb($a);
        $y = self::hexToRgb($b);

        return self::rgbToHex(array_map(fn ($i) => $x[$i] + ($y[$i] - $x[$i]) * $amount, [0, 1, 2]));
    }

    /** WCAG relative luminance. */
    public static function luminance(string $hex): float
    {
        $c = array_map(function ($v) {
            $s = $v / 255;

            return $s <= 0.03928 ? $s / 12.92 : (($s + 0.055) / 1.055) ** 2.4;
        }, self::hexToRgb($hex));

        return 0.2126 * $c[0] + 0.7152 * $c[1] + 0.0722 * $c[2];
    }

    public static function contrast(string $a, string $b): float
    {
        $l = [self::luminance($a), self::luminance($b)];
        rsort($l);

        return ($l[0] + 0.05) / ($l[1] + 0.05);
    }

    /** Darken (towards black) until text on the colour reaches the contrast ratio. */
    public static function readableOn(string $color, string $text, float $ratio = 4.5): string
    {
        $c = $color;
        for ($i = 0; $i < 20 && self::contrast($c, $text) < $ratio; $i++) {
            $c = self::mix($c, '#000000', 0.08);
        }

        return $c;
    }

    /** @return array{light: array<string,string>, dark: array<string,string>} */
    public static function tokens(array $theme): array
    {
        $colors = $theme['colors'];
        $primary = $colors['primary'];
        $dark = $colors['dark'];
        $onPrimary = '#ffffff';
        $light = [
            '--primary' => self::readableOn($primary, $onPrimary, 4.5),
            '--primary-hover' => self::readableOn($colors['primary_hover'], $onPrimary, 4.5),
            '--on-primary' => $onPrimary,
            '--accent' => self::safe($colors['accent']),
            '--brand-dark' => self::safe($dark),
            '--link' => self::readableOn($primary, '#ffffff', 4.5),
            '--bg' => '#ffffff',
            '--surface' => self::mix($primary, '#ffffff', 0.94),
            '--card' => '#ffffff',
            '--text' => '#0f172a',
            '--muted' => '#475569',
            '--border' => self::mix($primary, '#e2e8f0', 0.8),
            '--band-bg' => self::readableOn($dark, '#ffffff', 7),
            '--band-text' => '#ffffff',
            '--band-muted' => self::mix($primary, '#ffffff', 0.82),
        ];
        $darkBg = self::mix($dark, '#000000', 0.55);
        $darkTokens = array_merge($light, [
            '--link' => self::mix($primary, '#ffffff', 0.45),
            '--bg' => $darkBg,
            '--surface' => self::mix($darkBg, '#ffffff', 0.05),
            '--card' => self::mix($darkBg, '#ffffff', 0.08),
            '--text' => '#e5e7eb',
            '--muted' => '#a3adbb',
            '--border' => self::mix($darkBg, '#ffffff', 0.16),
            '--band-bg' => self::mix($darkBg, '#ffffff', 0.04),
            '--band-muted' => '#cbd5e1',
        ]);

        return ['light' => $light, 'dark' => $darkTokens];
    }

    /** A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element). */
    public static function safe(?string $color): string
    {
        return preg_match('/^#[0-9a-f]{3,8}$/i', (string) $color) ? (string) $color : self::rgbToHex(self::hexToRgb($color));
    }

    public static function cssVars(array $tokens): string
    {
        return implode(';', array_map(fn ($k, $v) => "$k:$v", array_keys($tokens), $tokens));
    }

    /**
     * The page's colour rules: light by default, dark with the system setting, and the switch's choice
     * (data-scheme on <html>) over both.
     */
    public static function css(array $theme): string
    {
        ['light' => $light, 'dark' => $dark] = self::tokens($theme);
        $l = self::cssVars($light);
        $d = self::cssVars($dark);

        return ":root{{$l};color-scheme:light}\n"
            . "@media (prefers-color-scheme: dark){:root:not([data-scheme=\"light\"]){{$d};color-scheme:dark}}\n"
            . ":root[data-scheme=\"dark\"]{{$d};color-scheme:dark}";
    }
}
