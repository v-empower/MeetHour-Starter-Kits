<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Twig;

use Drupal\Core\Template\TwigEnvironment;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\Theme;
use Symfony\Component\HttpFoundation\Response;

/**
 * A whole kit page from the module's Twig templates (templates/*.html.twig, namespace @meethour_kit).
 *
 * The frame is templates/layout.html.twig: the theme colours (light and dark), the header, the footer, the page data
 * for the scripts (#kit-data) and the scripts. Kit pages are documents of their own, not wrapped in the active Drupal
 * theme, so they look the same in every Drupal site.
 */
final class PageRenderer {

  public function __construct(private readonly TwigEnvironment $twig, private readonly Kit $kit) {}

  /**
   * Render a page.
   *
   * The $frame values: title (the tab title before the app name), page (data for the scripts, written as
   * #kit-data), scripts (assets/ paths loaded after js/kit.js).
   */
  public function render(string $template, array $vars = [], array $frame = [], int $status = 200): Response {
    $theme = $this->kit->theme();
    $u = $this->kit->useCase();
    $html = $this->twig->render('@meethour_kit/' . $template, [
      'title' => NULL,
      'page' => NULL,
      'scripts' => [],
      ...$frame,
      ...$vars,
      'appName' => $this->kit->appName(),
      'kitTheme' => $theme,
      'kitUseCase' => $u,
      'mode' => $this->kit->mode(),
      'themeCss' => Theme::css($theme),
      'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
      'bookLink' => in_array('book', $u['pages'], TRUE) || $u['flow'] === 'queue',
      'bookLabel' => $this->kit->fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
    ]);

    return new Response($html, $status, ['Content-Type' => 'text/html; charset=utf-8', 'X-Content-Type-Options' => 'nosniff']);
  }

  /**
   * Unknown page: the themed "not found".
   */
  public function notFound(): Response {
    return $this->render('not-found.html.twig', [], ['title' => 'Not found'], 404);
  }

}
