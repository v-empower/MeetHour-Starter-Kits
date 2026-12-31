<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and,
 * for some codes, more fields (too_early: startsAt).
 */
class KitError extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json(['error' => $this->errorCode, 'message' => $this->getMessage(), ...$this->extra], $this->status, ['Cache-Control' => 'no-store']);
    }
}
