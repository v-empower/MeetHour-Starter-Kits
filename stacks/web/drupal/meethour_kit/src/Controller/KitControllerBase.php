<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Controller;

use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\meethour_kit\Kit\Kit;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * What the kit API controllers share: JSON answers (never cached), the JSON body, the kit's own address.
 *
 * Constructor arguments are the module's services, found by their class (AutowireTrait, meethour_kit.services.yml).
 */
abstract class KitControllerBase implements ContainerInjectionInterface {

  use AutowireTrait;

  public function __construct(protected readonly Kit $kit) {}

  /**
   * JSON, never cached (every kit API answer).
   */
  public static function answer(mixed $data, int $status = 200): JsonResponse {
    $response = new JsonResponse(NULL, $status, ['Cache-Control' => 'no-store']);
    $response->setEncodingOptions(JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);

    return $response->setData($data);
  }

  /**
   * The JSON body as an array; anything that is not a JSON object counts as {}.
   */
  protected static function body(Request $request): array {
    $content = $request->getContent();
    $data = json_decode($content !== '' ? $content : '{}', TRUE);

    return is_array($data) && !array_is_list($data) ? $data : [];
  }

  /**
   * A header's value, or NULL when it is missing or empty.
   */
  protected static function header(Request $request, string $name): ?string {
    $value = $request->headers->get($name);

    return $value === NULL || $value === '' ? NULL : $value;
  }

  /**
   * The setting KIT_PUBLIC_URL, else the address the request came in on.
   */
  protected function origin(Request $request): string {
    return $this->kit->publicUrl() ?: $request->getSchemeAndHttpHost();
  }

}
