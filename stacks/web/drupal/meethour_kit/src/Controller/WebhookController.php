<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Controller;

use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * The webhook receivers.
 *
 * Both check the signature over the raw body before anything is stored: Meet Hour's X-Signature (401 when wrong) and
 * Stripe's Stripe-Signature (400 when wrong).
 */
final class WebhookController extends KitControllerBase {

  public function __construct(Kit $kit, private readonly KitService $service) {
    parent::__construct($kit);
  }

  /**
   * POST /api/webhooks/meethour.
   */
  public function meethour(Request $request): JsonResponse {
    return self::answer($this->service->receiveWebhook($request->getContent(), self::header($request, 'X-Signature')));
  }

  /**
   * POST /api/webhooks/stripe.
   */
  public function stripe(Request $request): JsonResponse {
    return self::answer($this->service->receiveStripeWebhook($request->getContent(), self::header($request, 'Stripe-Signature')));
  }

}
