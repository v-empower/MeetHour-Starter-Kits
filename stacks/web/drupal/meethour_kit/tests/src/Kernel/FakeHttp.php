<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\RequestInterface;

/**
 * Outgoing HTTP in the tests: the http_client service is a Guzzle client whose handler is this class.
 *
 * Every request is recorded and answered by the first matching route ("*" is a wildcard; a route matches the end of
 * the URL, so "api.meethour.io/oauth/token" matches the https URL). A request no route answers fails the test:
 * nothing is ever sent to Meet Hour or Stripe. The routes and the record are static, so they outlive container
 * rebuilds.
 */
final class FakeHttp {

  /**
   * An answer meaning "no connection" (refused, timed out): Guzzle throws a ConnectException.
   */
  public const UNREACHABLE = '__unreachable__';

  /**
   * The requests sent so far.
   *
   * @var list<array{method: string, url: string, headers: array<string, string>, body: ?string}>
   */
  public static array $sent = [];

  /**
   * Answers by URL pattern: an array (200 JSON), a Response, UNREACHABLE, or fn (array $request).
   *
   * @var array<string, mixed>
   */
  private static array $routes = [];

  /**
   * The http_client service in the tests (KitKernelTestBase::register()).
   */
  public static function client(): Client {
    return new Client(['handler' => HandlerStack::create(new self())]);
  }

  /**
   * Forget the routes and the record.
   */
  public static function reset(): void {
    self::$sent = [];
    self::$routes = [];
  }

  /**
   * Answer requests to URLs matching $pattern. Later calls for the same pattern replace the answer.
   */
  public static function on(string $pattern, mixed $answer): void {
    self::$routes[$pattern] = $answer;
  }

  /**
   * A JSON (or raw text) answer with a status.
   */
  public static function json(mixed $data, int $status = 200): Response {
    return new Response($status, ['Content-Type' => 'application/json'], is_string($data) ? $data : (string) json_encode($data));
  }

  /**
   * No connection: the client throws a ConnectException.
   */
  public static function unreachable(): string {
    return self::UNREACHABLE;
  }

  /**
   * The Guzzle handler.
   */
  public function __invoke(RequestInterface $request, array $options): PromiseInterface {
    $headers = [];
    foreach ($request->getHeaders() as $name => $values) {
      $headers[$name] = implode(', ', $values);
    }
    $body = (string) $request->getBody();
    $record = ['method' => $request->getMethod(), 'url' => (string) $request->getUri(), 'headers' => $headers, 'body' => $body !== '' ? $body : NULL];
    self::$sent[] = $record;
    foreach (self::$routes as $pattern => $answer) {
      $regex = '#' . str_replace('\*', '.*', preg_quote($pattern, '#')) . '$#';
      if (preg_match($regex, $record['url'])) {
        $answer = is_callable($answer) && !is_array($answer) && !is_string($answer) ? $answer($record) : $answer;
        if ($answer === self::UNREACHABLE) {
          return Create::rejectionFor(new ConnectException('Connection refused', $request));
        }

        return Create::promiseFor($answer instanceof Response ? $answer : self::json($answer));
      }
    }
    throw new \RuntimeException("Unexpected HTTP request in a test: {$record['method']} {$record['url']}");
  }

  /**
   * The JSON body of the last request whose URL contains $part, or NULL.
   */
  public static function last(string $part): ?array {
    $found = NULL;
    foreach (self::$sent as $r) {
      if (str_contains($r['url'], $part)) {
        $found = json_decode((string) $r['body'], TRUE);
      }
    }

    return $found;
  }

  /**
   * The last request whose URL contains $part (and has this method).
   */
  public static function lastRequest(string $part, ?string $method = NULL): ?array {
    $found = NULL;
    foreach (self::$sent as $r) {
      if (str_contains($r['url'], $part) && ($method === NULL || $r['method'] === $method)) {
        $found = $r;
      }
    }

    return $found;
  }

  /**
   * How many requests went to URLs containing $part.
   */
  public static function count(string $part): int {
    return count(array_filter(self::$sent, fn ($r) => str_contains($r['url'], $part)));
  }

}
