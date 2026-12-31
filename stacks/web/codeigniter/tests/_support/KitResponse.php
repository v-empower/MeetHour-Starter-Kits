<?php

declare(strict_types=1);

namespace Tests\Support;

use CodeIgniter\Cookie\Cookie;
use CodeIgniter\HTTP\ResponseInterface;
use CodeIgniter\Test\TestResponse;
use PHPUnit\Framework\Assert;

/** An answer of the app in a test (CodeIgniter's TestResponse), with JSON helpers for the kit API. */
final class KitResponse
{
    public function __construct(public readonly TestResponse $test)
    {
    }

    public function response(): ResponseInterface
    {
        return $this->test->response();
    }

    public function status(): int
    {
        return $this->response()->getStatusCode();
    }

    public function body(): string
    {
        return (string) $this->response()->getBody();
    }

    /** The JSON answer, or a value in it by dot path ("waiting.0.booking.id"). */
    public function json(?string $path = null): mixed
    {
        $value = json_decode($this->body(), true);
        foreach ($path === null ? [] : explode('.', $path) as $key) {
            if (! is_array($value) || ! array_key_exists($key, $value)) {
                return null;
            }
            $value = $value[$key];
        }

        return $value;
    }

    public function has(string $path): bool
    {
        $value = json_decode($this->body(), true);
        foreach (explode('.', $path) as $key) {
            if (! is_array($value) || ! array_key_exists($key, $value)) {
                return false;
            }
            $value = $value[$key];
        }

        return true;
    }

    public function assertStatus(int $status): self
    {
        Assert::assertSame($status, $this->status(), 'Body: ' . mb_substr($this->body(), 0, 600));

        return $this;
    }

    public function assertOk(): self
    {
        return $this->assertStatus(200);
    }

    /** The JSON answer has these values (a subset). */
    public function assertJson(array $subset): self
    {
        $json = $this->json();
        foreach ($subset as $key => $value) {
            Assert::assertSame($value, $json[$key] ?? null, "JSON {$key}; body: " . mb_substr($this->body(), 0, 400));
        }

        return $this;
    }

    public function assertExactJson(array $expected): self
    {
        Assert::assertSame($expected, $this->json());

        return $this;
    }

    public function assertPath(string $path, mixed $value): self
    {
        Assert::assertSame($value, $this->json($path), "JSON {$path}");

        return $this;
    }

    public function assertSee(string $text): self
    {
        Assert::assertStringContainsString($text, $this->body());

        return $this;
    }

    public function assertDontSee(string $text): self
    {
        Assert::assertStringNotContainsString($text, $this->body());

        return $this;
    }

    public function header(string $name): ?string
    {
        $line = $this->response()->getHeaderLine($name);

        return $line === '' ? null : $line;
    }

    /** A cookie the answer sets, or null. */
    public function cookie(string $name): ?Cookie
    {
        $response = $this->response();

        return $response->hasCookie($name) ? $response->getCookie($name) : null;
    }
}
