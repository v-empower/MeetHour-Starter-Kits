<?php

declare(strict_types=1);

namespace App\Tests;

/** $this->http in the tests: FakeHttp's routes and record (on, last, lastRequest, count, sent). */
final class FakeHttpView
{
    public function on(string $pattern, mixed $answer): self
    {
        FakeHttp::on($pattern, $answer);

        return $this;
    }

    public function last(string $part): ?array
    {
        return FakeHttp::last($part);
    }

    public function lastRequest(string $part, ?string $method = null): ?array
    {
        return FakeHttp::lastRequest($part, $method);
    }

    public function count(string $part): int
    {
        return FakeHttp::count($part);
    }

    /** @return list<array{method: string, url: string, headers: array<string, string>, body: ?string}> */
    public function sent(): array
    {
        return FakeHttp::$sent;
    }
}
