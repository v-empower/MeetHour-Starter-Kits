<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Controller;

use Drupal\Core\Flood\FloodInterface;
use Drupal\meethour_kit\Kit\Conference;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\KitService;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * The host endpoints of the kit API.
 *
 * Sign in with the host code (an httpOnly kit_host cookie for the web, X-Host-Code for the mobile apps; the route
 * requirement _meethour_kit_host, src/Access/HostAccessCheck.php, checks it), the dashboard overview, sessions, admit,
 * join, Observe silently, contacts, recordings, the test webhook and the Meeting settings.
 */
final class HostApiController extends KitControllerBase {

  /**
   * Drupal flood control: at most this many sign-in tries a minute from one address.
   */
  private const LOGIN_TRIES = 30;

  public function __construct(
    Kit $kit,
    private readonly KitService $service,
    private readonly Conference $conference,
    private readonly FloodInterface $flood,
  ) {
    parent::__construct($kit);
  }

  /**
   * POST /api/kit/host/login { code }: sets the kit_host cookie.
   */
  public function login(Request $request): JsonResponse {
    if (!$this->flood->isAllowed('meethour_kit.host_login', self::LOGIN_TRIES, 60)) {
      return self::answer(['error' => 'too_many', 'message' => 'Too many tries. Please wait a minute and try again.'], 429);
    }
    $this->flood->register('meethour_kit.host_login', 60);
    $code = self::body($request)['code'] ?? '';
    if (!$this->service->hostAllowed(is_scalar($code) ? (string) $code : '', NULL)) {
      throw new KitError('host_auth', 'That host code is not right.', 401);
    }
    // The cookie is httpOnly, SameSite=Lax, for 12 hours; its value is a hash of the host code, never the code itself.
    // Secure on HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
    $secure = $request->isSecure() || str_starts_with($this->kit->publicUrl(), 'https://');
    $response = self::answer(['ok' => TRUE]);
    $response->headers->setCookie(Cookie::create('kit_host', $this->service->hostCookieValue(), time() + 12 * 3600, '/', NULL, $secure, TRUE, FALSE, Cookie::SAMESITE_LAX));

    return $response;
  }

  /**
   * POST /api/kit/host/logout.
   */
  public function logout(): JsonResponse {
    $response = self::answer(['ok' => TRUE]);
    $response->headers->clearCookie('kit_host', '/', NULL, FALSE, TRUE, Cookie::SAMESITE_LAX);

    return $response;
  }

  /**
   * GET /api/kit/host/overview.
   */
  public function overview(): JsonResponse {
    return self::answer($this->service->overview());
  }

  /**
   * POST /api/kit/host/sessions.
   */
  public function createSession(Request $request): JsonResponse {
    return self::answer($this->service->createSession(self::body($request)), 201);
  }

  /**
   * POST /api/kit/host/bookings/{id}/admit.
   */
  public function admit(string $id): JsonResponse {
    return self::answer($this->service->admit($id));
  }

  /**
   * POST /api/kit/host/sessions/{id}/join.
   */
  public function join(Request $request, string $id): JsonResponse {
    return self::answer($this->service->hostJoin($id, self::body($request)['name'] ?? NULL));
  }

  /**
   * POST /api/kit/host/sessions/{id}/observe.
   */
  public function observe(Request $request, string $id): JsonResponse {
    return self::answer($this->service->hostObserve($id, self::body($request)['name'] ?? NULL));
  }

  /**
   * GET /api/kit/host/contacts.
   */
  public function contacts(): JsonResponse {
    return self::answer($this->service->hostContacts());
  }

  /**
   * GET /api/kit/host/recordings.
   */
  public function recordings(): JsonResponse {
    return self::answer($this->service->hostRecordings());
  }

  /**
   * POST /api/kit/host/webhook-test: a signed sample event to the kit's own receiver.
   */
  public function webhookTest(Request $request): JsonResponse {
    // This server's own address (the port it listens on, not the one a proxy or Docker maps), with the Host the
    // browser used, so name-based servers route it to this site.
    $port = (int) ($request->server->get('SERVER_PORT') ?: 80);
    $receiver = ($request->isSecure() ? 'https' : 'http') . '://127.0.0.1:' . $port . '/api/webhooks/meethour';

    return self::answer($this->service->webhookTest($receiver, self::header($request, 'Host')));
  }

  /**
   * GET /api/kit/host/conference: the Meeting settings and what can be chosen.
   */
  public function conference(): JsonResponse {
    $catalog = $this->kit->catalog()['conference'];

    return self::answer([
      'settings' => $this->conference->present($this->conference->settings()),
      'toolbar' => $catalog['toolbar'],
      'configOptions' => $catalog['configOptions'],
      'mode' => $this->kit->mode(),
    ]);
  }

  /**
   * POST /api/kit/host/conference.
   */
  public function saveConference(Request $request): JsonResponse {
    return self::answer(['settings' => $this->conference->present($this->conference->saveHostChoice(self::body($request)))]);
  }

  /**
   * POST /api/kit/host/conference/reset.
   */
  public function resetConference(): JsonResponse {
    return self::answer(['settings' => $this->conference->present($this->conference->resetHostChoice())]);
  }

}
