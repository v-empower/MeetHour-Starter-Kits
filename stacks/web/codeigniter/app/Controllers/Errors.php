<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Libraries\Json;
use CodeIgniter\HTTP\ResponseInterface;

/** Unknown addresses (app/Config/Routing.php › $override404): JSON under /api, the themed page elsewhere. */
class Errors extends BaseController
{
    public function notFound(): ResponseInterface
    {
        $path = '/' . ltrim($this->request->getUri()->getPath(), '/');
        if ($path === '/api' || str_starts_with($path, '/api/')) {
            return Json::error('not_found', 'No such kit API route.', 404);
        }

        return Pages::notFoundPage();
    }
}
