<?php

declare(strict_types=1);

namespace App;

/**
 * PHP templates (templates/*.php). A page is its template inside templates/layout.php: the frame with the theme
 * colours (light and dark), the header, the footer, the page data for the scripts (#kit-data) and the scripts.
 */
final class View
{
    /** Render one template with these variables. */
    public static function render(string $name, array $vars = []): string
    {
        $__file = Kit::$base.'/templates/'.$name.'.php';
        extract($vars, EXTR_SKIP);
        ob_start();
        try {
            require $__file;
        } catch (\Throwable $e) {
            ob_end_clean();
            throw $e;
        }

        return (string) ob_get_clean();
    }

    /**
     * A whole page. $frame: title (the tab title before the app name), page (data for public/js, written as
     * #kit-data), scripts (public/ paths loaded after js/kit.js).
     */
    public static function page(string $name, array $vars = [], array $frame = []): string
    {
        $theme = Kit::theme();
        $u = Kit::useCase();

        return self::render('layout', [
            'title' => null, 'page' => null, 'scripts' => [],
            ...$frame,
            'content' => self::render($name, $vars),
            'appName' => Kit::appName(),
            'kitTheme' => $theme,
            'kitUseCase' => $u,
            'mode' => Kit::mode(),
            'themeCss' => Theme::css($theme),
            'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
            'bookLink' => in_array('book', $u['pages'], true) || $u['flow'] === 'queue',
            'bookLabel' => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ]);
    }

    /** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
    public static function asset(string $path): string
    {
        $file = Kit::$base.'/public/'.ltrim($path, '/');

        return '/'.ltrim($path, '/').(is_file($file) ? '?v='.filemtime($file) : '');
    }

    /** Data for a <script type="application/json"> element (safe inside HTML: <, >, & and quotes are escaped). */
    public static function json(mixed $data): string
    {
        return json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
}
