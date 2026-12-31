<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Controller;

use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\meethour_kit\Kit\Icon;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Twig\PageRenderer;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * The kit's pages, with the use case's features.
 *
 * Home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard, plus the payment
 * step (paid bookings), the shop (products) and Observe silently (quality review). Each page gets its texts here;
 * assets/js/*.js does the rest with the kit API.
 */
final class PageController implements ContainerInjectionInterface {

  use AutowireTrait;

  public function __construct(private readonly Kit $kit, private readonly PageRenderer $pages, private readonly Icon $icon) {}

  /**
   * The home page (the site's front page: "/" is /kit).
   */
  public function home(): Response {
    $u = $this->kit->useCase();
    $shop = $this->shop();

    return $this->pages->render('home.html.twig', [
      'theme' => $this->kit->theme(),
      'useCase' => $u,
      'cta' => $u['flow'] === 'queue' || in_array('book', $u['pages'], TRUE) ? '/book' : '/host',
      'shop' => $shop,
    ], ['scripts' => $shop ? ['js/shop.js'] : []]);
  }

  /**
   * Booking: free times, a timetable, registration or the queue, by flow.
   */
  public function book(): Response {
    $u = $this->kit->useCase();
    $page = ['flow' => $u['flow'], 'copy' => $u['copy']['book'], 'vars' => $this->kit->vars(), 'timezone' => $this->kit->timezone()];

    return $this->pages->render('book.html.twig', [
      'flow' => $u['flow'],
      'copy' => $u['copy']['book'],
      'heading' => $this->kit->fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
    ], ['title' => 'Book', 'page' => $page, 'scripts' => ['js/book.js']]);
  }

  /**
   * The waiting room of a booking.
   */
  public function waiting(string $id): Response {
    $u = $this->kit->useCase();
    $copy = array_merge($u['copy']['waiting'], ['done' => $u['copy']['book']['done'] ?? '', 'doneText' => $u['copy']['book']['doneText'] ?? '']);
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    $demoNote = $this->kit->mode() === 'demo' ? ($u['copy']['demo']['booked'] ?? NULL) : NULL;
    $page = [
      'id' => $id,
      'admit' => (bool) $u['admit'],
      'flow' => $u['flow'],
      'copy' => $copy,
      'vars' => $this->kit->vars(),
      'timezone' => $this->kit->timezone(),
      'demoNote' => $demoNote,
      ...$this->payPage(),
    ];

    return $this->pages->render('waiting.html.twig', [], ['title' => 'Waiting room', 'page' => $page, 'scripts' => ['js/waiting.js']]);
  }

  /**
   * The guest's meeting.
   */
  public function visit(string $id): Response {
    $shop = $this->shop();
    $page = [
      'id' => $id,
      'role' => 'guest',
      'copy' => $this->kit->useCase()['copy']['visit'],
      'vars' => $this->kit->vars(),
      'timezone' => $this->kit->timezone(),
      ...$this->payPage(),
    ];

    return $this->pages->render('visit.html.twig', ['shop' => $shop], [
      'title' => 'Video call',
      'page' => $page,
      'scripts' => ['js/visit.js', ...($shop ? ['js/shop.js'] : [])],
    ]);
  }

  /**
   * The host dashboard.
   */
  public function host(): Response {
    $u = $this->kit->useCase();
    $c = $this->kit->theme()['colors'];
    $plan = (string) ($u['plan'] ?? 'developer');
    $page = [
      'title' => $this->kit->fill($u['copy']['host']['title']),
      'flow' => $u['flow'],
      'admit' => (bool) $u['admit'],
      'copy' => $u['copy']['host'],
      'vars' => $this->kit->vars(),
      'timezone' => $this->kit->timezone(),
      'hint' => $this->kit->mode() === 'demo' ? $this->kit->hostCode() : NULL,
      'hostLabel' => $u['hostLabel'],
      'guestLabel' => $u['guestLabel'],
      'session' => $u['session'],
      'live' => $this->kit->mode() === 'live',
      'colors' => ['primary' => $c['primary'], 'dark' => $c['dark'], 'accent' => $c['accent']],
      // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
      'plan' => $plan,
      'planBadge' => $plan === 'webinar' ? ($u['copy']['plan']['webinar'] ?? NULL) : NULL,
      'paidBookings' => $this->kit->paidBookings(),
      'pay' => $u['copy']['pay'] ?? NULL,
      'payProvider' => $this->kit->payment() ? $this->kit->paymentProvider() : NULL,
      'shop' => $this->kit->products() ? ($u['copy']['shop'] ?? NULL) : NULL,
      'observer' => !empty($u['observer']) ? ($u['copy']['observer'] ?? NULL) : NULL,
      // Live mode: sessions whose Meet Hour meeting is scheduled say so.
      'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
    ];

    return $this->pages->render('host.html.twig', [], ['title' => 'Host dashboard', 'page' => $page, 'scripts' => ['js/host.js']]);
  }

  /**
   * The host's side of a session: joins as moderator.
   */
  public function hostSession(string $id): Response {
    $page = ['id' => $id, 'role' => 'host', 'hostLabel' => $this->kit->useCase()['hostLabel'], 'vars' => $this->kit->vars(), 'copy' => (object) []];

    return $this->pages->render('host-session.html.twig', [], ['title' => 'Host', 'page' => $page, 'scripts' => ['js/visit.js']]);
  }

  /**
   * The host's silent observer view of a session (use cases with observer: true).
   */
  public function hostObserve(string $id): Response {
    $u = $this->kit->useCase();
    if (empty($u['observer'])) {
      return $this->pages->notFound();
    }
    $page = [
      'id' => $id,
      'role' => 'observer',
      'hostLabel' => $u['hostLabel'],
      'vars' => $this->kit->vars(),
      'copy' => (object) [],
      'observer' => $u['copy']['observer'] ?? [],
      'icons' => ['observer' => $this->icon->svg('eye-off', 20)],
    ];

    return $this->pages->render('host-session.html.twig', [], ['title' => $page['observer']['title'] ?? 'Observing', 'page' => $page, 'scripts' => ['js/visit.js']]);
  }

  /**
   * A theme photo: /themes/<key>.jpg, at the path the catalog gives (theme.photo).
   */
  public function photo(string $file): Response {
    $path = $this->kit->base() . '/themes/' . $file;
    if (!preg_match('/^[a-z0-9-]+\.jpg$/', $file) || !is_file($path)) {
      return $this->pages->notFound();
    }
    $response = new BinaryFileResponse($path, 200, ['Content-Type' => 'image/jpeg']);
    $response->setPublic()->setMaxAge(86400);

    return $response;
  }

  /**
   * What the waiting room and the meeting page need for the payment step (paid bookings).
   */
  private function payPage(): array {
    $u = $this->kit->useCase();

    return $this->kit->paidBookings()
      ? ['pay' => $u['copy']['pay'] ?? [], 'payments' => $this->kit->payments(), 'icons' => ['pay' => $this->icon->svg('credit-card', 22)]]
      : ['pay' => NULL, 'payments' => NULL];
  }

  /**
   * The shop panel (payment.mode "products": live shopping, fundraising), or NULL.
   */
  private function shop(): ?array {
    $products = $this->kit->products();
    if (!$products) {
      return NULL;
    }
    $u = $this->kit->useCase();

    return [
      'products' => $products,
      'copy' => $u['copy']['shop'] ?? [],
      'pay' => $u['copy']['pay'] ?? [],
      'provider' => $this->kit->paymentProvider(),
      'vars' => $this->kit->vars(),
    ];
  }

}
