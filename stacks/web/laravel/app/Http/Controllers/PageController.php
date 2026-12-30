<?php

namespace App\Http\Controllers;

use App\Support\Kit;
use Illuminate\Contracts\View\View;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard.
 * Each page gets its texts here; public/js/*.js does the rest with the kit API.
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

        return view('waiting', ['page' => ['id' => $id, 'admit' => (bool) $u['admit'], 'flow' => $u['flow'], 'copy' => $copy, 'vars' => Kit::vars(), 'timezone' => Kit::timezone()]]);
    }

    public function visit(string $id): View
    {
        return view('visit', ['page' => ['id' => $id, 'role' => 'guest', 'copy' => Kit::useCase()['copy']['visit'], 'vars' => Kit::vars()]]);
    }

    public function host(): View
    {
        $u = Kit::useCase();
        $c = Kit::theme()['colors'];

        return view('host', ['page' => [
            'title' => Kit::fill($u['copy']['host']['title']), 'flow' => $u['flow'], 'admit' => (bool) $u['admit'], 'copy' => $u['copy']['host'],
            'vars' => Kit::vars(), 'timezone' => Kit::timezone(), 'hint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'hostLabel' => $u['hostLabel'], 'guestLabel' => $u['guestLabel'], 'session' => $u['session'], 'live' => Kit::mode() === 'live',
            'colors' => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
        ]]);
    }

    public function hostSession(string $id): View
    {
        return view('host-session', ['page' => ['id' => $id, 'role' => 'host', 'hostLabel' => Kit::useCase()['hostLabel'], 'vars' => Kit::vars(), 'copy' => (object) []]]);
    }
}
