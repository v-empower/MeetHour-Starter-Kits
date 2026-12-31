<?php

declare(strict_types=1);

namespace App\Kit;

use RuntimeException;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and, for some
 * codes, more fields (too_early: startsAt). src/EventSubscriber/KitExceptionSubscriber.php turns it into the answer.
 */
final class KitError extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    /** @return array<string, mixed> the JSON body */
    public function body(): array
    {
        return ['error' => $this->errorCode, 'message' => $this->getMessage(), ...$this->extra];
    }
}
