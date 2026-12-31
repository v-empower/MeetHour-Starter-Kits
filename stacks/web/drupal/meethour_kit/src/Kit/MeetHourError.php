<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

/**
 * Meet Hour refused or could not be reached.
 *
 * The kit API answers 502 { error: "meethour" } in live mode (402 { error: "plan_required", plan } when the account's
 * plan lacks the feature, Meet Hour code 1181) and 503 { error: "demo_unavailable" } in demo mode (the pages then
 * explain how to use your own account).
 */
final class MeetHourError extends \RuntimeException {

  /**
   * Meet Hour's code for "your plan does not include this feature" (HTTP 403).
   */
  public const PLAN_FEATURE_MISSING = 1181;

  public function __construct(
    string $message,
    public readonly int $status = 502,
    public readonly int|string|null $reason = NULL,
    public readonly mixed $body = NULL,
  ) {
    parent::__construct($message);
  }

  /**
   * Whether Meet Hour said the account's plan lacks the feature.
   */
  public function isPlanMissing(): bool {
    return is_numeric($this->reason) && (int) $this->reason === self::PLAN_FEATURE_MISSING;
  }

  /**
   * The kit API answer: [status, body]. $plan is the use case's Meet Hour plan (contract › Plans).
   *
   * @return array{0: int, 1: array<string, mixed>}
   *   The HTTP status and the JSON body.
   */
  public function answer(string $mode, string $plan): array {
    if ($mode !== 'demo' && $this->isPlanMissing()) {
      return [402, ['error' => 'plan_required', 'plan' => $plan, 'message' => 'This needs the Meet Hour ' . ucfirst($plan) . ' plan.']];
    }
    $demo = $mode === 'demo';

    return [$demo ? 503 : 502, ['error' => $demo ? 'demo_unavailable' : 'meethour', 'message' => $this->getMessage(), 'code' => $this->reason]];
  }

}
