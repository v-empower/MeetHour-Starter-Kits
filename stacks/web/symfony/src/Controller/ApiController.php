<?php

declare(strict_types=1);

namespace App\Controller;

use App\Kit\Kit;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/** What the kit API controllers share: JSON answers (never cached), the JSON body, the kit's own address. */
abstract class ApiController
{
    /** An id in a path: what KitService::id() makes (letters, digits, "_" and "-"). */
    public const ID = '[A-Za-z0-9_-]+';

    public function __construct(protected readonly Kit $kit) {}

    /** JSON, never cached (every kit API answer). */
    public static function answer(mixed $data, int $status = 200): JsonResponse
    {
        $res = new JsonResponse(null, $status, ['Cache-Control' => 'no-store']);
        $res->setEncodingOptions(JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);

        return $res->setData($data);
    }

    /** The JSON body as an array; anything that is not a JSON object counts as {}. */
    protected static function body(Request $request): array
    {
        $content = $request->getContent();
        $data = json_decode($content !== '' ? $content : '{}', true);

        return is_array($data) && ! array_is_list($data) ? $data : [];
    }

    /** A header's value, or null when it is missing or empty. */
    protected static function header(Request $request, string $name): ?string
    {
        $value = $request->headers->get($name);

        return $value === null || $value === '' ? null : $value;
    }

    /** KIT_PUBLIC_URL, else the address the request came in on. */
    protected function origin(Request $request): string
    {
        return $this->kit->publicUrl() ?: $request->getSchemeAndHttpHost();
    }
}
