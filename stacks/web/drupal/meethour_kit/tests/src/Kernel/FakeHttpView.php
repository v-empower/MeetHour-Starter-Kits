<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

/**
 * The $this->http of the tests: FakeHttp's routes and record (on, last, lastRequest, count, sent).
 */
final class FakeHttpView {

  /**
   * Answer requests to URLs matching $pattern.
   */
  public function on(string $pattern, mixed $answer): self {
    FakeHttp::on($pattern, $answer);

    return $this;
  }

  /**
   * The JSON body of the last request whose URL contains $part, or NULL.
   */
  public function last(string $part): ?array {
    return FakeHttp::last($part);
  }

  /**
   * The last request whose URL contains $part (and has this method).
   */
  public function lastRequest(string $part, ?string $method = NULL): ?array {
    return FakeHttp::lastRequest($part, $method);
  }

  /**
   * How many requests went to URLs containing $part.
   */
  public function count(string $part): int {
    return FakeHttp::count($part);
  }

  /**
   * Every request sent so far.
   *
   * @return list<array{method: string, url: string, headers: array<string, string>, body: ?string}>
   *   The requests.
   */
  public function sent(): array {
    return FakeHttp::$sent;
  }

}
