<?php

declare(strict_types=1);

namespace MeetHour\StarterKit\Http;

use RuntimeException;

/** The other server could not be reached (DNS, connection refused, timeout). */
final class HttpUnreachable extends RuntimeException {}
