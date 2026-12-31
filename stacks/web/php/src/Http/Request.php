<?php

declare(strict_types=1);

namespace App\Http;

/** An incoming request: method, path, query, headers (lower-case names), raw body, cookies and server values. */
final class Request
{
    /** @var array<string, string> */
    private array $headers = [];

    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query = [],
        array $headers = [],
        public readonly string $body = '',
        public readonly array $cookies = [],
        public readonly array $server = [],
    ) {
        foreach ($headers as $name => $value) {
            $this->headers[strtolower((string) $name)] = is_array($value) ? (string) end($value) : (string) $value;
        }
    }

    public static function fromGlobals(): self
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (str_starts_with($key, 'HTTP_')) {
                $headers[str_replace('_', '-', substr($key, 5))] = (string) $value;
            } elseif (in_array($key, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true)) {
                $headers[str_replace('_', '-', $key)] = (string) $value;
            }
        }
        $path = rawurldecode((string) (parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/'));

        return new self(
            strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
            $path,
            $_GET,
            $headers,
            (string) file_get_contents('php://input'),
            $_COOKIE,
            $_SERVER,
        );
    }

    public function header(string $name): ?string
    {
        $value = $this->headers[strtolower($name)] ?? null;

        return $value === '' ? null : $value;
    }

    public function cookie(string $name): ?string
    {
        $value = $this->cookies[$name] ?? null;

        return is_string($value) && $value !== '' ? $value : null;
    }

    public function query(string $name): ?string
    {
        $value = $this->query[$name] ?? null;

        return is_string($value) ? $value : null;
    }

    /** The JSON body as an array; anything that is not a JSON object counts as {}. */
    public function json(): array
    {
        $data = json_decode($this->body !== '' ? $this->body : '{}', true);

        return is_array($data) && ! array_is_list($data) ? $data : [];
    }

    public function isApi(): bool
    {
        return $this->path === '/api' || str_starts_with($this->path, '/api/');
    }

    public function isSecure(): bool
    {
        $https = strtolower((string) ($this->server['HTTPS'] ?? ''));

        return $https !== '' && $https !== 'off';
    }

    /** scheme://host[:port] as the browser addressed this server. */
    public function origin(): string
    {
        $host = $this->header('Host') ?? (($this->server['SERVER_NAME'] ?? 'localhost').':'.($this->server['SERVER_PORT'] ?? '80'));

        return ($this->isSecure() ? 'https' : 'http').'://'.$host;
    }

    public function ip(): string
    {
        return (string) ($this->server['REMOTE_ADDR'] ?? '');
    }
}
