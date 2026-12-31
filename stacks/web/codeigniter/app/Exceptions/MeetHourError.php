<?php

declare(strict_types=1);

namespace App\Exceptions;

use App\Libraries\Json;
use App\Libraries\Kit;
use CodeIgniter\HTTP\ResponsableInterface;
use CodeIgniter\HTTP\ResponseInterface;
use RuntimeException;

/**
 * Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode (402
 * { error: "plan_required", plan } when the account's plan lacks the feature, Meet Hour code 1181) and 503
 * { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
 */
final class MeetHourError extends RuntimeException implements ResponsableInterface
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

    public function getResponse(): ResponseInterface
    {
        // One line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        log_message('warning', 'Meet Hour: ' . $this->getMessage() . ' (HTTP ' . $this->status . ($this->reason !== null ? ', code ' . $this->reason : '') . ')');

        $demo = Kit::mode() === 'demo';
        if (! $demo && $this->isPlanMissing()) {
            // Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
            $plan = (string) (Kit::useCase()['plan'] ?? 'developer');

            return Json::response(['error' => 'plan_required', 'plan' => $plan, 'message' => 'This needs the Meet Hour ' . ucfirst($plan) . ' plan.'], 402);
        }

        return Json::error($demo ? 'demo_unavailable' : 'meethour', $this->getMessage(), $demo ? 503 : 502, ['code' => $this->reason]);
    }
}
