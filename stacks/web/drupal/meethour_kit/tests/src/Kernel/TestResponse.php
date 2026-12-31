<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use PHPUnit\Framework\Assert;
use Symfony\Component\HttpFoundation\Response;

/**
 * An answer of the site in a test, with a few assertions.
 */
final class TestResponse {

  public function __construct(public readonly Response $response) {}

  /**
   * The HTTP status.
   */
  public function status(): int {
    return $this->response->getStatusCode();
  }

  /**
   * The body.
   */
  public function body(): string {
    return (string) $this->response->getContent();
  }

  /**
   * The JSON answer, or a value in it by dot path ("waiting.0.booking.id").
   */
  public function json(?string $path = NULL): mixed {
    $value = json_decode($this->body(), TRUE);
    foreach ($path === NULL ? [] : explode('.', $path) as $key) {
      if (!is_array($value) || !array_key_exists($key, $value)) {
        return NULL;
      }
      $value = $value[$key];
    }

    return $value;
  }

  /**
   * Whether the JSON answer has a value at the dot path.
   */
  public function has(string $path): bool {
    $value = json_decode($this->body(), TRUE);
    foreach (explode('.', $path) as $key) {
      if (!is_array($value) || !array_key_exists($key, $value)) {
        return FALSE;
      }
      $value = $value[$key];
    }

    return TRUE;
  }

  /**
   * The status is $status.
   */
  public function assertStatus(int $status): self {
    Assert::assertSame($status, $this->status(), 'Body: ' . mb_substr($this->body(), 0, 600));

    return $this;
  }

  /**
   * The status is 200.
   */
  public function assertOk(): self {
    return $this->assertStatus(200);
  }

  /**
   * The JSON answer has these values (a subset).
   */
  public function assertJson(array $subset): self {
    $json = $this->json();
    foreach ($subset as $key => $value) {
      Assert::assertSame($value, $json[$key] ?? NULL, "JSON $key; body: " . mb_substr($this->body(), 0, 400));
    }

    return $this;
  }

  /**
   * The JSON answer is exactly this.
   */
  public function assertExactJson(array $expected): self {
    Assert::assertSame($expected, $this->json());

    return $this;
  }

  /**
   * The JSON value at the dot path is this.
   */
  public function assertPath(string $path, mixed $value): self {
    Assert::assertSame($value, $this->json($path), "JSON $path");

    return $this;
  }

  /**
   * The body contains the text.
   */
  public function assertSee(string $text): self {
    Assert::assertStringContainsString($text, $this->body());

    return $this;
  }

  /**
   * The body does not contain the text.
   */
  public function assertDontSee(string $text): self {
    Assert::assertStringNotContainsString($text, $this->body());

    return $this;
  }

  /**
   * A header's value, or NULL.
   */
  public function header(string $name): ?string {
    return $this->response->headers->get($name);
  }

  /**
   * The Set-Cookie line for this cookie, or NULL.
   */
  public function cookie(string $name): ?string {
    foreach ($this->response->headers->getCookies() as $cookie) {
      /** @var \Symfony\Component\HttpFoundation\Cookie $cookie */
      if ($cookie->getName() === $name) {
        return (string) $cookie;
      }
    }

    return NULL;
  }

}
