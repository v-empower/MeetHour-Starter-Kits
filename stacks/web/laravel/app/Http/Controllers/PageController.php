<?php

namespace App\Http\Controllers;

use App\Support\Icon;
use App\Support\Kit;
use Illuminate\Contracts\View\View;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
 * with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
 * review). Each page gets its texts here; public/js/*.js does the rest with the kit API.
 */
class PageController
{
    public function home(): View
    {
        $u = Kit::useCase();

        return view('home', [
            'theme' => Kit::theme(),
            'useCase' => $u,
            'cta' => $u['flow'] === 'queue' || in_array('book', $u['pages'], true) ? '/book' : '/host',
            'shop' => self::shop(),
        ]);
    }

    public function book(): View
    {
        $u = Kit::useCase();

        return view('book', [
            'flow' => $u['flow'],
            'copy' => $u['copy']['book'],
            'heading' => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
            'page' => ['flow' => $u['flow'], 'copy' => $u['copy']['book'], 'vars' => Kit::vars(), 'timezone' => Kit::timezone()],
        ]);
    }

    public function waiting(string $id): View
    {
        $u = Kit::useCase();
        $copy = array_merge($u['copy']['waiting'], ['done' => $u['copy']['book']['done'] ?? '', 'doneText' => $u['copy']['book']['doneText'] ?? '']);

        // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
        $demoNote = Kit::mode() === 'demo' ? ($u['copy']['demo']['booked'] ?? null) : null;

        return view('waiting', ['page' => ['id' => $id, 'admit' => (bool) $u['admit'], 'flow' => $u['flow'], 'copy' => $copy, 'vars' => Kit::vars(), 'timezone' => Kit::timezone(),
            'demoNote' => $demoNote, ...self::payPage()]]);
    }

    public function visit(string $id): View
    {
        return view('visit', [
            'page' => ['id' => $id, 'role' => 'guest', 'copy' => Kit::useCase()['copy']['visit'], 'vars' => Kit::vars(), 'timezone' => Kit::timezone(), ...self::payPage()],
            'shop' => self::shop(),
        ]);
    }

    public function host(): View
    {
        $u = Kit::useCase();
        $c = Kit::theme()['colors'];
        $plan = (string) ($u['plan'] ?? 'developer');

        return view('host', ['page' => [
            'title' => Kit::fill($u['copy']['host']['title']), 'flow' => $u['flow'], 'admit' => (bool) $u['admit'], 'copy' => $u['copy']['host'],
            'vars' => Kit::vars(), 'timezone' => Kit::timezone(), 'hint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'hostLabel' => $u['hostLabel'], 'guestLabel' => $u['guestLabel'], 'session' => $u['session'], 'live' => Kit::mode() === 'live',
            'colors' => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
            // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
            'plan' => $plan, 'planBadge' => $plan === 'webinar' ? ($u['copy']['plan']['webinar'] ?? null) : null,
            'paidBookings' => Kit::paidBookings(), 'pay' => $u['copy']['pay'] ?? null, 'payProvider' => Kit::payment() ? Kit::paymentProvider() : null,
            'shop' => Kit::products() ? ($u['copy']['shop'] ?? null) : null,
            'observer' => ! empty($u['observer']) ? ($u['copy']['observer'] ?? null) : null,
            // Live mode: sessions whose Meet Hour meeting is scheduled say so.
            'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
        ]]);
    }

    public function hostSession(string $id): View
    {
        return view('host-session', ['page' => ['id' => $id, 'role' => 'host', 'hostLabel' => Kit::useCase()['hostLabel'], 'vars' => Kit::vars(), 'copy' => (object) []]]);
    }

    /** The host's silent observer view of a session (use cases with observer: true). */
    public function hostObserve(string $id): View
    {
        $u = Kit::useCase();
        abort_unless(! empty($u['observer']), 404);

        return view('host-session', ['page' => ['id' => $id, 'role' => 'observer', 'hostLabel' => $u['hostLabel'], 'vars' => Kit::vars(), 'copy' => (object) [],
            'observer' => $u['copy']['observer'] ?? [], 'icons' => ['observer' => Icon::svg('eye-off', 20)]]]);
    }

    /** What the waiting room and the meeting page need for the payment step (paid bookings). */
    private static function payPage(): array
    {
        $u = Kit::useCase();

        return Kit::paidBookings()
            ? ['pay' => $u['copy']['pay'] ?? [], 'payments' => Kit::payments(), 'icons' => ['pay' => Icon::svg('credit-card', 22)]]
            : ['pay' => null, 'payments' => null];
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
