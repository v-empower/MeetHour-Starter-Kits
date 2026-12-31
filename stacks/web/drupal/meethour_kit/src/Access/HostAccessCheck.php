<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Access;

use Drupal\Core\Access\AccessResult;
use Drupal\Core\Access\AccessResultInterface;
use Drupal\Core\Routing\Access\AccessInterface;
use Drupal\meethour_kit\Kit\KitService;
use Symfony\Component\HttpFoundation\Request;

/**
 * The route requirement _meethour_kit_host: the host code is needed first.
 *
 * The kit_host cookie (web, set by POST /api/kit/host/login) or X-Host-Code (mobile). Denied requests answer
 * 401 { error: "host_auth" } (src/EventSubscriber/KitExceptionSubscriber.php). This is the kit's own host sign-in,
 * separate from Drupal user accounts.
 */
final class HostAccessCheck implements AccessInterface {

  public function __construct(private readonly KitService $service) {}

  /**
   * Allowed with the right host code or cookie; never cached.
   */
  public function access(Request $request): AccessResultInterface {
    return AccessResult::allowedIf(self::signedIn($this->service, $request))->setCacheMaxAge(0);
  }

  /**
   * Whether the request carries the host code (X-Host-Code) or the kit_host cookie.
   */
  public static function signedIn(KitService $service, Request $request): bool {
    $code = $request->headers->get('X-Host-Code');
    $cookie = $request->cookies->get('kit_host');

    return $service->hostAllowed($code === '' ? NULL : $code, is_string($cookie) && $cookie !== '' ? $cookie : NULL);
  }

}
