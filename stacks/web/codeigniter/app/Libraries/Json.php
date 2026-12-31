<?php

declare(strict_types=1);

namespace App\Libraries;

use CodeIgniter\HTTP\ResponseInterface;

/** Every kit API answer: JSON (field names as in contract/kit-api.md), never cached. */
final class Json
{
    public static function response(mixed $data, int $status = 200): ResponseInterface
    {
        return service('response')
            ->setStatusCode($status)
            ->setContentType('application/json')
            ->removeHeader('Cache-Control') // CodeIgniter's default is "no-store, max-age=0, no-cache"
            ->setHeader('Cache-Control', 'no-store')
            ->setBody(json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR));
    }

    /** { error: "<code>", message: "<human text>" } plus more fields for some codes. */
    public static function error(string $code, string $message, int $status, array $extra = []): ResponseInterface
    {
        return self::response(['error' => $code, 'message' => $message, ...$extra], $status);
    }
}
