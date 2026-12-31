<?php

declare(strict_types=1);

namespace App\Filters;

use App\Libraries\Json;
use App\Libraries\KitService;
use CodeIgniter\Filters\FilterInterface;
use CodeIgniter\HTTP\IncomingRequest;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * The host endpoints (contract › Host endpoints): signed in with the host code, either the kit_host cookie the web
 * sign-in sets or the X-Host-Code header the mobile apps send. Anything else: 401 { error: "host_auth" }.
 */
class HostAuth implements FilterInterface
{
    public function before(RequestInterface $request, $arguments = null)
    {
        $code   = $request->getHeaderLine('X-Host-Code');
        $cookie = $request instanceof IncomingRequest ? $request->getCookie('kit_host') : null;

        if (KitService::hostAllowed($code !== '' ? $code : null, is_string($cookie) && $cookie !== '' ? $cookie : null)) {
            return null;
        }

        return Json::error('host_auth', 'Sign in with the host code.', 401);
    }

    public function after(RequestInterface $request, ResponseInterface $response, $arguments = null)
    {
        return null;
    }
}
