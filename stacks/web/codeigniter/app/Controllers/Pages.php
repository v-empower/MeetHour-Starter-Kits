<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Libraries\Icon;
use App\Libraries\Kit;
use App\Libraries\Theme;
use CodeIgniter\HTTP\ResponseInterface;
use Throwable;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
 * with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
 * review). Each page gets its texts here; public/js/*.js does the rest with the kit API. Views: app/Views, all inside
 * app/Views/layout.php (theme colours light and dark, header, footer, the page data for the scripts).
 */
class Pages extends BaseController
{
    /**
     * Every page runs here, so a page that cannot be rendered (no catalog, a broken kit.config.json) is a plain error
     * page with status 500.
     *
     * @param string $method
     */
    public function _remap($method, ...$params): ResponseInterface
    {
        try {
            return $this->{$method}(...$params);
        } catch (Throwable $e) {
            log_message('error', $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine());

            return $this->response->setStatusCode(500)->setBody(self::errorPage());
        }
    }

    public function home(): ResponseInterface
    {
        $u    = Kit::useCase();
        $shop = self::shop();

        return self::page('home', [
            'theme'       => Kit::theme(),
            'useCase'     => $u,
            'cta'         => $u['flow'] === 'queue' || in_array('book', $u['pages'], true) ? '/book' : '/host',
            'shopHtml'    => self::shopHtml($shop, false),
        ], ['scripts' => $shop ? ['js/shop.js'] : []]);
    }

    public function book(): ResponseInterface
    {
        $u    = Kit::useCase();
        $page = ['flow' => $u['flow'], 'copy' => $u['copy']['book'], 'vars' => Kit::vars(), 'timezone' => Kit::timezone()];

        return self::page('book', [
            'flow'     => $u['flow'],
            'copy'     => $u['copy']['book'],
            'heading'  => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ], ['title' => 'Book', 'page' => $page, 'scripts' => ['js/book.js']]);
    }

    public function waiting(string $id): ResponseInterface
    {
        $u    = Kit::useCase();
        $copy = array_merge($u['copy']['waiting'], ['done' => $u['copy']['book']['done'] ?? '', 'doneText' => $u['copy']['book']['doneText'] ?? '']);
        // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
        $demoNote = Kit::mode() === 'demo' ? ($u['copy']['demo']['booked'] ?? null) : null;
        $page     = ['id' => $id, 'admit' => (bool) $u['admit'], 'flow' => $u['flow'], 'copy' => $copy, 'vars' => Kit::vars(), 'timezone' => Kit::timezone(),
            'demoNote' => $demoNote, ...self::payPage()];

        return self::page('waiting', [], ['title' => 'Waiting room', 'page' => $page, 'scripts' => ['js/waiting.js']]);
    }

    public function visit(string $id): ResponseInterface
    {
        $shop = self::shop();
        $page = ['id' => $id, 'role' => 'guest', 'copy' => Kit::useCase()['copy']['visit'], 'vars' => Kit::vars(), 'timezone' => Kit::timezone(), ...self::payPage()];

        return self::page('visit', ['shopHtml' => self::shopHtml($shop, true)],
            ['title' => 'Video call', 'page' => $page, 'scripts' => ['js/visit.js', ...($shop ? ['js/shop.js'] : [])]]);
    }

    public function host(): ResponseInterface
    {
        $u    = Kit::useCase();
        $c    = Kit::theme()['colors'];
        $plan = (string) ($u['plan'] ?? 'developer');
        $page = [
            'title' => Kit::fill($u['copy']['host']['title']), 'flow' => $u['flow'], 'admit' => (bool) $u['admit'], 'copy' => $u['copy']['host'],
            'vars'  => Kit::vars(), 'timezone' => Kit::timezone(), 'hint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'hostLabel' => $u['hostLabel'], 'guestLabel' => $u['guestLabel'], 'session' => $u['session'], 'live' => Kit::mode() === 'live',
            'colors'    => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
            // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
            'plan'         => $plan, 'planBadge' => $plan === 'webinar' ? ($u['copy']['plan']['webinar'] ?? null) : null,
            'paidBookings' => Kit::paidBookings(), 'pay' => $u['copy']['pay'] ?? null, 'payProvider' => Kit::payment() ? Kit::paymentProvider() : null,
            'shop'         => Kit::products() ? ($u['copy']['shop'] ?? null) : null,
            'observer'     => ! empty($u['observer']) ? ($u['copy']['observer'] ?? null) : null,
            // Live mode: sessions whose Meet Hour meeting is scheduled say so.
            'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
        ];

        return self::page('host', [], ['title' => 'Host dashboard', 'page' => $page, 'scripts' => ['js/host.js']]);
    }

    /** The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). */
    public function hostSession(string $id): ResponseInterface
    {
        $page = ['id' => $id, 'role' => 'host', 'hostLabel' => Kit::useCase()['hostLabel'], 'vars' => Kit::vars(), 'copy' => (object) []];

        return self::page('host_session', [], ['title' => 'Host', 'page' => $page, 'scripts' => ['js/visit.js']]);
    }

    /** The host's silent observer view of a session (use cases with observer: true). */
    public function hostObserve(string $id): ResponseInterface
    {
        $u = Kit::useCase();
        if (empty($u['observer'])) {
            return self::notFoundPage();
        }
        $page = ['id' => $id, 'role' => 'observer', 'hostLabel' => $u['hostLabel'], 'vars' => Kit::vars(), 'copy' => (object) [],
            'observer' => $u['copy']['observer'] ?? [], 'icons' => ['observer' => Icon::svg('eye-off', 20)]];

        return self::page('host_session', [], ['title' => $page['observer']['title'] ?? 'Observing', 'page' => $page, 'scripts' => ['js/visit.js']]);
    }

    /** Unknown page: the themed "not found" (status 404). */
    public static function notFoundPage(): ResponseInterface
    {
        try {
            return self::page('not_found', [], ['title' => 'Not found'], 404);
        } catch (Throwable) {
            return service('response')->setStatusCode(404)->setBody(self::errorPage('This page could not be found'));
        }
    }

    /** Something broke while rendering a page. */
    private static function errorPage(string $title = 'Something went wrong'): string
    {
        return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' . e($title) . '</title></head>'
            . '<body style="font-family:system-ui,sans-serif;padding:40px"><h1>' . e($title) . '</h1><p>Please try again in a moment.</p>'
            . '<p><a href="/">Back to home</a></p></body></html>';
    }

    /**
     * A whole page: the view inside app/Views/layout.php. $frame: title (the tab title before the app name), page
     * (data for public/js, written as #kit-data), scripts (public/ paths loaded after js/kit.js).
     */
    private static function page(string $view, array $vars = [], array $frame = [], int $status = 200): ResponseInterface
    {
        $theme = Kit::theme();
        $u     = Kit::useCase();
        $html  = view($view, [
            'title'   => null,
            'page'    => null,
            'scripts' => [],
            ...$frame,
            ...$vars,
            'appName'     => Kit::appName(),
            'kitTheme'    => $theme,
            'kitUseCase'  => $u,
            'mode'        => Kit::mode(),
            'themeCss'    => Theme::css($theme),
            'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
            'bookLink'    => in_array('book', $u['pages'], true) || $u['flow'] === 'queue',
            'bookLabel'   => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ], ['saveData' => false]);

        return service('response')->setStatusCode($status)->setHeader('X-Content-Type-Options', 'nosniff')->setBody($html);
    }

    /** What the waiting room and the meeting page need for the payment step (paid bookings). */
    private static function payPage(): array
    {
        $u = Kit::useCase();

        return Kit::paidBookings()
            ? ['pay' => $u['copy']['pay'] ?? [], 'payments' => Kit::payments(), 'icons' => ['pay' => Icon::svg('credit-card', 22)]]
            : ['pay' => null, 'payments' => null];
    }

    /** The shop panel's HTML (app/Views/partials/shop.php): a page section on home, a card under the meeting. */
    private static function shopHtml(?array $shop, bool $compact): string
    {
        return $shop === null ? '' : view('partials/shop', ['shop' => $shop, 'compact' => $compact], ['saveData' => false]);
    }

    /** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
    private static function shop(): ?array
    {
        $products = Kit::products();
        if (! $products) {
            return null;
        }
        $u = Kit::useCase();

        return ['products' => $products, 'copy' => $u['copy']['shop'] ?? [], 'pay' => $u['copy']['pay'] ?? [], 'provider' => Kit::paymentProvider(), 'vars' => Kit::vars()];
    }
}
