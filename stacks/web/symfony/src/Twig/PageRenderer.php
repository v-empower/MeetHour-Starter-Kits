<?php

declare(strict_types=1);

namespace App\Twig;

use App\Kit\Kit;
use App\Kit\Theme;
use Symfony\Component\HttpFoundation\Response;
use Twig\Environment;

/**
 * A whole page: its template inside templates/base.html.twig, the frame with the theme colours (light and dark), the
 * header, the footer, the page data for the scripts (#kit-data) and the scripts. Used by the page controller and for
 * the themed "not found" page.
 */
final class PageRenderer
{
    public function __construct(private readonly Environment $twig, private readonly Kit $kit) {}

    /**
     * $frame: title (the tab title before the app name), page (data for public/js, written as #kit-data), scripts
     * (public/ paths loaded after js/kit.js).
     */
    public function render(string $template, array $vars = [], array $frame = [], int $status = 200): Response
    {
        $theme = $this->kit->theme();
        $u = $this->kit->useCase();
        $html = $this->twig->render($template, [
            'title' => null, 'page' => null, 'scripts' => [],
            ...$frame,
            ...$vars,
            'appName' => $this->kit->appName(),
            'kitTheme' => $theme,
            'kitUseCase' => $u,
            'mode' => $this->kit->mode(),
            'themeCss' => Theme::css($theme),
            'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
            'bookLink' => in_array('book', $u['pages'], true) || $u['flow'] === 'queue',
            'bookLabel' => $this->kit->fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ]);

        return new Response($html, $status, ['Content-Type' => 'text/html; charset=utf-8', 'X-Content-Type-Options' => 'nosniff']);
    }

    /** Unknown page: the themed "not found". */
    public function notFound(): Response
    {
        return $this->render('not_found.html.twig', [], ['title' => 'Not found'], 404);
    }

    /** Something broke while rendering a page (no theme needed: the catalog itself may be what is missing). */
    public static function error(): Response
    {
        return new Response('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Something went wrong</title></head>'
            .'<body style="font-family:system-ui,sans-serif;padding:40px"><h1>Something went wrong</h1><p>Please try again in a moment.</p>'
            .'<p><a href="/">Back to home</a></p></body></html>', 500, ['Content-Type' => 'text/html; charset=utf-8']);
    }
}
