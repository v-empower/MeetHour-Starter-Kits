<?php

declare(strict_types=1);

namespace App\Libraries\Http;

/** An answer from another server: status and body. */
final class HttpResponse
{
    public function __construct(public readonly int $status, public readonly string $body)
    {
    }

    public function ok(): bool
    {
        return $this->status >= 200 && $this->status < 300;
    }

    /** The body as a JSON object or list, or null when it is not JSON. */
    public function json(): ?array
    {
        $json = json_decode($this->body, true);

        return is_array($json) ? $json : null;
    }
}
