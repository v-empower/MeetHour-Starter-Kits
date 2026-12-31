<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Libraries\Http\HttpClient;
use App\Libraries\Http\HttpResponse;
use RuntimeException;

/**
 * Outgoing HTTP in the tests: every request is recorded and answered by the first matching route ("*" is a
 * wildcard; a route matches the end of the URL, so "api.meethour.io/oauth/token" matches the https URL). A request no
 * route answers fails the test: nothing is ever sent to Meet Hour or Stripe.
 */
final class FakeHttp implements HttpClient
{
    /** @var list<array{method: string, url: string, headers: array<string, string>, body: ?string}> */
    public array $sent = [];

    /** @var array<string, mixed> pattern → array (200 JSON), HttpResponse, or fn (array $request): array|HttpResponse */
    private array $routes = [];

    /** Answer requests to URLs matching $pattern. Later calls for the same pattern replace the answer. */
    public function on(string $pattern, mixed $answer): self
    {
        $this->routes[$pattern] = $answer;

        return $this;
    }

    public static function json(mixed $data, int $status = 200): HttpResponse
    {
        return new HttpResponse($status, is_string($data) ? $data : (string) json_encode($data));
    }

    public function send(string $method, string $url, array $headers = [], ?string $body = null, array $options = []): HttpResponse
    {
        $request = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $body];
        $this->sent[] = $request;
        foreach ($this->routes as $pattern => $answer) {
            $regex = '#' . str_replace('\*', '.*', preg_quote($pattern, '#')) . '$#';
            if (preg_match($regex, $url)) {
                $answer = is_callable($answer) && ! is_array($answer) ? $answer($request) : $answer;

                return $answer instanceof HttpResponse ? $answer : self::json($answer);
            }
        }
        throw new RuntimeException("Unexpected HTTP request in a test: $method $url");
    }

    /** The JSON body of the last request whose URL contains $part, or null. */
    public function last(string $part): ?array
    {
        $found = null;
        foreach ($this->sent as $r) {
            if (str_contains($r['url'], $part)) {
                $found = json_decode((string) $r['body'], true);
            }
        }

        return $found;
    }

    /** The last request whose URL contains $part (and has this method). */
    public function lastRequest(string $part, ?string $method = null): ?array
    {
        $found = null;
        foreach ($this->sent as $r) {
            if (str_contains($r['url'], $part) && ($method === null || $r['method'] === $method)) {
                $found = $r;
            }
        }

        return $found;
    }

    public function count(string $part): int
    {
        return count(array_filter($this->sent, fn ($r) => str_contains($r['url'], $part)));
    }
}
