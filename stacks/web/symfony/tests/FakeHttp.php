<?php

declare(strict_types=1);

namespace App\Tests;

use RuntimeException;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Contracts\HttpClient\ResponseInterface;

/**
 * Outgoing HTTP in the tests (framework.http_client.mock_response_factory in config/packages/framework.yaml): every
 * request is recorded and answered by the first matching route ("*" is a wildcard; a route matches the end of the URL,
 * so "api.meethour.io/oauth/token" matches the https URL). A request no route answers fails the test: nothing is ever
 * sent to Meet Hour or Stripe. The routes and the record are static, so they outlive the kernel's reboots.
 */
final class FakeHttp
{
    /** @var list<array{method: string, url: string, headers: array<string, string>, body: ?string}> */
    public static array $sent = [];

    /** @var array<string, mixed> pattern → array (200 JSON), MockResponse, or fn (array $request): array|MockResponse */
    private static array $routes = [];

    public static function reset(): void
    {
        self::$sent = [];
        self::$routes = [];
    }

    /** Answer requests to URLs matching $pattern. Later calls for the same pattern replace the answer. */
    public static function on(string $pattern, mixed $answer): void
    {
        self::$routes[$pattern] = $answer;
    }

    public static function json(mixed $data, int $status = 200): MockResponse
    {
        return new MockResponse(is_string($data) ? $data : (string) json_encode($data), ['http_code' => $status]);
    }

    /** No connection (refused, timed out): the client throws a TransportException. */
    public static function unreachable(): MockResponse
    {
        return new MockResponse('', ['error' => 'Connection refused']);
    }

    public function __invoke(string $method, string $url, array $options): ResponseInterface
    {
        $headers = [];
        foreach ($options['normalized_headers'] ?? [] as $lines) {
            foreach ($lines as $line) {
                [$name, $value] = explode(': ', $line, 2) + [1 => ''];
                $headers[$name] = $value;
            }
        }
        $body = $options['body'] ?? null;
        $request = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => is_string($body) && $body !== '' ? $body : null];
        self::$sent[] = $request;
        foreach (self::$routes as $pattern => $answer) {
            $regex = '#'.str_replace('\*', '.*', preg_quote($pattern, '#')).'$#';
            if (preg_match($regex, $url)) {
                $answer = is_callable($answer) && ! is_array($answer) ? $answer($request) : $answer;

                return $answer instanceof MockResponse ? $answer : self::json($answer);
            }
        }
        throw new RuntimeException("Unexpected HTTP request in a test: $method $url");
    }

    /** The JSON body of the last request whose URL contains $part, or null. */
    public static function last(string $part): ?array
    {
        $found = null;
        foreach (self::$sent as $r) {
            if (str_contains($r['url'], $part)) {
                $found = json_decode((string) $r['body'], true);
            }
        }

        return $found;
    }

    /** The last request whose URL contains $part (and has this method). */
    public static function lastRequest(string $part, ?string $method = null): ?array
    {
        $found = null;
        foreach (self::$sent as $r) {
            if (str_contains($r['url'], $part) && ($method === null || $r['method'] === $method)) {
                $found = $r;
            }
        }

        return $found;
    }

    public static function count(string $part): int
    {
        return count(array_filter(self::$sent, fn ($r) => str_contains($r['url'], $part)));
    }
}
