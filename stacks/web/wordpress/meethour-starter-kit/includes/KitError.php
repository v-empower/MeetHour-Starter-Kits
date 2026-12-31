<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

use MeetHour\StarterKit\Http\Response;
use RuntimeException;

/**
 * A kit API answer that is not a success: HTTP status plus { error: "<code>", message: "<human text>" } and, for some
 * codes, more fields (too_early: startsAt).
 */
final class KitError extends RuntimeException {

	public function __construct(
		public readonly string $errorCode,
		string $message,
		public readonly int $status = 400,
		public readonly array $extra = [],
	) {
		parent::__construct( $message );
	}

	public function response(): Response {
		return Response::json(
			[
				'error'   => $this->errorCode,
				'message' => $this->getMessage(),
				...$this->extra,
			],
			$this->status
		);
	}
}
