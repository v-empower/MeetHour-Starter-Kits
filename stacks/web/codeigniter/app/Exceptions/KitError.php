<?php

declare(strict_types=1);

namespace App\Exceptions;

use App\Libraries\Json;
use CodeIgniter\HTTP\ResponsableInterface;
use CodeIgniter\HTTP\ResponseInterface;
use RuntimeException;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and, for some
 * codes, more fields (too_early: startsAt). CodeIgniter answers a thrown KitError with getResponse().
 */
final class KitError extends RuntimeException implements ResponsableInterface
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public function getResponse(): ResponseInterface
    {
        return Json::error($this->errorCode, $this->getMessage(), $this->status, $this->extra);
    }
}
