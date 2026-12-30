<?php

namespace App\Exceptions;

use App\Support\Kit;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode and
 * 503 { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
 */
class MeetHourError extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly int $status = 502,
        public readonly int|string|null $reason = null,
        public readonly mixed $body = null,
    ) {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        $demo = Kit::mode() === 'demo';

        return response()->json(
            ['error' => $demo ? 'demo_unavailable' : 'meethour', 'message' => $this->getMessage(), 'code' => $this->reason],
            $demo ? 503 : 502,
            ['Cache-Control' => 'no-store'],
        );
    }

    /** One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit. */
    public function report(): void
    {
        Log::warning('Meet Hour: '.$this->getMessage(), ['status' => $this->status, 'code' => $this->reason]);
    }
}
