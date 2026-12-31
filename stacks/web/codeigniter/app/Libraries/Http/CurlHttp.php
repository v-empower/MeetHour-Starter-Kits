<?php

declare(strict_types=1);

namespace App\Libraries\Http;

use CodeIgniter\HTTP\Exceptions\HTTPException;
use Config\Services;

/**
 * HTTP with CodeIgniter's CURLRequest (PHP's curl extension). A new client per request, so no headers or body carry
 * over; HTTP error statuses are answers (the callers read Meet Hour's and Stripe's error bodies), not exceptions.
 */
final class CurlHttp implements HttpClient
{
    public function send(string $method, string $url, array $headers = [], ?string $body = null, array $options = []): HttpResponse
    {
        $client = Services::curlrequest([
            'connect_timeout' => $options['connectTimeout'] ?? 8,
            'timeout'         => $options['timeout'] ?? 20,
            'verify'          => $options['verify'] ?? true,
            'http_errors'     => false,
            'allow_redirects' => false,
        ], null, null, false);

        $request = ['headers' => $headers];
        if ($body !== null) {
            $request['body'] = $body;
        }

        try {
            $response = $client->request(strtoupper($method), $url, $request);
        } catch (HTTPException $e) {
            // curl could not connect, resolve the name or finish in time.
            throw new HttpUnreachable($e->getMessage() !== '' ? $e->getMessage() : 'The server could not be reached.', 0, $e);
        }

        return new HttpResponse($response->getStatusCode(), (string) $response->getBody());
    }
}
