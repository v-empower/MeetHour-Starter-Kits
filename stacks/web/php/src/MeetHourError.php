<?php

declare(strict_types=1);

namespace App;

use App\Http\Response;
use RuntimeException;

/**
 * Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode (402
 * { error: "plan_required", plan } when the account's plan lacks the feature, Meet Hour code 1181) and 503
 * { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
 */
final class MeetHourError extends RuntimeException
{
    /** Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403). */
    public const PLAN_FEATURE_MISSING = 1181;

    public function __construct(
        string $message,
        public readonly int $status = 502,
        public readonly int|string|null $reason = null,
        public readonly mixed $body = null,
    ) {
        parent::__construct($message);
    }

    public function isPlanMissing(): bool
    {
        return is_numeric($this->reason) && (int) $this->reason === self::PLAN_FEATURE_MISSING;
    }

    public function response(): Response
    {
        $demo = Kit::mode() === 'demo';
        if (! $demo && $this->isPlanMissing()) {
            // Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
            $plan = (string) (Kit::useCase()['plan'] ?? 'developer');

            return Response::json(['error' => 'plan_required', 'plan' => $plan, 'message' => 'This needs the Meet Hour '.ucfirst($plan).' plan.'], 402);
        }

        return Response::json(['error' => $demo ? 'demo_unavailable' : 'meethour', 'message' => $this->getMessage(), 'code' => $this->reason], $demo ? 503 : 502);
    }
}
