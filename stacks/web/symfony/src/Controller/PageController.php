<?php

declare(strict_types=1);

namespace App\Controller;

use App\Kit\Icon;
use App\Kit\Kit;
use App\Twig\PageRenderer;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\AsController;
use Symfony\Component\Routing\Attribute\Route;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
 * with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
 * review). Each page gets its texts here; public/js/*.js does the rest with the kit API.
 */
#[AsController]
final class PageController
{
    public function __construct(private readonly Kit $kit, private readonly PageRenderer $pages, private readonly Icon $icon) {}

    #[Route('/', name: 'home', methods: ['GET'])]
    public function home(): Response
    {
        $u = $this->kit->useCase();
        $shop = $this->shop();

        return $this->pages->render('home.html.twig', [
            'theme' => $this->kit->theme(),
            'useCase' => $u,
            'cta' => $u['flow'] === 'queue' || in_array('book', $u['pages'], true) ? '/book' : '/host',
            'shop' => $shop,
        ], ['scripts' => $shop ? ['js/shop.js'] : []]);
    }

    #[Route('/book', name: 'book', methods: ['GET'])]
    public function book(): Response
    {
        $u = $this->kit->useCase();
        $page = ['flow' => $u['flow'], 'copy' => $u['copy']['book'], 'vars' => $this->kit->vars(), 'timezone' => $this->kit->timezone()];

        return $this->pages->render('book.html.twig', [
            'flow' => $u['flow'],
            'copy' => $u['copy']['book'],
            'heading' => $this->kit->fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
        ], ['title' => 'Book', 'page' => $page, 'scripts' => ['js/book.js']]);
    }

    #[Route('/visit/{id}/waiting', name: 'waiting', requirements: ['id' => ApiController::ID], methods: ['GET'])]
    public function waiting(string $id): Response
    {
        $u = $this->kit->useCase();
        $copy = array_merge($u['copy']['waiting'], ['done' => $u['copy']['book']['done'] ?? '', 'doneText' => $u['copy']['book']['doneText'] ?? '']);
        // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
        $demoNote = $this->kit->mode() === 'demo' ? ($u['copy']['demo']['booked'] ?? null) : null;
        $page = ['id' => $id, 'admit' => (bool) $u['admit'], 'flow' => $u['flow'], 'copy' => $copy, 'vars' => $this->kit->vars(), 'timezone' => $this->kit->timezone(),
            'demoNote' => $demoNote, ...$this->payPage()];

        return $this->pages->render('waiting.html.twig', [], ['title' => 'Waiting room', 'page' => $page, 'scripts' => ['js/waiting.js']]);
    }

    #[Route('/visit/{id}', name: 'visit', requirements: ['id' => ApiController::ID], methods: ['GET'])]
    public function visit(string $id): Response
    {
        $shop = $this->shop();
        $page = ['id' => $id, 'role' => 'guest', 'copy' => $this->kit->useCase()['copy']['visit'], 'vars' => $this->kit->vars(), 'timezone' => $this->kit->timezone(),
            ...$this->payPage()];

        return $this->pages->render('visit.html.twig', ['shop' => $shop], ['title' => 'Video call', 'page' => $page,
            'scripts' => ['js/visit.js', ...($shop ? ['js/shop.js'] : [])]]);
    }

    #[Route('/host', name: 'host', methods: ['GET'])]
    public function host(): Response
    {
        $u = $this->kit->useCase();
        $c = $this->kit->theme()['colors'];
        $plan = (string) ($u['plan'] ?? 'developer');
        $page = [
            'title' => $this->kit->fill($u['copy']['host']['title']), 'flow' => $u['flow'], 'admit' => (bool) $u['admit'], 'copy' => $u['copy']['host'],
            'vars' => $this->kit->vars(), 'timezone' => $this->kit->timezone(), 'hint' => $this->kit->mode() === 'demo' ? $this->kit->hostCode() : null,
            'hostLabel' => $u['hostLabel'], 'guestLabel' => $u['guestLabel'], 'session' => $u['session'], 'live' => $this->kit->mode() === 'live',
            'colors' => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
            // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
            'plan' => $plan, 'planBadge' => $plan === 'webinar' ? ($u['copy']['plan']['webinar'] ?? null) : null,
            'paidBookings' => $this->kit->paidBookings(), 'pay' => $u['copy']['pay'] ?? null, 'payProvider' => $this->kit->payment() ? $this->kit->paymentProvider() : null,
            'shop' => $this->kit->products() ? ($u['copy']['shop'] ?? null) : null,
            'observer' => ! empty($u['observer']) ? ($u['copy']['observer'] ?? null) : null,
            // Live mode: sessions whose Meet Hour meeting is scheduled say so.
            'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
        ];

        return $this->pages->render('host.html.twig', [], ['title' => 'Host dashboard', 'page' => $page, 'scripts' => ['js/host.js']]);
    }

    #[Route('/host/session/{id}', name: 'host_session', requirements: ['id' => ApiController::ID], methods: ['GET'])]
    public function hostSession(string $id): Response
    {
        $page = ['id' => $id, 'role' => 'host', 'hostLabel' => $this->kit->useCase()['hostLabel'], 'vars' => $this->kit->vars(), 'copy' => (object) []];

        return $this->pages->render('host_session.html.twig', [], ['title' => 'Host', 'page' => $page, 'scripts' => ['js/visit.js']]);
    }

    /** The host's silent observer view of a session (use cases with observer: true). */
    #[Route('/host/session/{id}/observe', name: 'host_observe', requirements: ['id' => ApiController::ID], methods: ['GET'])]
    public function hostObserve(string $id): Response
    {
        $u = $this->kit->useCase();
        if (empty($u['observer'])) {
            return $this->pages->notFound();
        }
        $page = ['id' => $id, 'role' => 'observer', 'hostLabel' => $u['hostLabel'], 'vars' => $this->kit->vars(), 'copy' => (object) [],
            'observer' => $u['copy']['observer'] ?? [], 'icons' => ['observer' => $this->icon->svg('eye-off', 20)]];

        return $this->pages->render('host_session.html.twig', [], ['title' => $page['observer']['title'] ?? 'Observing', 'page' => $page, 'scripts' => ['js/visit.js']]);
    }

    /** What the waiting room and the meeting page need for the payment step (paid bookings). */
    private function payPage(): array
    {
        $u = $this->kit->useCase();

        return $this->kit->paidBookings()
            ? ['pay' => $u['copy']['pay'] ?? [], 'payments' => $this->kit->payments(), 'icons' => ['pay' => $this->icon->svg('credit-card', 22)]]
            : ['pay' => null, 'payments' => null];
    }

    /** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
    private function shop(): ?array
    {
        $products = $this->kit->products();
        if (! $products) {
            return null;
        }
        $u = $this->kit->useCase();

        return ['products' => $products, 'copy' => $u['copy']['shop'] ?? [], 'pay' => $u['copy']['pay'] ?? [], 'provider' => $this->kit->paymentProvider(), 'vars' => $this->kit->vars()];
    }
}
