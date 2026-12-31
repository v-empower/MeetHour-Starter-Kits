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
 * The kit API's public endpoints (contract/kit-api.md 1.1): health, config, slots, sessions, bookings (waiting room,
 * join, pay), products and orders. The logic is in KitService; this maps the contract's paths to it.
 */
#[AsController]
#[Route('/api/kit', name: 'kit_')]
final class KitApiController extends ApiController
{
    public function __construct(Kit $kit, private readonly KitService $service)
    {
        parent::__construct($kit);
    }

    #[Route('/health', name: 'health', methods: ['GET'])]
    public function health(): JsonResponse
    {
        return self::answer(['ok' => true, 'mode' => $this->kit->mode(), 'theme' => $this->kit->theme()['key'], 'useCase' => $this->kit->useCase()['key'],
            'version' => $this->kit->catalog()['version']]);
    }

    #[Route('/config', name: 'config', methods: ['GET'])]
    public function config(Request $request): JsonResponse
    {
        $theme = $this->kit->theme();
        $photo = (string) ($theme['photo'] ?? '');
        $photoUrl = preg_match('#^https?://#', $photo) ? $photo : $this->origin($request).'/'.ltrim($photo, '/');

        return self::answer([
            'mode' => $this->kit->mode(),
            'appName' => $this->kit->appName(),
            'theme' => [...$theme, 'photoUrl' => $photoUrl],
            'useCase' => $this->kit->useCase(),
            // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
            'brand' => $theme['key'] === 'my-brand' ? ['name' => $theme['name'], 'logo' => $theme['logo'] ?? null, 'colors' => $theme['colors']] : null,
            'conference' => ['domain' => $this->kit->domain()],
            'hostCodeHint' => $this->kit->mode() === 'demo' ? $this->kit->hostCode() : null,
            'timezone' => $this->kit->timezone(),
            // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
            'payments' => $this->kit->payments(),
        ]);
    }

    #[Route('/slots', name: 'slots', methods: ['GET'])]
    public function slots(Request $request): JsonResponse
    {
        $date = $request->query->all()['date'] ?? '';

        return self::answer($this->service->slots(is_string($date) ? $date : ''));
    }

    #[Route('/sessions', name: 'sessions', methods: ['GET'])]
    public function sessions(): JsonResponse
    {
        return self::answer($this->service->sessions());
    }

    #[Route('/bookings', name: 'book', methods: ['POST'])]
    public function book(Request $request): JsonResponse
    {
        return self::answer($this->service->createBooking(self::body($request)), 201);
    }

    #[Route('/bookings/{id}', name: 'booking', requirements: ['id' => self::ID], methods: ['GET'])]
    public function booking(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->getBooking($id, self::bookingToken($request)));
    }

    #[Route('/bookings/{id}/checkin', name: 'checkin', requirements: ['id' => self::ID], methods: ['POST'])]
    public function checkin(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->checkin($id, self::bookingToken($request)));
    }

    #[Route('/bookings/{id}/join', name: 'join', requirements: ['id' => self::ID], methods: ['POST'])]
    public function join(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->join($id, self::bookingToken($request)));
    }

    #[Route('/bookings/{id}/pay', name: 'pay', requirements: ['id' => self::ID], methods: ['POST'])]
    public function pay(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->pay($id, self::bookingToken($request), self::body($request)['returnUrl'] ?? null, $this->origin($request)));
    }

    #[Route('/products', name: 'products', methods: ['GET'])]
    public function products(Request $request): JsonResponse
    {
        return self::answer($this->service->products($this->origin($request)));
    }

    #[Route('/orders', name: 'order_create', methods: ['POST'])]
    public function createOrder(Request $request): JsonResponse
    {
        return self::answer($this->service->createOrder(self::body($request), $this->origin($request)), 201);
    }

    #[Route('/orders/{id}', name: 'order', requirements: ['id' => self::ID], methods: ['GET'])]
    public function order(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->getOrder($id, self::header($request, 'X-Order-Token')));
    }

    /** The guest's booking token: X-Booking-Token, or ?token= in a link. */
    private static function bookingToken(Request $request): ?string
    {
        $query = $request->query->all()['token'] ?? null;

        return self::header($request, 'X-Booking-Token') ?? (is_string($query) && $query !== '' ? $query : null);
    }
}
