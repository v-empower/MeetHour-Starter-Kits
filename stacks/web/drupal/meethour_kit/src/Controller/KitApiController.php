<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Controller;

use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * The kit API's public endpoints (contract/kit-api.md 1.1).
 *
 * Health, config, slots, sessions, bookings (waiting room, join, pay), products and orders. The logic is in
 * KitService; meethour_kit.routing.yml maps the contract's paths here.
 */
final class KitApiController extends KitControllerBase {

  public function __construct(Kit $kit, private readonly KitService $service) {
    parent::__construct($kit);
  }

  /**
   * GET /api/kit/health.
   */
  public function health(): JsonResponse {
    return self::answer([
      'ok' => TRUE,
      'mode' => $this->kit->mode(),
      'theme' => $this->kit->theme()['key'],
      'useCase' => $this->kit->useCase()['key'],
      'version' => $this->kit->catalog()['version'],
    ]);
  }

  /**
   * GET /api/kit/config: the resolved theme and use case, payments, the conference domain.
   */
  public function config(Request $request): JsonResponse {
    $theme = $this->kit->theme();
    $photo = (string) ($theme['photo'] ?? '');
    $photoUrl = preg_match('#^https?://#', $photo) ? $photo : $this->origin($request) . '/' . ltrim($photo, '/');

    return self::answer([
      'mode' => $this->kit->mode(),
      'appName' => $this->kit->appName(),
      'theme' => [...$theme, 'photoUrl' => $photoUrl],
      'useCase' => $this->kit->useCase(),
      // My-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
      'brand' => $theme['key'] === 'my-brand' ? ['name' => $theme['name'], 'logo' => $theme['logo'] ?? NULL, 'colors' => $theme['colors']] : NULL,
      'conference' => ['domain' => $this->kit->domain()],
      'hostCodeHint' => $this->kit->mode() === 'demo' ? $this->kit->hostCode() : NULL,
      'timezone' => $this->kit->timezone(),
      // The payments: { provider: stripe|test, mode: booking|products, price, currency, label }, or null.
      'payments' => $this->kit->payments(),
    ]);
  }

  /**
   * GET /api/kit/slots?date=YYYY-MM-DD.
   */
  public function slots(Request $request): JsonResponse {
    $date = $request->query->all()['date'] ?? '';

    return self::answer($this->service->slots(is_string($date) ? $date : ''));
  }

  /**
   * GET /api/kit/sessions.
   */
  public function sessions(): JsonResponse {
    return self::answer($this->service->sessions());
  }

  /**
   * POST /api/kit/bookings.
   */
  public function book(Request $request): JsonResponse {
    return self::answer($this->service->createBooking(self::body($request)), 201);
  }

  /**
   * GET /api/kit/bookings/{id}.
   */
  public function booking(Request $request, string $id): JsonResponse {
    return self::answer($this->service->getBooking($id, self::bookingToken($request)));
  }

  /**
   * POST /api/kit/bookings/{id}/checkin.
   */
  public function checkin(Request $request, string $id): JsonResponse {
    return self::answer($this->service->checkin($id, self::bookingToken($request)));
  }

  /**
   * POST /api/kit/bookings/{id}/join.
   */
  public function join(Request $request, string $id): JsonResponse {
    return self::answer($this->service->join($id, self::bookingToken($request)));
  }

  /**
   * POST /api/kit/bookings/{id}/pay.
   */
  public function pay(Request $request, string $id): JsonResponse {
    return self::answer($this->service->pay($id, self::bookingToken($request), self::body($request)['returnUrl'] ?? NULL, $this->origin($request)));
  }

  /**
   * GET /api/kit/products.
   */
  public function products(Request $request): JsonResponse {
    return self::answer($this->service->products($this->origin($request)));
  }

  /**
   * POST /api/kit/orders.
   */
  public function createOrder(Request $request): JsonResponse {
    return self::answer($this->service->createOrder(self::body($request), $this->origin($request)), 201);
  }

  /**
   * GET /api/kit/orders/{id}.
   */
  public function order(Request $request, string $id): JsonResponse {
    return self::answer($this->service->getOrder($id, self::header($request, 'X-Order-Token')));
  }

  /**
   * The guest's booking token: X-Booking-Token, or ?token= in a link.
   */
  private static function bookingToken(Request $request): ?string {
    $query = $request->query->all()['token'] ?? NULL;

    return self::header($request, 'X-Booking-Token') ?? (is_string($query) && $query !== '' ? $query : NULL);
  }

}
