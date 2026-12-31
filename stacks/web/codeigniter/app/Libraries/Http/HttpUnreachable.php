<?php

declare(strict_types=1);

namespace App\Libraries\Http;

use RuntimeException;

/** The other server could not be reached (DNS, connection refused, timeout). */
final class HttpUnreachable extends RuntimeException
{
}
