<?php

declare(strict_types=1);

namespace App\Controller;

use App\Kit\Conference;
use App\Kit\Kit;
use App\Kit\KitError;
use App\Kit\KitService;
use App\Kit\Store;
use App\Kit\Time;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\AsController;
use Symfony\Component\Routing\Attribute\Route;

/**
 * The host endpoints: sign in with the host code (an httpOnly kit_host cookie for the web, X-Host-Code for the mobile
 * apps; src/EventSubscriber/HostAuthSubscriber.php checks it), the dashboard overview, sessions, admit, join, Observe
 * silently, contacts, recordings, the test webhook and the Meeting settings.
 */
#[AsController]
#[Route('/api/kit/host', name: 'kit_host_')]
final class HostApiController extends ApiController
{
    public function __construct(Kit $kit, private readonly KitService $service, private readonly Conference $conference, private readonly Store $store)
    {
        parent::__construct($kit);
    }

    #[Route('/login', name: 'login', methods: ['POST'])]
    public function login(Request $request): JsonResponse
    {
        if ($this->tooManyTries($request)) {
            return self::answer(['error' => 'too_many', 'message' => 'Too many tries. Please wait a minute and try again.'], 429);
        }
        $code = self::body($request)['code'] ?? '';
        if (! $this->service->hostAllowed(is_scalar($code) ? (string) $code : '', null)) {
            throw new KitError('host_auth', 'That host code is not right.', 401);
        }
        // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on
        // HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
        $secure = $request->isSecure() || str_starts_with($this->kit->publicUrl(), 'https://');
        $res = self::answer(['ok' => true]);
        $res->headers->setCookie(Cookie::create('kit_host', $this->service->hostCookieValue(), time() + 12 * 3600, '/', null, $secure, true, false, Cookie::SAMESITE_LAX));

        return $res;
    }

    #[Route('/logout', name: 'logout', methods: ['POST'])]
    public function logout(): JsonResponse
    {
        $res = self::answer(['ok' => true]);
        $res->headers->clearCookie('kit_host', '/', null, false, true, Cookie::SAMESITE_LAX);

        return $res;
    }

    #[Route('/overview', name: 'overview', methods: ['GET'])]
    public function overview(): JsonResponse
    {
        return self::answer($this->service->overview());
    }

    #[Route('/sessions', name: 'session_create', methods: ['POST'])]
    public function createSession(Request $request): JsonResponse
    {
        return self::answer($this->service->createSession(self::body($request)), 201);
    }

    #[Route('/bookings/{id}/admit', name: 'admit', requirements: ['id' => self::ID], methods: ['POST'])]
    public function admit(string $id): JsonResponse
    {
        return self::answer($this->service->admit($id));
    }

    #[Route('/sessions/{id}/join', name: 'join', requirements: ['id' => self::ID], methods: ['POST'])]
    public function join(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->hostJoin($id, self::body($request)['name'] ?? null));
    }

    #[Route('/sessions/{id}/observe', name: 'observe', requirements: ['id' => self::ID], methods: ['POST'])]
    public function observe(Request $request, string $id): JsonResponse
    {
        return self::answer($this->service->hostObserve($id, self::body($request)['name'] ?? null));
    }

    #[Route('/contacts', name: 'contacts', methods: ['GET'])]
    public function contacts(): JsonResponse
    {
        return self::answer($this->service->hostContacts());
    }

    #[Route('/recordings', name: 'recordings', methods: ['GET'])]
    public function recordings(): JsonResponse
    {
        return self::answer($this->service->hostRecordings());
    }

    #[Route('/webhook-test', name: 'webhook_test', methods: ['POST'])]
    public function webhookTest(Request $request): JsonResponse
    {
        // This server's own address (the port it listens on, not the one a proxy or Docker maps), with the Host the
        // browser used, so name-based servers route it to this app.
        $port = (int) ($request->server->get('SERVER_PORT') ?: 80);
        $receiver = ($request->isSecure() ? 'https' : 'http').'://127.0.0.1:'.$port.'/api/webhooks/meethour';

        return self::answer($this->service->webhookTest($receiver, self::header($request, 'Host')));
    }

    #[Route('/conference', name: 'conference', methods: ['GET'])]
    public function conference(): JsonResponse
    {
        $catalog = $this->kit->catalog()['conference'];

        return self::answer(['settings' => $this->conference->present($this->conference->settings()), 'toolbar' => $catalog['toolbar'],
            'configOptions' => $catalog['configOptions'], 'mode' => $this->kit->mode()]);
    }

    #[Route('/conference', name: 'conference_save', methods: ['POST'])]
    public function saveConference(Request $request): JsonResponse
    {
        return self::answer(['settings' => $this->conference->present($this->conference->saveHostChoice(self::body($request)))]);
    }

    #[Route('/conference/reset', name: 'conference_reset', methods: ['POST'])]
    public function resetConference(): JsonResponse
    {
        return self::answer(['settings' => $this->conference->present($this->conference->resetHostChoice())]);
    }

    /** At most 30 sign-in tries a minute from one address. */
    private function tooManyTries(Request $request): bool
    {
        $minute = intdiv(Time::nowMs(), 60_000);
        $key = 'login-tries:'.hash('sha256', (string) $request->getClientIp()).':'.$minute;

        return $this->store->transaction(function () use ($key, $minute) {
            $this->store->run("DELETE FROM settings WHERE key LIKE 'login-tries:%' AND key NOT LIKE ?", ['%:'.$minute]);
            $tries = (int) $this->store->setting($key, 0) + 1;
            $this->store->putSetting($key, $tries);

            return $tries > 30;
        });
    }
}
