<?php

namespace App\Http\Controllers;

use App\Exceptions\KitError;
use App\Support\Conference;
use App\Support\Kit;
use App\Support\KitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The kit API (contract/kit-api.md). Every answer is JSON and never cached; the logic is in App\Support\KitService.
 */
class KitApiController
{
    public function __construct(private readonly KitService $kit) {}

    // ---- Public ----------------------------------------------------------------------------------------------------

    public function health(): JsonResponse
    {
        return $this->json(['ok' => true, 'mode' => Kit::mode(), 'theme' => Kit::theme()['key'], 'useCase' => Kit::useCase()['key'], 'version' => Kit::catalog()['version']]);
    }

    public function config(Request $request): JsonResponse
    {
        $theme = Kit::theme();
        $photo = (string) ($theme['photo'] ?? '');
        $photoUrl = preg_match('#^https?://#', $photo) ? $photo : $this->origin($request).'/'.ltrim($photo, '/');

        return $this->json([
            'mode' => Kit::mode(),
            'appName' => Kit::appName(),
            'theme' => [...$theme, 'photoUrl' => $photoUrl],
            'useCase' => Kit::useCase(),
            // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
            'brand' => $theme['key'] === 'my-brand' ? ['name' => $theme['name'], 'logo' => $theme['logo'] ?? null, 'colors' => $theme['colors']] : null,
            'conference' => ['domain' => Kit::domain()],
            'hostCodeHint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'timezone' => Kit::timezone(),
            // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
            'payments' => Kit::payments(),
        ]);
    }

    public function slots(Request $request): JsonResponse
    {
        return $this->json($this->kit->slots((string) $request->query('date', '')));
    }

    public function sessions(): JsonResponse
    {
        return $this->json($this->kit->sessions());
    }

    public function createBooking(Request $request): JsonResponse
    {
        return $this->json($this->kit->createBooking($this->body($request)), 201);
    }

    public function booking(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->getBooking($id, $this->bookingToken($request)));
    }

    public function checkin(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->checkin($id, $this->bookingToken($request)));
    }

    public function join(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->join($id, $this->bookingToken($request)));
    }

    public function pay(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->pay($id, $this->bookingToken($request), $this->body($request)['returnUrl'] ?? null, $this->origin($request)));
    }

    public function products(Request $request): JsonResponse
    {
        return $this->json($this->kit->products($this->origin($request)));
    }

    public function createOrder(Request $request): JsonResponse
    {
        return $this->json($this->kit->createOrder($this->body($request), $this->origin($request)), 201);
    }

    public function order(Request $request, string $id): JsonResponse
    {
        $token = $request->header('X-Order-Token');

        return $this->json($this->kit->getOrder($id, is_string($token) && $token !== '' ? $token : null));
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    public function hostLogin(Request $request): JsonResponse
    {
        $code = $this->body($request)['code'] ?? '';
        if (! KitService::hostAllowed(is_scalar($code) ? (string) $code : '', null)) {
            throw new KitError('host_auth', 'That host code is not right.', 401);
        }

        // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on
        // HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
        $secure = $request->isSecure() || str_starts_with(Kit::publicUrl(), 'https://');

        return $this->json(['ok' => true])->withCookie(cookie('kit_host', KitService::hostCookieValue(), 60 * 12, '/', null, $secure, true, false, 'lax'));
    }

    public function hostLogout(): JsonResponse
    {
        return $this->json(['ok' => true])->withCookie(cookie()->forget('kit_host', '/'));
    }

    public function overview(): JsonResponse
    {
        return $this->json($this->kit->overview());
    }

    public function createSession(Request $request): JsonResponse
    {
        return $this->json($this->kit->createSession($this->body($request)), 201);
    }

    public function admit(string $id): JsonResponse
    {
        return $this->json($this->kit->admit($id));
    }

    public function hostJoin(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->hostJoin($id, $this->body($request)['name'] ?? null));
    }

    public function hostObserve(Request $request, string $id): JsonResponse
    {
        return $this->json($this->kit->hostObserve($id, $this->body($request)['name'] ?? null));
    }

    public function contacts(): JsonResponse
    {
        return $this->json($this->kit->hostContacts());
    }

    public function recordings(): JsonResponse
    {
        return $this->json($this->kit->hostRecordings());
    }

    public function webhookTest(Request $request): JsonResponse
    {
        // This server's own address (the port it listens on, not the one a proxy or Docker maps), with the Host the
        // browser used, so name-based servers route it to this app.
        $port = (int) $request->server('SERVER_PORT', $request->getPort());
        $receiver = $request->getScheme().'://127.0.0.1:'.$port.'/api/webhooks/meethour';

        return $this->json($this->kit->webhookTest($receiver, $request->getHttpHost()));
    }

    public function conference(): JsonResponse
    {
        $catalog = Kit::catalog()['conference'];

        return $this->json(['settings' => Conference::present(Conference::settings()), 'toolbar' => $catalog['toolbar'], 'configOptions' => $catalog['configOptions'], 'mode' => Kit::mode()]);
    }

    public function saveConference(Request $request): JsonResponse
    {
        return $this->json(['settings' => Conference::present(Conference::saveHostChoice($this->body($request)))]);
    }

    public function resetConference(): JsonResponse
    {
        return $this->json(['settings' => Conference::present(Conference::resetHostChoice())]);
    }

    public function notFound(): JsonResponse
    {
        return $this->json(['error' => 'not_found', 'message' => 'No such kit API route.'], 404);
    }

    // ---- Helpers ---------------------------------------------------------------------------------------------------

    private function json(mixed $data, int $status = 200): JsonResponse
    {
        return response()->json($data, $status, ['Cache-Control' => 'no-store'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /** The JSON body as an array; anything that is not a JSON object counts as {}. */
    private function body(Request $request): array
    {
        $data = json_decode($request->getContent() ?: '{}', true);

        return is_array($data) && ! array_is_list($data) ? $data : [];
    }

    private function bookingToken(Request $request): ?string
    {
        $token = $request->header('X-Booking-Token') ?? $request->query('token');

        return is_string($token) && $token !== '' ? $token : null;
    }

    private function origin(Request $request): string
    {
        return Kit::publicUrl() ?: $request->getSchemeAndHttpHost();
    }
}
