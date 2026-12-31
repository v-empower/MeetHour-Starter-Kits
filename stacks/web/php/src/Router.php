<?php

declare(strict_types=1);

namespace App;

use App\Http\Request;
use App\Http\Response;

/**
 * A tiny router: method + path pattern → handler. "{id}" matches an id ([A-Za-z0-9_-]+), "{any:.*}" anything.
 * Routes marked host need the host code first (401 host_auth otherwise). The first matching route answers.
 */
final class Router
{
    /** @var list<array{0: list<string>, 1: string, 2: callable, 3: bool}> */
    private array $routes = [];

    public function get(string $pattern, callable $handler, bool $host = false): void
    {
        $this->add('GET', $pattern, $handler, $host);
    }

    public function post(string $pattern, callable $handler, bool $host = false): void
    {
        $this->add('POST', $pattern, $handler, $host);
    }

    /** $methods: "GET", "POST", "GET|POST" or "ANY". */
    public function add(string $methods, string $pattern, callable $handler, bool $host = false): void
    {
        $regex = '#^'.preg_replace_callback('/\{(\w+)(?::([^}]+))?\}/', fn ($m) => '(?P<'.$m[1].'>'.($m[2] ?? '[A-Za-z0-9_-]+').')', $pattern).'$#';
        $this->routes[] = [explode('|', $methods), $regex, $handler, $host];
    }

    /** The answer of the first matching route, or null when none matches. */
    public function dispatch(Request $request): ?Response
    {
        $method = $request->method === 'HEAD' ? 'GET' : $request->method;
        $path = $request->path === '/' ? '/' : rtrim($request->path, '/');
        foreach ($this->routes as [$methods, $regex, $handler, $host]) {
            if (! preg_match($regex, $path, $m) || (! in_array('ANY', $methods, true) && ! in_array($method, $methods, true))) {
                continue;
            }
            if ($host && ! KitService::hostAllowed($request->header('X-Host-Code'), $request->cookie('kit_host'))) {
                throw new KitError('host_auth', 'Sign in with the host code.', 401);
            }

            return $handler($request, array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY));
        }

        return null;
    }
}
