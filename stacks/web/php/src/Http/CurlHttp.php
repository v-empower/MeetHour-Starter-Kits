<?php

declare(strict_types=1);

namespace App\Http;

/** HTTP with PHP's curl extension (it comes with the official PHP images). */
final class CurlHttp implements HttpClient
{
    public function send(string $method, string $url, array $headers = [], ?string $body = null, array $options = []): HttpResponse
    {
        $ch = curl_init($url);
        $lines = [];
        foreach ($headers as $name => $value) {
            $lines[] = $name.': '.$value;
        }
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => strtoupper($method),
            CURLOPT_HTTPHEADER => $lines,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => $options['connectTimeout'] ?? 8,
            CURLOPT_TIMEOUT => $options['timeout'] ?? 20,
            CURLOPT_SSL_VERIFYPEER => $options['verify'] ?? true,
            CURLOPT_SSL_VERIFYHOST => ($options['verify'] ?? true) ? 2 : 0,
        ]);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }
        $result = curl_exec($ch);
        if ($result === false) {
            $error = curl_error($ch);
            throw new HttpUnreachable($error !== '' ? $error : 'The server could not be reached.');
        }
        // (The handle is freed when $ch goes out of scope.)
        return new HttpResponse((int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE), (string) $result);
    }
}
