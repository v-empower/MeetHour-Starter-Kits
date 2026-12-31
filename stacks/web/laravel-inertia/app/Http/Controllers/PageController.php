<?php

namespace App\Http\Controllers;

use App\Support\Icon;
use App\Support\Kit;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The kit's pages, rendered by Inertia as Vue pages (resources/js/pages/*.vue): home (theme photo and texts), booking,
 * waiting room, the embedded meeting and the host dashboard, with the use case's features: the payment step (paid
 * bookings), the shop (products), Observe silently (quality review). Each page gets its texts and settings as props
 * here (and the shared "kit" props, app/Providers/AppServiceProvider.php); the page calls the kit API for the rest,
 * the same API the mobile app uses. "title" is the browser tab title (resources/views/app.blade.php).
 */
class PageController
{
    public function home(): Response
    {
        $t = Kit::theme();
        $u = Kit::useCase();
        $photo = (string) ($t['photo'] ?? '');
        // The feature cards' icons (feather icons the theme names), rendered here like every icon of the kit.
        $icons = fn (string $texts, string $list, string $fallback) => array_map(fn ($i) => Icon::svg($t[$list][$i] ?? $fallback), array_keys($t['texts'][$texts] ?? []));

        return Inertia::render('Home', [
            'title' => null,
            'theme' => $t,
            'useCase' => $u,
            'photo' => preg_match('#^https?://#', $photo) ? $photo : '/'.ltrim($photo, '/'),
            'cta' => $u['flow'] === 'queue' || in_array('book', $u['pages'], true) ? '/book' : '/host',
            'icons' => [
                'features' => $icons('features', 'featureIcons', 'check'),
                'videoFeatures' => $icons('videofeatures', 'videoFeatureIcons', 'video'),
            ],
            'shop' => self::shop(),
        ]);
    }

    public function book(): Response
    {
        $u = Kit::useCase();

        return Inertia::render('Book', [
            'title' => 'Book',
            'flow' => $u['flow'],
            'copy' => $u['copy']['book'],
            'heading' => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ]);
    }

    public function waiting(string $id): Response
    {
        $u = Kit::useCase();

        return Inertia::render('Waiting', [
            'title' => 'Waiting room',
            'id' => $id,
            'admit' => (bool) $u['admit'],
            'flow' => $u['flow'],
            'copy' => array_merge($u['copy']['waiting'], ['done' => $u['copy']['book']['done'] ?? '', 'doneText' => $u['copy']['book']['doneText'] ?? '']),
            // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
            'demoNote' => Kit::mode() === 'demo' ? ($u['copy']['demo']['booked'] ?? null) : null,
            ...self::payPage(),
        ]);
    }

    public function visit(string $id): Response
    {
        return Inertia::render('Visit', [
            'title' => 'Video call',
            'id' => $id,
            'copy' => Kit::useCase()['copy']['visit'],
            ...self::payPage(),
            'shop' => self::shop(),
        ]);
    }

    public function host(Request $request): Response
    {
        $u = Kit::useCase();
        $c = Kit::theme()['colors'];
        $plan = (string) ($u['plan'] ?? 'developer');

        return Inertia::render('Host', [
            'title' => 'Host dashboard',
            'heading' => Kit::fill($u['copy']['host']['title']),
            'tab' => is_string($request->query('tab')) ? $request->query('tab') : null,
            'flow' => $u['flow'], 'admit' => (bool) $u['admit'], 'copy' => $u['copy']['host'],
            'hint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'hostLabel' => $u['hostLabel'], 'guestLabel' => $u['guestLabel'], 'session' => $u['session'], 'live' => Kit::mode() === 'live',
            'colors' => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
            // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
            'plan' => $plan, 'planBadge' => $plan === 'webinar' ? ($u['copy']['plan']['webinar'] ?? null) : null,
            'paidBookings' => Kit::paidBookings(), 'pay' => $u['copy']['pay'] ?? null, 'payProvider' => Kit::payment() ? Kit::paymentProvider() : null,
            'shop' => Kit::products() ? ($u['copy']['shop'] ?? null) : null,
            'observer' => ! empty($u['observer']) ? ($u['copy']['observer'] ?? null) : null,
            // Live mode: sessions whose Meet Hour meeting is scheduled say so.
            'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
        ]);
    }

    /** The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). */
    public function hostSession(string $id): Response
    {
        return Inertia::render('HostMeeting', [
            'title' => 'Host', 'id' => $id, 'role' => 'host', 'hostLabel' => Kit::useCase()['hostLabel'], 'observer' => null, 'icons' => (object) [],
        ]);
    }

    /** The host's silent observer view of a session (use cases with observer: true): the read-only ghost toolbar. */
    public function hostObserve(string $id): Response
    {
        $u = Kit::useCase();
        abort_unless(! empty($u['observer']), 404);

        return Inertia::render('HostMeeting', [
            'title' => $u['copy']['observer']['title'] ?? 'Observing', 'id' => $id, 'role' => 'observer', 'hostLabel' => $u['hostLabel'],
            'observer' => $u['copy']['observer'] ?? [], 'icons' => ['observer' => Icon::svg('eye-off', 20)],
        ]);
    }

    /** What the waiting room and the meeting page need for the payment step (paid bookings). */
    private static function payPage(): array
    {
        $u = Kit::useCase();

        return Kit::paidBookings()
            ? ['pay' => $u['copy']['pay'] ?? [], 'payments' => Kit::payments(), 'icons' => ['pay' => Icon::svg('credit-card', 22)]]
            : ['pay' => null, 'payments' => null, 'icons' => (object) []];
    }

    /** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
    private static function shop(): ?array
    {
        $products = Kit::products();
        if (! $products) {
            return null;
        }
        $u = Kit::useCase();

        return [
            'products' => $products, 'copy' => $u['copy']['shop'] ?? [], 'pay' => $u['copy']['pay'] ?? [], 'provider' => Kit::paymentProvider(),
            'icons' => ['product' => Icon::svg('gift', 22), 'info' => Icon::svg('info', 16)],
        ];
    }
}
