<?php

namespace App\Http\Middleware;

use App\Exceptions\KitError;
use App\Support\KitService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Host endpoints: the kit_host cookie (web, set by POST /api/kit/host/login) or X-Host-Code (mobile). */
class EnsureHost
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! KitService::hostAllowed($request->header('X-Host-Code'), $request->cookies->get('kit_host'))) {
            throw new KitError('host_auth', 'Sign in with the host code.', 401);
        }

        return $next($request);
    }
}
