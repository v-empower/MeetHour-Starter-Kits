<?php

declare(strict_types=1);

namespace App\Controller;

use App\Kit\Kit;
use App\Kit\KitService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\AsController;
use Symfony\Component\Routing\Attribute\Route;

/**
 * The webhook receivers. Both check the signature over the raw body before anything is stored: Meet Hour's
 * X-Signature (401 when wrong) and Stripe's Stripe-Signature (400 when wrong).
 */
#[AsController]
#[Route('/api/webhooks', name: 'webhook_')]
final class WebhookController extends ApiController
{
    public function __construct(Kit $kit, private readonly KitService $service)
    {
        parent::__construct($kit);
    }

    #[Route('/meethour', name: 'meethour', methods: ['POST'])]
    public function meethour(Request $request): JsonResponse
    {
        return self::answer($this->service->receiveWebhook($request->getContent(), self::header($request, 'X-Signature')));
    }

    #[Route('/stripe', name: 'stripe', methods: ['POST'])]
    public function stripe(Request $request): JsonResponse
    {
        return self::answer($this->service->receiveStripeWebhook($request->getContent(), self::header($request, 'Stripe-Signature')));
    }
}
